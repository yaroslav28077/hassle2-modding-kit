"""Central configuration for the Hassle 2.0 forensic analysis toolkit."""

from __future__ import annotations

import os
from pathlib import Path

WORKSPACE_ROOT = Path(__file__).resolve().parent.parent
SNAPSHOTS_DIR = WORKSPACE_ROOT / "snapshots"
REPORTS_DIR = WORKSPACE_ROOT / "reports"
UNPACKED_DIR = WORKSPACE_ROOT / "unpacked"

LOCAL_APPDATA = os.environ.get("LOCALAPPDATA", os.path.join(os.path.expanduser("~"), "AppData", "Local"))
APPDATA = os.environ.get("APPDATA", os.path.join(os.path.expanduser("~"), "AppData", "Roaming"))
USER_PROFILE = os.environ.get("USERPROFILE", os.path.expanduser("~"))

GAME_ROOT = os.environ.get(
    "HASSLE_GAME_ROOT",
    r"C:\Program Files (x86)\HASSLE GAMES\Hassle Online",
)
LOCAL_HASSLE = os.environ.get(
    "HASSLE_LOCAL_DIR",
    os.path.join(LOCAL_APPDATA, "HassleOnline"),
)
ROAMING_LAUNCHER = os.environ.get(
    "HASSLE_LAUNCHER_ROAMING",
    os.path.join(APPDATA, "hassle-launcher"),
)
SEVEN_ZIP = os.environ.get("SEVEN_ZIP_PATH", r"C:\Program Files\7-Zip\7z.exe")

SCOPES: dict[str, str] = {
    "game": GAME_ROOT,
    "local_hassle": LOCAL_HASSLE,
    "roaming_launcher": ROAMING_LAUNCHER,
}

SHALLOW_DISCOVERY_DIRS: dict[str, str] = {
    "localappdata": LOCAL_APPDATA,
    "localappdata_programs": os.path.join(LOCAL_APPDATA, "Programs"),
    "appdata": APPDATA,
    "desktop": os.path.join(USER_PROFILE, "Desktop"),
    "start_menu_programs": os.path.join(APPDATA, r"Microsoft\Windows\Start Menu\Programs"),
}

REGISTRY_KEYS: list[tuple[str, str]] = [
    ("HKCU", r"Software\Microsoft\Windows\CurrentVersion\Uninstall"),
    ("HKLM", r"Software\Microsoft\Windows\CurrentVersion\Uninstall"),
    ("HKLM", r"Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall"),
    ("HKCU", r"Software\Microsoft\Windows\CurrentVersion\Run"),
]

TEXT_EXTENSIONS: frozenset[str] = frozenset(
    {
        ".ini",
        ".json",
        ".cfg",
        ".txt",
        ".xml",
        ".html",
        ".css",
        ".js",
        ".mjs",
        ".cjs",
        ".ts",
        ".lua",
        ".bat",
        ".cmd",
        ".ps1",
        ".reg",
        ".yml",
        ".yaml",
        ".toml",
        ".fx",
        ".fxh",
        ".hlsl",
        ".usf",
        ".ush",
        ".sig",
    }
)

MAX_TEXT_BLOB_BYTES = 5 * 1024 * 1024  # 5 MB
HASH_CHUNK_BYTES = 4 * 1024 * 1024  # 4 MB
LARGE_FILE_SKIP_THRESHOLD = 250 * 1024 * 1024  # 250 MB (only when --skip-large-hash)
