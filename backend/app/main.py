import logging
from contextlib import asynccontextmanager
from threading import Event

from fastapi import FastAPI, Request
from fastapi.exception_handlers import http_exception_handler
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import sessionmaker
from starlette.exceptions import HTTPException
from starlette.middleware.trustedhost import TrustedHostMiddleware
from starlette.staticfiles import StaticFiles

from app.admin import LoginThrottle
from app.admin import router as admin_router
from app.admin_sessions import router as admin_sessions_router
from app.ai_photos import router as legacy_effect_router
from app.ai_worker import ai_worker
from app.camera import CameraFailure, CameraStatus
from app.camera_manager import CameraManager
from app.config import Settings
from app.creative import RenderQueue, creative_worker, router as creative_router
from app.db import make_engine
from app.developer import DeveloperMode, developer_timer, router as developer_router
from app.delivery import CloudDelivery, DeliveryService, delivery_runtime
from app.delivery_admin import router as delivery_admin_router
from app.downloads import LocalNetworkDelivery, router as downloads_router
from app.drive_delivery import DriveConnection, GoogleDriveStorage
from app.i18n import LocalizedError, UiMessage, camera_messages, legacy_messages
from app.kiosk import KioskMode, kiosk_timer, router as kiosk_router
from app.media import MEDIA_AREAS, prepare_storage
from app.photos import router as photos_router
from app.printing import print_worker, router as printing_router
from app.printer_settings import router as printer_settings_router
from app.sessions import router as sessions_router

log = logging.getLogger("uvicorn.error")
LOCAL_ORIGINS = {
    f"http://{host}:{port}" for host in ("localhost", "127.0.0.1") for port in (4200, 8000)
}
SCHEMA_REVISION = "20261214_29"


def error_response(status: int, detail: str, messages: list[UiMessage] | None = None,
                   headers: dict[str, str] | None = None) -> JSONResponse:
    return JSONResponse(
        {"detail": detail, "messages": [message.model_dump(exclude_none=True)
                                        for message in messages or legacy_messages(detail)]},
        status_code=status, headers=headers,
    )


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or Settings()
    engine = make_engine(settings)
    camera = CameraManager(
        settings.camera_enabled, settings.data_root, settings.camera_ffmpeg_path,
        logitech_device=settings.camera_logitech_device,
    )

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        try:
            prepare_storage(settings.data_root)
        except OSError:
            log.error("Cannot prepare the configured photo storage.")
        log.info("Photo booth started.")
        camera.start()
        app.state.developer.reset()
        try:
            async with delivery_runtime(app.state.qr_delivery, app):
                async with (print_worker(settings, app.state.db, app.state.developer),
                            creative_worker(settings, app.state.db, app.state.creative_queue),
                            ai_worker(settings, app.state.db, app.state.ai_wake),
                            developer_timer(app.state.developer), kiosk_timer(app.state.kiosk)):
                    yield
        finally:
            app.state.drive_connection.close()
            camera.close()
            engine.dispose()
            log.info("Photo booth stopped.")

    app = FastAPI(title="Local Photo Booth", lifespan=lifespan,
                  docs_url=None, redoc_url=None, openapi_url=None)
    app.state.kiosk = KioskMode(settings)
    app.state.db = sessionmaker(engine, expire_on_commit=False, info={"kiosk": app.state.kiosk})
    app.state.developer = DeveloperMode(settings, app.state.db)
    app.state.kiosk.on_lock = app.state.developer.reset
    connection = DriveConnection(settings, lambda account: app.state.qr_delivery.accept_account(account))
    app.state.drive_connection = connection
    app.state.qr_delivery = DeliveryService(settings, app.state.db, app.state.developer, GoogleDriveStorage(connection))
    app.state.qr_delivery.providers = {"local": LocalNetworkDelivery(), "google-drive": CloudDelivery(app.state.qr_delivery)}
    app.state.settings = settings
    app.state.login_throttle = LoginThrottle()
    app.state.camera = camera
    app.state.creative_queue = RenderQueue()
    app.state.ai_wake = Event()
    app.state.download_base = None
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost"])

    @app.middleware("http")
    async def local_requests(request: Request, call_next):
        if request.url.path.startswith("/api/") and request.method not in {"GET", "HEAD", "OPTIONS"}:
            origin = request.headers.get("origin")
            if (request.headers.get("x-booth-request") != "1"
                    or origin is not None and origin not in LOCAL_ORIGINS):
                return error_response(403, "Request origin is not allowed.")
        response = await call_next(request)
        if request.url.path.startswith("/api/"):
            response.headers["Cache-Control"] = "no-store"
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        return response

    @app.exception_handler(HTTPException)
    async def localized_http_error(request: Request, exc: HTTPException):
        if not request.url.path.startswith("/api/") or not isinstance(exc.detail, str):
            return await http_exception_handler(request, exc)
        messages = exc.messages if isinstance(exc, LocalizedError) else None
        return error_response(exc.status_code, exc.detail, messages, exc.headers)

    @app.exception_handler(SQLAlchemyError)
    async def database_error(_request: Request, exc: SQLAlchemyError):
        log.warning("Database operation failed (%s).", type(exc).__name__)
        return error_response(503, "The local database is unavailable.")

    @app.exception_handler(RequestValidationError)
    async def bad_request(_request: Request, _exc: RequestValidationError):
        return error_response(422, "Check the supplied values.")

    @app.exception_handler(CameraFailure)
    async def camera_error(_request: Request, exc: CameraFailure):
        return error_response(exc.status, str(exc), camera_messages(str(exc)))

    @app.get("/api/health/live")
    def live():
        return {"status": "live"}

    @app.get("/api/health/ready")
    def ready():
        try:
            with engine.connect() as conn:
                database_ready = conn.scalar(text(
                    "SELECT version_num FROM alembic_version"
                )) == SCHEMA_REVISION
        except SQLAlchemyError:
            database_ready = False
        storage_ready = all((settings.data_root / area).is_dir() for area in
                            MEDIA_AREAS)
        healthy = database_ready and storage_ready
        return JSONResponse({
            "status": "ready" if healthy else "unavailable",
            "database": "ready" if database_ready else "unavailable",
            "storage": "ready" if storage_ready else "unavailable",
        }, status_code=200 if healthy else 503)

    @app.get("/api/camera/status", response_model=CameraStatus, response_model_exclude_none=True)
    def camera_status():
        return camera.status()

    app.include_router(sessions_router)
    app.include_router(photos_router)
    app.include_router(downloads_router)
    app.include_router(delivery_admin_router)
    app.include_router(printing_router)
    app.include_router(printer_settings_router)
    app.include_router(creative_router)
    app.include_router(legacy_effect_router)
    app.include_router(admin_router)
    app.include_router(admin_sessions_router)
    app.include_router(kiosk_router)
    app.include_router(developer_router)
    index = settings.frontend_dir / "index.html"
    if index.is_file():
        def spa():
            return FileResponse(index, headers={"Cache-Control": "no-cache"})

        for route in ("/", "/multi-photo-studio", "/session", "/admin"):
            app.add_api_route(route, spa, methods=["GET"])
        app.mount("/", StaticFiles(directory=settings.frontend_dir), name="frontend")
    return app
