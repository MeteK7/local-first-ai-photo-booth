import argparse
from datetime import UTC, datetime, timedelta
from getpass import getpass
from pathlib import Path

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.admin import AdminUser
from app.ai_photos import AITemplate, AIUsage
from app.config import Settings
from app.db import make_engine
from app.security import hash_password


def create_admin(parser: argparse.ArgumentParser, name: str) -> None:
    username = name.strip().lower()
    if not username or len(username) > 64:
        parser.error("Enter a username between 1 and 64 characters.")
    password = getpass("New admin password: ")
    if not 12 <= len(password) <= 256 or password != getpass("Confirm password: "):
        parser.error("Passwords must match and contain 12–256 characters.")
    engine = make_engine(Settings())
    try:
        with Session(engine) as db, db.begin():
            if db.scalar(select(AdminUser.id).where(AdminUser.username == username)):
                parser.error("This administrator already exists.")
            db.add(AdminUser(username=username, password_hash=hash_password(password)))
    finally:
        engine.dispose()
    print(f"Administrator created: {username}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Photo booth administration tasks")
    commands = parser.add_subparsers(dest="command", required=True)
    admin = commands.add_parser("create-admin")
    admin.add_argument("username")
    theme = commands.add_parser("set-ai-template", help="Configure AI themes locally")
    theme.add_argument("id")
    theme.add_argument("--name")
    theme.add_argument("--name-tr")
    theme.add_argument("--prompt-file", type=Path)
    theme.add_argument("--thumbnail", help="SVG filename in app/assets/ai-themes")
    enabled = theme.add_mutually_exclusive_group()
    enabled.add_argument("--enabled", action="store_const", const=True, dest="enabled")
    enabled.add_argument("--disabled", action="store_const", const=False, dest="enabled")
    theme.set_defaults(enabled=None)
    usage = commands.add_parser("ai-usage", help="Print content-free provider usage totals")
    usage.add_argument("--days", type=int, default=1)
    args = parser.parse_args()
    if args.command == "create-admin":
        create_admin(admin, args.username)
        return
    engine = make_engine(Settings())
    try:
        with Session(engine) as db, db.begin():
            if args.command == "set-ai-template":
                if not args.id or len(args.id) > 64:
                    theme.error("Use a theme ID of 1–64 characters.")
                item = db.get(AITemplate, args.id)
                if item is None:
                    if not all((args.name, args.name_tr, args.prompt_file, args.thumbnail)):
                        theme.error("New themes require both names, a prompt file and a thumbnail.")
                    item = AITemplate(id=args.id, description=args.name, enabled=False)
                    db.add(item)
                for key in ("name", "name_tr", "thumbnail", "enabled"):
                    value = getattr(args, key)
                    if value is not None:
                        setattr(item, key, value)
                if args.prompt_file:
                    item.prompt = args.prompt_file.read_text(encoding="utf-8").strip()
                if item.thumbnail:
                    base = Path(__file__).parent / "assets" / "ai-themes"
                    image = (base / item.thumbnail).resolve()
                    if image.parent != base.resolve() or image.suffix != ".svg" or not image.is_file():
                        theme.error("Choose a bundled SVG in app/assets/ai-themes.")
                if not item.prompt or len(item.name) > 80 or len(item.name_tr) > 80:
                    theme.error("Supply a prompt and names of at most 80 characters.")
                print("AI theme configuration saved.")
            else:
                if not 1 <= args.days <= 366:
                    usage.error("Choose 1–366 days.")
                rows = db.execute(select(AIUsage.provider, AIUsage.model, AIUsage.outcome,
                    func.count(), func.sum(AIUsage.input_tokens), func.sum(AIUsage.output_tokens)).where(
                    AIUsage.started_at >= datetime.now(UTC) - timedelta(days=args.days), AIUsage.is_test.is_(False)
                ).group_by(AIUsage.provider, AIUsage.model, AIUsage.outcome)).all()
                print("provider | model | outcome | attempts | input tokens | output tokens")
                for row in rows:
                    print(" | ".join(str(value) for value in row))
    finally:
        engine.dispose()


if __name__ == "__main__":
    main()
