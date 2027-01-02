"""Settings, update checks, analysis cache, timing tracks and show rules. python -m unittest"""

import io
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import analysis_service as svc
import vault
import version
from prism import timing_tracks


class FolderBrowserTest(unittest.TestCase):
    def test_folder_listing(self):
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            for name in ("Zed", "Apostrophe’s [lights]"):
                (base / name).mkdir()
            (base / "song.mp3").touch()
            result = svc.browse_folders({"path": str(base / "missing"), "initial": True})
            self.assertEqual(result["path"], str(base))
            self.assertEqual(result["folders"], ["Apostrophe’s [lights]", "Zed"])
            self.assertEqual(result["parent"], str(base.parent))
            self.assertFalse((base / "missing").exists())
            with self.assertRaises(ValueError):
                svc.browse_folders({"path": str(base / "song.mp3")})

    def test_relative_path(self):
        with self.assertRaises(ValueError):
            svc.browse_folders({"path": "relative"})


class Base(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        defaults = {k: str(self.root / k) for k in svc.DEFAULTS}
        for target, value in ((svc, "SETTINGS"), (svc, "DEFAULTS")):
            p = patch.object(target, value, self.root / "settings.json" if value == "SETTINGS" else defaults)
            p.start()
            self.addCleanup(p.stop)
        svc._update_cache.update(at=0, value=None)


class BackgroundInstallTest(Base):
    def test_reopened_window_follows_install(self):
        pack = svc._pack()
        pack.mkdir(parents=True)
        svc._marker(pack).write_text(json.dumps({"progress": 0.4, "message": "Installing"}))
        with patch.object(svc, "_gpu", return_value=None):
            state = svc.pack_status()["install"]
            self.assertTrue(state["running"])
            self.assertEqual(state["progress"], 0.4)
        with self.assertRaisesRegex(ValueError, "Another"):
            svc.install_pack({})
        os.utime(svc._marker(pack), (1, 1))
        self.assertIsNone(svc._other_install(pack))

    def test_marker_is_removed(self):
        pack = svc._pack()
        with patch.object(svc, "_get_uv", side_effect=RuntimeError("offline")):
            svc.INSTALL.update(running=True, log=[])
            svc._install(pack, True)
        self.assertFalse(svc.busy())
        self.assertFalse(svc._marker(pack).exists())
        self.assertEqual(svc.INSTALL["error"], "offline")


class GraphicsFallbackTest(unittest.TestCase):
    def test_retry_on_processor(self):
        import deep_analyze
        seen = []

        def job(device):
            seen.append(device)
            if device == "cuda":
                raise RuntimeError("no kernel image is available")
            return "stems"

        with patch.object(deep_analyze, "note") as note:
            self.assertEqual(deep_analyze.with_processor(job, "cuda", "Separation"), "stems")
            self.assertEqual(seen, ["cuda", "cpu"])
            note.assert_called_once()
        with self.assertRaises(RuntimeError):
            deep_analyze.with_processor(lambda d: job("cuda"), "cpu", "Separation")


class LyricsFormatTest(unittest.TestCase):
    def test_older_cards_stay_on_the_card(self):
        import types
        import deep_analyze
        for offered, want in (({"float32", "int8", "int8_float32"}, "int8"),
                              ({"float32"}, "float32"),
                              ({"float32", "float16", "int8"}, "float16")):
            fake = types.SimpleNamespace(get_supported_compute_types=lambda device, o=offered: o)
            with patch.dict("sys.modules", ctranslate2=fake):
                self.assertEqual(deep_analyze.lyrics_format("cuda"), want)
        with patch.dict("sys.modules", ctranslate2=None):     # the processor never needs to ask
            self.assertEqual(deep_analyze.lyrics_format("cpu"), "int8")


class VersionTest(unittest.TestCase):
    def test_order(self):
        self.assertTrue(version.newer("3.1.0", "3.1.0-beta.1"))
        self.assertTrue(version.newer("v3.0.10", "3.0.9"))
        self.assertFalse(version.newer("v3.0.0", "3.1.0-beta.1"))
        self.assertTrue(version.newer("3.1.0-beta.2", "3.1.0-beta.1"))
        self.assertFalse(version.newer("3.1.0", "3.1.0"))


class SettingsTest(Base):
    def test_locations(self):
        view = svc.settings_view()
        self.assertEqual(view["locations"]["exports"], str(self.root / "exports"))
        target = self.root / "My Shows" / "Exports"
        view = svc.update_settings({"locations": {"exports": str(target)}})
        self.assertEqual(view["locations"]["exports"], str(target))
        self.assertTrue(target.is_dir())
        self.assertEqual(svc.location("exports"), target)
        svc.update_settings({"locations": {"exports": ""}})
        self.assertEqual(svc.location("exports"), self.root / "exports")

    def test_pack_gets_its_own_folder(self):
        svc.update_settings({"locations": {"pack": str(self.root / "Tools")}})
        self.assertEqual(svc._pack(), self.root / "Tools" / "LumaConductor Analysis Pack")
        (self.root / "Tools" / "models").mkdir()
        with self.assertRaisesRegex(ValueError, "No Analysis Pack"):
            svc.remove_pack()
        self.assertTrue((self.root / "Tools" / "models").is_dir())

    def test_rejects_bad_locations(self):
        with self.assertRaisesRegex(ValueError, "full folder path"):
            svc.update_settings({"locations": {"exports": "relative/folder"}})
        with self.assertRaisesRegex(ValueError, "commas"):
            svc.update_settings({"locations": {"exports": str(self.root / "a,b")}})
        with self.assertRaises(ValueError):
            svc.update_settings({"locations": {"nowhere": str(self.root)}})
        with self.assertRaises(ValueError):
            svc.update_settings({"analysis": {"lyrics": "huge"}})

    def test_exports_follow_location(self):
        from prism import Project
        target = self.root / "Chosen"
        svc.update_settings({"locations": {"exports": str(target)}})
        job = Project(dict(title="T", ext="wav", design={}, models=[dict(name="A", count=1)],
                           frames=2, beats=[], scenes=[dict(label="S", start=0, end=2)]))
        self.addCleanup(job.abort)
        self.assertEqual(job.folder.parent, target)


class UpdateTest(Base):
    def fake(self, tag, assets=()):
        body = json.dumps({"tag_name": tag, "name": "LumaConductor " + tag, "body": "Notes",
                           "html_url": "https://example.invalid/rel",
                           "assets": [{"name": n, "browser_download_url": "https://example.invalid/" + n}
                                      for n in assets]}).encode()
        return patch.object(svc, "urlopen", lambda *a, **k: io.BytesIO(body))

    def test_newer_release(self):
        with self.fake("v9.0.0", ["LumaConductor-9.0.0-Setup.exe", "LumaConductor-9.0.0-macOS.zip",
                                  "LumaConductor-9.0.0-Linux.tar.gz"]):
            u = svc.check_updates({"force": True})
        self.assertTrue(u["newer"])
        self.assertEqual(u["latest"], "9.0.0")
        self.assertTrue(u["download"].startswith("https://example.invalid/LumaConductor-9.0.0"))

    def test_same_or_skipped(self):
        with self.fake("v3.0.0"):
            self.assertFalse(svc.check_updates({"force": True})["newer"])
        svc.update_settings({"updates": {"skip": "9.0.0"}})
        with self.fake("v9.0.0"):
            self.assertTrue(svc.check_updates({"force": True})["skipped"])

    def test_disabled_and_offline(self):
        svc.update_settings({"updates": {"check": False}})
        self.assertFalse(svc.check_updates({})["enabled"])

        def offline(*a, **k):
            raise OSError("no network")
        with patch.object(svc, "urlopen", offline):
            self.assertIn("error", svc.check_updates({"force": True}))


class CacheTest(Base):
    def test_cached_result(self):
        digest = "ab" * 32
        self.assertIsNone(svc.cached({"hash": digest}))
        folder = svc.location("analysis")
        folder.mkdir(parents=True)
        (folder / f"{digest}-v{svc.ANALYSIS_VERSION}-small.en.json").write_text('{"format":"LumaAnalysis/1"}')
        self.assertIn(b"LumaAnalysis", svc.cached({"hash": digest}))
        lyrics = svc.settings_view()["analysis"]["lyrics"]
        (folder / f"{digest}-v{svc.ANALYSIS_VERSION}-{lyrics}.json").write_text('{"mine":1}')
        other = folder / f"{digest}-v{svc.ANALYSIS_VERSION}-{'off' if lyrics != 'off' else 'tiny.en'}.json"
        other.write_text('{"other":1}')
        os.utime(other, (2e9, 2e9))
        self.assertIn(b"mine", svc.cached({"hash": digest}))   # the current lyrics setting beats a newer file
        with self.assertRaises(ValueError):
            svc.cached({"hash": "../../etc"})

    def test_older_analysis_still_opens(self):
        digest = "cd" * 32
        folder = svc.location("analysis")
        folder.mkdir(parents=True)
        (folder / f"{digest}-v1-small.en.json").write_text("old")
        self.assertEqual(svc.cached({"hash": digest}), b"old")
        (folder / f"{digest}-v{svc.ANALYSIS_VERSION}-small.en.json").write_text("new")
        self.assertEqual(svc.cached({"hash": digest}), b"new")

    def test_corrections_survive_and_never_clobber(self):
        digest = "ef" * 32
        self.assertEqual(svc.corrections({"hash": digest})["rev"], 0)
        fixes = {"sections": [{"start": 0, "end": 4.5, "label": "Verse", "group": "A"},
                              {"start": 4.5, "end": 10.25, "label": "Drop", "group": "B"}],
                 "hits": {"snare": {"add": [[1.5, 0.8]], "cut": [2.25]}}}
        self.assertEqual(svc.corrections({"hash": digest, "rev": 0, "fixes": fixes}), {"rev": 1})
        self.assertEqual(svc.corrections({"hash": digest})["fixes"], fixes)
        self.assertIsNone(svc.cached({"hash": digest}))          # never mistaken for an analysis
        # The same save again (its first reply was lost) is fine. A different one is not.
        self.assertEqual(svc.corrections({"hash": digest, "rev": 0, "fixes": fixes}), {"rev": 1})
        with self.assertRaisesRegex(ValueError, "another window"):
            svc.corrections({"hash": digest, "rev": 0, "fixes": {"sections": None, "hits": {}}})
        path = svc.location("analysis") / f"{digest}-corrections.json"
        path.write_text("damaged")
        for req in ({"hash": digest}, {"hash": digest, "rev": 0, "fixes": fixes}):
            with self.assertRaisesRegex(ValueError, "could not be read"):
                svc.corrections(req)
        self.assertEqual(path.read_text(), "damaged")

    def test_corrections_are_checked(self):
        digest = "0f" * 32
        row = {"start": 0, "end": 5, "label": "Verse", "group": "A"}
        bad = [None, [], {"sections": []}, {"sections": [dict(row, label="Nope")]},
               {"sections": [dict(row, start=1)]}, {"sections": [row, dict(row, start=6, end=8)]},
               {"sections": [dict(row, end=float("nan"))]}, {"sections": [dict(row, end=True)]},
               {"hits": {"bells": {"add": [], "cut": []}}}, {"hits": {"kick": {"add": [[1]], "cut": []}}},
               {"hits": {"kick": {"add": [[1, 2]], "cut": []}}}, {"hits": {"kick": {"add": []}}}]
        for fixes in bad:
            with self.assertRaises(ValueError, msg=str(fixes)):
                svc.corrections({"hash": digest, "rev": 0, "fixes": fixes})
        with self.assertRaises(ValueError):
            svc.corrections({"hash": "../../etc"})
        self.assertFalse((svc.location("analysis") / f"{digest}-corrections.json").exists())

    def test_drum_model_status_is_live(self):
        with patch.object(svc, "_gpu", lambda: None):
            self.assertFalse(svc.pack_status()["components"]["drum_model"])
            model = svc._pack() / "models" / "adtof" / "adtof_frame_rnn.pth"
            model.parent.mkdir(parents=True)
            model.touch()
            self.assertTrue(svc.pack_status()["components"]["drum_model"])

    def test_requires_pack(self):
        with self.assertRaisesRegex(ValueError, "Install the Analysis Pack"):
            svc.start_analysis(b"x" * 5000, "song.mp3")
        with self.assertRaisesRegex(ValueError, "Unsupported"):
            svc.start_analysis(b"x" * 5000, "song.exe")


class TimingTest(unittest.TestCase):
    def test_tracks(self):
        tracks = timing_tracks([
            {"name": "Deep Beats", "layers": [[{"label": "1", "start": 0, "end": 10},
                                               {"label": "2", "start": 5, "end": 20},
                                               {"label": "x", "start": 30, "end": 99}]]},
            {"name": "Deep Lyrics", "layers": [[{"label": "Hello there", "start": 0, "end": 40}],
                                               [{"label": "Hello", "start": 0, "end": 20}]]},
        ], 50)
        beats = tracks[0][1][0]
        self.assertEqual([(m["start"], m["end"]) for m in beats], [(0, 10), (10, 20), (30, 50)])
        self.assertEqual(len(tracks[1][1]), 2)

    def test_rejects(self):
        for bad in ([{"name": "Bad/Name", "layers": [[]]}],
                    [{"name": "A", "layers": []}],
                    [{"name": "A", "layers": [[{"start": 1.5, "end": 2}]]}],
                    [{"name": "A", "layers": [[]]}, {"name": "A", "layers": [[]]}]):
            with self.assertRaises(ValueError):
                timing_tracks(bad, 50)
        self.assertEqual(timing_tracks(None, 50), [])


class RulesTest(unittest.TestCase):
    def test_store(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "rules.json"
            self.assertEqual(vault.rules({}, path)["active"], "Off")
            rule = {"name": "Mine", "featured": ["Trees", "@Garage"], "others": 70, "white": "peaks",
                    "ending": "dark", "endFade": 4, "blocked": [3, 9], "silence": True}
            saved = vault.rules({"active": "Mine", "custom": [rule]}, path)
            self.assertEqual(vault.rules({}, path), saved)
            for bad in ({**rule, "white": "sometimes"}, {**rule, "others": "70"},
                        {**rule, "unknown": 1}, {**rule, "name": ""}):
                with self.assertRaises(ValueError):
                    vault.rules({"custom": [bad]}, path)
            with self.assertRaises(ValueError):
                vault.rules({"custom": [rule, rule]}, path)


if __name__ == "__main__":
    unittest.main()
