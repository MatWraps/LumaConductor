"""LumaConductor • local export service and desktop launcher. Python 3.10+."""

import json
import vault
import bridge
import analysis_service as deep
from version import VERSION
import subprocess
from native import write_native
from pathlib import Path
import secrets
import tempfile
from recovery import RecoveryStore
import sys
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import xml.etree.ElementTree as ET
import shutil
import threading
import time

ROOT = Path(__file__).resolve().parent
DEST = Path.home() / "LumaConductor Exports"
ASSETS = {
    "assistant.css", "assistant.js", "planner.js", "director.js", "acoustics.js", "sound-cues.js",
    "index.html",
    "style.css",
    "lyric-scan.js", "signature.js", "profiles.js", "engine.js",
    "app.js",
    "motion.js",
    "studio.js",
    "selection.js",
    "conductor.js",
    "timeline.js",
    "library.js",
    "test_engine.js",
    "test_engine.html",
    "main.js",
    "session.js",
    "props.js",
    "tempo.js",
    "colors.js",
    "picker.js",
    "mega.js", "party.js",
    "sections.js",
    "fades.js",
    "recovery.js",
    "spatial.js",
    "workbench.js",
    "arrange.js",
    "projects.js",
    "cinema.js",
    "studio2.css",
    "quick.html",
    "guide.html",
    "stage.js", "stage-ui.js", "composer.js", "composer.css", "deep-core.js",
    "deep.js", "corrections.js", "correct.js",
    "rules-core.js",
    "rules.js",
    "settings.js",
    "finish.js", "songmap.js", "follow.js", "showcheck.js", "check-ui.js", "report.js",
    "deep.css",
}
LOCK = threading.Lock()
HANDOFF = threading.Lock()
JOBS = {}
STEP = 25
TAB_LIMIT = 12 * 3600  # Browsers can suspend a background tab for hours.
RECOVERY = RecoveryStore(Path.home() / "LumaConductor Library" / "Autosave")


def element(parent, tag, value=None, **attrs):
    node = ET.SubElement(parent, tag, attrs)
    node.text = value
    return node


MAX_TIMING_MARKS = 60000


def timing_tracks(raw, frames):
    """Validate extra timing tracks (deep analysis) for the XSQ: name + layers of marks."""
    tracks, total, names = [], 0, set()
    if raw is None:
        return tracks
    if not isinstance(raw, list) or len(raw) > 40:
        raise ValueError("Invalid timing tracks.")
    for t in raw:
        name = t.get("name") if isinstance(t, dict) else None
        if (not isinstance(name, str) or not 0 < len(name) <= 48 or name in names
                or not all(c.isalnum() or c in " _-&+" for c in name)):
            raise ValueError("Invalid timing track name.")
        names.add(name)
        layers = t.get("layers")
        if not isinstance(layers, list) or not 0 < len(layers) <= 4:
            raise ValueError("Invalid timing track layers.")
        clean = []
        for marks in layers:
            if not isinstance(marks, list):
                raise ValueError("Invalid timing marks.")
            rows, last = [], 0
            for m in sorted(marks, key=lambda m: m.get("start", 0) if isinstance(m, dict) else 0):
                if not (isinstance(m, dict) and type(m.get("start")) is int
                        and type(m.get("end")) is int and isinstance(m.get("label", ""), str)):
                    raise ValueError("Invalid timing mark.")
                start, end = max(m["start"], last), min(m["end"], frames)
                if end <= start:
                    continue
                rows.append({"label": m.get("label", "")[:80], "start": start, "end": end})
                last = end
            total += len(rows)
            clean.append(rows)
        tracks.append((name, clean))
    if total > MAX_TIMING_MARKS:
        raise ValueError("Too many analysis timing marks. Turn off some timing tracks.")
    return tracks


class Project:
    def __init__(self, config, base=None):
        base = base or deep.location("exports")
        self.handoff = config.get("handoff") is True
        self.link = config.get("link")
        self.show = bridge.linked(self.link) if self.link else None
        self.relative = config.get("inShow") is True
        if self.relative:
            if not self.show:
                raise ValueError(
                    "Connect the saved xLights show before exporting into it."
                )
            base = self.show / "LumaConductor Exports"
        self.master_fade = config.get("masterFade", {})
        self.native = config.get("native", False)
        self.layers = config.get("layers", [])
        self.sections = config.get("sections", [])
        self.sound_tracks = []
        for cue in config.get("soundCues", [])[:150]:
            if not (isinstance(cue, dict) and isinstance(cue.get("label"), str)
                    and type(cue.get("start")) is int and type(cue.get("end")) is int
                    and 0 <= cue["start"] < cue["end"] <= config["frames"]):
                raise ValueError("Invalid sound timing.")
            for lane in self.sound_tracks:
                if lane[-1]["end"] <= cue["start"]:
                    lane.append(cue)
                    break
            else:
                self.sound_tracks.append([cue])
        self.timing = timing_tracks(config.get("timingTracks"), config["frames"])
        self.intensity = config["design"].get("intensity", 100)
        self.models = config["models"]
        self.scenes = config["scenes"]
        self.frames = config["frames"]
        # Keep timing markers separate from the RGB streams. Compact mode
        # avoids loading one external file for every model/scene combination.
        self.streams = (
            self.scenes
            if config.get("split") is True
            else [{"start": 0, "end": self.frames}]
        )
        self.title = config["title"].strip()
        if not (
            1 <= len(self.title) <= 64
            and all(c.isalnum() or c in " _-" for c in self.title)
        ):
            raise ValueError(
                "Use letters, numbers, spaces, underscores or hyphens for the title."
            )
        if not self.relative and "," in str(base):
            raise ValueError("Choose a LumaConductor output root without commas.")
        if not (
            0 < len(self.models) <= 1000
            and 0 < len(self.scenes) <= 1000
            and 0 < self.frames <= 72000
            and len(self.models) * len(self.scenes) <= 50000
        ):
            raise ValueError(
                "Limit exceeded (30 minutes, 1,000 scenes or 50,000 clips). Try longer scenes."
            )
        self.width = sum(m["count"] for m in self.models) * 3
        if any(
            type(m["count"]) != int or m["count"] < 1 or not m["name"]
            for m in self.models
        ):
            raise ValueError("Invalid model metadata.")
        self.beats = config["beats"]
        last = 0
        for s in self.scenes:
            if s["start"] != last or s["end"] <= last:
                raise ValueError("Scene boundaries must be continuous.")
            last = s["end"]
        if last != self.frames:
            raise ValueError("Incomplete timeline.")
        self.animation = config.get("animation") is True
        ext = "" if self.animation else config["ext"].lower()
        if not self.animation and ext not in ("mp3", "wav", "ogg", "flac", "m4a"):
            raise ValueError("Unsupported audio extension.")
        base.mkdir(parents=True, exist_ok=True)
        if (
            shutil.disk_usage(base).free
            < (0 if self.native else self.frames * self.width) + 250_000_000
        ):
            raise ValueError("Not enough free disk space for this render.")
        self.folder = base / (
            self.title + time.strftime(" %Y%m%d-%H%M%S ") + secrets.token_hex(2)
        )
        self.staging = tempfile.TemporaryDirectory(prefix=".luma-incomplete-", dir=base)
        self.stage = Path(self.staging.name)
        self.clips = self.folder / "Clips"
        if not self.native:
            (self.stage / "Clips").mkdir()
        self.audio = None if self.animation else self.stage / ("Track." + ext)
        self.touch = time.monotonic()
        suffix = " " + secrets.token_hex(5) if self.link else ""
        self.file = self.folder / (self.title + suffix + ".xsq")
        self.index = 0
        self.frame = self.frames if self.native else 0
        (self.stage / "design.json").write_text(
            json.dumps(config["design"], indent=2), encoding="utf-8"
        )

    def asset(self, path):
        final = self.folder / path.relative_to(self.stage)
        return final.relative_to(self.show).as_posix() if self.relative else str(final)

    def abort(self):
        self.staging.cleanup()

    def clip(self, scene, model):
        return (
            self.clips if self.folder.exists() else self.stage / "Clips"
        ) / f"s{scene:04}-m{model:04}.gled"

    def append(self, data):
        # Each request is model-major, with time-major RGB inside each model.
        n, remainder = divmod(len(data), self.width)
        end = self.frame + n
        if (
            self.native
            or self.frame >= self.frames
            or not n
            or remainder
            or end > self.scenes[self.index]["end"]
        ):
            raise ValueError("Unexpected RGB block length.")
        pos = 0
        for i, model in enumerate(self.models):
            stop = pos + n * model["count"] * 3
            with self.clip(self.index if self.streams is self.scenes else 0, i).open(
                "ab"
            ) as f:
                f.write(memoryview(data)[pos:stop])
            pos = stop
        self.frame = end
        if end == self.scenes[self.index]["end"]:
            self.index += 1

    def finish(self):
        if self.frame != self.frames or (
            not self.animation and not self.audio.is_file()
        ):
            raise ValueError("Incomplete sequence.")
        x = ET.Element(
            "xsequence",
            BaseChannel="0",
            ChanCtrlBasic="0",
            ChanCtrlColor="0",
            FixedPointTiming="1",
            ModelBlending="true",
        )
        head = element(x, "head")
        for k, v in {
            "version": "2026.21",
            "author": "LumaConductor",
            "song": self.title,
            "sequenceTiming": "25 ms",
            "sequenceType": "Animation" if self.animation else "Media",
            "mediaFile": "" if self.animation else self.asset(self.audio),
            "sequenceDuration": f"{self.frames * STEP / 1000:.3f}",
            "imageDir": "",
        }.items():
            element(head, k, v)
        element(
            element(x, "ColorPalettes"),
            "ColorPalette",
            "C_BUTTON_Palette1=#FFFFFF,C_CHECKBOX_Palette1=1",
        )
        db = element(x, "EffectDB")
        element(x, "SequenceMedia")
        element(
            element(x, "DataLayers"),
            "DataLayer",
            lor_params="0",
            channel_offset="0",
            num_channels="0",
            num_frames="0",
            data="<rendered: erase-mode>",
            source="<auto-generated>",
            name="Nutcracker",
        )
        display, effects = element(x, "DisplayElements"), element(x, "ElementEffects")

        def layer(name, kind, **attrs):
            element(
                display,
                "Element",
                name=name,
                type=kind,
                collapsed="false",
                visible="true",
                **attrs,
            )
            return element(
                element(effects, "Element", name=name, type=kind), "EffectLayer"
            )

        def span(a, b):
            return dict(startTime=str(a * STEP), endTime=str(b * STEP))

        for title, items in [
            ("Scenes", self.scenes),
            ("Pulse", self.beats),
            ("Music", self.sections),
            *(("Sound Cues" + (f" {i+1}" if i else ""), cues)
              for i, cues in enumerate(self.sound_tracks)),
        ]:
            track = layer(
                "Luma " + title,
                "timing",
                views="Master View",
                active=str(title == "Scenes").lower(),
            )
            for s in items:
                element(track, "Effect", label=s["label"], **span(s["start"], s["end"]))
        for name, marks_by_layer in self.timing:
            first = layer(name, "timing", views="Master View", active="false")
            parent = effects[-1]
            for depth, marks in enumerate(marks_by_layer):
                target = first if depth == 0 else element(parent, "EffectLayer")
                for s in marks:
                    element(target, "Effect", label=s["label"], **span(s["start"], s["end"]))
        for i, m in enumerate(self.models):
            track = layer(m["name"], "model")
            if self.native:
                program = m.get("program") or {}
                write_native(
                    x,
                    m,
                    program.get("scenes", self.scenes),
                    program.get("layers", self.layers),
                    track,
                    span,
                    program.get("intensity", self.intensity),
                    program.get("masterFade", self.master_fade),
                    self.frames,
                )
                continue
            for j, s in enumerate(self.streams):
                path = self.clip(j, i)
                if path.stat().st_size != (s["end"] - s["start"]) * m["count"] * 3:
                    raise ValueError("Clip verification failed.")
                ref = str(len(db))
                element(
                    db,
                    "Effect",
                    "B_CHOICE_BufferStyle=Single Line,E_CHOICE_Glediator_DurationTreatment=Loop,"
                    f"E_FILEPICKERCTRL_Glediator_Filename={self.asset(path)}",
                )
                element(
                    track,
                    "Effect",
                    name="Glediator",
                    ref=ref,
                    id=ref,
                    palette="0",
                    **span(s["start"], s["end"]),
                )
        element(x, "lastView", "0")
        ET.indent(x)
        ET.ElementTree(x).write(
            self.stage / self.file.name, encoding="utf-8", xml_declaration=True
        )
        if self.link:
            bridge.linked(self.link)
        self.stage.rename(self.folder)
        self.staging.cleanup()
        if not self.animation:
            self.audio = self.folder / self.audio.name
        return str(self.file)


LIBRARY = Path.home() / "LumaConductor Library" / "presets.json"


def presets(request, path=LIBRARY):
    saved = (
        json.loads(path.read_text(encoding="utf8"))
        if path.exists()
        else {"revision": "", "items": []}
    )
    if "items" not in request:
        return saved
    if request.get("revision") != saved["revision"]:
        raise ValueError("Presets changed in another window. Close and reopen Library.")
    items = request["items"]
    if (
        not isinstance(items, list)
        or len(items) > 500
        or any(
            not isinstance(p, dict) or p.get("format") != "LumaConductor/1"
            for p in items
        )
    ):
        raise ValueError("Invalid library or over 500 presets.")
    saved = {"revision": secrets.token_hex(10), "items": items}
    raw = json.dumps(saved, ensure_ascii=False, allow_nan=False)
    if len(raw.encode("utf8")) > 12000000:
        raise ValueError("Library full. Download and remove unused presets.")
    path.parent.mkdir(exist_ok=True, parents=True)
    tmp = path.with_suffix("." + saved["revision"] + ".tmp")
    tmp.write_text(raw, encoding="utf8")
    tmp.replace(path)
    return {"revision": saved["revision"]}


FAVORITES = LIBRARY.with_name("palette-favorites.json")


def palette_favorites(request, path):
    def valid(name):
        return isinstance(name, str) and 0 < len(name.strip()) <= 120

    items = json.loads(path.read_text(encoding="utf8")) if path.exists() else []
    if not isinstance(items, list) or not all(map(valid, items)):
        raise ValueError("Cannot read palette favorites.")
    if request == {}:
        return items
    if (
        not isinstance(request, dict)
        or not valid(request.get("name"))
        or not isinstance(request.get("starred"), bool)
    ):
        raise ValueError("Invalid palette favorite.")
    name = request["name"]
    if (name in items) == request["starred"]:
        return items
    if request["starred"]:
        if len(items) >= 1000:
            raise ValueError("Favorites are full.")
        items.append(name)
    else:
        items.remove(name)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix("." + secrets.token_hex(10) + ".tmp")
    try:
        tmp.write_text(json.dumps(items, ensure_ascii=False), encoding="utf8")
        tmp.replace(path)
    finally:
        tmp.unlink(missing_ok=True)
    return items


def xlights_place(path):
    """Where xLights is, without folder names: they can hold a person's or a show's name."""
    text = str(path).replace("/", "\\").lower()
    if text.startswith("\\\\"):
        return "on a network folder"
    drive = text[:2].upper() if text[1:2] == ":" else "unknown drive"
    usual = text[2:] in ("\\program files\\xlights\\xlights.exe", "\\program files (x86)\\xlights\\xlights.exe", "\\xlights\\xlights.exe")
    return f"on {drive} in " + ("the usual folder" if usual else "a custom folder")


def report_facts():
    """Facts for the problem report. No path, name or message text leaves this function."""
    import platform
    import re

    found = bridge.program_status("status")
    try:
        status = deep.pack_status()
        pack = "ready" if status["ready"] else "not installed"
        if status.get("gpu"):
            pack += ", graphics: " + status["gpu"]
    except Exception:
        pack = "could not check"
    return {
        "version": VERSION,
        "system": " ".join(x for x in (platform.system(), platform.release(), platform.version(), platform.machine()) if x),
        "xlights": {
            "windows": found.get("windows"), "found": bool(found.get("path")), "version": (re.match(r"\d{4}(?:\.\d{1,3}){0,3}", str(found.get("version") or "")) or [""])[0],
            "place": xlights_place(found["path"]) if found.get("path") else "",
            "custom": bool(found.get("custom")), "missing": bool(found.get("missing")),
        },
        "pack": pack,
    }


DEEP_JSON = {
    "/settings": lambda r: deep.update_settings(r) if r else deep.settings_view(),
    "/folders": deep.browse_folders,
    "/open-folder": lambda r: deep.open_folder(r.get("key")),
    "/pack/status": lambda r: deep.pack_status(),
    "/pack/install": deep.install_pack,
    "/pack/remove": lambda r: deep.remove_pack(),
    "/deep/status": lambda r: deep.job_status(),
    "/deep/cancel": lambda r: deep.cancel_analysis(),
    "/deep/cached": deep.cached,
    "/deep/corrections": deep.corrections,
    "/updates": deep.check_updates,
    "/report": lambda r: report_facts(),
}


class Handler(BaseHTTPRequestHandler):
    def reply(self, code, body, mime="application/json"):
        if not isinstance(body, bytes):
            body = json.dumps(body).encode()
        self.send_response(code)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header(
            "Content-Security-Policy",
            "default-src 'self'; img-src 'self' data:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; frame-ancestors 'none'",
        )
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        name = self.path[1:] or "index.html"
        if name not in ASSETS:
            return self.reply(404, {})
        mime = {"html": "text/html", "css": "text/css", "js": "text/javascript"}[
            name.split(".")[-1]
        ]
        self.reply(200, (ROOT / name).read_bytes(), mime + "; charset=utf-8")

    def do_POST(self):
        host = f"127.0.0.1:{self.server.server_port}"
        if (
            self.headers.get("Host") != host
            or self.headers.get("Origin") != "http://" + host
            or self.headers.get("X-Luma") != "1"
        ):
            return self.reply(403, {})
        try:
            size = int(self.headers["Content-Length"])
            if (
                not 0
                <= size
                <= (210 if self.path == "/projects/save" else 150) * 1024**2
            ):
                raise ValueError("Maximum upload is 150 MB.")
            if self.path in ("/session/open", "/session/close"):
                if size > 64:
                    return self.reply(400, {})
                session = self.rfile.read(size)
                with self.server.session_lock:
                    now = time.monotonic()
                    self.server.last_seen = now
                    if self.path.endswith("/close"):
                        self.server.tabs.pop(session, None)
                    else:
                        self.server.tabs[session] = now
                return self.reply(200, {})
            if self.path == "/assistant":
                if size > 65536:
                    raise ValueError("Shorten the assistant request.")
                from assistant import propose
                return self.reply(200, propose(json.loads(self.rfile.read(size))))
            if self.path == "/deep/start":
                data = self.rfile.read(size)
                return self.reply(200, deep.start_analysis(
                    data, self.headers.get("X-Name", "song.mp3")))
            data = self.rfile.read(size)
            if self.path == "/reference":
                from reference import measure
                try:
                    return self.reply(200, measure(data))
                except (ValueError, ImportError):
                    raise
                except Exception as exc:
                    raise ValueError("Cannot decode this FSEQ. Check the file or select the XSQ.") from exc
            if self.path in DEEP_JSON:
                req = json.loads(data or b"{}")
                result = DEEP_JSON[self.path](req)
                if isinstance(result, bytes):
                    return self.reply(200, result)
                return self.reply(200, result if result is not None else {"none": True})
            if self.path == "/rules":
                with LOCK:
                    return self.reply(200, vault.rules(json.loads(data or b"{}")))
            if self.path == "/lyrics":
                from speech_local import transcribe
                return self.reply(200, transcribe(data))
            if self.path == "/recovery":
                with LOCK:
                    result = RECOVERY.request(json.loads(data))
                return self.reply(200, result)
            if self.path == "/options":
                with LOCK:
                    result = vault.options(json.loads(data))
                return self.reply(200, result)
            if self.path.startswith("/projects/"):
                action = self.path.split("/")[-1]
                with LOCK:
                    result = vault.projects(action, data)
                return self.reply(
                    200,
                    result,
                    "application/octet-stream"
                    if action == "open"
                    else "application/json",
                )
            if self.path == "/favorites":
                with LOCK:
                    items = palette_favorites(json.loads(data), FAVORITES)
                return self.reply(200, items)
            if self.path == "/library":
                with LOCK:
                    return self.reply(200, presets(json.loads(data)))
            if self.path == "/connect":
                req = json.loads(data)
                return self.reply(
                    200, bridge.connect(req.get("action"), req.get("link"))
                )
            if self.path == "/xlights":
                req = json.loads(data or b"{}")
                return self.reply(
                    200, bridge.program_status(req.get("action", "status"))
                )
            if self.path == "/status":
                return self.reply(
                    200,
                    {
                        "windows": bridge.WINDOWS,
                        "installed": bool(bridge.installed()),
                        "saved": bool(bridge.preference("LastDir")),
                    },
                )
            if self.path == "/deliver":
                req = json.loads(data)
                key = self.headers.get("X-Project")
                with LOCK:
                    job = JOBS[key]
                    if (
                        not getattr(job, "complete", False)
                        or not job.link
                        or getattr(job, "busy", False)
                    ):
                        raise ValueError("No completed sequence ready to send.")
                    if not HANDOFF.acquire(blocking=False):
                        raise ValueError(
                            "Another xLights render or launch is in progress. Wait for it to finish."
                        )
                    job.busy = True
                try:
                    if req.get("renderOnly") is True:
                        folder = bridge.linked(job.link)
                        exe = bridge.installed()
                        if not exe:
                            raise ValueError(bridge.NOT_FOUND)
                        result = {"path": str(bridge.render(exe, folder, job))}
                        bridge.linked(job.link)
                    else:
                        result = bridge.deliver(
                            job, job.link, req.get("play") is True, req.get("prior")
                        )
                finally:
                    job.busy = False
                    HANDOFF.release()
                with LOCK:
                    JOBS.pop(key, None)
                return self.reply(200, result)
            with LOCK:
                if self.path == "/begin":
                    token = secrets.token_urlsafe()
                    JOBS[token] = Project(json.loads(data))
                    return self.reply(200, {"id": token})
                key = self.headers.get("X-Project")
                job = JOBS[key]
                job.touch = time.monotonic()
                if self.path == "/abandon":
                    if not getattr(job, "complete", False):
                        JOBS.pop(key)
                        job.abort()
                    return self.reply(200, {})
                if getattr(job, "complete", False):
                    raise ValueError("Sequence already finalized.")
                if self.path == "/audio":
                    if job.animation:
                        raise ValueError("Animations have no audio.")
                    job.audio.write_bytes(data)
                elif self.path == "/rgb":
                    job.append(data)
                elif self.path == "/finish":
                    path = job.finish()
                    job.complete = True
                    if not job.link or not job.handoff:
                        del JOBS[key]
                    return self.reply(200, {"path": path})
                else:
                    return self.reply(404, {})
            self.reply(200, {})
        except (
            subprocess.TimeoutExpired,
            json.JSONDecodeError,
            OSError,
            ValueError,
            KeyError,
            TypeError,
            IndexError,
        ) as e:
            self.reply(400, {"error": str(e) or "Export interrupted."})

    def log_message(self, *args):
        pass


class LocalServer(ThreadingHTTPServer):
    def __init__(self, *args, **kwargs):
        self.tabs = {}
        self.session_lock = threading.Lock()
        self.last_seen = self.last_check = time.monotonic()
        self.background = False
        super().__init__(*args, **kwargs)

    def idle(self, now):
        with self.session_lock:
            # Checks run about twice a second. A long gap means the computer slept,
            # so do not count that time against tabs that are still open.
            gap = now - self.last_check
            self.last_check = now
            if gap > 30:
                self.last_seen += gap
                for tab in self.tabs:
                    self.tabs[tab] += gap
            # Allow refreshes, suspended tabs and crashes without keeping
            # abandoned Windows helpers running indefinitely.
            return now - self.last_seen > 90 and all(
                now - seen > TAB_LIMIT for seen in self.tabs.values()
            )

    def service_actions(self):
        # Reclaim disconnected uploads without touching completed exports.
        if not LOCK.acquire(blocking=False):
            return
        try:
            for key, job in list(JOBS.items()):
                if (
                    not getattr(job, "busy", False)
                    and time.monotonic() - job.touch > 1800
                ):
                    JOBS.pop(key)
                    if not getattr(job, "complete", False):
                        try:
                            job.abort()
                        except OSError:
                            pass
            idle = self.idle(time.monotonic())
            if self.background and idle and not JOBS and not deep.busy():
                self.background = False
                threading.Thread(target=self.shutdown, daemon=True).start()
        finally:
            LOCK.release()


if __name__ == "__main__":
    with LocalServer(("127.0.0.1", 0), Handler) as server:
        server.background = "--background" in sys.argv or sys.stdout is None
        url = f"http://127.0.0.1:{server.server_port}/"
        print(
            f"LumaConductor {VERSION}   {url}\nKeep this window open. Press Ctrl+C to quit.",
            flush=True,
        )
        if "--no-browser" not in sys.argv:
            webbrowser.open(url)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
