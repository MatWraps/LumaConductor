"""Exercise the bridge without launching a GUI or accessing a real show."""

import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from types import SimpleNamespace
import bridge


class BridgeTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.folder = Path(temp.name)
        self.layout = self.folder / bridge.LAYOUT
        self.layout.write_text("<xrgb/>")
        with patch.object(bridge, "preference", return_value=str(self.folder)):
            self.token = bridge.connect("last")["link"]
        self.addCleanup(bridge.LINKS.pop, self.token, None)

    def test_hung_window_never_starts_playback(self):
        api = SimpleNamespace(IsHungAppWindow=lambda hwnd: True)
        process = SimpleNamespace(poll=lambda: None)
        with (
            patch.object(
                bridge.ctypes, "windll", SimpleNamespace(user32=api), create=True
            ),
            patch.object(bridge, "can_play", return_value=True),
            patch.object(bridge, "window_for", return_value=11),
            patch.object(bridge.subprocess, "Popen", return_value=process),
            patch.object(bridge.time, "sleep"),
        ):
            result = bridge.open_preview(
                Path("xLights.exe"), self.folder, self.layout, True
            )
            bridge.WINDOWS_OPENED.pop(result["preview"])
            self.assertIn("unconfirmed", result["note"])

    def test_failed_launch_reports_error(self):
        with (
            patch.object(
                bridge.ctypes, "windll", SimpleNamespace(user32=None), create=True
            ),
            patch.object(bridge, "window_for", return_value=None),
            patch.object(
                bridge.subprocess, "Popen", return_value=SimpleNamespace(poll=lambda: 1)
            ),
        ):
            with self.assertRaisesRegex(ValueError, "exited"):
                bridge.open_preview(
                    Path("xLights.exe"), self.folder, self.layout, False
                )

    def test_refresh(self):
        self.assertEqual(bridge.linked(self.token), self.folder)
        self.layout.write_text("<xrgb><models/></xrgb>")
        with self.assertRaisesRegex(ValueError, "changed"):
            bridge.linked(self.token)
        with patch.object(bridge, "preference", return_value=0):
            updated = bridge.connect("refresh", self.token)
        self.assertIn("<models/>", updated["xml"])
        self.assertEqual(bridge.linked(updated["link"]), self.folder)
        bridge.LINKS.pop(updated["link"])

    def test_output_and_bindings(self):
        keys = self.folder / "xlights_keybindings.xml"
        keys.write_text('<keys><keybinding keycode="SPACE" type="TOGGLE_PLAY"/></keys>')
        with patch.object(bridge, "preference", return_value=1):
            self.assertFalse(bridge.can_play(self.folder))
        with patch.object(bridge, "preference", return_value=0):
            self.assertTrue(bridge.can_play(self.folder))
            keys.write_text('<keys><keybinding keycode="SPACE" type="OTHER"/></keys>')
            self.assertFalse(bridge.can_play(self.folder))

    def test_render_and_update(self):
        job = SimpleNamespace(
            folder=self.folder, file=self.folder / "Revision.xsq", frames=80
        )
        with (
            patch.object(bridge, "installed", return_value=Path("xLights.exe")),
            patch.object(
                bridge, "open_preview", return_value={"preview": "new"}
            ) as gui,
            patch.object(
                bridge.subprocess, "run", return_value=SimpleNamespace(returncode=0)
            ) as run,
        ):
            with self.assertRaises(ValueError):
                bridge.deliver(job, self.token)
            gui.assert_not_called()
            header = bytearray(30)
            header[:4] = b"PSEQ"
            header[10] = 6
            header[14] = 80
            header[18] = 25
            job.file.with_suffix(".fseq").write_bytes(header)
            self.assertEqual(
                bridge.deliver(job, self.token, False, "old")["preview"], "new"
            )
            self.assertEqual(gui.call_args.args[-1], "old")
            self.assertIn("--headless", run.call_args.args[0])
            self.assertNotIn("-o", run.call_args.args[0])
            self.assertEqual(run.call_args.args[0][-1], str(job.file))
