# LumaConductor 4.1.0

This release makes Deep Analysis hear drums and song sections better, and lets you fix what it gets wrong.

## Better Deep Analysis

- An AI drum model now finds kick, snare, hi-hats, cymbals and toms separately. Cymbals and Toms have their own rows and xLights timing tracks. Toms are the least reliable, so check them by ear.
- An AI model now names verses, choruses, intros and outros.
- Automatic accents in Auto Generate now follow the right instrument when a song has a deep analysis. Before, snare accents followed the hi-hats, melody and vocal accents followed the snare, and bass accents followed the kick.
- If the graphics card fails during these steps, the analysis continues on the processor.

The two new models, about 15 MB in total, download once when an analysis first needs them. You do not need to reinstall the Analysis Pack. Songs you analyzed before still open. Choose **Analyze again** to use the new detection.

## Correct the analysis

Choose **Correct…** next to **Analyze again**. Drag section edges, rename, split or merge sections, and add, move or delete drum hits. Corrections are saved for the song and stay when you analyze it again. Clips you already generated do not change.

## Fill the window

The ⛶ buttons on the preview and the timeline fill the browser window with either one. Press Esc to go back. If you are correcting, highlighting or have a prop selected, the first Esc ends that. The preview button no longer switches to full screen. Use your browser's own full screen for that, usually F11 on Windows and Linux.

The timeline also zooms in further on long songs.

## Good to know

The drum model is licensed for non-commercial use, and the section model should be treated the same way. LumaConductor downloads them and does not include them in its own files. [Credits and licenses](https://github.com/MatWraps/LumaConductor/blob/v4.1.0/docs/Deep-Analysis.md#credits)

The PDF guides still describe 4.0.0. The [online guides](https://github.com/MatWraps/LumaConductor/tree/v4.1.0/docs) are up to date.
