from ipaddress import IPv4Interface, IPv4Network
from pathlib import Path

from typing import Literal

from pydantic import AliasChoices, Field, PositiveInt, SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy import URL

ROOT = Path(__file__).resolve().parents[2]
PRIVATE_NETWORKS = tuple(IPv4Network(cidr) for cidr in ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16"))


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_prefix="PHOTOBOOTH_", env_file=ROOT / ".env", extra="ignore", populate_by_name=True
    )

    db_host: str = "127.0.0.1"
    db_port: int = 5432
    db_name: str = "photobooth_dev"
    db_user: str = "photobooth_app"
    db_password: SecretStr = SecretStr("")
    data_root: Path = ROOT / "data"
    frontend_dir: Path = ROOT / "frontend/dist/photo-booth/browser"
    camera_enabled: bool = True
    camera_ffmpeg_path: str = "ffmpeg"
    camera_logitech_device: str | None = None
    time_sculpture_enabled: bool = False
    download_bind: IPv4Interface | None = None
    download_port: int = Field(default=8001, ge=1, le=65535)
    download_ttl_minutes: PositiveInt = 10
    drive_client_file: Path | None = None
    printer_name: str | None = None
    kiosk_enabled: bool = True
    kiosk_admin_idle_minutes: int = Field(default=10, ge=1, le=120)
    gemini_api_key: SecretStr = Field(default=SecretStr(""), validation_alias=AliasChoices(
        "PHOTOBOOTH_GEMINI_API_KEY", "GEMINI_API_KEY"))
    ai_provider: Literal["auto", "mock", "gemini"] = "auto"
    ai_mock_preview: bool = False
    ai_model: str = "gemini-nano-banana-2.1"
    crowd_local_renderer: bool = False
    ai_max_generations_per_session: int = Field(default=3, ge=0, le=20)
    ai_max_generations_per_day: int = Field(default=100, ge=0)
    ai_max_attempts: int = Field(default=2, ge=1, le=3)
    ai_timeout_seconds: int = Field(default=120, ge=5, le=240)
    ai_input_max_edge: int = Field(default=2048, ge=1024, le=3072)
    ai_timezone: str = "Europe/Istanbul"
    ai_mock_delay_seconds: float = Field(default=0.8, ge=0, le=5)
    ai_prompt_version: str = Field(default="1", min_length=1, max_length=64)
    developer_timeout_minutes: int = Field(default=60, ge=1, le=480)
    developer_ai_mode: Literal["live", "replay", "simulate"] = "simulate"
    developer_simulate_delay_seconds: float = Field(default=5, ge=0, le=120)
    developer_simulate_outcome: Literal["success", "failure", "refusal", "timeout"] = "success"
    developer_replay_allow_live: bool = False
    developer_live_daily_cap: int = Field(default=10, ge=0, le=1000)
    developer_previous_hours: int = Field(default=24, ge=1, le=8760)
    developer_samples_dir: Path | None = None
    developer_replay_dir: Path | None = None

    @field_validator("ai_timezone")
    @classmethod
    def require_ai_timezone(cls, value: str) -> str:
        from zoneinfo import ZoneInfo
        ZoneInfo(value)
        return value

    @field_validator("download_bind")
    @classmethod
    def require_private_download_network(cls, value: IPv4Interface | None) -> IPv4Interface | None:
        if value and not any(value.network.subnet_of(network) for network in PRIVATE_NETWORKS):
            raise ValueError("Use a private IPv4 address and subnet for phone downloads")
        return value

    @property
    def database_url(self) -> URL:
        return URL.create(
            "postgresql+psycopg",
            username=self.db_user,
            password=self.db_password.get_secret_value(),
            host=self.db_host,
            port=self.db_port,
            database=self.db_name,
        )
