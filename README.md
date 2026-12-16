# LumaConductor 2.0.1

Design an xLights show in your browser. Start with music or a silent animation, compare three generated takes, then tune individual props on a layered timeline. The editor runs locally on your computer.

![Demo neighborhood with illuminated trees and arches](preview.png)

## Downloads

| Platform | Download | Requirements |
| --- | --- | --- |
| Windows x64 | [Setup.exe](https://github.com/MatWraps/LumaConductor/releases/download/v2.0.1/LumaConductor-2.0.1-Setup.exe) | Includes Python, unsigned installer |
| macOS | [Portable ZIP](https://github.com/MatWraps/LumaConductor/releases/download/v2.0.1/LumaConductor-2.0.1-macOS.zip) | Python 3.10+, open Start LumaConductor.command |
| Linux | [Portable tar.gz](https://github.com/MatWraps/LumaConductor/releases/download/v2.0.1/LumaConductor-2.0.1-Linux.tar.gz) | Python 3.10+, run `sh start.sh` after extraction |

[Installation and how-tos](docs/How-To.md) · [Two-page quick start](docs/LumaConductor-2.0-Quick-Start.pdf) · [Illustrated user guide](docs/LumaConductor-2.0-User-Guide.pdf) · [Tree sampler](docs/Tree-Sampler.json)

**First show** — Keep the demo neighborhood and Neon Drift. Choose **Auto Generate → Deep orbit → Generate 3 versions** and press Space. Click a prop to edit it or click the sky to return to the whole display.

## What you can make

- Build scenes from 92 effects, including 180° and 360° trees, matrices, whole-house sweeps, and music-reactive layers.
- Match colors and styles to song sections. Save favorite palettes or sample colors from a photo.
- Drag clips, adjust fades and speed, lock a section, and regenerate around it.
- Save projects, recover local autosaves and record a preview video in a supported browser.

## xLights workflow

All platforms support saved layout XML import and XSQ export. **Exact** uses RGB clips for custom motion. **Editable** approximates effects with native xLights controls. Open and render the XSQ in xLights on Mac and Linux. Direct Send and FSEQ are Windows-only. Mac packaging still needs a test on Mac hardware.

Project snapshots and exports can include music, layout information and personal paths. Keep them private. LumaConductor is independent of xLights. Team palettes are unofficial color interpretations.



## Limits

Supports RGB Single Line, Poly Line, Custom (including compressed or sparse grids), standard Tree 180/360 and horizontal/vertical matrices. Custom snowflakes and other coro designs are classified by name and can be reassigned. Shadow models are skipped. Layout geometry approximates world positions, tree dimensions, depth, curved paths and rotations. Specialized strand patterns, groups, submodels and other native model types are outside this version. Glow is decorative. The demo star field is hidden for real layouts. Export renders all enabled nodes.

Audio limits are 150 MB and 30 minutes. Layout limits are 32 MB and 100,000 active nodes. Export caps the base at 1,000 models, 1,000 scenes and 50,000 model-scene combinations. Use longer scenes for long songs. Test brightness and rapid changes before running a display.

## Development and packaging

Start from source with `python prism.py` on Python 3.10+. Run `python -m unittest -v` for exporter tests. Visit /test_engine.html on the local source server for client checks. Engine and motion cover geometry, effects and audio. Studio and app provide the browser controls. The Python server uses the standard library and native.py translates cues for editable output.

On 64-bit Windows, run `python build_windows.py` from a build folder using the script's full path. It downloads a checksum-pinned CPython 3.13.12 embeddable runtime from python.org or takes a local copy of that ZIP as the first argument. It uses the .NET Framework 4.x C# compiler and includes the runtime's LICENSE.txt. The resulting installer supports `--extract <new-folder>` to unpack without creating shortcuts. To remove a normal install, close the app and delete the Start menu shortcut and the Current folder under %LOCALAPPDATA%\LumaConductor. Exports remain separate.

