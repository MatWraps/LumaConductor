"""Drum model plumbing. Needs the Analysis Pack's Python; skipped elsewhere."""

import importlib.util
import os
import tempfile
import unittest
from unittest.mock import patch

import deep_analyze as da

try:
    import librosa  # noqa: F401
    import numpy as np
except ImportError:
    np = None


class WeightsTest(unittest.TestCase):
    def test_rejects_a_wrong_download(self):
        class Fake:
            def __enter__(self): return self
            def __exit__(self, *a): return False
            def read(self, n): return b"not the model"
        with tempfile.TemporaryDirectory() as tmp:
            self.assertIsNone(da.drum_weights(tmp, download=False))
            with patch("urllib.request.urlopen", lambda *a, **k: Fake()):
                with self.assertRaisesRegex(ValueError, "checksum"):
                    da.drum_weights(tmp)
            self.assertIsNone(da.drum_weights(tmp, download=False))

    def test_merge(self):
        hits = da.merge_hits([[1.0, .5], [2.0, .4]], [[1.02, .9], [3.0, .2]])
        self.assertEqual(hits, [[1.0, .9], [2.0, .4], [3.0, .2]])
        for t in (.1, 1.0, 57.29, 1234.56):
            self.assertEqual(len(da.merge_hits([[t, 1]], [[round(t + .03, 3), 1]])), 1)
            self.assertEqual(len(da.merge_hits([[t, 1]], [[round(t + .04, 3), 1]])), 2)


    def test_roll(self):
        roll = [[i * .12, 1] for i in range(100, 133)]           # sixteenths, 12.0 to 15.84 s
        self.assertTrue(da.snare_roll(roll, 0, 17.3, .48, 4))    # stops well before the drop
        self.assertFalse(da.snare_roll([[i * .96, 1] for i in range(18)], 0, 17.3, .48, 4))
        self.assertFalse(da.snare_roll([], 0, 17.3, .48, 4))


    def test_join_sections(self):
        bars = [i * 2.0 for i in range(41)]
        def own(*rows):
            return [dict(a=a, b=b) for a, b, _ in rows], [l for _, _, l in rows]
        model = [[0, 16.3, "intro"], [16.3, 32, "verse"], [32, 48, "chorus"], [48, 64, "inst"], [64, 80, "chorus"]]
        # The build and drop stay; a build across a whole verse and a drop on a chorus do not.
        segs, labels = own((0, 8, "Intro"), (8, 16, "Build"), (16, 24, "Drop"), (24, 27, "Instrumental"),
                           (27, 29, "Build"), (29, 32, "Drop"), (32, 40, "Drop"))
        self.assertEqual(da.join_sections(bars, model, segs, labels),
                         ([0, 8, 16, 24, 27, 29, 32, 40],
                          ["Intro", "Verse", "Chorus", "Instrumental", "Build", "Drop", "Chorus"]))
        # A short drop inside a long instrumental part keeps both ends (ChatGPT's case).
        segs, labels = own((0, 8, "Verse"), (8, 10, "Drop"), (10, 24, "Instrumental"), (24, 40, "Verse"))
        self.assertEqual(da.join_sections(bars, [[0, 16, "verse"], [16, 48, "inst"], [48, 80, "verse"]], segs, labels),
                         ([0, 8, 10, 24, 40], ["Verse", "Drop", "Instrumental", "Verse"]))
        # A two-bar drop keeps its end when the model's edge is one bar inside it.
        segs, labels = own((0, 8, "Verse"), (8, 10, "Drop"), (10, 40, "Instrumental"))
        self.assertEqual(da.join_sections(bars, [[0, 18, "verse"], [18, 80, "inst"]], segs, labels),
                         ([0, 8, 10, 40], ["Verse", "Drop", "Instrumental"]))
        # The end also stays when the model's edge beside it cannot be used (Google's case).
        segs, labels = own((0, 8, "Verse"), (8, 11, "Drop"), (11, 13, "Instrumental"), (13, 15, "Build"), (15, 40, "Instrumental"))
        self.assertEqual(da.join_sections(bars, [[0, 16, "verse"], [16, 24, "inst"], [24, 80, "solo"]], segs, labels),
                         ([0, 8, 11, 13, 15, 40], ["Verse", "Drop", "Instrumental", "Build", "Instrumental"]))
        # A build one bar after the drop does not count as the model's edge (ChatGPT's case).
        segs, labels = own((0, 8, "Verse"), (8, 11, "Drop"), (11, 12, "Instrumental"), (12, 15, "Build"), (15, 40, "Instrumental"))
        self.assertEqual(da.join_sections(bars, [[0, 16, "verse"], [16, 80, "inst"]], segs, labels)[0], [0, 8, 11, 12, 15, 40])
        segs, labels = own((0, 2, "Silence"), (2, 40, "Verse"))
        self.assertEqual(da.join_sections(bars, [[0, 80, "verse"]], segs, labels), ([0, 2, 40], ["Silence", "Verse"]))


@unittest.skipIf(np is None, "Analysis Pack not active")
class CurvesTest(unittest.TestCase):
    def test_peaks(self):
        c = np.zeros(100)
        c[[10, 18, 50, 52]] = [.9, .5, .6, .8]
        c[80] = .1
        self.assertEqual(da.pick_peaks(c, .3), [10, 18, 52])
        self.assertEqual(da.pick_peaks(np.zeros(3), .3), [])

    def test_envelope(self):
        env = da.hit_envelope([[1.0, .8], [99.0, 1]], 100)
        self.assertEqual(env[39], 0)
        self.assertEqual(env[40], .8)
        self.assertTrue(0 < env[45] < .8)

    def test_blocks_match_a_single_spectrum(self):
        y = np.random.default_rng(1).normal(size=70 * 44100).astype(np.float32)
        whole = np.abs(librosa.stft(y, n_fft=2048, hop_length=441))
        parts = np.concatenate(list(da.spectrum_blocks(y)), axis=1)
        self.assertEqual(parts.shape, whole.shape)
        self.assertLess(np.abs(parts - whole).max(), 1e-2)
        for n in (1, 440, 441, 2048):
            self.assertEqual(sum(b.shape[1] for b in da.spectrum_blocks(y[:n])), 1 + n // 441)

    def test_kick_in_the_bass_stem_is_still_strong(self):
        t = np.arange(4 * 44100) / 44100
        kick = np.zeros_like(t, dtype=np.float32)
        for start in (1, 2, 3):
            on = t >= start
            kick[on] += (np.sin(2 * np.pi * 55 * (t[on] - start)) * np.exp(-6 * (t[on] - start))).astype(np.float32)
        act = np.zeros((401, 5))
        act[[100, 200, 300], 0] = .9
        stems = {"drums": np.zeros((2, len(t)), dtype=np.float32)}
        with patch.object(da, "drum_weights", lambda *a: None), \
                patch.object(da, "drum_network", lambda *a: type("N", (), {"to": lambda self, d: self})()), \
                patch.object(da, "drum_activations", lambda *a: act):
            events = da.drum_hits_ai(kick, stems, "cpu", None, True)
        self.assertEqual([h[0] for h in events["kick"]], [1.0, 2.0, 3.0])
        self.assertTrue(all(h[1] > .57 for h in events["kick"]), events["kick"])

    def test_steady_runs(self):
        beat = [round(10 + i * .46, 2) for i in range(8)]
        self.assertEqual(da.steady_runs(beat, []), set(beat))
        self.assertEqual(da.steady_runs(beat[1:4], [beat[0], beat[4]]), set(beat[1:4]))
        self.assertEqual(da.steady_runs(beat[2:3], beat[:2] + beat[3:]), set())   # one stray among snares
        self.assertEqual(da.steady_runs(beat[:4], []), set())
        self.assertEqual(da.steady_runs([1, 1.3, 2.1, 2.5, 3.6, 4.0], []), set())

    def test_adds_back_a_steady_clap(self):
        rng, y = np.random.default_rng(2), np.zeros(10 * 44100, dtype=np.float32)
        for i in range(16):
            a = int((1 + i * .5) * 44100)
            y[a:a + 2000] += (rng.normal(size=2000) * np.exp(-np.arange(2000) / 400)).astype(np.float32)
        none = {k: [] for k in da.DRUMS}
        got = da.missed_claps(y, y, none)
        self.assertGreaterEqual(len(got), 14)
        self.assertEqual(da.missed_claps(y, y, dict(none, kick=[[1 + i * .5, 1] for i in range(16)])), [])
        self.assertEqual(da.missed_claps(y * 0, y * 0, none), [])
        every = [[1 + i * .5, 1] for i in range(16)]
        self.assertEqual(da.missed_claps(y, y, dict(none, hats=every)), [])       # plain hi-hats
        self.assertGreaterEqual(len(da.missed_claps(y, y, dict(none, hats=every[::4]))), 12)

    def test_thousands_of_hits_are_quick(self):
        import time
        start = time.time()
        times = [round(i * .3, 2) for i in range(12000)]          # one hour
        self.assertEqual(len(da.steady_runs(times, [])), 12000)
        self.assertLess(time.time() - start, 5)

    def test_section_cuts(self):
        edge = np.full(9000, .001)
        edge[[500, 2000, 2200, 3500, 5000, 6500, 8000]] = [.4, .8, .5, .3, .6, .4, .7]
        self.assertEqual(da.section_cuts(edge), [500, 2000, 3500, 5000, 6500, 8000])   # 2200 is too close to 2000
        self.assertEqual(da.section_cuts(np.zeros(500)), [])

    @unittest.skipIf(importlib.util.find_spec("torch") is None, "Analysis Pack not active")
    def test_section_network_sizes(self):
        import torch
        path = os.path.join(tempfile.mkdtemp(), "net.pth")
        torch.manual_seed(0)
        with patch.object(torch, "load", lambda *a, **k: {"state_dict": None}), \
                patch.object(torch.nn.Module, "load_state_dict", lambda *a, **k: None):
            net = da.section_network(path)
        with torch.no_grad():
            for frames in (1, 5, 100, 6001):
                edge, name = net(torch.zeros(4, frames, 81))
                self.assertEqual((tuple(edge.shape), tuple(name.shape)), ((frames,), (frames, 10)))
                self.assertTrue(bool(torch.isfinite(name).all()))
            x = torch.rand(6500, 81)
            self.assertLess(float((net.embeddings(x) - net.embeddings.part(x)).abs().max()), 1e-4)

    def test_section_filters(self):
        bank = da.section_filterbank()
        self.assertEqual(bank.shape, (81, 1024))
        self.assertTrue(np.allclose(bank.sum(axis=1), 1))

    def test_silence_has_no_strength(self):
        events = da.hit_strengths(np.zeros(44100, dtype=np.float32), {"kick": [10, 99], "toms": []})
        self.assertEqual(events, {"kick": [[.1, .1], [.99, .1]], "toms": []})


if __name__ == "__main__":
    unittest.main()
