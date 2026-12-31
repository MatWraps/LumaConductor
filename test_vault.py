import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import vault
from recovery import RecoveryStore
from native import CATALOG


class StudioTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.folder = Path(tmp.name)
        p = patch.object(vault, "ROOT", self.folder)
        p.start()
        self.addCleanup(p.stop)

    def test_generator_presets(self):
        item = {"controls": {"power": "85", "themes": True}, "palette": "Holly"}
        vault.options({"action":"saveGenerator","name":"Holiday","settings":item})
        self.assertEqual(vault.options({})["generatorPresets"]["Holiday"], item)
        with self.assertRaises(ValueError):
            vault.options({"action":"saveGenerator","name":"__proto__","settings":item})
        vault.options({"action":"deleteGenerator","name":"Holiday"})
        self.assertEqual(vault.options({})["generatorPresets"], {})

    def test_project(self):
        data = (
            json.dumps(dict(name="Night", format="Luma/2")).encode()
            + b"\n"
            + bytes(range(256))
        )
        key = vault.projects("save", data)["key"]
        self.assertEqual(vault.projects("list", b"")[0]["name"], "Night")
        self.assertEqual(vault.projects("open", key.encode()), data)
        with self.assertRaises(ValueError):
            vault.projects("open", b"../")

    def test_personal(self):
        req = dict(action="palette", name="My · Cherry", colors=["#eeff00"] * 5)
        vault.options(req)
        with self.assertRaises(ValueError):
            vault.options(req)
        self.assertEqual(vault.options({})["colors"][req["name"]], req["colors"])

    def test_recent(self):
        for i in range(20):
            vault.options(dict(action="recent", id=i))
        self.assertEqual(vault.options({})["recent"], list(range(19, 7, -1)))
        self.assertEqual(
            vault.options(dict(action="effects", id=91, active=True))["effects"], [91]
        )
        self.assertEqual(
            vault.options(dict(action="effects", id=91, active=False))["effects"], []
        )

    def test_history(self):
        store = RecoveryStore(self.folder)
        for i in range(3):
            store.request(
                dict(
                    action="write",
                    key="a" * 32,
                    session=dict(audio="song", layout="layout", takes=[i], active=0),
                )
            )
        prior = next(m for m in store.request(dict(action="list")) if m["history"])
        self.assertEqual(
            store.request(dict(action="read", key=prior["key"]))["takes"], [0]
        )

    def test_workspace(self):
        vault.options(dict(action="workspace", key="mode", value="full"))
        vault.options(dict(action="effects", id=126, active=True))
        self.assertEqual(vault.options({})["workspace"]["mode"], "full")
        self.assertIn(126, vault.options({})["effects"])
        with self.assertRaises(ValueError):
            vault.options(dict(action="workspace", key="other", value="bad"))

    def test_catalog(self):
        self.assertEqual(len(CATALOG), 128)
