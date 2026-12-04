"""Track optional cloud delivery without changing existing LAN links."""

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql
from alembic import op

revision = "20261203_16"
down_revision = "20261202_15"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table("qr_settings",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("mode", sa.String(24), nullable=False, server_default="local"),
        sa.Column("account_id", sa.String(256)), sa.Column("folder_id", sa.String(256)),
        sa.Column("changed_at", sa.DateTime(timezone=True)),
        sa.CheckConstraint("id = 1", name="qr_settings_singleton"),
        sa.CheckConstraint("mode IN ('local', 'google-drive')", name="qr_settings_mode"))
    op.execute("INSERT INTO qr_settings (id, mode) VALUES (1, 'local')")
    op.create_table("cloud_photos",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("session_id", sa.Uuid(), sa.ForeignKey("booth_sessions.id"), nullable=False),
        sa.Column("kind", sa.String(16), nullable=False), sa.Column("asset_id", sa.Uuid(), nullable=False),
        sa.Column("content_hash", sa.String(64), nullable=False),
        sa.Column("provider", sa.String(24), nullable=False), sa.Column("account_id", sa.String(256), nullable=False),
        sa.Column("file_id", sa.String(256), nullable=False), sa.Column("folder_id", sa.String(256), nullable=False),
        sa.Column("link", sa.Text()), sa.Column("permission_id", sa.String(256)),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("uploaded_at", sa.DateTime(timezone=True)), sa.Column("byte_size", sa.BigInteger(), nullable=False),
        sa.Column("upload_status", sa.String(24), nullable=False),
        sa.Column("cloud_state", sa.String(24), nullable=False), sa.Column("sharing_status", sa.String(24), nullable=False),
        sa.Column("desired_access", sa.String(16), nullable=False), sa.Column("last_sync_at", sa.DateTime(timezone=True)),
        sa.Column("restricted_at", sa.DateTime(timezone=True)), sa.Column("deleted_at", sa.DateTime(timezone=True)),
        sa.Column("outside_folder", sa.Boolean(), nullable=False), sa.Column("is_test", sa.Boolean(), nullable=False),
        sa.Column("last_error", sa.String(80)),
        sa.UniqueConstraint("provider", "account_id", "session_id", "kind", "asset_id", "content_hash", name="cloud_photo_result"),
        sa.UniqueConstraint("provider", "account_id", "file_id", name="cloud_photo_remote_file"),
        sa.CheckConstraint("kind IN ('original', 'filmstrip', 'effect', 'creative')", name="cloud_photo_kind"),
        sa.CheckConstraint("desired_access IN ('shared', 'restricted', 'deleted')", name="cloud_photo_access"))
    op.create_index("ix_cloud_photos_session_id", "cloud_photos", ["session_id"])
    op.create_index("ix_cloud_photos_uploaded_at", "cloud_photos", ["uploaded_at"])
    op.create_table("qr_audit",
        sa.Column("id", sa.Uuid(), primary_key=True), sa.Column("at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("admin_users.id"), nullable=False),
        sa.Column("action", sa.String(32), nullable=False), sa.Column("value", sa.String(256), nullable=False))
    op.create_table("qr_batches",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("admin_users.id"), nullable=False),
        sa.Column("action", sa.String(16), nullable=False), sa.Column("ids", postgresql.JSONB(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("confirmed_at", sa.DateTime(timezone=True)),
        sa.Column("cursor", sa.Integer(), nullable=False), sa.Column("succeeded", sa.Integer(), nullable=False),
        sa.Column("failed", sa.Integer(), nullable=False))


def downgrade():
    raise RuntimeError("The photo booth schema has no automatic destructive downgrade.")
