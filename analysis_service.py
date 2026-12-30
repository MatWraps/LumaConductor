"""Save locations, the optional Analysis Pack, deep analysis jobs and update checks.

Standard library only. The heavy analysis runs in a separate Python environment
(the Analysis Pack) that this module installs on request into a folder the user
chooses. Nothing here sends audio anywhere: downloads are packages and models.
"""

import hashlib
import json
import os
from pathlib import Path
import platform
import re
import secrets
import shutil
import subprocess
import sys
import tarfile
import tempfile
import threading
import time
from urllib.request import Request, urlopen
import zipfile

from version import VERSION, UPDATE_REPO, newer

ROOT = Path(__file__).resolve().parent
LIBRARY = Path.home() / "LumaConductor Library"
SETTINGS = LIBRARY / "settings.json"
ANALYZER = ROOT / "deep_analyze.py"
PINS = ROOT / "analysis-pins.txt"
BEAT_THIS = "https://github.com/CPJKU/beat_this/archive/b95c8ab0c58c2d9fcfd40508ae8dffbc05ac4f5c.zip"
from deep_analyze import SECTION_FILES  # noqa: E402  (standard library only at import time)
ANALYSIS_VERSION = 2
WINDOWS = os.name == "nt"
NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)
LYRIC_MODELS = ("off", "base.en", "small.en", "medium.en", "distil-large-v3")
DEFAULTS = {
    "exports": str(Path.home() / "LumaConductor Exports"),
    "projects": str(LIBRARY / "Projects"),
    "analysis": str(LIBRARY / "Analysis"),
    "pack": str(LIBRARY / "Analysis Pack"),
}
_lock = threading.Lock()


# --------------------------------------------------------------------------- settings

def _read():
    try:
        data = json.loads(SETTINGS.read_text(encoding="utf8"))
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def _write(data):
    SETTINGS.parent.mkdir(parents=True, exist_ok=True)
    tmp = SETTINGS.with_suffix("." + secrets.token_hex(6) + ".tmp")
    try:
        tmp.write_text(json.dumps(data, indent=2), encoding="utf8")
        tmp.replace(SETTINGS)
    finally:
        tmp.unlink(missing_ok=True)


def location(key):
    value = _read().get("locations", {}).get(key) or DEFAULTS[key]
    return Path(value)


def settings_view():
    data = _read()
    locs = {k: str(location(k)) for k in DEFAULTS}
    return {
        "locations": locs,
        "defaults": DEFAULTS,
        "analysis": {
            "lyrics": data.get("analysis", {}).get("lyrics", "small.en"),
            "device": data.get("analysis", {}).get("device", "auto"),
            "keepStems": bool(data.get("analysis", {}).get("keepStems", False)),
            "autoApply": data.get("analysis", {}).get("autoApply", True) is not False,
        },
        "updates": {
            "check": data.get("updates", {}).get("check", True) is not False,
            "skip": data.get("updates", {}).get("skip", ""),
        },
        "version": VERSION,
    }


def xlights_path():
    """The xLights.exe chosen in Settings, or an empty string to find it automatically."""
    value = _read().get("xlights")
    return value if isinstance(value, str) else ""


def set_xlights_path(path):
    with _lock:
        data = _read()
        if path:
            data["xlights"] = path
        else:
            data.pop("xlights", None)
        _write(data)


def _valid_folder(text, key):
    if not isinstance(text, str) or not text.strip() or len(text) > 600:
        raise ValueError("Choose a folder.")
    path = Path(text.strip()).expanduser()
    if not path.is_absolute():
        raise ValueError("Use a full folder path, for example D:\\Light Shows\\Exports.")
    if key == "exports" and "," in str(path):
        raise ValueError("xLights cannot read export paths with commas. Choose another folder.")
    try:
        path.mkdir(parents=True, exist_ok=True)
        probe = path / (".luma-write-test-" + secrets.token_hex(4))
        probe.write_bytes(b"")
        probe.unlink()
    except OSError as exc:
        raise ValueError(f"LumaConductor cannot save in {path}: {exc.strerror or exc}") from exc
    return str(path)


def update_settings(req):
    with _lock:
        data = _read()
        if "locations" in req:
            locs = data.setdefault("locations", {})
            for key, value in req["locations"].items():
                if key not in DEFAULTS:
                    raise ValueError("Unknown location.")
                if value in (None, "", DEFAULTS[key]):
                    locs.pop(key, None)
                else:
                    locs[key] = _valid_folder(value, key)
        if "analysis" in req:
            a = data.setdefault("analysis", {})
            opt = req["analysis"]
            if "lyrics" in opt:
                if opt["lyrics"] not in LYRIC_MODELS:
                    raise ValueError("Unknown lyrics model.")
                a["lyrics"] = opt["lyrics"]
            if "device" in opt:
                if opt["device"] not in ("auto", "cpu", "cuda"):
                    raise ValueError("Unknown processor choice.")
                a["device"] = opt["device"]
            for flag in ("keepStems", "autoApply"):
                if flag in opt:
                    a[flag] = opt[flag] is True
        if "updates" in req:
            u = data.setdefault("updates", {})
            if "check" in req["updates"]:
                u["check"] = req["updates"]["check"] is True
            if "skip" in req["updates"]:
                skip = req["updates"]["skip"]
                if not isinstance(skip, str) or len(skip) > 40:
                    raise ValueError("Invalid version.")
                u["skip"] = skip
        _write(data)
    return settings_view()


def browse_folders(req):
    """List directories for the same-origin Settings dialog without opening another window."""
    home = Path.home()
    text = req.get("path") or str(home)
    if not isinstance(text, str) or len(text) > 600:
        raise ValueError("Use a full folder path.")
    folder = Path(text).expanduser()
    if not folder.is_absolute():
        raise ValueError("Enter a full path or select a drive.")
    if WINDOWS and folder.drive.startswith(chr(92)):
        raise ValueError("Enter network paths directly in Settings.")
    folder = Path(os.path.normpath(folder))
    if req.get("initial"):
        while not folder.is_dir() and folder.parent != folder:
            folder = folder.parent
        if not folder.is_dir():
            folder = home
    roots = [str(home)]
    if WINDOWS:
        import ctypes
        mask = ctypes.windll.kernel32.GetLogicalDrives()
        roots.extend(chr(65+i) + ":" + os.sep for i in range(26) if mask & (1 << i))
    else:
        roots.append("/")
        roots.extend(str(p) for p in map(Path, ("/Volumes", "/mnt", "/media")) if p.is_dir())
    children = []
    try:
        with os.scandir(folder) as entries:
            for entry in entries:
                try:
                    if entry.is_dir():
                        children.append(entry.name)
                except OSError:
                    continue
    except OSError as exc:
        raise ValueError("Cannot open this folder. Check access or choose another location.") from exc
    return {"path": str(folder), "parent": str(folder.parent), "roots": roots,
            "folders": sorted(children, key=str.casefold)}


# --------------------------------------------------------------------------- pack

def _pack():
    # Always a dedicated folder, so installing or removing never touches other files
    # in a folder the user picked (for example D:\Tools -> D:\Tools\LumaConductor Analysis Pack).
    chosen = location("pack")
    return chosen if chosen.name.lower().endswith("analysis pack") else chosen / "LumaConductor Analysis Pack"


def _env_python(pack=None):
    pack = pack or _pack()
    return pack / "env" / ("Scripts/python.exe" if WINDOWS else "bin/python")


def _gpu():
    if sys.platform == "darwin":
        return "apple" if platform.machine() == "arm64" else None
    exe = shutil.which("nvidia-smi")
    if not exe and WINDOWS:
        candidate = Path(os.environ.get("SystemRoot", "C:/Windows")) / "System32" / "nvidia-smi.exe"
        exe = str(candidate) if candidate.is_file() else None
    if not exe:
        return None
    try:
        out = subprocess.run([exe, "--query-gpu=name", "--format=csv,noheader"],
                             capture_output=True, timeout=15, creationflags=NO_WINDOW)
        name = out.stdout.decode(errors="replace").strip().splitlines()
        return ("nvidia:" + name[0]) if out.returncode == 0 and name else None
    except (OSError, subprocess.SubprocessError):
        return None


INSTALL = {"running": False, "progress": 0.0, "message": "", "error": "", "log": []}


def busy():
    """True while an install or analysis must outlive the editor tab."""
    return bool(INSTALL["running"] or JOB.get("running"))


def _marker(pack):
    return pack / "installing.json"


def _other_install(pack):
    """Progress of an install that another LumaConductor window is running, if any."""
    if INSTALL["running"]:
        return None
    path = _marker(pack)
    try:
        if time.time() - path.stat().st_mtime > 45:
            return None
        data = json.loads(path.read_text(encoding="utf8"))
        return {"running": True, "progress": float(data["progress"]),
                "message": str(data["message"]), "error": ""}
    except (OSError, ValueError, KeyError, TypeError):
        return None


def _announce(pack, done):
    """Let a reopened window follow this install instead of starting a second one."""
    path = _marker(pack)
    tmp = path.with_suffix(".tmp")
    while True:
        try:
            tmp.write_text(json.dumps({k: INSTALL[k] for k in ("progress", "message")}),
                           encoding="utf8")
            tmp.replace(path)
        except OSError:
            pass
        if done.wait(5):
            break
    path.unlink(missing_ok=True)


def pack_status():
    pack = _pack()
    info = {}
    try:
        info = json.loads((pack / "pack.json").read_text(encoding="utf8"))
    except (OSError, ValueError):
        pass
    gpu = _gpu()
    ready = bool(info.get("ready")) and _env_python(pack).is_file()
    return {
        "folder": str(pack),
        "ready": ready,
        "components": {**info.get("components", {}),
                       "drum_model": (pack / "models" / "adtof" / "adtof_frame_rnn.pth").is_file(),
                       "section_model": all((pack / "models" / "allinone" / name).is_file() for name in SECTION_FILES)},
        "variant": info.get("variant"),
        "gpu": gpu,
        "download": "about 3 GB" if gpu and gpu.startswith("nvidia") else "about 1.2 GB",
        "install": _other_install(pack)
        or {k: INSTALL[k] for k in ("running", "progress", "message", "error")},
        "job": job_status(),
    }


def _log(line):
    INSTALL["log"].append(line)
    del INSTALL["log"][:-400]
    try:
        with (_pack() / "install.log").open("a", encoding="utf8") as f:
            f.write(line + "\n")
    except OSError:
        pass


def _run(args, env, step):
    _log("$ " + " ".join(str(a) for a in args))
    proc = subprocess.Popen([str(a) for a in args], stdout=subprocess.PIPE,
                            stderr=subprocess.STDOUT, env=env, creationflags=NO_WINDOW)
    for raw in proc.stdout:
        line = raw.decode("utf-8", "replace").rstrip()
        if line:
            _log(line[-500:])
            INSTALL["message"] = step
    if proc.wait():
        raise RuntimeError(f"{step} failed. See install.log in the Analysis Pack folder.")


def _uv_asset():
    machine = platform.machine().lower()
    arm = machine in ("arm64", "aarch64")
    if WINDOWS:
        return "uv-aarch64-pc-windows-msvc.zip" if arm else "uv-x86_64-pc-windows-msvc.zip"
    if sys.platform == "darwin":
        return "uv-aarch64-apple-darwin.tar.gz" if arm else "uv-x86_64-apple-darwin.tar.gz"
    return "uv-aarch64-unknown-linux-gnu.tar.gz" if arm else "uv-x86_64-unknown-linux-gnu.tar.gz"


def _get_uv(pack):
    found = shutil.which("uv")
    if found:
        return Path(found)
    target = pack / "bin" / ("uv.exe" if WINDOWS else "uv")
    if target.is_file():
        return target
    url = "https://github.com/astral-sh/uv/releases/latest/download/" + _uv_asset()
    _log("Downloading " + url)
    data = urlopen(Request(url, headers={"User-Agent": "LumaConductor"}), timeout=120).read()
    target.parent.mkdir(parents=True, exist_ok=True)
    name = target.name
    if url.endswith(".zip"):
        with zipfile.ZipFile(__import__("io").BytesIO(data)) as z:
            member = next(m for m in z.namelist() if m.rsplit("/", 1)[-1] == name)
            target.write_bytes(z.read(member))
    else:
        with tarfile.open(fileobj=__import__("io").BytesIO(data), mode="r:gz") as t:
            member = next(m for m in t.getmembers() if m.name.rsplit("/", 1)[-1] == name)
            target.write_bytes(t.extractfile(member).read())
        target.chmod(0o755)
    return target


def _install(pack, force_cpu):
    done, announcer = threading.Event(), None
    try:
        pack.mkdir(parents=True, exist_ok=True)
        announcer = threading.Thread(target=_announce, args=(pack, done), daemon=True)
        announcer.start()
        (pack / "pack.json").unlink(missing_ok=True)
        env = dict(os.environ, UV_CACHE_DIR=str(pack / "cache"),
                   UV_PYTHON_INSTALL_DIR=str(pack / "python"), PYTHONNOUSERSITE="1",
                   UV_LINK_MODE="copy")
        steps = []

        def step(progress, message):
            INSTALL["progress"], INSTALL["message"] = progress, message
            steps.append(message)

        step(0.02, "Getting the package installer")
        uv = _get_uv(pack)
        step(0.06, "Creating a private Python 3.11 for analysis")
        if not _env_python(pack).is_file():
            _run([uv, "venv", pack / "env", "--python", "3.11"], env, "Python setup")
        py = _env_python(pack)
        gpu = None if force_cpu else _gpu()
        variant = "cuda" if gpu and gpu.startswith("nvidia") else (
            "mps" if gpu == "apple" else "cpu")
        step(0.12, "Installing the audio AI engine (PyTorch, the largest download)")
        torch = ["torch==2.5.1", "torchaudio==2.5.1"]
        if sys.platform == "darwin":
            _run([uv, "pip", "install", "--python", py, *torch], env, "PyTorch install")
        else:
            index = ("https://download.pytorch.org/whl/cu124" if variant == "cuda"
                     else "https://download.pytorch.org/whl/cpu")
            _run([uv, "pip", "install", "--python", py, *torch, "--index-url", index], env,
                 "PyTorch install")
        # Keep the PyTorch build chosen above; later installs must not replace it.
        pins = pack / "constraints.txt"
        pins.write_text("\n".join(torch) + "\n" + PINS.read_text(encoding="utf8"), encoding="utf8")
        step(0.55, "Installing audio analysis tools")
        _run([uv, "pip", "install", "--python", py, "-c", pins, "numpy<2.3", "scipy", "librosa>=0.10.2",
              "soundfile", "av", "faster-whisper>=1.0", "einops", "soxr",
              "rotary-embedding-torch", "tqdm"], env, "Audio tools install")
        step(0.68, "Installing instrument separation")
        try:
            _run([uv, "pip", "install", "--python", py, "-c", pins, "demucs==4.0.1"], env,
                 "Demucs install")
        except RuntimeError:
            _log("Retrying Demucs without its MP3 encoder dependency")
            _run([uv, "pip", "install", "--python", py, "--no-deps", "demucs==4.0.1"], env,
                 "Demucs install")
            _run([uv, "pip", "install", "--python", py, "-c", pins, "dora-search", "julius>=0.2.3",
                  "openunmix", "pyyaml"], env, "Demucs dependencies")
        step(0.76, "Installing beat and downbeat tracking")
        try:
            _run([uv, "pip", "install", "--python", py, "-c", pins,
                  "beat_this @ " + BEAT_THIS], env,
                 "Beat tracker install")
        except RuntimeError:
            _log("Beat This! could not be installed. Classic beat tracking will be used.")
        step(0.82, "Downloading the AI models")
        models = pack / "models"
        lyrics = settings_view()["analysis"]["lyrics"]
        _run([py, "-I", ANALYZER, "--prefetch", "--models", models,
              "--lyrics", lyrics if lyrics != "off" else "small.en"], env, "Model download")
        step(0.97, "Checking the installation")
        out = subprocess.run([str(py), "-I", str(ANALYZER), "--check", "--models", str(models)],
                             capture_output=True, timeout=600, env=env, creationflags=NO_WINDOW)
        components = json.loads(out.stdout.decode().strip().splitlines()[-1])
        if not components.get("librosa"):
            raise RuntimeError("The analysis tools did not install correctly. See install.log.")
        (pack / "pack.json").write_text(json.dumps({
            "ready": True, "variant": variant, "components": components,
            "installed": time.strftime("%Y-%m-%d %H:%M"), "app": VERSION}, indent=2),
            encoding="utf8")
        # The log starts empty for each install, so this is this install's own result.
        found = re.search(r"Not downloaded: ([A-Za-z, ]+)", " ".join(INSTALL["log"]))
        INSTALL.update(progress=1.0, error="", message=(
            f"Not downloaded: {found[1]}. Each is tried again when an analysis needs it." if found else "Analysis Pack ready"))
    except Exception as exc:  # report every failure to the UI
        INSTALL.update(error=str(exc) or type(exc).__name__)
        _log("ERROR " + repr(exc))
    finally:
        done.set()
        if announcer:
            announcer.join(10)
        INSTALL["running"] = False


def install_pack(req):
    with _lock:
        if INSTALL["running"]:
            raise ValueError("The Analysis Pack is already installing.")
        if JOB.get("running"):
            raise ValueError("Wait for the current analysis to finish.")
        pack = _pack()
        if _other_install(pack):
            raise ValueError("Another LumaConductor window is installing the Analysis Pack.")
        probe = pack
        while not probe.exists() and probe.parent != probe:
            probe = probe.parent
        if shutil.disk_usage(probe).free < 6 * 1024**3:
            raise ValueError("The Analysis Pack needs about 6 GB free while installing. "
                             "Choose another folder in Locations.")
        INSTALL.update(running=True, progress=0.0, message="Starting", error="", log=[])
        threading.Thread(target=_install, args=(pack, req.get("cpu") is True),
                         daemon=True).start()
    return pack_status()


def remove_pack():
    pack = _pack()
    if busy() or _other_install(pack):
        raise ValueError("Wait for the current task to finish.")
    if not (pack / "pack.json").exists() and not (pack / "constraints.txt").exists():
        raise ValueError("No Analysis Pack found in that folder.")
    # Only remove what the installer created, never other files the user keeps there.
    for name in ("env", "python", "cache", "models", "bin", "pack.json", "install.log",
                 "constraints.txt", "installing.json"):
        target = pack / name
        if target.is_dir():
            shutil.rmtree(target, ignore_errors=True)
        elif target.exists():
            target.unlink(missing_ok=True)
    return pack_status()


# --------------------------------------------------------------------------- analysis jobs

JOB = {}


def _cache_dir():
    return location("analysis")


def _key(digest, lyrics):
    return f"{digest}-v{ANALYSIS_VERSION}-{lyrics}"


def cached(req):
    digest = req.get("hash", "")
    if not re.fullmatch("[a-f0-9]{64}", str(digest)):
        raise ValueError("Unknown song.")
    folder = _cache_dir()
    for version in range(ANALYSIS_VERSION, 0, -1):
        # Prefer the result made with the current lyrics setting, then the newest.
        exact = f"{digest}-v{version}-{settings_view()['analysis']['lyrics']}.json"
        matches = sorted(folder.glob(f"{digest}-v{version}-*.json"),
                         key=lambda p: (p.name == exact, p.stat().st_mtime),
                         reverse=True) if folder.is_dir() else []
        if matches:
            return matches[0].read_bytes()
    return None


FIX_LANES = ("kick", "snare", "hats", "cymbals", "toms")
FIX_LABELS = ("Intro", "Verse", "Pre-chorus", "Build", "Chorus", "Drop", "Breakdown", "Bridge",
              "Instrumental", "Outro", "Silence")


def _clean_fixes(value):
    """Checked copy of the user's corrections. Raises ValueError when anything is wrong."""
    def number(v, high):
        if isinstance(v, bool) or not isinstance(v, (int, float)) or not 0 <= v <= high:
            raise ValueError("Invalid corrections.")
        return v

    if not isinstance(value, dict):
        raise ValueError("Invalid corrections.")
    rows, sections = value.get("sections"), None
    if rows is not None:
        if not isinstance(rows, list) or not 0 < len(rows) <= 2000:
            raise ValueError("Invalid corrections.")
        sections, last = [], 0
        for r in rows:
            if (not isinstance(r, dict) or r.get("label") not in FIX_LABELS
                    or not isinstance(r.get("group"), str) or len(r["group"]) > 12):
                raise ValueError("Invalid corrections.")
            start, end = number(r.get("start"), 1801), number(r.get("end"), 1801)
            if start != last or end <= start:
                raise ValueError("Invalid corrections.")
            sections.append({"start": start, "end": end, "label": r["label"], "group": r["group"]})
            last = end
    hits, given = {}, value.get("hits", {})
    if not isinstance(given, dict) or set(given) - set(FIX_LANES):
        raise ValueError("Invalid corrections.")
    for lane, h in given.items():
        if not isinstance(h, dict):
            raise ValueError("Invalid corrections.")
        add, cut = h.get("add"), h.get("cut")
        if (not isinstance(add, list) or not isinstance(cut, list) or len(add) + len(cut) > 40000
                or any(not isinstance(x, list) or len(x) != 2 for x in add)):
            raise ValueError("Invalid corrections.")
        hits[lane] = {"add": [[number(t, 1801), number(v, 1)] for t, v in add],
                      "cut": [number(t, 1801) for t in cut]}
    return {"sections": sections, "hits": hits}


def corrections(req):
    """The user's corrections for one song: {hash} reads, {hash, rev, fixes} saves.

    They live beside the analysis in their own file, so a new analysis never replaces them.
    """
    digest = req.get("hash", "")
    if not re.fullmatch("[a-f0-9]{64}", str(digest)):
        raise ValueError("Unknown song.")
    path = _cache_dir() / f"{digest}-corrections.json"
    with _lock:
        saved = {"format": "LumaCorrections/1", "rev": 0, "fixes": {"sections": None, "hits": {}}}
        if path.is_file():
            try:
                saved = json.loads(path.read_bytes())
                if saved["format"] != "LumaCorrections/1" or type(saved["rev"]) is not int:
                    raise ValueError
                saved["fixes"] = _clean_fixes(saved["fixes"])
            except (ValueError, KeyError, TypeError) as exc:
                # Never replace a file we cannot read: it may hold the user's work.
                raise ValueError(f"The saved corrections could not be read: {path}") from exc
        if "fixes" not in req:
            return saved
        fixes = _clean_fixes(req["fixes"])
        if fixes == saved["fixes"] and path.is_file():
            return {"rev": saved["rev"]}        # already here: an earlier reply was lost
        if req.get("rev") != saved["rev"]:
            raise ValueError("These corrections changed in another window. Reload the song to continue.")
        saved = {"format": "LumaCorrections/1", "rev": saved["rev"] + 1, "fixes": fixes}
        from vault import atomic
        atomic(path, json.dumps(saved, allow_nan=False).encode())
        return {"rev": saved["rev"]}


def job_status():
    return {k: JOB.get(k) for k in ("running", "progress", "message", "stage", "error",
                                     "hash", "notes", "started")} if JOB else {"running": False}


def _watch(proc, out_path, digest, tmp_audio):
    notes, last_error = [], ""
    try:
        for raw in proc.stdout:
            line = raw.decode("utf-8", "replace").strip()
            try:
                msg = json.loads(line)
            except ValueError:
                continue
            if msg.get("stage") == "note":
                notes.append(msg.get("message", ""))
                JOB["notes"] = notes[-12:]
            elif msg.get("stage") == "error":
                last_error = msg.get("message", "Analysis failed.")
            else:
                JOB.update(progress=msg.get("progress", 0), message=msg.get("message", ""),
                           stage=msg.get("stage"))
        code = proc.wait()
        if JOB.get("cancelled"):
            JOB.update(error="Analysis cancelled.")
        elif code or not out_path.is_file():
            JOB.update(error=last_error or "Analysis failed. Check the Analysis Pack.")
        else:
            JOB.update(progress=1.0, message="Analysis complete", error="")
    finally:
        JOB["running"] = False
        try:
            os.unlink(tmp_audio)
        except OSError:
            pass


def start_analysis(data, name):
    if not 1000 <= len(data) <= 150 * 1024**2:
        raise ValueError("Choose an audio file under 150 MB.")
    ext = (name or "").rsplit(".", 1)[-1].lower()
    if ext not in ("mp3", "wav", "ogg", "flac", "m4a", "aac", "opus"):
        raise ValueError("Unsupported audio type.")
    with _lock:
        if JOB.get("running"):
            raise ValueError("An analysis is already running.")
        if INSTALL["running"]:
            raise ValueError("Wait for the Analysis Pack to finish installing.")
        py = _env_python()
        if not py.is_file():
            raise ValueError("Install the Analysis Pack first.")
        opts = settings_view()["analysis"]
        digest = hashlib.sha256(data).hexdigest()
        folder = _cache_dir()
        folder.mkdir(parents=True, exist_ok=True)
        out_path = folder / (_key(digest, opts["lyrics"]) + ".json")
        fd, tmp_audio = tempfile.mkstemp(prefix="luma-song-", suffix="." + ext)
        with os.fdopen(fd, "wb") as f:
            f.write(data)
        args = [str(py), "-I", str(ANALYZER), "--audio", tmp_audio, "--out", str(out_path),
                "--models", str(_pack() / "models"), "--lyrics", opts["lyrics"],
                "--device", opts["device"]]
        if opts["keepStems"]:
            args += ["--keep-stems", str(folder / "Stems" / digest[:16])]
        env = dict(os.environ, PYTHONNOUSERSITE="1", PYTHONUNBUFFERED="1")
        proc = subprocess.Popen(args, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                                env=env, creationflags=NO_WINDOW)
        JOB.clear()
        JOB.update(running=True, progress=0.0, message="Starting", stage="start", error="",
                   hash=digest, notes=[], started=time.time(), proc=proc)
        threading.Thread(target=_watch, args=(proc, out_path, digest, tmp_audio),
                         daemon=True).start()
    return job_status()


def cancel_analysis():
    proc = JOB.get("proc")
    if JOB.get("running") and proc:
        JOB["cancelled"] = True
        proc.terminate()
    return job_status()


def open_folder(key):
    if key not in DEFAULTS:
        raise ValueError("Unknown location.")
    path = location(key)
    path.mkdir(parents=True, exist_ok=True)
    if WINDOWS:
        os.startfile(str(path))  # noqa: S606 - opens Explorer on the user's own folder
    elif sys.platform == "darwin":
        subprocess.Popen(["open", str(path)])
    else:
        subprocess.Popen(["xdg-open", str(path)])
    return {}


# --------------------------------------------------------------------------- updates

_update_cache = {"at": 0, "value": None}


def _asset_for_platform(assets):
    names = [(a.get("name", ""), a.get("browser_download_url", "")) for a in assets]
    want = ("setup.exe",) if WINDOWS else ("macos.zip",) if sys.platform == "darwin" else (
        "linux.tar.gz",)
    for name, url in names:
        if name.lower().endswith(want):
            return url
    return None


def check_updates(req):
    force = req.get("force") is True
    prefs = settings_view()["updates"]
    if not prefs["check"] and not force:
        return {"enabled": False, "current": VERSION}
    if not force and _update_cache["value"] and time.time() - _update_cache["at"] < 6 * 3600:
        return _update_cache["value"]
    url = f"https://api.github.com/repos/{UPDATE_REPO}/releases/latest"
    try:
        with urlopen(Request(url, headers={"User-Agent": "LumaConductor/" + VERSION,
                                           "Accept": "application/vnd.github+json"}),
                     timeout=8) as res:
            rel = json.loads(res.read(2_000_000))
    except Exception as exc:
        return {"enabled": True, "current": VERSION, "error": "Could not reach GitHub to check "
                "for updates. Check your internet connection.", "detail": type(exc).__name__}
    latest = str(rel.get("tag_name") or "").lstrip("vV")
    value = {
        "enabled": True,
        "current": VERSION,
        "latest": latest,
        "newer": bool(latest) and newer(latest),
        "skipped": prefs["skip"] == latest,
        "name": str(rel.get("name") or latest)[:120],
        "notes": str(rel.get("body") or "")[:6000],
        "page": rel.get("html_url") or f"https://github.com/{UPDATE_REPO}/releases/latest",
        "download": _asset_for_platform(rel.get("assets") or []),
        "published": str(rel.get("published_at") or "")[:10],
    }
    _update_cache.update(at=time.time(), value=value)
    return value
