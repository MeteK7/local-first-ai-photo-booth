"""Opt-in loopback server for AI browser tests; never uses hardware or the live API."""

import os
import sys
from pathlib import Path
from uuid import uuid4

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "backend"))

import uvicorn
from alembic import command
from alembic.config import Config
from pydantic import SecretStr
from sqlalchemy import text

from app import main
from app.config import Settings
from app.db import make_engine


def run():
    if os.environ.get("PHOTOBOOTH_RUN_DB_TESTS") != "1":
        raise SystemExit("Set PHOTOBOOTH_RUN_DB_TESTS=1 to start the isolated test booth.")
    settings = Settings(db_name="photobooth_test", camera_enabled=False, download_bind=None,
        printer_name=None, ai_provider="mock", ai_mock_preview=True, gemini_api_key=SecretStr(""),
        developer_ai_mode="simulate", developer_simulate_delay_seconds=0.2,
        developer_simulate_outcome="success", developer_replay_allow_live=False,
        ai_max_generations_per_day=100_000,
        data_root=ROOT / ".tools" / f"ai-e2e-{uuid4().hex}")
    if settings.db_host not in {"127.0.0.1", "localhost"}:
        raise SystemExit("Browser tests require loopback PostgreSQL.")
    engine = make_engine(settings)
    try:
        with engine.connect() as connection:
            if connection.scalar(text("SELECT current_database()")) != "photobooth_test":
                raise SystemExit("Browser tests require photobooth_test.")
    finally:
        engine.dispose()
    config = Config(str(ROOT / "backend" / "alembic.ini"))
    config.attributes["booth_settings"] = settings
    command.upgrade(config, "head")
    main.LOCAL_ORIGINS.add("http://127.0.0.1:8018")
    app = main.create_app(settings)
    sample = (ROOT / "backend" / "app" / "assets" / "motion-study-sample.jpg").read_bytes()
    app.state.camera.capture = lambda _: sample
    uvicorn.run(app, host="127.0.0.1", port=8018)


if __name__ == "__main__":
    run()
