"""Local preferences and self-contained project snapshots."""

import json, re, secrets
from pathlib import Path

ROOT = Path.home() / "LumaConductor Library"


def atomic(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix("." + secrets.token_hex(10) + ".tmp")
    try:
        tmp.write_bytes(data)
        tmp.replace(path)
    finally:
        tmp.unlink(missing_ok=True)


def options(req):
    path = ROOT / "studio.json"
    prefs = (
        json.loads(path.read_bytes())
        if path.exists()
        else {"effects": [], "recent": [], "colors": {}}
    )
    if not req:
        return prefs
    action = req["action"]
    if action == "palette":
        name = req["name"]
        colors = req["colors"]
        if (
            not isinstance(name, str)
            or not name.startswith("My · ")
            or len(name) > 65
            or not isinstance(colors, list)
            or len(colors) != 5
            or not all(re.fullmatch("#[0-9a-fA-F]{6}", s) for s in colors)
        ):
            raise ValueError("Invalid palette.")
        if name in prefs["colors"]:
            raise ValueError("This palette name is already saved. Choose another name.")
        if len(prefs["colors"]) >= 500:
            raise ValueError("Palette library full.")
        prefs["colors"][name] = colors
    elif action in ("saveGenerator", "deleteGenerator", "saveReference", "deleteReference"):
        name = req.get("name")
        if not isinstance(name, str) or not name.strip() or len(name) > 52 or name in ("__proto__", "prototype", "constructor"):
            raise ValueError("Choose a valid preset name.")
        bank = prefs.setdefault("references" if action.endswith("Reference") else "generatorPresets", {})
        if action.startswith("delete"):
            bank.pop(name, None)
        else:
            item = req.get("settings")
            if not isinstance(item, dict) or len(json.dumps(item)) > 48000:
                raise ValueError("Invalid preset.")
            if name not in bank and len(bank) >= 64:
                raise ValueError("Remove a preset before adding another.")
            bank[name] = item
    elif action == "workspace":
        key, value = req["key"], req["value"]
        allowed = {"mode": ("basic", "full"), "collapsed": ("true", "false"),
                   "rows.basic": ("true", "false"), "rows.full": ("true", "false")}
        if key not in allowed or value not in allowed[key]:
            raise ValueError("Unknown workspace option.")
        prefs.setdefault("workspace", {})[key] = value
    elif action in ("effects", "recent"):
        i = req["id"]
        from native import CATALOG
        if type(i) != int or not 0 <= i < len(CATALOG):
            raise ValueError("Unknown effect.")
        ids = [v for v in prefs[action] if v != i]
        if action == "recent" or req["active"]:
            ids.insert(0, i)
        prefs[action] = ids[: 12 if action == "recent" else len(CATALOG)]
    else:
        raise ValueError("Unknown preference.")
    atomic(path, json.dumps(prefs).encode())
    return prefs


def projects(action, data, folder=None):
    if folder is None:
        # A folder chosen under Locations wins; otherwise the library default.
        from analysis_service import _read
        custom = _read().get("locations", {}).get("projects")
        folder = Path(custom) if custom else ROOT / "Projects"
    if action == "list":
        result = []
        for path in sorted(
            folder.glob("*.luma"), key=lambda p: p.stat().st_mtime, reverse=True
        ):
            try:
                with path.open("rb") as f:
                    meta = json.loads(f.readline(100000))
                result.append(dict(meta, key=path.stem, stamp=path.stat().st_mtime))
            except (ValueError, OSError, TypeError):
                continue
        return result[:100]
    if action == "open":
        key = data.decode()
        if not re.fullmatch("[a-f0-9]{32}", key):
            raise ValueError("Unknown project.")
        return (folder / (key + ".luma")).read_bytes()
    if action != "save":
        raise ValueError("Unknown project command.")
    header = data[:100000].split(b"\n", 1)[0]
    meta = json.loads(header)
    if (
        meta["format"] != "Luma/2"
        or len(header) > 99000
        or len(meta["name"]) > 80
        or not meta["name"].strip()
    ):
        raise ValueError("Invalid project header.")
    key = secrets.token_hex(16)
    atomic(folder / (key + ".luma"), data)
    return {"key": key}


RULE_KEYS = {
    "featured": list, "others": (int, float), "quiet": (int, float), "white": str,
    "whiteEase": (int, float), "clearOut": (int, float), "clearBeats": (int, float),
    "settle": (int, float), "silence": bool, "ending": str, "endFade": (int, float),
    "blocked": list, "name": str,
}


def valid_rule(r):
    if not isinstance(r, dict) or not isinstance(r.get("name"), str):
        return False
    if not 0 < len(r["name"].strip()) <= 40:
        return False
    for key, value in r.items():
        kind = RULE_KEYS.get(key)
        if kind is None or not isinstance(value, kind) or isinstance(value, bool) and kind != bool:
            return False
    if r.get("white", "any") not in ("any", "peaks", "never"):
        return False
    if r.get("ending", "keep") not in ("keep", "dark"):
        return False
    lists = r.get("featured", []) + r.get("blocked", [])
    return len(lists) <= 400 and all(isinstance(x, (str, int)) and not isinstance(x, bool)
                                     for x in lists)


def rules(req, path=None):
    """Saved Show Rules: {"active": name, "custom": [rule, ...]}."""
    path = path or ROOT / "rules.json"
    saved = json.loads(path.read_bytes()) if path.exists() else {"active": "Off", "custom": []}
    if not req:
        return saved
    custom = req.get("custom", saved["custom"])
    active = req.get("active", saved["active"])
    if (not isinstance(custom, list) or len(custom) > 100 or not all(map(valid_rule, custom))
            or not isinstance(active, str) or len(active) > 40):
        raise ValueError("Invalid show rules.")
    names = [r["name"] for r in custom]
    if len(set(names)) != len(names):
        raise ValueError("Each saved rule set needs its own name.")
    saved = {"active": active, "custom": custom}
    atomic(path, json.dumps(saved).encode())
    return saved
