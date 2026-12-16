# LumaConductor field guide

[Downloads](../README.md) · [Quick start](LumaConductor-2.0-Quick-Start.pdf) · [Full illustrated guide](LumaConductor-2.0-User-Guide.pdf)

## Install and start

Use a desktop browser such as Chrome or Edge. Keep the console open while editing. If the tab closes, paste the local address printed in the console into your browser. Save your work and press Ctrl+C in the console to quit.

- **Windows x64** — Close earlier copies. Run the unsigned Setup file from the release you trust. Launch LumaConductor from Start. Python is included.
- **macOS** — Install [Python 3.10 or newer](https://www.python.org/downloads/macos/), unzip the download and open **Start LumaConductor.command**. This is a portable Python app without a signed Mac installer. To run from Terminal, open the extracted folder in Terminal and run `python3 prism.py`.
- **Linux** — Check `python3 --version` for 3.10 or newer. Extract the tar.gz, open a terminal inside the LumaConductor folder and run `sh start.sh`. Use your distribution's Python 3 package if needed.

## Make a show in two minutes

1. Leave **Demo neighborhood** and **Neon Drift** selected. The timeline starts empty so you can build by hand.
2. Choose **Auto Generate → Deep orbit → Generate 3 versions**. Press Space to play or pause. Compare A, B and C at the same moment.
3. Click a tree in the preview to target it. Drag an effect onto its timeline row. Click empty sky to return to the whole display.
4. For a second approach, [download Tree-Sampler.json](Tree-Sampler.json) with GitHub's Download raw file button. Save your first design, then use **Load design** with the demo layout and recording to see ten tree effects.
5. Choose **Projects → Save snapshot**. Download a .luma copy to move the project between computers. It can contain your music and layout. Keep it out of public issue reports.

## Use your xLights display

Save the layout in xLights first. Choose **Layout → Import XML only** and select **xlights_rgbeffects.xml** in your show folder. On Windows you can also link your saved show for direct rendering. Check the prop list and tree orientation. Correct wiring in xLights, save and reimport before sequencing.

Load the recording, or choose **+ Animation** and set a duration and tempo for a silent sequence. Changing the layout or song can start a blank timeline, so save your work first.

## Match the music

- **Fix a misplaced drop.** Drag the boundary between sections. Hold Shift to ignore snapping. Double-click for exact times or select a section and press Delete to merge it. All three versions share the section map.
- **Vary the chorus.** In Auto Generate pick a style and palette for each section. Lock clips you want to preserve before regenerating. Try the same palette on both choruses and raise intensity for the second.
- **Correct the beat.** Tap four steady beats or use ×2 or ÷2. Adjust Bass, Mid and Treble to emphasize different hits. Audio-driven effects need a recording.

## Edit the timeline

Use Ctrl + wheel to zoom and Shift + wheel to pan. Drag the divider above the timeline to give it more room. Move clips by dragging their bodies. Delete a selected clip to leave space for another. Ctrl+Z undoes a timeline edit.

Drag the upper corners of a clip for fades. Double-click for precise times, curves and motion speed. Try Half for two passes where you previously saw four. Use a crossfade between adjacent base scenes for continuous motion. Music-driven effects use the recording's timing.

## Take a sequence into xLights

1. Start with a short animation on a copy of your show. Keep physical output off during the first preview.
2. Choose **Export → Exact** for rendered RGB clips, **Exact by scene** for smaller editable sections of time, or **Editable** for native xLights effects that approximate the preview.
3. Open the exported XSQ in xLights with the matching layout. Keep the companion clips and audio in place. Home-folder exports use absolute paths. To move computers, reopen a .luma snapshot and export again on the destination.
4. Render and preview in xLights. Check the first beat, a transition, tree direction and the last fade. On Windows, **Send to xLights** and **FSEQ** require a linked saved show and installed xLights.

## Recover or report a problem

**Recover** looks for autosaves on this computer. Load the same layout and recording first. For a blank timeline, place an effect or generate a take. If you cannot see a prop, check mute, solo and the layout import report. For missing clips, check whether the export folder moved.

When reporting an issue, include the OS, browser, xLights version, export mode and a short set of steps using the demo. Remove personal paths and identifying details from screenshots.
