# LumaConductor 4.0.0

Version 4 gives AI Director more control over when a show changes, which props take the lead and how a song ends. You can start with the built-in demo, compare three takes and edit individual layers. The default workflow runs locally without an account or API key.

**First try** — Open **Auto Generate**, choose **Main Stage**, leave **Music genre** on Auto and select **Generate 3 versions**. Compare one verse, a build and the ending. Save a snapshot in **Projects** before experimenting.

## New since 3.0.0

### Auto Generate and AI Director

- Simple mode puts the song, genre, occasion, style cards, energy, colors and show plan together. Advanced mode groups music, styles, colors, sections, instruments, direction and rules. Audition a passage, save presets and reuse a brief.
- Choose Electronic, Rock, Pop, Classical, Country, Jazz & Swing, Cinematic or Acoustic. Auto estimates the genre. Choose an occasion separately for Christmas, Halloween, New Year, patriotic displays or weddings.
- Main Stage coordinates the whole display. Nine controls adjust movement, effect frequency, prop independence, negative space, palette changes, musical response, house shapes, transition complexity and finale strength.
- **My sequencing styles** learns pacing, brightness and other measurable preferences from a local XSQ, FSEQ or matching pair. Apply the saved settings to another recording. This creates a reusable preset without training a model or copying the old show.
- Take A holds a visual theme through verses while props answer individual hits. AI Director can recognize recurring opening swells, shift the lead on matching sounds, find the accent before a break and align a return with rising bass and volume. Other takes offer different pacing.
- Soloists get quieter partners on larger layouts. Matrix effects have their own entrances and rests. The house can stay softly lit behind a featured prop. Repeated swells in breaks can pass the spotlight around the display.
- Whole-house shapes can expand or contract and finish on the hit. Adjust direction, tilt, turns, origin, echo and width. Timed stops and manual section choices take priority.

### Effects and endings

- Generated sweeps can make a single pass. Silk adds a steady color wash with optional drift. Movement and effect frequency are independent.
- **Rising fill** climbs from ground level through the layout during long builds. The editable layer reaches the top before the drop or chorus.
- **Sparkle ending** adds a fading Starfall layer. It can take over a soft ending or leave the final hit visible. Turn it off in Advanced → AI Director.
- **Comet trails** replaces Hourglass fan. Existing designs using that effect slot will look different. Keep a backup of earlier projects and renders.

### Optional Deep Analysis

- Install the Analysis Pack from Music → Deep analysis. It downloads additional software and models and analyzes recordings locally. Results are cached. The pack is optional and separate from the app downloads.
- Review estimated sections, tempo changes, beats, downbeats, instrument attacks, vocals, lyrics, key changes and repeating motifs. Results vary with the recording, installed models and language. Review lyric and sound cues before generating.
- Route kick, snare, hi-hat, bass, melody and vocal accents to prop groups or individual models. Set density, inspect timeline rows, restore detected sections and export available analysis timing tracks to xLights.
- Performed beats and bars can drive snapping and motion. Manual BPM and offset edits switch to a fixed grid.

### Show Rules, settings and launch

- Feature selected props, shape quiet passages, clear space before drops, settle after hits, manage silence, limit white, fine-tune fades and block unwanted effects. Save, share or import rules.
- Choose locations for projects, exports, cached analyses and the Analysis Pack. Check GitHub for updates in Settings and control automatic checks.
- The Windows Start menu launcher now runs without a persistent console. Save work before closing the tab. The local helper exits after the last tab closes and idle work clears.
- Updated screenshots, quick start, illustrated manual, Auto Generate walkthrough and instrument routing examples.

## Downloads and compatibility

Zstandard-compressed FSEQ reference imports require Python 3.14 or later. The bundled Windows runtime is Python 3.13. Use an XSQ, uncompressed FSEQ or zlib FSEQ with the installer.

Save a backup before upgrading. Windows x64 includes Python. The installer is unsigned. macOS and Linux need Python 3.10 or newer. Extract the complete archive before launching. XSQ export is available on all three platforms. Windows also offers direct xLights integration and FSEQ rendering. Exact export preserves custom visuals through accompanying clips. Editable export approximates effects with native xLights settings.

Free Luma AI commands work offline. Local AI uses Ollama. Optional Cloud AI sends prompts and show metadata to the provider and requires a separately billed API key. No paid service is needed to generate a show.

[Read the guides](https://github.com/MatWraps/LumaConductor/tree/v4.0.0/docs) · [Report an issue](https://github.com/MatWraps/LumaConductor/issues)
