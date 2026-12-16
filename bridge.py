"""Local Windows xLights handoff. No controller or automation server changes."""

import ctypes
from ctypes import wintypes as wt
import hashlib
import os
from pathlib import Path
import secrets
import subprocess
import time
import xml.etree.ElementTree as ET

LAYOUT = "xlights_rgbeffects.xml"
WINDOWS = os.name == "nt"
LINKS = {}
WINDOWS_OPENED = {}


def preference(key, default=None):
    if WINDOWS:
        import winreg

        try:
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Software\xLights") as prefs:
                return winreg.QueryValueEx(prefs, key)[0]
        except OSError:
            pass
    return default


def installed():
    if not WINDOWS:
        return None
    import winreg

    candidates = []
    for root in (winreg.HKEY_LOCAL_MACHINE, winreg.HKEY_CURRENT_USER):
        try:
            with winreg.OpenKey(
                root, r"Software\Microsoft\Windows\CurrentVersion\App Paths\xLights.exe"
            ) as key:
                candidates.append(Path(winreg.QueryValueEx(key, "")[0].strip('"')))
        except OSError:
            pass
    for env in ("ProgramW6432", "ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"):
        if env in os.environ:
            candidates.append(Path(os.environ[env]) / "xLights" / "xLights.exe")
    return next((p for p in candidates if p.is_file()), None)


def browse():
    """Native picker so the browser never controls server-side paths."""
    if not WINDOWS:
        raise ValueError("Use XML import on this platform.")

    class Dialog(ctypes.Structure):
        _fields_ = [
            ("size", wt.DWORD),
            ("owner", wt.HWND),
            ("instance", wt.HINSTANCE),
            ("filters", wt.LPCWSTR),
            ("custom", wt.LPWSTR),
            ("maxCustom", wt.DWORD),
            ("index", wt.DWORD),
            ("file", wt.LPWSTR),
            ("capacity", wt.DWORD),
            ("shortName", wt.LPWSTR),
            ("maxShort", wt.DWORD),
            ("initial", wt.LPCWSTR),
            ("title", wt.LPCWSTR),
            ("flags", wt.DWORD),
            ("offset", wt.WORD),
            ("ext", wt.WORD),
            ("defext", wt.LPCWSTR),
            ("data", wt.LPARAM),
            ("hook", ctypes.c_void_p),
            ("template", wt.LPCWSTR),
            ("reserved", ctypes.c_void_p),
            ("unused", wt.DWORD),
            ("extra", wt.DWORD),
        ]

    dlg = Dialog()
    buf = ctypes.create_unicode_buffer(32768)
    dlg.size = ctypes.sizeof(dlg)
    dlg.filters = "xLights show layout\0xlights_rgbeffects.xml\0\0"
    dlg.file = ctypes.cast(buf, wt.LPWSTR)
    dlg.capacity = len(buf)
    dlg.title = "Choose the saved xLights show layout"
    dlg.flags = 0x1808 | 0x80000 | 0x10000000
    if not ctypes.windll.comdlg32.GetOpenFileNameW(ctypes.byref(dlg)):
        raise ValueError("No show selected.")
    path = Path(buf.value)
    if path.name.lower() != LAYOUT:
        raise ValueError("Choose xlights_rgbeffects.xml.")
    return path.parent


def layout_data(folder):
    path = folder / LAYOUT
    if not path.is_file() or path.stat().st_size > 32_000_000:
        raise ValueError("Choose a saved xLights show with a layout under 32 MB.")
    raw = path.read_bytes()
    return raw, hashlib.sha256(raw).hexdigest()


def connect(action, token=None):
    if action == "browse":
        folder = browse()
    elif action == "refresh":
        if token not in LINKS:
            raise ValueError("Reconnect to your saved xLights show.")
        folder = LINKS[token][0]
    else:
        last = preference("LastDir")
        if not last:
            raise ValueError("No saved show found. Choose the layout file.")
        folder = Path(last)
    raw, stamp = layout_data(folder)
    token = secrets.token_urlsafe(24)
    LINKS[token] = (folder, stamp)
    return {
        "xml": raw.decode("utf-8-sig"),
        "folder": str(folder),
        "link": token,
        "installed": bool(installed()),
        "output": bool(preference("OutputActive", 1)),
    }


def linked(token):
    if token not in LINKS:
        raise ValueError("Connect this layout to xLights first.")
    folder, digest = LINKS[token]
    if layout_data(folder)[1] != digest:
        raise ValueError(
            "The saved xLights layout changed. Click Refresh layout before sending."
        )
    return folder


def render(exe, folder, job):
    flags = subprocess.CREATE_NO_WINDOW if WINDOWS else 0
    result = subprocess.run(
        [
            str(exe),
            "--headless",
            "-s",
            str(folder),
            "--outputdir",
            str(job.folder),
            str(job.file),
        ],
        capture_output=True,
        timeout=1800,
        creationflags=flags,
    )
    fseq = job.file.with_suffix(".fseq")
    if result.returncode or not fseq.is_file():
        raise ValueError(
            "xLights could not render this show. Check the layout and xLights version."
        )
    with fseq.open("rb") as stream:
        hdr = stream.read(20)
    if (
        len(hdr) != 20
        or hdr[:4] != b"PSEQ"
        or int.from_bytes(hdr[14:18], "little") != job.frames
        or not int.from_bytes(hdr[10:14], "little")
        or hdr[18] != 25
        or fseq.stat().st_size <= int.from_bytes(hdr[4:6], "little")
    ):
        raise ValueError("Rendered FSEQ has an unexpected length or channel count.")
    return fseq


def window_for(proc, file):
    if proc.poll() is not None:
        return None
    api = ctypes.windll.user32
    found = []

    @ctypes.WINFUNCTYPE(wt.BOOL, wt.HWND, wt.LPARAM)
    def visit(hwnd, _):
        pid = wt.DWORD()
        api.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
        if (
            pid.value == proc.pid
            and api.IsWindowVisible(hwnd)
            and api.IsWindowEnabled(hwnd)
        ):
            buf = ctypes.create_unicode_buffer(4096)
            api.GetWindowTextW(wt.HWND(hwnd), buf, len(buf))
            if buf.value.casefold().startswith(
                "xlights"
            ) and buf.value.casefold().endswith(" - " + str(file).casefold()):
                found.append(hwnd)
        return True

    api.EnumWindows(visit, 0)
    return found[0] if found else None


def can_play(folder):
    if preference("OutputActive", 1):
        return False
    try:
        bindings = ET.parse(folder / "xlights_keybindings.xml")
        keys = [
            b
            for b in bindings.iter("keybinding")
            if b.get("keycode") == "SPACE"
            and all(
                b.get(k, "FALSE").upper() == "FALSE"
                for k in ("alt", "control", "shift")
            )
        ]
        return len(keys) == 1 and keys[0].get("type") == "TOGGLE_PLAY"
    except (OSError, ET.ParseError):
        return False


def open_preview(exe, folder, file, play, prior=None):
    api = ctypes.windll.user32
    # Only ask a window launched for this exact previous revision to close.
    # xLights retains control of unsaved-change prompts. Never force a close.
    allow_play = play and can_play(folder)
    if prior and prior in WINDOWS_OPENED:
        old, oldfile, oldshow = WINDOWS_OPENED[prior]
        hwnd = window_for(old, oldfile) if oldshow == folder else None
        if hwnd:
            api.PostMessageW(wt.HWND(hwnd), 0x0010, 0, 0)
            try:
                old.wait(timeout=8)
            except subprocess.TimeoutExpired:
                raise ValueError(
                    "Previous preview is still open. Finish any xLights save prompt, then retry opening this render."
                )
    proc = subprocess.Popen(
        [str(exe), "-q", "-s", str(folder), str(file)], cwd=str(exe.parent)
    )
    key = secrets.token_urlsafe(22)
    WINDOWS_OPENED[key] = (proc, file, folder)
    # A title can be visible while xLights is still busy building the editor.
    # Require a responsive window for several checks before optional playback.
    stable = 0
    for _ in range(480):
        hwnd = window_for(proc, file)
        if hwnd and not api.IsHungAppWindow(wt.HWND(hwnd)):
            stable += 1
        else:
            stable = 0
        if stable >= 5:
            note = "Opened in xLights. Press Play in House Preview."
            if play:
                time.sleep(1)
                if (
                    allow_play
                    and can_play(folder)
                    and window_for(proc, file) == hwnd
                    and not api.IsHungAppWindow(wt.HWND(hwnd))
                ):
                    # Standard xLights Space binding, targeted to this frame only.
                    api.PostMessageW(wt.HWND(hwnd), 0x0100, 0x20, 0x390001)
                    api.PostMessageW(wt.HWND(hwnd), 0x0101, 0x20, 0xC0390001)
                    note = "Playback requested in xLights. If paused, press Play."
                else:
                    note = "Opened without autoplay. Check light output and the Space binding in xLights."
            return {"preview": key, "note": note}
        if proc.poll() is not None:
            WINDOWS_OPENED.pop(key, None)
            raise ValueError(
                "xLights exited before the project was ready. The render is saved. Check xLights before retrying."
            )
        time.sleep(0.25)
    return {
        "preview": key,
        "note": "FSEQ saved. Opening is unconfirmed. Check xLights for a startup prompt before trying again.",
    }


def deliver(job, token, play=False, prior=None):
    folder = linked(token)
    exe = installed()
    if not exe:
        raise ValueError(
            "Install xLights for Windows or open the exported XSQ manually."
        )
    if not getattr(job, "rendered", False):
        render(exe, folder, job)
        job.rendered = True
    linked(token)
    return open_preview(exe, folder, job.file, play, prior)
