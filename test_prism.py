"""Run with python -m unittest."""

from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
import xml.etree.ElementTree as ET
import json
import re
import prism
from prism import Project


class WindowlessTest(unittest.TestCase):
    def test_editable_brightness_follows_light_level(self):
        from native import brightness

        cue = {"start": 100, "end": 201, "params": {"Light level": [[0, 0.4], [0.5, 0.4], [0.51, 1.2], [1, 1.2]]}}
        curve = brightness(cue, 100, 201)
        self.assertTrue(curve.startswith("C_VALUECURVE_Brightness=Active=TRUE|"))
        self.assertNotIn(",", curve)
        points = [tuple(map(float, p.split(":"))) for p in curve.split("Values=")[1].rstrip("|").split(";")]
        self.assertEqual([p[0] for p in points], sorted({p[0] for p in points}))
        self.assertEqual((points[0], points[-1]), ((0.0, 0.075), (1.0, 0.225)))
        # The second half of a trimmed clip starts where the first half stopped.
        half = brightness(dict(cue, start=151, trimBefore=51), 100, 201)
        self.assertEqual(half, "C_SLIDER_Brightness=90")
        self.assertEqual(brightness({"start": 0, "end": 40}, 70, 40), "C_SLIDER_Brightness=70")
        # Older shows with a steady level look the same as before.
        self.assertEqual(brightness({"start": 0, "end": 40, "params": {"Light level": [[0, 1]]}}, 100, 40), "C_SLIDER_Brightness=100")

        def middle(keys):
            text = brightness({"start": 0, "end": 11, "params": {"Light level": keys}}, 200, 11).split("Values=")[1].rstrip("|")
            spots = [tuple(map(float, p.split(":"))) for p in text.split(";")]
            (a, low), (b, high) = next(p for p in zip(spots, spots[1:]) if p[0][0] <= 5 / 11 <= p[1][0])
            return 400 * (low + (high - low) * (5 / 11 - a) / (b - a))

        self.assertAlmostEqual(middle([[0, 0], [1, 1]]), 100, delta=0.2)
        self.assertAlmostEqual(middle([[0, 0], [1, 1]]), middle([[0, 0], [0.5, 0.5], [1, 1]]), delta=0.2)
        self.assertEqual(brightness({"start": 0, "end": 40, "params": {"Light level": [[0, 2]]}}, 100, 40), "C_SLIDER_Brightness=100")

    def test_tab_lifetime(self):
        from prism import LocalServer, Handler
        with LocalServer(("127.0.0.1", 0), Handler) as server:
            start = server.last_seen

            def idle(seconds):
                server.last_check = start + seconds - 1
                return server.idle(start + seconds)

            self.assertFalse(idle(30))
            server.tabs[b"other"] = start
            self.assertFalse(idle(120))
            self.assertFalse(idle(3 * 3600))
            self.assertTrue(idle(12 * 3600 + 1))
            server.tabs.clear()
            self.assertTrue(idle(120))

    def test_sleep_keeps_open_tab(self):
        from prism import LocalServer, Handler
        with LocalServer(("127.0.0.1", 0), Handler) as server:
            start = server.last_seen
            server.tabs[b"tab"] = start
            self.assertFalse(server.idle(start + 20 * 3600))
            self.assertFalse(server.idle(start + 20 * 3600 + 100))

    def test_background_work_keeps_running(self):
        import prism
        for state in (prism.deep.INSTALL, prism.deep.JOB):
            with prism.LocalServer(("127.0.0.1", 0), prism.Handler) as server:
                server.background = True
                with patch.dict(state, running=True), patch.object(server, "idle", return_value=True):
                    server.service_actions()
                    self.assertTrue(server.background)
                with patch.object(server, "idle", return_value=True), patch.object(server, "shutdown"):
                    server.service_actions()
                    self.assertFalse(server.background)


class ExportTest(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.base = Path(tmp.name)
        self.config = dict(
            title="Test",
            ext="wav",
            design={},
            models=[dict(name="A & B", count=2), dict(name="C", count=1)],
            frames=3,
            beats=[],
            scenes=[
                dict(label="One", start=0, end=2),
                dict(label="Two", start=2, end=3),
            ],
        )

    def test_animation(self):
        config = dict(self.config, animation=True)
        del config["ext"]
        job = Project(config, self.base)
        self.assertIsNone(job.audio)
        for _ in range(3):
            job.append(bytes(9))
        path = Path(job.finish())
        head = ET.parse(path).find("head")
        self.assertEqual(head.findtext("sequenceType"), "Animation")
        self.assertFalse(head.findtext("mediaFile"))
        self.assertFalse(list(path.parent.glob("Track.*")))

    def test_media_requires_audio(self):
        job = Project(self.config, self.base)
        for _ in range(3):
            job.append(bytes(9))
        self.addCleanup(job.abort)
        with self.assertRaisesRegex(ValueError, "Incomplete sequence"):
            job.finish()

    def test_compact_streams(self):
        job = Project(self.config, self.base)
        job.audio.write_bytes(b"placeholder")
        for i in range(3):
            job.append(bytes(range(i * 9, i * 9 + 9)))
        root = ET.parse(job.finish())
        self.assertEqual(
            job.clip(0, 0).read_bytes(),
            bytes(range(6)) + bytes(range(9, 15)) + bytes(range(18, 24)),
        )
        self.assertEqual(
            job.clip(0, 1).read_bytes(),
            bytes(range(6, 9)) + bytes(range(15, 18)) + bytes(range(24, 27)),
        )
        self.assertEqual(len(root.find("EffectDB")), 2)
        self.assertEqual(
            len(
                root.findall(
                    "ElementEffects/Element[@name='Luma Scenes']/EffectLayer/Effect"
                )
            ),
            2,
        )
        self.assertEqual(
            root.find("ElementEffects/Element[@type='model']/EffectLayer/Effect").get(
                "endTime"
            ),
            "75",
        )

    def test_split_and_reassemble(self):
        self.config["split"] = True
        job = Project(self.config, self.base)
        job.audio.write_bytes(b"placeholder")
        for i in range(3):
            job.append(bytes(range(i * 9, i * 9 + 9)))
        root = ET.parse(job.finish())
        self.assertEqual(root.findtext("head/sequenceDuration"), "0.075")
        self.assertEqual(
            job.clip(0, 0).read_bytes(), bytes(range(6)) + bytes(range(9, 15))
        )
        self.assertEqual(job.clip(1, 1).read_bytes(), bytes(range(24, 27)))
        db = root.find("EffectDB")
        models = root.findall("ElementEffects/Element[@type='model']")
        self.assertEqual(models[0].get("name"), "A & B")
        self.assertEqual(len(db), 4)
        for i, model in enumerate(models):
            for j, effect in enumerate(model.find("EffectLayer")):
                self.assertTrue(
                    db[int(effect.get("ref"))].text.endswith(str(job.clip(j, i)))
                )
                self.assertEqual(effect.get("endTime"), ["50", "75"][j])

    def test_native_layers(self):
        self.config.update(
            native=True,
            layers=[
                dict(
                    target="@C",
                    effectName="Explosion",
                    start=0,
                    end=3,
                    lane=1,
                    effect=10,
                    colors=[[255, 0, 0]],
                    blend="Screen",
                )
            ],
        )
        for scene in self.config["scenes"]:
            scene.update(effect=7, effectName="Pinwheel", colors=[[0, 128, 255]])
        job = Project(self.config, self.base)
        job.audio.write_bytes(b"placeholder")
        root = ET.parse(job.finish())
        models = root.findall("ElementEffects/Element[@type='model']")
        self.assertEqual([len(m) for m in models], [1, 2])
        self.assertEqual(models[1][0][0].get("name"), "Meteors")
        self.assertEqual(models[1][1][0].get("name"), "Pinwheel")
        self.assertFalse(job.clips.exists())

    def test_fade_overlap(self):
        a, b = self.config["scenes"]
        for cue in (a, b):
            cue.update(effectName="Pinwheel", colors=[[255, 255, 255]])
        a.update(end=80, crossOut=40)
        b.update(
            start=80,
            end=160,
            crossIn=True,
            fades=dict(rise=40, fall=20, curve="smooth"),
        )
        self.config.update(native=True, frames=160, masterFade=dict(rise=20, fall=0))
        job = Project(self.config, self.base)
        job.audio.write_bytes(b"test")
        root = ET.parse(job.finish())
        layers = root.find("ElementEffects/Element[@type='model']")
        self.assertEqual(len(layers), 2)
        self.assertEqual(layers[1][0].get("endTime"), "3000")
        self.assertEqual(layers[0][0].get("startTime"), "2000")
        settings = root.find("EffectDB")
        self.assertIn("T_TEXTCTRL_Fadein=1.000", settings[0].text)
        self.assertIn("T_TEXTCTRL_Fadeout=1.000", settings[1].text)

    def test_music_sections_and_speed(self):
        self.config.update(
            native=True,
            sections=[
                dict(label="Build", start=0, end=1),
                dict(label="Verse", start=1, end=3),
            ],
        )
        for scene in self.config["scenes"]:
            scene.update(
                effectName="Sweep left",
                speed=0.5,
                sweepCycles=2,
                colors=[[100, 200, 250]],
            )
        job = Project(self.config, self.base)
        job.audio.write_bytes(b"test")
        root = ET.parse(job.finish())
        timing = root.findall(
            "ElementEffects/Element[@name='Luma Music']/EffectLayer/Effect"
        )
        self.assertEqual([x.get("label") for x in timing], ["Build", "Verse"])
        self.assertEqual(timing[1].get("startTime"), "25")
        self.assertIn("Bars_Cycles=2.00", root.find("EffectDB")[0].text)

    def test_invalid_block(self):
        job = Project(self.config, self.base)
        self.addCleanup(job.abort)
        for block in (bytes(8), bytes(27), b""):
            with self.assertRaises(ValueError):
                job.append(block)
        with self.assertRaises(ValueError):
            job.finish()

    def test_show_paths_and_abort(self):
        from unittest.mock import patch

        with patch("bridge.linked", return_value=self.base):
            config = dict(self.config, inShow=True, link="show")
            job = Project(config)
            job.abort()
            self.assertFalse(job.stage.exists())
            self.assertFalse(job.folder.exists())
            job = Project(config)
            job.audio.write_bytes(b"wav")
            for _ in range(3):
                job.append(bytes(9))
            text = Path(job.finish()).read_text()
            self.assertIn(job.audio.relative_to(self.base).as_posix(), text)
            self.assertIn(job.clip(0, 0).relative_to(self.base).as_posix(), text)
            self.assertNotIn(str(self.base), text)

    def test_recovery(self):
        from recovery import RecoveryStore

        store = RecoveryStore(self.base)
        key = "a" * 32
        session = dict(audio="song", layout="show", active=2, takes=[1, 2, 3])
        store.request(dict(action="write", key=key, session=session))
        self.assertEqual(store.request(dict(action="list"))[0]["count"], 3)
        with self.assertRaises(ValueError):
            store.request(
                dict(action="write", key=key, session=dict(session, active=3))
            )
        self.assertEqual(store.request(dict(action="read", key=key)), session)
        with self.assertRaises(ValueError):
            store.request(dict(action="read", key="../file"))

    def test_invalid_title(self):
        for title in ["..", "a,b", "sub/folder", ""]:
            with self.assertRaises(ValueError):
                Project(dict(self.config, title=title), self.base)

    def test_discontinuous(self):
        self.config["scenes"][1]["start"] = 1
        with self.assertRaises(ValueError):
            Project(self.config, self.base)


class LibraryTest(unittest.TestCase):
    def test_favorites(self):
        from prism import palette_favorites

        with TemporaryDirectory() as tmp:
            p = Path(tmp) / "Library" / "palette-favorites.json"
            self.assertEqual(palette_favorites({}, p), [])
            self.assertFalse(p.exists())
            for name in ["Aurora", "Aurora", "St. Patrick’s Day"]:
                palette_favorites(dict(name=name, starred=True), p)
            self.assertEqual(palette_favorites({}, p), ["Aurora", "St. Patrick’s Day"])
            with self.assertRaises(ValueError):
                palette_favorites(dict(name="Aurora", starred="no"), p)
            palette_favorites(dict(name="Aurora", starred=False), p)
            self.assertEqual(palette_favorites({}, p), ["St. Patrick’s Day"])

    def test_save_and_conflict(self):
        from prism import presets

        with TemporaryDirectory() as tmp:
            path = Path(tmp) / "store" / "presets.json"
            initial = presets({}, path)
            data = [{"format": "LumaConductor/1", "name": "Snow"}]
            request = dict(initial, items=data)
            rev = presets(request, path)
            self.assertEqual(presets({}, path)["items"], data)
            with self.assertRaises(ValueError):
                presets(request, path)
            with self.assertRaises(ValueError):
                presets(dict(rev, items=[{}]), path)
            presets(dict(rev, items=[]), path)
            self.assertEqual(presets({}, path)["items"], [])


class ReportTests(unittest.TestCase):
    def test_report_hides_the_user_name(self):
        home = str(Path.home())
        found = {"windows": True, "path": home + "\\Programs\\xLights.exe", "version": "2026.23", "custom": True, "missing": home + "\\old"}
        with patch.object(prism.bridge, "program_status", return_value=dict(found)), \
                patch.object(prism.deep, "pack_status", return_value={"ready": True, "gpu": "nvidia"}):
            facts = prism.report_facts()
        text = json.dumps(facts)
        self.assertNotIn(Path.home().name, text)
        self.assertNotIn("path", facts["xlights"])
        self.assertEqual(prism.xlights_place(r"D:\xLights\xLights.exe"), "on D: in the usual folder")
        self.assertEqual(prism.xlights_place(r"G:\Karma\Smith Christmas\xLights.exe"), "on G: in a custom folder")
        self.assertEqual(prism.xlights_place("\\\\Smith-PC\\x\\xLights.exe"), "on a network folder")
        self.assertIs(facts["xlights"]["missing"], True)
        self.assertEqual(facts["pack"], "ready, graphics: nvidia")

    def test_3d_models_are_drawn_from_the_street(self):
        translate = prism.write_native.__globals__["translate"]
        cue = {"effectName": "Star", "target": "All", "blend": "Replace"}
        flat = translate(cue, {"name": "x", "role": "Tree 360"})[1]
        deep = translate(cue, {"name": "x", "role": "Tree 360", "deep": True})[1]
        self.assertNotIn("BufferStyle", flat)
        self.assertTrue(deep.startswith("B_CHOICE_BufferStyle=Per Preview,E_"))
        self.assertNotIn("BufferStyle", translate(dict(cue, effectName="Ribbons"), {"name": "x", "role": "Tree 360", "deep": True})[1])
        self.assertNotIn("BufferStyle", translate(cue, {"name": "x", "role": "Outline", "deep": True})[1])

    def test_every_editable_mapping_can_be_filled_in(self):
        g = prism.write_native.__globals__
        for key, entry in g["CATALOG"].items():
            self.assertIn(len(entry), (2, 4), key)
            for deep in (False, True):
                name, settings = g["translate"]({"effectName": key, "speed": 3}, {"name": "x", "role": "Tree 360", "deep": deep})
                self.assertTrue(name)
                self.assertNotRegex(settings, r"[{}]", key)

    def test_editable_settings_stay_in_range(self):
        g = prism.write_native.__globals__
        speed = lambda key, rate: int(re.search(r"_Speed=(\d+)", g["translate"]({"effectName": key, "speed": rate}, {"name": "x", "role": "Tree 360"})[1])[1])
        self.assertEqual([speed("Orbit", 1), speed("Orbit", 3), speed("Snow spin", 3)], [22, 30, 50])

    @unittest.skipUnless(Path(r"C:\Program Files\xLights\effectmetadata").is_dir(), "xLights is not installed")
    def test_settings_match_the_installed_xlights(self):
        g, known = prism.write_native.__globals__, {}
        for f in Path(r"C:\Program Files\xLights\effectmetadata").glob("*.json"):
            data = json.loads(f.read_text("utf8"))
            if "effectName" in data:
                known[data["effectName"]] = {p["id"]: p for p in data.get("properties", []) if "id" in p}
        for key in g["CATALOG"]:
            for deep in (False, True):
                for rate in (0.1, 1, 3):
                    name, text = g["translate"]({"effectName": key, "speed": rate}, {"name": "x", "role": "Tree 360", "deep": deep})
                    for item in filter(lambda t: t.startswith("E_") and "NOTEBOOK" not in t, text.split(",")):
                        field, value = item.split("=", 1)
                        p = known[name][field.split("_", 2)[2]]
                        if p.get("options"):
                            self.assertIn(value, p["options"], (key, item))
                        elif "min" in p and "max" in p:
                            d = p.get("divisor") or 1
                            self.assertTrue(p["min"] / d <= float(value) <= p["max"] / d, (key, item))

    def test_blackout_becomes_the_off_effect(self):
        cue = {"effectName": "Blackout", "target": "All", "blend": "Replace"}
        for role in ("Outline", "Tree 360"):
            name, settings = prism.write_native.__globals__["translate"](cue, {"name": "x", "role": role})
            self.assertEqual(name, "Off")
            self.assertIn("T_CHOICE_LayerMethod=Normal", settings)


if __name__ == "__main__":
    unittest.main()
