"""Build the Windows x64 installer using Python and .NET Framework 4.x."""

import hashlib
import io
import os
from pathlib import Path
import subprocess
import sys
import tempfile
from urllib.request import urlopen
import zipfile

HERE = Path(__file__).resolve().parent
URL = "https://www.python.org/ftp/python/3.13.12/python-3.13.12-embed-amd64.zip"
SHA256 = "76f238f606250c87c6beac75dccd35ee99070a13490555936abb6cb64ecce3d0"
ASSETS = (
    "prism.py", "reference.py", "stage.js", "stage-ui.js",
    "version.py", "analysis_service.py", "deep_analyze.py", "analysis-pins.txt", "props.js",
    "composer.js", "composer.css", "deep-core.js", "deep.js", "corrections.js", "correct.js", "rules-core.js", "rules.js", "settings.js", "finish.js", "songmap.js", "follow.js", "showcheck.js", "check-ui.js", "report.js", "deep.css",
    "assistant.css", "assistant.js", "assistant.py", "planner.js",
    "director.js", "acoustics.js", "sound-cues.js", "speech_local.py",
    "lyric-scan.js", "signature.js", "profiles.js",

    "native.py",
    "app.js",
    "index.html",
    "style.css",
    "engine.js",
    "motion.js",
    "studio.js",
    "selection.js",
    "bridge.py",
    "conductor.js",
    "timeline.js",
    "library.js",
    "recovery.py",
    "native-effects.json",
    "main.js",
    "session.js",
    "tempo.js",
    "colors.js",
    "picker.js",
    "mega.js", "party.js",
    "sections.js",
    "fades.js",
    "recovery.js",
    "spatial.js",
    "workbench.js",
    "arrange.js",
    "projects.js",
    "cinema.js",
    "studio2.css",
    "quick.html",
    "vault.py",
    "guide.html",
    "README.md",
    "preview.png",
)


def build():
    runtime = (
        Path(sys.argv[1]).read_bytes()
        if len(sys.argv) > 1
        else urlopen(URL, timeout=60).read()
    )
    if hashlib.sha256(runtime).hexdigest() != SHA256:
        raise ValueError("Unexpected Python distribution checksum")
    compiler = (
        Path(os.environ["WINDIR"]) / "Microsoft.NET/Framework64/v4.0.30319/csc.exe"
    )
    output = Path.cwd() / "LumaConductor-4.3.0-Setup.exe"
    with tempfile.TemporaryDirectory() as temp:
        archive = Path(temp) / "bundle.zip"
        with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED) as z:
            with zipfile.ZipFile(io.BytesIO(runtime)) as source:
                for item in source.namelist():
                    z.writestr(item, source.read(item))
            for name in ASSETS:
                z.write(HERE / name, name)
        subprocess.run(
            [
                str(compiler),
                "/nologo",
                "/target:winexe",
                "/platform:x64",
                "/reference:System.IO.Compression.dll",
                "/reference:System.IO.Compression.FileSystem.dll",
                "/reference:System.Windows.Forms.dll",
                "/reference:Microsoft.CSharp.dll",
                f"/resource:{archive},bundle.zip",
                f"/out:{output}",
                str(HERE / "Setup.cs"),
            ],
            check=True,
        )
    print(output)


if __name__ == "__main__":
    build()
