"""Local Windows xLights handoff. No controller or automation server changes."""

import ctypes
from ctypes import wintypes as wt
import hashlib
import os
from pathlib import Path
import re
import secrets
import subprocess
import threading
import time
import xml.etree.ElementTree as ET

import analysis_service as settings

LAYOUT = "xlights_rgbeffects.xml"
WINDOWS = os.name == "nt"
LINKS = {}
WINDOWS_OPENED = {}
PICKER = threading.Lock()


def preference(key, default=None):
    if WINDOWS:
        import winreg

        try:
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Software\xLights") as prefs:
                return winreg.QueryValueEx(prefs, key)[0]
        except OSError:
            pass
    return default


NOT_FOUND = (
    "LumaConductor cannot find xLights on this computer. Open Settings, go to xLights, "
    "click Browse and choose xLights.exe. You can also export the XSQ and open it in xLights yourself."
)


def registry(root, path, name="", view=0):
    import winreg

    try:
        with winreg.OpenKey(
            getattr(winreg, root), path, 0, winreg.KEY_READ | view
        ) as key:
            value = winreg.QueryValueEx(key, name)[0]
            return os.path.expandvars(value).strip() if isinstance(value, str) else ""
    except OSError:
        return ""


def subkeys(root, path, view=0):
    import winreg

    try:
        with winreg.OpenKey(
            getattr(winreg, root), path, 0, winreg.KEY_READ | view
        ) as key:
            return [winreg.EnumKey(key, i) for i in range(winreg.QueryInfoKey(key)[0])]
    except OSError:
        return []


def program(command):
    """'"D:\\xLights\\xLights.exe" "%1"' -> D:\\xLights\\xLights.exe"""
    found = re.match(r'\s*(?:"([^"]+)"|(.+?\.exe)(?=\s|$))', command, re.IGNORECASE)
    return (found[1] or found[2]) if found else ""


def is_xlights(path):
    try:
        return (
            path.is_absolute()
            and path.name.casefold() == "xlights.exe"
            and path.is_file()
        )
    except OSError:
        return False


def uninstall_records():
    """(folder, version) for every xLights that Windows lists under installed apps."""
    import winreg

    base = r"Software\Microsoft\Windows\CurrentVersion\Uninstall"
    for root in ("HKEY_LOCAL_MACHINE", "HKEY_CURRENT_USER"):
        for view in (winreg.KEY_WOW64_64KEY, winreg.KEY_WOW64_32KEY):
            for key in subkeys(root, base, view):
                path = base + "\\" + key
                name = registry(root, path, "DisplayName", view)
                if name.casefold().startswith("xlights"):
                    folder = registry(root, path, "InstallLocation", view).strip('"')
                    yield folder, registry(root, path, "DisplayVersion", view)


def openers():
    """Programs Windows starts for .xsq files, including one picked with Open with."""
    choice = r"Software\Microsoft\Windows\CurrentVersion\Explorer\FileExts\.xsq\UserChoice"
    for name in (
        registry("HKEY_CURRENT_USER", choice, "ProgId"),
        registry("HKEY_CLASSES_ROOT", ".xsq"),
        "xLights.Sequence",
        r"Applications\xLights.exe",
    ):
        if name:
            yield program(
                registry("HKEY_CLASSES_ROOT", name + r"\shell\open\command")
            )


def candidates():
    """Where xLights says it is, most reliable first. Its installer records the
    chosen folder, so other drives and custom folders are found too."""
    roots = ("HKEY_LOCAL_MACHINE", "HKEY_CURRENT_USER")
    current = r"Software\Microsoft\Windows\CurrentVersion"
    for root in roots:
        yield program(registry(root, current + r"\App Paths\xLights.exe"))
    for folder, _ in uninstall_records():
        if folder:
            yield str(Path(folder) / "xLights.exe")
    yield from openers()
    for env in ("ProgramW6432", "ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"):
        if os.environ.get(env):
            yield str(Path(os.environ[env]) / "xLights" / "xLights.exe")
            yield str(Path(os.environ[env]) / "Programs" / "xLights" / "xLights.exe")


def chosen():
    """The program picked in Settings, even if it is missing right now."""
    value = settings.xlights_path()
    return Path(value) if value else None


def installed():
    if not WINDOWS:
        return None
    own = chosen()
    if own and is_xlights(own):
        return own
    return next((Path(p) for p in candidates() if p and is_xlights(Path(p))), None)


def file_version(path):
    """The version its installer recorded for this folder. xLights.exe holds none."""
    for folder, version in uninstall_records():
        try:
            if folder and Path(folder).samefile(path.parent):
                return version
        except OSError:
            pass
    return ""


def program_status(action="status"):
    """What Settings shows. Only the Windows file picker can set the program,
    so a web page can never choose what gets started."""
    if action == "browse":
        path = pick("Choose xLights.exe", "xLights program\0xLights.exe\0\0")
        if not path:
            action = "status"
        elif not is_xlights(path):
            raise ValueError("Choose the file named xLights.exe in your xLights folder.")
        else:
            settings.set_xlights_path(str(path))
    elif action == "auto":
        settings.set_xlights_path(None)
    elif action != "status":
        raise ValueError("Unknown xLights action.")
    exe, own = installed(), chosen()
    return {
        "windows": WINDOWS,
        "path": str(exe) if exe else "",
        "version": file_version(exe) if exe else "",
        "custom": bool(own),
        "missing": str(own) if own and own != exe else "",
    }


def pick(title, filters):
    """Native picker so the browser never controls server-side paths."""
    if not WINDOWS:
        raise ValueError("This needs Windows. Use XML import on this platform.")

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
    dlg.filters = filters
    dlg.file = ctypes.cast(buf, wt.LPWSTR)
    dlg.capacity = len(buf)
    dlg.title = title
    dlg.flags = 0x1808 | 0x80000 | 0x10000000
    if not PICKER.acquire(blocking=False):
        raise ValueError(
            "A file picker is already open. Look behind this window or on the taskbar."
        )
    # An invisible always-on-top owner keeps the picker in front of the browser.
    user32 = ctypes.WinDLL("user32")
    user32.CreateWindowExW.restype = wt.HWND
    user32.CreateWindowExW.argtypes = (
        [wt.DWORD, wt.LPCWSTR, wt.LPCWSTR, wt.DWORD]
        + [ctypes.c_int] * 4
        + [wt.HWND, wt.HMENU, wt.HINSTANCE, wt.LPVOID]
    )
    user32.DestroyWindow.argtypes = [wt.HWND]
    dlg.owner = user32.CreateWindowExW(
        0x8, "STATIC", "", 0x80000000, 0, 0, 0, 0, None, None, None, None
    )
    try:
        if not ctypes.windll.comdlg32.GetOpenFileNameW(ctypes.byref(dlg)):
            return None
        return Path(buf.value)
    finally:
        if dlg.owner:
            user32.DestroyWindow(dlg.owner)
        PICKER.release()


def browse():
    path = pick(
        "Choose the saved xLights show layout",
        "xLights show layout\0xlights_rgbeffects.xml\0\0",
    )
    if not path:
        raise ValueError("No show selected.")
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
        raise ValueError(NOT_FOUND)
    if not getattr(job, "rendered", False):
        render(exe, folder, job)
        job.rendered = True
    linked(token)
    return open_preview(exe, folder, job.file, play, prior)
