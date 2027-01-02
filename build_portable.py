"""Build portable desktop downloads with only the editor and user resources."""
from pathlib import Path
import tarfile
import io
import zipfile
from build_windows import ASSETS, HERE

launcher = b"""#!/bin/sh
set -eu
cd "$(dirname "$0")"
if ! python3 -c 'import sys;sys.exit(sys.version_info < (3,10))' 2>/dev/null; then
    echo "LumaConductor needs Python 3.10 or newer. See https://www.python.org/downloads/"
    if [ -t 0 ]; then echo "Press Return to exit."; read -r answer || true; fi
    exit 1
fi
exec python3 prism.py "$@"
"""

def build():
    files = {name: (HERE/name).read_bytes() for name in ASSETS}
    files["Instrument Accents Guide.md"] = (HERE/"Instrument Accents Guide.md").read_bytes()
    for name in ("Auto-Generate.png", "Follow-the-Music.png", "Show-Check.png", "Correct-Analysis.png", "Instruments.png", "Problem-Report.png", "Show-Rules.png", "Deep-Analysis.md", "Release-4.md", "Release-4.0.1.md", "Release-4.0.2.md", "Release-4.0.3.md", "Release-4.1.0.md", "Release-4.1.1.md", "Release-4.2.0.md", "Release-4.3.0.md", "Street-Party.md", "Street-Party.png", "Auto-Generate-4.md", "README.md", "AI-Director.png", "Luma-AI.png", "Prop-Timeline.png", "How-To.md", "Tree-Sampler.json", "LumaConductor-4.2.0-User-Guide.pdf",
                 "LumaConductor-4.2.0-Quick-Start.pdf"):
        files["docs/"+name] = (HERE/"docs"/name).read_bytes()
    with zipfile.ZipFile("LumaConductor-4.3.0-macOS.zip", "w") as z:
        for name, data in {**files, "Start LumaConductor.command": launcher}.items():
            info = zipfile.ZipInfo("LumaConductor/"+name)
            info.create_system = 3
            info.external_attr = (0o100755 if name.endswith(".command") else 0o100644) << 16
            z.writestr(info, data, compress_type=zipfile.ZIP_DEFLATED)
    with tarfile.open("LumaConductor-4.3.0-Linux.tar.gz", "w:gz") as t:
        for name, data in {**files, "start.sh": launcher}.items():
            info = tarfile.TarInfo("LumaConductor/"+name)
            info.mode = 0o755 if name == "start.sh" else 0o644
            info.size = len(data)
            t.addfile(info, io.BytesIO(data))

if __name__ == "__main__":
    build()
