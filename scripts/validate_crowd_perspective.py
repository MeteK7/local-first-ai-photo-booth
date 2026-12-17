"""Six-attempt Crowd Portrait comparison approved on 2026-12-16.

Uses the real queue worker, live-test accounting and loopback photobooth_test.
The separate seven-attempt 2026-12-12 ledger is never modified. Default is dry run.
"""

import argparse
import asyncio
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
from hashlib import sha256
from io import BytesIO
import json
import os
from pathlib import Path
import sys
from uuid import UUID, uuid4

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "backend"), str(ROOT / "scripts")]

from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy import func, select, text
from app import ai_worker, developer_providers, main
from app.ai_photos import AIJob, AITemplate, AIUsage, CONSENT_VERSION, JobState
from app.ai_providers import load_reference, upload_copy
from app.ai_theme_prompts import CROWD_REFERENCE_SHA256
from app.config import Settings
from app.db import make_engine
from app.media import save_original
from app.photos import OriginalPhoto
from app.sessions import BoothSession
from crowd_perspective_study import VERSION

MAX_ATTEMPTS = 6
REVIEW = ROOT / ".tools/crowd-perspective-study"


def next_case(attempts):
    if len(attempts) >= MAX_ATTEMPTS:
        raise ValueError("Six-attempt comparison budget exhausted; no further live calls are authorized.")
    index = len(attempts)
    return {"number": index+1, "arm": "prompt" if index % 2 == 0 else "layout", "repeat": index//2+1}


def save_ledger(path, attempts):
    temporary = path.with_suffix(".partial")
    with temporary.open("w", encoding="utf-8") as stream:
        json.dump({"approved_on": "2026-12-16", "max_attempts": MAX_ATTEMPTS, "attempts": attempts}, stream, indent=2)
        stream.flush()
        os.fsync(stream.fileno())
    temporary.replace(path)


@asynccontextmanager
async def idle(*args):
    yield


def run(live=False, limit=6):
    ledger = REVIEW / "live-attempts.json"
    attempts = json.loads(ledger.read_text(encoding="utf-8"))["attempts"] if ledger.exists() else []
    plan = next_case(attempts)  # Budget guard runs before settings, DB or network.
    guide_dir = REVIEW / "solo-2-3"
    metrics = json.loads((guide_dir / "metrics.json").read_text(encoding="utf-8"))
    source = ROOT / "frontend/e2e/fixtures/fictional-customer.jpg"
    content, guide = source.read_bytes(), (guide_dir / "compensated.jpg").read_bytes()
    guide_hash = sha256(guide).hexdigest()
    if metrics["guide_sha256"] != guide_hash or metrics["source_sha256"] != sha256(content).hexdigest():
        raise ValueError("Prepared guide or fictional source changed; prepare a matching study first.")
    if not live:
        print(json.dumps({"next": plan, "remaining": MAX_ATTEMPTS-len(attempts), "guide_sha256": guide_hash,
                          "note": "Dry run only. Use --live for the approved comparison."}, indent=2))
        return
    lock = REVIEW / "live-review.lock"
    with lock.open("x", encoding="utf-8") as stream:
        stream.write(str(os.getpid()))
    try:
        # Re-read under the exclusive lock; a concurrent runner must not reserve twice.
        attempts = json.loads(ledger.read_text(encoding="utf-8"))["attempts"] if ledger.exists() else []
        next_case(attempts)
        cfg = Settings(db_name="photobooth_test", data_root=REVIEW / "live-data", camera_enabled=False,
                       ai_provider="gemini", ai_max_attempts=1, ai_timeout_seconds=240,
                       download_bind=None, printer_name=None)
        if cfg.db_host not in {"127.0.0.1", "localhost"} or not cfg.gemini_api_key.get_secret_value():
            raise ValueError("Requires a local test database and a locally configured provider key.")
        engine = make_engine(cfg)
        try:
            with engine.connect() as connection:
                if connection.scalar(text("SELECT current_database()")) != "photobooth_test":
                    raise ValueError("This comparison may only use photobooth_test.")
        finally:
            engine.dispose()
        migration = Config(str(ROOT / "backend/alembic.ini"))
        migration.attributes["booth_settings"] = cfg
        command.upgrade(migration, "head")
        main.ai_worker = main.creative_worker = main.print_worker = idle
        app = main.create_app(cfg)
        provider_factory = developer_providers.test_provider
        base, url = "http://127.0.0.1:8000", "/api/sessions/current/photos/ai"
        headers = {"Origin": base, "X-Booth-Request": "1"}
        style = load_reference(CROWD_REFERENCE_SHA256)
        with app.state.db.begin() as db:
            previous_enabled = db.get(AITemplate, "crowd-portrait").enabled
            db.get(AITemplate, "crowd-portrait").enabled = True
        try:
            for _ in range(min(limit, MAX_ATTEMPTS-len(attempts))):
                entry = {**next_case(attempts), "state": "reserved", "started_at": datetime.now(UTC).isoformat(),
                         "model": cfg.ai_model, "ratio": "2:3", "image_size": "2K", "source_sha256": sha256(content).hexdigest(),
                         "style_sha256": CROWD_REFERENCE_SHA256,
                         "layout_sha256": guide_hash if len(attempts) % 2 else None, "study_version": VERSION}
                attempts.append(entry)
                save_ledger(ledger, attempts)  # Failures/uncertain responses consume the reserved slot.
                print(json.dumps({"started": entry}), flush=True)
                prompt_file = guide_dir / ("layout-assisted.txt" if entry["arm"] == "layout" else "prompt-only.txt")
                prompt = prompt_file.read_text(encoding="utf-8")
                expected_references = (style, guide) if entry["arm"] == "layout" else (style,)
                fingerprint = sha256((VERSION + prompt + "".join(sha256(ref).hexdigest() for ref in expected_references)).encode()).hexdigest()
                prompt_snapshot = REVIEW / f"live-{entry['number']:02}-{entry['arm']}.txt"
                prompt_snapshot.write_text(prompt, encoding="utf-8")
                entry["prompt_file"], entry["input_fingerprint"] = str(prompt_snapshot), fingerprint
                with TestClient(app, base_url=base) as client:
                    session_id = UUID(client.post("/api/sessions", headers=headers).json()["id"])
                    photo_id = uuid4()
                    save_original(cfg.data_root, photo_id, content)
                    with Image.open(BytesIO(content)) as image:
                        width, height = image.size
                    with app.state.db.begin() as db:
                        session = db.get(BoothSession, session_id)
                        session.is_test = True
                        session.test_config = {"mode": "live", "delay": 0, "outcome": "success", "allow_live": False, "real_printing": False}
                        db.add(OriginalPhoto(id=photo_id, session_id=session_id, request_id=uuid4(),
                                            captured_at=datetime.now(UTC), byte_size=len(content), width=width, height=height))
                    try:
                        response = client.post(url, headers=headers, json={"asset_id": str(photo_id), "theme_id": "crowd-portrait",
                            "request_id": str(uuid4()), "consent": True, "consent_version": CONSENT_VERSION,
                            "consent_provider": "gemini", "output_format": "2:3"})
                        if response.status_code != 202:
                            entry.update(state="rejected", status=response.status_code)
                            save_ledger(ledger, attempts)
                            raise RuntimeError(f"Test job rejected with HTTP {response.status_code}; slot remains consumed.")
                        job_id = UUID(response.json()["id"])
                        entry["job"] = str(job_id)
                        with app.state.db.begin() as db:
                            job = db.get(AIJob, job_id)
                            job.prompt, job.prompt_version = prompt, fingerprint
                            job.state, job.updated_at = JobState.PROCESSING, datetime.now(UTC)
                            job.deadline_at = job.updated_at + timedelta(seconds=240)
                        save_ledger(ledger, attempts)

                        def study_provider(settings, selected_job, photo):
                            if selected_job.id != job_id or photo != upload_copy(content):
                                raise ValueError("Unexpected job or source in the bounded study.")
                            inner = provider_factory(settings, selected_job, photo)
                            class StudyInput:
                                name, sends_photo, calls_live = "gemini", True, True
                                async def generate(self, photo, requested_prompt, *args, reference_images=(), **kwargs):
                                    if requested_prompt != prompt or reference_images != (style,):
                                        raise ValueError("Unexpected prompt or style input in the bounded study.")
                                    return await inner.generate(photo, requested_prompt, *args,
                                                                reference_images=expected_references, **kwargs)
                            return StudyInput()

                        developer_providers.test_provider = study_provider
                        asyncio.run(ai_worker.process(cfg, app.state.db, job))
                        result = client.get(f"{url}/jobs/{job_id}").json()
                        entry["state"] = result["state"]
                        with app.state.db() as db:
                            entry["recorded_provider_attempts"] = db.scalar(select(func.count()).select_from(AIUsage).where(AIUsage.job_id == job_id))
                            if entry["recorded_provider_attempts"] > 1:
                                raise RuntimeError("Unexpected retry in the one-attempt study.")
                            if result["state"] != "completed":
                                entry["diagnostic"] = db.get(AIJob, job_id).detail
                        if result["state"] == "completed":
                            target = REVIEW / f"live-{entry['number']:02}-{entry['arm']}-r{entry['repeat']}.jpg"
                            target.write_bytes(client.get(f"{url}/{job_id}/download").content)
                            entry["file"] = str(target)
                        save_ledger(ledger, attempts)
                        print(json.dumps({"finished": entry}), flush=True)
                    finally:
                        developer_providers.test_provider = provider_factory
                        client.post("/api/sessions/current/finish", headers=headers, json={"state": "completed"})
        finally:
            developer_providers.test_provider = provider_factory
            with app.state.db.begin() as db:
                db.get(AITemplate, "crowd-portrait").enabled = previous_enabled
    finally:
        lock.unlink(missing_ok=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--live", action="store_true")
    parser.add_argument("--limit", type=int, choices=range(1, MAX_ATTEMPTS+1), default=MAX_ATTEMPTS)
    arguments = parser.parse_args()
    run(arguments.live, arguments.limit)
