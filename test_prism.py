"""Run with python -m unittest."""

from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
import xml.etree.ElementTree as ET
from prism import Project


class WindowlessTest(unittest.TestCase):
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


if __name__ == "__main__":
    unittest.main()
