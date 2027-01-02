# LumaConductor 4

Turn a song or silent animation into an editable xLights show. Import your layout, generate three takes and tune the timing, colors and movement on your own computer.

[What’s new in 4.3](docs/Release-4.3.0.md) · [4.2](docs/Release-4.2.0.md) · [4.1.1](docs/Release-4.1.1.md) · [4.1.0](docs/Release-4.1.0.md) · [4.0.3](docs/Release-4.0.3.md) · [4.0.2](docs/Release-4.0.2.md) · [What’s new in 4.0](docs/Release-4.md) · [Quick start](docs/LumaConductor-4.2.0-Quick-Start.pdf) · [All guides](docs/README.md)

![LumaConductor 4 running the included demo with the AI sidebar and timeline](preview.png)

## Download

| Platform | Download | Requirements |
| --- | --- | --- |
| Windows x64 | [Setup.exe](https://github.com/MatWraps/LumaConductor/releases/latest) | Includes Python, unsigned installer |
| macOS | [Portable ZIP](https://github.com/MatWraps/LumaConductor/releases/latest) | Python 3.10+, open Start LumaConductor.command |
| Linux | [Portable tar.gz](https://github.com/MatWraps/LumaConductor/releases/latest) | Python 3.10+, run `sh start.sh` after extraction |

[Installation and how-tos](docs/How-To.md) · [Two-page quick start](docs/LumaConductor-4.2.0-Quick-Start.pdf) · [Illustrated user guide](docs/LumaConductor-4.2.0-User-Guide.pdf) · [Tree sampler](docs/Tree-Sampler.json)

## Start with the music

Choose **Auto Generate → Main Stage**. Let Auto suggest a genre, choose an occasion for colors and compare three versions. Try the included demo before importing your display.

![Simple Auto Generate with the Main Stage profile](docs/Auto-Generate.png)

**Follow the music** changes the lights where the song changes. **Show finish** adds a dark beat before clear drops and ends the show dark. Both are on by default. [How they work](docs/Auto-Generate-4.md#follow-the-music)

![Show finish and Follow the music under Show style](docs/Follow-the-Music.png)

**Show check** lists what was measured, such as drops that land on time, dead spots and fast flashing.

![Show check with every measurement passed](docs/Show-Check.png)

**Advanced → AI Director** gives you separate controls for how often the effects change and how much they move. Use **My sequencing styles** to measure a reference XSQ or FSEQ. [Follow the Auto Generate walkthrough](docs/Auto-Generate-4.md).

![AI Director choreography controls and Sparkle ending](docs/AI-Director.png)

**Show rules** apply across the display. Feature selected props, control quiet sections and drops, limit white and block effects. Start with Balanced or save a custom rule set.

![Show Rules editor with the Balanced preset](docs/Show-Rules.png)

## Meet Luma AI

Try **Make the trees a spinning galaxy** with the included demo. Open **AI → Open Luma AI**, choose **Free** and preview the changes. Compare the proposed layers with the original before applying them. No account is required for the built-in commands.

![A proposed Luma AI edit on the demo trees, with individual layers ready to review](docs/Luma-AI.png)

**Three ways to edit.** Free uses offline command matching. Local AI uses a downloaded Ollama model. Cloud AI uses your own OpenAI API key and may incur charges. Cloud requests include your prompt and show metadata. Audio and layout files stay on your computer. [Setup and privacy details](docs/How-To.md#which-mode-should-i-choose)

### Fine-tune individual props

Switch between Beginner and Advanced, or hide the sidebar. Choose **All props → Highlight**, drag across effects and choose a palette. The amber count shows which props share an effect.

![Advanced workspace with individual prop rows](docs/Prop-Timeline.png)

[Walk through the new workflows](docs/How-To.md) · [Share feedback or report an issue](https://github.com/MatWraps/LumaConductor/issues/new)

## Optional Deep Analysis

Use **Music → Deep analysis** for local instrument separation, beat and section estimates, timed words and additional xLights timing tracks. The optional Analysis Pack downloads extra tools and models. Check the detected cues by ear, and choose **Correct…** to fix [sections and drum hits](docs/Deep-Analysis.md#correct-a-mistake). [Install and review the analysis](docs/Deep-Analysis.md) · [Route instrument accents](Instrument%20Accents%20Guide.md)

## What you can make

- Build scenes from 145 effects, including 180° and 360° trees, matrices, whole-house sweeps, and music-reactive layers. [See the 17 new Street party effects](docs/Street-Party.md).
- Match colors and styles to song sections. Save favorite palettes or sample colors from a photo.
- Drag clips, adjust fades and speed, lock a section, and regenerate around it.
- Save projects, recover local autosaves and record a preview video in a supported browser.

## xLights workflow

All platforms support saved layout XML import and XSQ export. **Exact** uses RGB clips for custom motion. **Editable** approximates effects with native xLights controls and carries brightness changes. Open and render the XSQ in xLights on Mac and Linux. Direct Send and FSEQ are Windows-only. Please report platform-specific issues with the browser, OS and xLights version.

Project snapshots and exports can include music, layout information and personal paths. Keep them private. LumaConductor is independent of xLights. Team palettes are unofficial color interpretations.



## Limits

Supports RGB Single Line, Poly Line, Custom (including compressed or sparse grids), standard Tree 180/360, horizontal/vertical matrices, Arches, Candy Canes, Icicles, Window Frames, Stars, Spinners, Circles, Wreaths and Spheres. After an import, a notice names any props that were left out. Custom snowflakes and other coro designs are classified by name and can be reassigned. Shadow models are skipped. Layout geometry approximates world positions, tree dimensions, depth, curved paths and rotations. Specialized strand patterns, groups, submodels and other native model types are outside this version. Glow is decorative. The demo star field is hidden for real layouts. Export renders all enabled nodes.

Audio limits are 150 MB and 30 minutes. Layout limits are 32 MB and 500,000 selected nodes. Props in other previews do not count. Export caps the base at 1,000 models, 1,000 scenes and 50,000 model-scene combinations. Use longer scenes for long songs. Test brightness and rapid changes before running a display.

## Development and packaging

The GitHub checks run the Python tests and validate a local server launch on Linux, Windows and macOS. The packaging checks also verify launcher permissions and compare packaged files with their sources. To build the portable downloads, run `python build_portable.py` from the repository root. The workflow only tests builds. It does not publish them.


Start from source with `python prism.py` on Python 3.10+. Run `python -m unittest -v` for exporter tests. Visit /test_engine.html on the local source server for client checks. Engine and motion cover geometry, effects and audio. Studio and app provide the browser controls. The Python server uses the standard library and native.py translates cues for editable output.

On 64-bit Windows, run `python build_windows.py` from a build folder using the script's full path. It downloads a checksum-pinned CPython 3.13.12 embeddable runtime from python.org or takes a local copy of that ZIP as the first argument. It uses the .NET Framework 4.x C# compiler and includes the runtime's LICENSE.txt. The resulting installer supports `--extract <new-folder>` to unpack without creating shortcuts. To remove a normal install, close the app and delete the Start menu shortcut and the Current folder under %LOCALAPPDATA%\LumaConductor. Exports remain separate.
