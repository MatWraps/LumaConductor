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
    name, template = CATALOG[key]
    rate = cue.get("speed", 1)
    repeats = min(100, max(0.01, cue.get("sweepCycles", 2 * rate)))
    options = template.format(
        speed=min(50, max(1, round(22 * rate))),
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
    settings = [options]
    if "target" in cue:
        method = {
            "Replace": "Normal",
            "Add": "Additive",
            "Screen": "Additive",
            "Max": "Max",
        }.get(cue["blend"], "Normal")
        settings.append("T_CHOICE_LayerMethod=" + method)
    return name, ",".join(settings)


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
        lanes.setdefault(base_lane, []).append(dict(scene, end=scene["end"] + tail))
    master = master or {}
    for cue in clips:
        if applies(model, cue["target"]) and model["name"] not in cue.get("except", []):
            lanes.setdefault(cue["lane"] + 2, []).append(cue)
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
                    settings += f",T_TEXTCTRL_{kind}={duration * scale / 40:.3f}"
            ref, palette = str(len(db)), str(len(palettes))
            add(db, "Effect").text = settings
            values = []
            for n, rgb in enumerate(cue["colors"], 1):
                color = "".join(f"{max(0, min(255, int(x))):02X}" for x in rgb)
                values += [f"C_BUTTON_Palette{n}=#{color}", f"C_CHECKBOX_Palette{n}=1"]
            values.append(
                "C_SLIDER_Brightness="
                + str(
                    min(
                        100,
                        round(
                            intensity
                            * cue.get("opacity", 100)
                            * cue.get("musicGain", 1)
                            / 100
                        ),
                    )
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
