"""Translate LumaConductor cues to editable xLights effects."""

from xml.etree.ElementTree import SubElement as add

import json
from pathlib import Path

CATALOG = json.loads(
    Path(__file__).with_name("native-effects.json").read_text(encoding="utf8")
)


def applies(model, target):
    role = model.get("role", "")
    return (
        target in ("All", role, "@" + model["name"])
        or (target == "Trees" and role.startswith("Tree"))
        or (target == "Props" and role in ("Coro", "Snowflake"))
    )


def translate(cue, model):
    key = cue.get("effectName")
    if key not in CATALOG:
        raise ValueError(f"No editable mapping for {key!r}. Use Exact export.")
    name, template, *deep = CATALOG[key]
    # xLights unrolls a 3D custom model into a very wide strip, where small shapes get lost.
    # Those models have their own settings and are drawn as they look from the street.
    deep = deep if model.get("deep") is True and model.get("role") != "Outline" else []
    if deep:
        name, template = deep
    rate = cue.get("speed", 1)
    repeats = min(100, max(0.01, cue.get("sweepCycles", 2 * rate)))
    options = template.format(
        speed=min(30 if name == "Circles" else 50, max(1, round(22 * rate))),
        cycles=f"{repeats:.2f}",
        rate=f"{10 * rate:.1f}",
    )
    # Narrow outlines need a one-dimensional alternative for geometric effects.
    if model.get("role") == "Outline" and name in (
        "Ripple",
        "Galaxy",
        "Spirograph",
        "Fan",
        "Shape",
        "Pinwheel",
        "Circles",
        "Tree",
    ):
        direction = {
            "Orbit": "Dual Chase",
            "Star": "From Middle",
            "Heart": "To Middle",
            "Radar": "Bounce from Left",
        }.get(key, "Left-Right")
        name = "SingleStrand"
        options = f"E_NOTEBOOK_SSEFFECT_TYPE=Chase,E_CHOICE_SingleStrand_Colors=Palette,E_CHOICE_Chase_Type1={direction},E_SLIDER_Number_Chases=2,E_SLIDER_Color_Mix1=35,E_TEXTCTRL_Chase_Rotations={2 * rate:.2f}"
    # A spectrum has no room on a line of lights and would light it solid. The level runs along it instead.
    if model.get("role") == "Outline" and key in ("Spectrum", "Equalizer", "Beat bounce"):
        options = "E_CHOICE_VUMeter_Type=Intensity Wave,E_SLIDER_VUMeter_Bars=20"
    settings = ["B_CHOICE_BufferStyle=Per Preview"] if deep else []
    if options:
        settings.append(options)
    if "target" in cue:
        method = {
            "Replace": "Normal",
            "Add": "Additive",
            "Screen": "Additive",
            "Max": "Max",
        }.get(cue["blend"], "Normal")
        settings.append("T_CHOICE_LayerMethod=" + method)
    return name, ",".join(settings)


def brightness(cue, base, end):
    """Palette settings for a cue's brightness. A moving light level becomes an xLights value curve.

    end is where the light level stops counting. A dissolve can make the effect itself last longer."""
    points = (cue.get("params") or {}).get("Light level")
    if not points:
        return f"C_SLIDER_Brightness={min(100, round(base))}"
    points = sorted((float(x), float(y)) for x, y in points)
    values = [y for _, y in points]
    # Levels run up to 2 and xLights colors are full at 100. A level that moves above 1 gets some
    # room, so its loud parts stay apart. Steady levels keep the brightness they always had.
    room = 0.75 if max(values) > 1 and max(values) - min(values) > 0.01 else 1
    level = lambda y: max(0.0, base * float(y) * room)
    first = cue["start"] - (cue.get("trimBefore") or 0)
    width = max(1, end + (cue.get("trimAfter") or 0) - first - 1)
    length = max(1, cue["end"] - cue["start"])

    def at(t):
        before = points[0]
        for x, y in points:
            if t <= x:
                gap = x - before[0]
                return y if gap <= 0 else before[1] + (y - before[1]) * (t - before[0]) / gap
            before = (x, y)
        return points[-1][1]

    curve = {0.0: level(at((cue["start"] - first) / width)), 1.0: level(at((cue["end"] - first) / width))}
    for x, y in points:
        spot = (first + x * width - cue["start"]) / length
        if 0 < spot < 1:
            curve[round(spot, 4)] = level(y)
    # xLights draws straight lines between points, so a ramp that reaches full needs a point there.
    for (a, low), (b, high) in list(zip(sorted(curve.items()), sorted(curve.items())[1:])):
        if (low - 100) * (high - 100) < 0:
            curve[round(a + (b - a) * (100 - low) / (high - low), 4)] = 100.0
    curve = {x: min(100.0, v) for x, v in curve.items()}
    if max(curve.values()) - min(curve.values()) < 1:
        return f"C_SLIDER_Brightness={round(curve[0.0])}"
    values = ";".join(f"{x:.4f}:{v / 400:.4f}" for x, v in sorted(curve.items()))
    return ("C_VALUECURVE_Brightness=Active=TRUE|Id=ID_VALUECURVE_Brightness|Type=Custom|"
            f"Min=0.00|Max=400.00|RV=TRUE|Values={values}|")


def write_native(
    root, model, scenes, clips, track, span, intensity, master=None, frames=0
):
    db, palettes = root.find("EffectDB"), root.find("ColorPalettes")
    parent = root.find("ElementEffects")[-1]
    # Alternating base lanes let neighboring effects overlap during a dissolve.
    lanes = {0: []}
    base_lane = 0
    for scene in scenes:
        if scene.get("crossIn"):
            base_lane = 1 - base_lane
        tail = min(
            400, max(0, int(scene.get("crossOut", 0))), max(0, frames - scene["end"])
        )
        lanes.setdefault(base_lane, []).append(dict(scene, end=scene["end"] + tail, levelEnd=scene["end"]))
    master = master or {}
    for cue in clips:
        if applies(model, cue["target"]) and model["name"] not in cue.get("except", []):
            lanes.setdefault(cue["lane"] + 2, []).append(dict(cue, levelEnd=cue["end"]))
    for index, lane in enumerate(sorted(lanes, reverse=True)):
        if index:
            track = add(parent, "EffectLayer")
        for cue in sorted(lanes[lane], key=lambda c: c["start"]):
            if cue.get("empty"):
                continue
            name, settings = translate(cue, model)
            fade = cue.get("fades") or {}
            rise = max(fade.get("rise", 0), master.get("rise", 0) - cue["start"])
            fall = max(
                cue.get("crossOut") or fade.get("fall", 0),
                master.get("fall", 0) - (frames - cue["end"]),
            )
            scale = min(1, (cue["end"] - cue["start"]) / max(1, rise + fall))
            for kind, duration in (("Fadein", rise), ("Fadeout", fall)):
                if duration > 0:
                    settings += ("," if settings else "") + f"T_TEXTCTRL_{kind}={duration * scale / 40:.3f}"
            ref, palette = str(len(db)), str(len(palettes))
            add(db, "Effect").text = settings
            values = []
            for n, rgb in enumerate(cue["colors"], 1):
                color = "".join(f"{max(0, min(255, int(x))):02X}" for x in rgb)
                values += [f"C_BUTTON_Palette{n}=#{color}", f"C_CHECKBOX_Palette{n}=1"]
            values.append(
                brightness(
                    cue,
                    intensity * cue.get("opacity", 100) * cue.get("musicGain", 1) / 100,
                    cue["levelEnd"],
                )
            )
            add(palettes, "ColorPalette").text = ",".join(values)
            add(
                track,
                "Effect",
                name=name,
                ref=ref,
                id=ref,
                palette=palette,
                **span(cue["start"], cue["end"]),
            )
