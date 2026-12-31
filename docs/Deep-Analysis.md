# Deep Analysis and Show Rules

## Analyze a song

1. Import your layout and load the exact version of the song you will play. Save a snapshot first.
2. Open **Settings** and choose folders for the Analysis Pack and saved analyses. Allow several GB of free space. A first install downloads external Python packages and models. Performance and GPU support vary by system.
3. Open **Music → Deep analysis → Install Analysis Pack**. Once installed, choose **Analyze song**. Processing happens on this computer. You can keep using the standard analysis without installing the pack.
4. Review the marked beats, bars and sections in the timeline. Listen to the first beat, a quiet passage and a drop. Drag a boundary to correct it, or restore detected sections. Manually changing BPM or offset replaces variable timing with a constant grid.
5. In **Auto Generate → Advanced → Instruments**, choose a low density first. The kick starts on the outline, the snare on small props, the bass on the matrix, and voice and melody on the trees. Change one at a time and compare the same section.

   ![Where each sound plays](Instruments.png)

6. Review suggested words and sound cues. Disable mistakes, especially overlapping hits. For a live performance or medley, verify section labels and downbeats by ear.
7. Choose timing tracks in Export. Open the XSQ in xLights to inspect the timing marks. Keep any accompanying clips with the sequence.

Drum hits come from an AI drum model that tells kick, snare, hi-hats, cymbals and toms apart. It is under 4 MB and downloads once. Tom hits are the least reliable, so check them by ear. Saved analyses from an earlier version still open. Choose **Analyze again** to use the new drum detection.

### Correct a mistake

Choose **Correct…** next to **Analyze again**. A toolbar appears above the timeline, and the analysis rows become editable.

![Correct mode with the timeline filling the window](Correct-Analysis.png)

- **Sections:** drag an edge to move it. It snaps to the beat, and Shift turns that off. Double-click a section to rename it or type exact times. **Split at playhead** cuts one in two. **Merge into previous** removes a section and gives its time to its neighbor.
- **Drum rows:** click a hit, or drag from an empty spot across several, then press Delete. Drag a single hit to move it. Double-click an empty spot to add one. It snaps to the strongest drum sound close by, and Shift turns that off. Zoom in first with Ctrl + wheel. Turn on more rows under **Timeline rows**.
- The Hi-hats row includes cymbals. Correcting the Cymbals row changes both.

Corrections save on their own and belong to the song, not the project. They come back whenever you open the same audio file, and **Analyze again** keeps them. They change the lights, new Auto Generate shows and exported timing tracks. Clips you already generated stay as they are. If you edited sections in the show's Music row, that row keeps its own edits. **Reset all** removes every correction for the song. Corrections are stored in your saved analyses folder, so copy that folder if you move to another computer.

If separation or tracking is unavailable, check the analysis messages for fallback results. Reuse the saved analysis for the same audio. Changing the recording can move every cue.

### Credits

Drum detection uses the ADTOF model by M. Zehren, M. Alunno and P. Bientinesi ([project](https://github.com/MZehren/ADTOF), [paper](https://doi.org/10.3390/signals4040042)), converted to PyTorch by [Xavier Riley](https://github.com/xavriley/ADTOF-pytorch). The model is licensed [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) for non-commercial use. LumaConductor downloads it to your computer and does not include it in its own files.

Verse, chorus, intro and outro names use the All-In-One model by Taejun Kim and Juhan Nam ([project](https://github.com/mir-aidj/all-in-one), [paper](https://arxiv.org/abs/2307.16425)). Its code is MIT licensed, copyright (c) 2023 Taejun Kim. The author's [model page](https://huggingface.co/taejunkim/allinone) lists the model files as MIT, while a later [fork](https://github.com/openmirlab/all-in-one-infer) lists them as CC BY-NC-SA 4.0, so treat them as non-commercial. LumaConductor downloads them to your computer (11 MB) and does not include them in its own files. Builds, drops and silences are found by LumaConductor.

## Set a house style

Open **Design → Show rules → Edit**. Try Balanced, Headliner or Ambient. Feature one prop group and lower Everything else. Play a quiet line and the first strong hit. Adjust the quiet level, pre-drop clearance, recovery and white limit. Save a named copy. Use Off to compare.

![Show Rules on the demonstration layout](Show-Rules.png)

Rules affect preview and exact output. Editable XSQ approximates dynamic settings. Blocking an effect applies to newly generated shows. Use Download to share to exchange rule sets with another user.

## Keep control of your files

Settings manages export and project folders as well as analysis storage. Update checks contact GitHub and can be switched off. The optional AI services have separate settings. Review [privacy and setup](How-To.md#which-mode-should-i-choose) before enabling cloud editing.
