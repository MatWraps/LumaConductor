"""Verify the package contents and start the editor with no browser or show attached."""
from pathlib import Path
from urllib.request import urlopen
import os
import subprocess
import sys
import tarfile
import tempfile
import zipfile

from build_windows import ASSETS, HERE


def check(folder):
    for name in ASSETS:
        assert (folder / name).read_bytes() == (HERE / name).read_bytes(), name
    env = dict(os.environ, HOME=str(folder.parent), USERPROFILE=str(folder.parent))
    runtime = folder / "python.exe"
    if runtime.exists():
        cmd = [str(runtime), "prism.py"]
    elif os.name == "nt":
        cmd = [sys.executable, "prism.py"]
    else:
        launcher = "Start LumaConductor.command" if sys.platform == "darwin" else "start.sh"
        cmd = ["sh", launcher]
    server = subprocess.Popen([*cmd, "--no-browser"], cwd=folder, env=env,
                              stdout=subprocess.PIPE, text=True)
    try:
        address = server.stdout.readline().strip().split()[-1]
        assert address.startswith("http://127.0.0.1:")
        for name in ("", "assistant.js", "signature.js", "guide.html"):
            with urlopen(address + name, timeout=8) as response:
                assert response.read() == (folder / (name or "index.html")).read_bytes()
    finally:
        server.terminate()
        server.wait(timeout=10)


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as temp:
        root = Path(temp)
        with zipfile.ZipFile("LumaConductor-3.0.0-macOS.zip") as z:
            assert z.testzip() is None
            assert (z.getinfo("LumaConductor/Start LumaConductor.command").external_attr >> 16) & 0o111
            z.extractall(root / "mac")
        with tarfile.open("LumaConductor-3.0.0-Linux.tar.gz") as t:
            assert t.getmember("LumaConductor/start.sh").mode & 0o111
            t.extractall(root / "linux", filter="data")
        for platform in ("mac", "linux"):
            folder = root / platform / "LumaConductor"
            if os.name == "nt" or (sys.platform == "darwin") == (platform == "mac"):
                check(folder)
        if os.name == "nt":
            exe = Path("LumaConductor-3.0.0-Setup.exe").resolve()
            subprocess.run([str(exe), "--extract", str(root / "win")], check=True, timeout=45)
            check(root / "win")
    print("Package smoke tests passed.")
