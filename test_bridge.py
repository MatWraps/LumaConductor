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

    def finds(self, records, chosen="", env=None):
        """installed() with a pretend registry; records maps a key ending to its value."""
        def registry(root, path, name="", view=0):
            if name == "DisplayName":
                return "xLights version 2026.23"
            return next((v for k, v in records.items() if path.endswith(k)), "")

        fake = SimpleNamespace(KEY_WOW64_64KEY=1, KEY_WOW64_32KEY=2)
        with (
            patch.object(bridge, "WINDOWS", True),
            patch.dict("sys.modules", winreg=fake),
            patch.object(bridge, "registry", registry),
            patch.object(bridge, "subkeys", return_value=["Other", "xLights_is1"]),
            patch.object(bridge.settings, "xlights_path", return_value=str(chosen)),
            patch.dict(bridge.os.environ, env or {}, clear=True),
        ):
            return bridge.installed()

    def program(self, folder):
        path = self.folder / folder / "xLights.exe"
        path.parent.mkdir(parents=True)
        path.write_bytes(b"")
        return path

    def test_finds_custom_installs(self):
        exe = self.program("My Lights, 2026/xLights")
        self.assertIsNone(self.finds({}))
        for records in (
            {"App Paths\\xLights.exe": f'"{exe}"'},
            {"xLights_is1": str(exe.parent)},
            {"open\\command": f'"{exe}" "%1"'},
            {"UserChoice": "Mine", "Mine\\shell\\open\\command": f'"{exe}" "%1"'},
            {".xsq": "xsq_auto_file", "xsq_auto_file\\shell\\open\\command": str(exe)},
        ):
            self.assertEqual(self.finds(records), exe)
        for command, expected in (
            (f'"{exe}.old" "%1"', None),
            (f"{exe}.old", None),
            ("xLights.exe", None),
            (f'"{exe.parent / "other.exe"}" "{exe}"', None),
            (f"{exe} %1", exe),
        ):
            self.assertEqual(self.finds({"open\\command": command}), expected)
        # A record left behind by an old install must not hide the real one.
        stale = str(self.folder / "gone")
        self.assertEqual(
            self.finds({"xLights_is1": stale, "open\\command": f'"{exe}" "%1"'}), exe
        )
        self.assertEqual(
            self.finds({}, env={"ProgramFiles": str(exe.parent.parent)}), exe
        )

    def test_chosen_program_wins_and_falls_back(self):
        mine, other = self.program("mine"), self.program("other")
        records = {"xLights_is1": str(other.parent)}
        self.assertEqual(self.finds(records, mine), mine)
        mine.unlink()
        self.assertEqual(self.finds(records, mine), other)
        wrong = self.folder / "other.exe"
        wrong.write_bytes(b"")
        self.assertIsNone(self.finds({}, wrong))

    def test_settings_choice(self):
        exe = self.program("picked")
        store = self.folder / "settings.json"
        with (
            patch.object(bridge.settings, "SETTINGS", store),
            patch.object(bridge, "WINDOWS", True),
            patch.object(bridge, "candidates", return_value=[]),
            patch.object(bridge, "file_version", return_value="2026.23"),
            patch.object(bridge, "pick", return_value=exe) as pick,
        ):
            self.assertEqual(bridge.program_status()["path"], "")
            seen = bridge.program_status("browse")
            self.assertEqual((seen["path"], seen["custom"]), (str(exe), True))
            # Saving other settings keeps the choice; cancelling changes nothing.
            bridge.settings.update_settings({"updates": {"check": False}})
            pick.return_value = None
            self.assertEqual(bridge.program_status("browse")["path"], str(exe))
            pick.return_value = self.layout
            with self.assertRaisesRegex(ValueError, "xLights.exe"):
                bridge.program_status("browse")
            self.assertEqual(bridge.installed(), exe)
            exe.unlink()
            self.assertEqual(bridge.program_status()["missing"], str(exe))
            self.assertFalse(bridge.program_status("auto")["custom"])
            with self.assertRaises(ValueError):
                bridge.program_status("C:/evil.exe")

    @unittest.skipUnless(bridge.WINDOWS, "Windows file picker")
    def test_only_one_picker(self):
        with bridge.PICKER:
            with self.assertRaisesRegex(ValueError, "already open"):
                bridge.pick("Choose xLights.exe", "xLights\0xLights.exe\0\0")

    def test_missing_program_says_what_to_do(self):
        job = SimpleNamespace(folder=self.folder)
        with patch.object(bridge, "installed", return_value=None):
            with self.assertRaisesRegex(ValueError, "Settings.*Browse"):
                bridge.deliver(job, self.token)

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
