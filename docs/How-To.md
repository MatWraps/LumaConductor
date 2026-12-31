# LumaConductor field guide

[Downloads](../README.md) · [Quick start](LumaConductor-4.2.0-Quick-Start.pdf) · [Full illustrated guide](LumaConductor-4.2.0-User-Guide.pdf)

## Install and start

Use a desktop browser such as Chrome or Edge. On Windows, the Start menu shortcut launches the app in the background. Save your work and close the editor tab to finish. For diagnostics, run `Start.cmd debug` from the app folder. When using the diagnostic launcher, keep the console open while editing. If the tab closes, paste the local address printed in the console into your browser. Save your work and press Ctrl+C in the console to quit.

- **Windows x64** — Close earlier copies. Run the unsigned Setup file from the release you trust. Launch LumaConductor from Start. Python is included.
- **macOS** — Install [Python 3.10 or newer](https://www.python.org/downloads/macos/), unzip the download and open **Start LumaConductor.command**. This is a portable Python app without a signed Mac installer. To run from Terminal, open the extracted folder in Terminal and run `python3 prism.py`.
- **Linux** — Check `python3 --version` for 3.10 or newer. Extract the tar.gz, open a terminal inside the LumaConductor folder and run `sh start.sh`. Use your distribution's Python 3 package if needed.

## Choose a save location

Open **Settings → Save locations → Browse**. Select a drive or Home, open a folder, then click **Use this folder**. Use **Up** for the parent folder or type an existing full path and press **Go**. Filter narrows the current list. Click **Save** in Settings to apply your changes. Cancel leaves your previous selection intact.

For a new folder, type its full path directly in the Settings field and click Save. Changing a location leaves existing files where they are.

**xLights not found?** Open **Settings → xLights**. A green dot means LumaConductor found it. If not, on Windows click **Browse for xLights…** and choose xLights.exe in the folder where you installed xLights. On macOS and Linux, export an XSQ and open it in xLights yourself.

## Make a show in two minutes

1. Leave **Demo neighborhood** and **Neon Drift** selected. The timeline starts empty so you can build by hand.
2. Choose **Auto Generate → Main Stage → Generate 3 versions**. Press Space to play or pause. Compare A, B and C at the same moment. The demo yard includes spinners, snowflakes, a wreath, candy canes and a singing tree cutout. The cutout does not move its mouth.
3. Click a tree in the preview to target it. Drag an effect onto its timeline row. Click empty sky to return to the whole display.
4. For a second approach, [download Tree-Sampler.json](Tree-Sampler.json) with GitHub's Download raw file button. Save your first design, then use **Advanced → Load design** with the demo layout and recording to see ten tree effects.
5. Choose **Projects → Save snapshot**. Download a .luma copy to move the project between computers. It can contain your music and layout. Keep it out of public issue reports.

## Make the first take your own

- [Choose a genre, learn a reference and shape the ending](Auto-Generate-4.md)
- [Set up optional Deep Analysis](Deep-Analysis.md)
- [Route selected instruments](../Instrument%20Accents%20Guide.md)

## Try Luma AI on the demo

1. Open **Auto Generate**. Choose **Main Stage**, set **Energy** to **Expressive** and generate three versions. Play a chorus and compare the takes.
2. Return to **AI** and type **Make the trees a spinning galaxy**. Choose **Open Luma AI**. Keep **Free** selected for a first try. Set Target to Trees and select a section to narrow the request.
3. Choose **Preview changes**. Play the passage and switch between **Compare original** and **Show proposal**. Click a proposed layer to audition its start. Choose **Discard** or **Apply to timeline**. You can undo the applied change.
4. Try **Add slow gold ribbons to the trees**. Use the assistant for new layers or changes to existing unlocked overlays. Edit base scenes directly in the timeline.

### Which mode should I choose?

| Mode | What it does | What you need |
| --- | --- | --- |
| Free | Matches built-in commands, effects and themes offline | No account or API key |
| Local AI | Asks a model on your computer for an edit plan | Ollama running locally with the named model downloaded |
| Cloud AI | Asks OpenAI for an edit plan | Your own API key and a compatible model. API charges may apply |

AI Director uses built-in music analysis and choreography rules. Run it without a model or internet connection. Choreographer follows musical phrases. Quick Generate makes a simpler starting point.

**Cloud privacy.** Preview sends the typed request, section names and timings, anonymous target IDs, effect and palette choices and selected overlay settings. The app does not upload audio or layout files to the provider. Keep identifying details out of prompts. The app clears the key field when sending the request. Your device handles voice typing separately.

## Direct a transition

For a fast track, mark a build and a drop. Open AI Director, choose a Dance & Party profile and enable **Shape reveals on major transitions**. Look for reveals at qualifying drops and choruses after a build or break. The Director spaces them out and skips gentle profiles. Try **Slow & Gentle** for a ballad. Check suggested sound cues by ear and disable repetitive hits before generating.

For a precise effect, choose **Effects → Signature** and add a Square, Star, Triangle, Circle, Hexagon or Heart reveal as a layer above another effect. Use 100% strength for a black start. Set Turns, Width and Aspect to suit your layout. Export Exact for the rendered mask.

### Optional lyric cues

In AI Director, expand **Manual words and cues**. Enter one timed word per line, such as `0:08 bells` and `0:16 star`, or import a timed LRC file. These options work without additional software.

**Find lyric cues** uses an optional local English speech engine. Put a trusted whisper.cpp **whisper-cli** executable (**whisper-cli.exe** on Windows), its required libraries and the English small model named **small.en.bin** in **LumaConductor Library/Speech** under your home folder. On macOS and Linux the executable needs permission to run. These third-party files are separate downloads. Word times are estimates within transcribed segments. Listen and adjust the cues.

## Recolor the right props

- **Beginner** keeps the most common tools visible. Choose **Advanced** for detailed controls, tempo tools, library and video. Hide the sidebar for more space.
- **All props** lists the active models and their effects. Use **Jump to…** to find a prop or the main tracks. Click a prop to focus, then click empty preview space to return to the whole display.
- Click a clip and choose **Palette**, or click **Highlight** and drag over multiple clips. On the main tracks press **Palette**. On prop rows the picker opens when you release. Choose one listed effect or the entire selection. The selection includes every touched clip in full.
- Click the amber count to see which props share the effect. Choose one prop to make an independent edit or **Select shared effect** for the group. Undo before changing focus.

## Use your xLights display

Save the layout in xLights first. Choose **Layout → Import XML only** and select **xlights_rgbeffects.xml** in your show folder. On Windows you can also link your saved show for direct rendering. Check the prop list and tree orientation. Correct wiring in xLights, save and reimport before sequencing.

Load the recording, or choose **+ Animation** and set a duration and tempo for a silent sequence. Changing the layout or song can start a blank timeline, so save your work first.

## Match the music

- **Fix a misplaced drop.** Drag the boundary between sections. Hold Shift to ignore snapping. Double-click for exact times or select a section and press Delete to merge it. All three versions share the section map.
- **Vary the chorus.** In Auto Generate pick a style and palette for each section. Lock clips you want to preserve before regenerating. Try the same palette on both choruses and raise intensity for the second.
- **Check the show.** Click **Show check** for drops that land late, dead spots, fast flashing and unused props. Click a time to go there.

![Show check with every measurement passed](Show-Check.png)

- **Correct the beat.** Tap four steady beats or use ×2 or ÷2. Adjust Bass, Mid and Treble to emphasize different hits. Audio-driven effects need a recording.

## Edit the timeline

Use Ctrl + wheel to zoom and Shift + wheel to pan. Drag the divider above the timeline to give it more room, or press ⛶ at its top right to fill the browser window with it. **Show sidebar** brings the effects back there, and Esc returns. The ⛶ on the preview does the same for the preview, where Space plays and pauses. Move clips by dragging their bodies. Delete a selected clip to leave space for another. Ctrl+Z undoes a timeline edit.

Drag the upper corners of a clip for fades. Double-click for precise times, curves and motion speed. Try Half for two passes where you previously saw four. Use a crossfade between adjacent base scenes for continuous motion. Music-driven effects use the recording's timing.

## Take a sequence into xLights

1. Start with a short animation on a copy of your show. Keep physical output off during the first preview.
2. Choose **Export → Exact** for rendered RGB clips, **Exact by scene** for smaller editable sections of time, or **Editable** for native xLights effects that approximate the preview.
3. Open the exported XSQ in xLights with the matching layout. Keep the companion clips and audio in place. Home-folder exports use absolute paths. To move computers, reopen a .luma snapshot and export again on the destination.
4. Render and preview in xLights. Check the first beat, a transition, tree direction and the last fade. On Windows, **Send to xLights** and **FSEQ** require a linked saved show and installed xLights.

## Recover or report a problem

**Recover** looks for autosaves on this computer. Load the same layout and recording first. For a blank timeline, place an effect or generate a take. If you cannot see a prop, check mute, solo and the layout import report. For missing clips, check whether the export folder moved.

When reporting an issue, open **Settings → Problem report**, choose **Copy** and paste the text into your message. It leaves out names of songs, props, folders and people. Add the export mode and a short set of steps using the demo. Remove personal paths and identifying details from screenshots.

![Problem report ready to copy](Problem-Report.png)
