"""Local recovery copies. A tab has its own key; no client path is accepted."""

from pathlib import Path
import json, os, re, tempfile, time, shutil


class RecoveryStore:
    def __init__(self, folder):
        self.folder = Path(folder)

    def request(self, req):
        action = req.get("action")
        if action == "list":
            entries = []
            for file in sorted(
                [
                    *self.folder.glob("session-*.json"),
                    *self.folder.glob("history-*.json"),
                ],
                key=lambda p: p.stat().st_mtime,
                reverse=True,
            ):
                try:
                    with file.open(encoding="utf8") as stream:
                        meta = json.loads(stream.readline())
                    entries.append(
                        dict(
                            meta,
                            key=file.stem[8:],
                            modified=file.stat().st_mtime,
                            history=file.name.startswith("history-"),
                        )
                    )
                except (OSError, ValueError, TypeError):
                    continue
            return entries
        key = req.get("key", "")
        if action == "read" and re.fullmatch("[a-f0-9]{32}-[0-9]{16,22}", key):
            with (self.folder / ("history-" + key + ".json")).open(
                encoding="utf8"
            ) as stream:
                stream.readline()
                return json.load(stream)
        if not re.fullmatch("[a-f0-9]{32}", key):
            raise ValueError("Invalid recovery key.")
        path = self.folder / ("session-" + key + ".json")
        if action == "read":
            with path.open(encoding="utf8") as stream:
                stream.readline()
                return json.load(stream)
        if action != "write":
            raise ValueError("Unknown recovery action.")
        session = req["session"]
        takes = session["takes"]
        if len(takes) not in [1, 3] or session["active"] not in range(len(takes)):
            raise ValueError("Invalid version set.")
        meta = dict(audio=session["audio"], layout=session["layout"], count=len(takes))
        self.folder.mkdir(parents=True, exist_ok=True)
        # A complete previous snapshot stays intact until the replacement is synced.
        with tempfile.NamedTemporaryFile(
            "w", encoding="utf8", dir=self.folder, delete=False
        ) as stream:
            tmp = Path(stream.name)
            try:
                stream.write(json.dumps(meta, allow_nan=False) + "\n")
                json.dump(session, stream, separators=(",", ":"), allow_nan=False)
                stream.flush()
                os.fsync(stream.fileno())
            except Exception:
                stream.close()
                tmp.unlink(missing_ok=True)
                raise
        # Preserve up to eight automatic restore points per session, at most once a minute.
        prior = sorted(self.folder.glob("history-" + key + "-*.json"))
        if path.exists() and (
            not prior or time.time() - prior[-1].stat().st_mtime >= 60
        ):
            try:
                history = self.folder / (
                    "history-" + key + "-" + str(time.time_ns()) + ".json"
                )
                shutil.copyfile(path, history)
                for item in prior[:-7]:
                    item.unlink(missing_ok=True)
            except OSError:
                pass
        try:
            tmp.replace(path)
        finally:
            tmp.unlink(missing_ok=True)
        return {"saved": True}
