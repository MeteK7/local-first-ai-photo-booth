"""Explicit, bounded live review through the real queue worker; test database only."""

import argparse
import asyncio
import json
import sys
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from pathlib import Path
from uuid import UUID, uuid4

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import text
from app import ai_worker, main
from app.ai_photos import AIJob, AITemplate, CONSENT_VERSION, JobState
from app.config import Settings
from app.db import make_engine
from app.media import save_original
from app.photos import OriginalPhoto
from app.sessions import BoothSession


@asynccontextmanager
async def idle(*args):
    yield


def run():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("case", choices=["solo", "couple", "group"])
    parser.add_argument("ratio", choices=["2:3", "3:2"])
    parser.add_argument("--approved-extra-solo-landscape", action="store_true",
                        help="Use the one additional solo-landscape attempt authorized after the six-call review.")
    args = parser.parse_args()
    review = ROOT / ".tools/crowd-review"
    review.mkdir(parents=True, exist_ok=True)
    ledger = review / "attempts.json"
    attempts = json.loads(ledger.read_text()) if ledger.exists() else []
    extra_solo_landscape = (args.approved_extra_solo_landscape and args.case == "solo"
                            and args.ratio == "3:2" and len(attempts) == 6)
    if len(attempts) >= 6 and not extra_solo_landscape:
        raise SystemExit("Review budget exhausted; only the separately authorized seventh solo-landscape attempt is permitted.")
    cfg = Settings(db_name="photobooth_test", data_root=review / "data", camera_enabled=False,
                   ai_provider="gemini", ai_max_attempts=1, ai_timeout_seconds=240,
                   download_bind=None, printer_name=None)
    if cfg.db_host not in {"localhost", "127.0.0.1"} or not cfg.gemini_api_key.get_secret_value():
        raise SystemExit("Requires loopback test PostgreSQL and a locally configured provider key.")
    engine = make_engine(cfg)
    with engine.connect() as connection:
        assert connection.scalar(text("select current_database()")) == "photobooth_test"
    engine.dispose()
    migration = Config(str(ROOT / "backend/alembic.ini"))
    migration.attributes["booth_settings"] = cfg
    command.upgrade(migration, "head")
    main.ai_worker = main.creative_worker = main.print_worker = idle
    app = main.create_app(cfg)
    base = "http://127.0.0.1:8000"
    headers = {"X-Booth-Request": "1", "Origin": base}
    sources = {"solo": ROOT / "frontend/e2e/fixtures/fictional-customer.jpg",
               "couple": ROOT / "docs/testing/assets/crowd-portrait/couple.jpg",
               "group": ROOT / "docs/testing/assets/crowd-portrait/group.jpg"}
    content = sources[args.case].read_bytes()
    from PIL import Image
    from io import BytesIO
    with Image.open(BytesIO(content)) as image:
        width, height = image.size
    with TestClient(app, base_url=base) as client:
        session_id = UUID(client.post("/api/sessions", headers=headers).json()["id"])
        photo_id = uuid4()
        save_original(cfg.data_root, photo_id, content)
        with app.state.db.begin() as db:
            session = db.get(BoothSession, session_id)
            session.is_test = True
            session.test_config = {"mode": "live", "delay": 0, "outcome": "success",
                                   "allow_live": False, "real_printing": False}
            theme = db.get(AITemplate, "crowd-portrait")
            previous_enabled = theme.enabled
            theme.enabled = True
            db.add(OriginalPhoto(id=photo_id, session_id=session_id, request_id=uuid4(),
                                captured_at=datetime.now(UTC), byte_size=len(content), width=width, height=height))
        try:
            url = "/api/sessions/current/photos/ai"
            response = client.post(url, headers=headers, json={
                "asset_id": str(photo_id), "theme_id": "crowd-portrait", "request_id": str(uuid4()),
                "consent": True, "consent_version": CONSENT_VERSION, "consent_provider": "gemini",
                "output_format": args.ratio})
            if response.status_code != 202:
                raise RuntimeError(f"Job rejected: {response.status_code} {response.json()}")
            job_id = UUID(response.json()["id"])
            with app.state.db.begin() as db:
                job = db.get(AIJob, job_id)
                job.state, job.updated_at = JobState.PROCESSING, datetime.now(UTC)
            entry = {"case": args.case, "ratio": args.ratio, "job": str(job_id), "state": "started",
                     "reference_sha256": job.reference_sha256}
            attempts.append(entry)
            ledger.write_text(json.dumps(attempts, indent=2))
            asyncio.run(ai_worker.process(cfg, app.state.db, job))
            result = client.get(f"{url}/jobs/{job_id}").json()
            entry["state"] = result["state"]
            if result["state"] == "completed":
                target = review / f"{len(attempts):02}-{args.case}-{args.ratio.replace(':', '-')}.jpg"
                target.write_bytes(client.get(f"{url}/{job_id}/download").content)
                entry["file"] = str(target)
            else:
                entry["messages"] = result["messages"]
                with app.state.db() as db:
                    entry["diagnostic"] = db.get(AIJob, job_id).detail
            ledger.write_text(json.dumps(attempts, indent=2))
            print(json.dumps(entry))
        finally:
            with app.state.db.begin() as db:
                db.get(AITemplate, "crowd-portrait").enabled = previous_enabled
            client.post("/api/sessions/current/finish", headers=headers, json={"state": "completed"})


if __name__ == "__main__":
    run()
