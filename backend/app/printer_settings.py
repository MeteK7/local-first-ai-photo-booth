"""Driver-validated local printer preferences and the Windows capability adapter."""

import base64
import json
import os
import subprocess
import sys
from contextlib import suppress
from pathlib import Path
from tempfile import NamedTemporaryFile
from typing import Annotated, Literal

from fastapi import APIRouter, Cookie, HTTPException, Request
from pydantic import BaseModel, ConfigDict, StringConstraints

from app.admin import require_admin
from app.config import ROOT, Settings

router = APIRouter(prefix="/api/admin/printer", tags=["admin"])
DriverId = Annotated[str, StringConstraints(min_length=1, max_length=512)]
Crop = Literal["start", "center", "end"]


class PrinterSelection(BaseModel):
    model_config = ConfigDict(extra="forbid")
    mode: Literal["bordered", "borderless"] = "bordered"
    media: DriverId | None = None
    quality: DriverId | None = None
    resolution: DriverId | None = None
    crop_x: Crop = "center"
    crop_y: Crop = "center"


class DriverChoice(BaseModel):
    id: DriverId
    label: str


class PrinterCapabilities(BaseModel):
    driver: str
    paper: str
    borderless: bool
    media: list[DriverChoice]
    quality: list[DriverChoice]
    resolution: list[DriverChoice]
    native_profile: bool


class PrinterSettingsView(BaseModel):
    printer: str | None
    selection: PrinterSelection
    capabilities: PrinterCapabilities | None = None
    detail: str | None = None


def printer_command(action: str, printer: str) -> list[str]:
    executable = Path(os.environ["SystemRoot"]) / "System32/WindowsPowerShell/v1.0/powershell.exe"
    return [str(executable), "-NoProfile", "-NonInteractive", "-STA", "-File",
            str(ROOT / "scripts/print-jpeg.ps1"), "-Action", action, "-Printer", printer]


def selection_arguments(settings: Settings, selection: PrinterSelection) -> list[str]:
    encoded = base64.b64encode(selection.model_dump_json().encode()).decode("ascii")
    return ["-ConfigBase64", encoded, "-DriverProfileDirectory", str(settings.data_root / "private")]


def read_selection(settings: Settings) -> PrinterSelection:
    path = settings.data_root / "private" / "printer-settings.json"
    try:
        value = json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return PrinterSelection()
    if value["printer"] != settings.printer_name:
        return PrinterSelection()
    return PrinterSelection.model_validate(value["selection"])


def save_selection(settings: Settings, selection: PrinterSelection) -> None:
    directory = settings.data_root / "private"
    directory.mkdir(parents=True, exist_ok=True)
    temp = None
    try:
        with NamedTemporaryFile(mode="w", encoding="utf-8", dir=directory, suffix=".partial", delete=False) as stream:
            temp = Path(stream.name)
            json.dump({"printer": settings.printer_name, "selection": selection.model_dump()}, stream)
            stream.flush()
            os.fsync(stream.fileno())
        temp.replace(directory / "printer-settings.json")
    finally:
        if temp is not None:
            with suppress(FileNotFoundError):
                temp.unlink()


def driver_report(settings: Settings, action: str, selection: PrinterSelection) -> dict:
    if sys.platform != "win32" or not settings.printer_name:
        raise HTTPException(503, "Configure a local Windows printer first.")
    command = printer_command(action, settings.printer_name) + selection_arguments(settings, selection)
    try:
        result = subprocess.run(command, capture_output=True, encoding="utf-8", timeout=18,
                                creationflags=subprocess.CREATE_NO_WINDOW, check=True)
        report = json.loads(result.stdout)
        if not isinstance(report, dict):
            raise ValueError("Invalid printer response")
    except (OSError, subprocess.SubprocessError, ValueError) as exc:
        raise HTTPException(503, "Windows could not read the printer driver settings.") from exc
    if report.get("state") != "ready":
        raise HTTPException(422, str(report.get("detail") or "The driver rejected these settings."))
    return report


def capabilities(settings: Settings, selection: PrinterSelection) -> PrinterCapabilities:
    return PrinterCapabilities.model_validate(driver_report(settings, "Capabilities", selection))


def authorized_settings(request: Request, token: str | None) -> Settings:
    with request.app.state.db() as db:
        require_admin(db, token)
    return request.app.state.settings


@router.get("/settings", response_model=PrinterSettingsView)
def get_settings(request: Request, booth_admin: str | None = Cookie(default=None)):
    settings = authorized_settings(request, booth_admin)
    try:
        selection = read_selection(settings)
    except (OSError, ValueError, KeyError, TypeError):
        selection = PrinterSelection()
        detail = "Saved printer settings could not be read. Save a new configuration."
    else:
        detail = None
    try:
        options = capabilities(settings, selection)
    except HTTPException as exc:
        if exc.status_code != 422:
            return PrinterSettingsView(printer=settings.printer_name, selection=selection, detail=str(exc.detail))
        detail = str(exc.detail)
        selection = PrinterSelection()
        try:
            options = capabilities(settings, selection)
        except HTTPException as fallback:
            return PrinterSettingsView(printer=settings.printer_name, selection=selection, detail=str(fallback.detail))
    return PrinterSettingsView(printer=settings.printer_name, selection=selection, capabilities=options, detail=detail)


@router.post("/options", response_model=PrinterCapabilities)
def get_options(selection: PrinterSelection, request: Request, booth_admin: str | None = Cookie(default=None)):
    return capabilities(authorized_settings(request, booth_admin), selection)


@router.put("/settings", response_model=PrinterSelection)
def put_settings(selection: PrinterSelection, request: Request, booth_admin: str | None = Cookie(default=None)):
    settings = authorized_settings(request, booth_admin)
    driver_report(settings, "Validate", selection)
    try:
        save_selection(settings, selection)
    except OSError as exc:
        raise HTTPException(503, "Could not save the local printer settings.") from exc
    return selection
