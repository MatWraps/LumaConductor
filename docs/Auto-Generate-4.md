# Auto Generate in LumaConductor 4.2

## Make a first show

1. On Windows, open LumaConductor from the Start menu or double-click Start.cmd. Import your xLights layout and load the recording. Verify the BPM and the first beat. Use half or double tempo if the pulse feels wrong.
2. Open **Auto Generate**. Check the suggested **Music genre**. Auto estimates from attack density, rhythmic repetition and dynamics. It can confuse styles, especially on medleys, acoustic covers or live recordings. Choose a genre yourself to override it. Country is a manual choice.
3. Choose an **Occasion** for the colors. General follows the visual style. A single palette, favorites or a manual section override can take precedence.
4. Try **Main Stage** for a first pass. It switches to AI Director, enables coordinated props and recurring themes, and resets the nine choreography sliders. Choose it before applying a saved reference.
5. Preview the first verse and the loudest section. Generate three versions, then compare them in the editor. Save a project before editing.
6. Use Exact export to preserve masks and layers in xLights. Editable export approximates effects with native equivalents.

## Follow the music

**Auto Generate → Advanced → Show style → Direction → Follow the music** is on by default. A new look starts when instruments enter or leave, the energy shifts or a section begins. Bigger changes in the song make bigger changes in the lights. Brightness and speed follow how loud each part is.

![Show finish and Follow the music under Show style](Follow-the-Music.png)

- Run [Deep Analysis](Deep-Analysis.md) first for the best result. It lets each sound keep its own props.
- The kick starts on outlines, the snare on small props, the bass on the matrix, and voice and melody on the trees. Change this under **Instruments**.
- In a build the trees join one at a time. In quiet parts one tree carries the tune while the others glow.
- Take B changes less often and Take C more often.
- Movement, Effect frequency, Prop independence, Negative space, Musical response, Palette changes, House shapes and Finale strength still apply. Transition complexity does not.

The Slow & Gentle style, custom rotations and favorite effects use the earlier planner. Turn Follow the music off to use it for every style. It does not hear chord changes, or one melody instrument taking over from another.

## Show finish

**Show finish** sits next to it and is also on by default. Before a clear drop the lights go dark for a beat, or half a beat in slow songs, and the drop lands on time without a slow fade in. A chorus after a build keeps the trees, or the middle of the yard, lit. Trees mirror each other or move at their own pace, and the show ends dark. The dark beat before a drop is a **Blackout** clip that you can move, edit or delete. Gentle styles do not get one. Custom rotations and Favorite effects only skip Show finish.

## Check the show

Choose **Show check** above the preview. It lists drops that land on time, darkness before drops, dead spots, fast flashing, unused props, copied trees, brightness that follows the music and the ending. Only the rows that fit your show appear. Gentle shows have no drop rows, for example. Click a time to go there. After an edit the button reads **Check show**. Click it to measure again. It measures timing and light, not taste.

![Show check with every measurement passed](Show-Check.png)

## Keep a verse together

This section describes the earlier planner. Turn off **Follow the music** to use it.

In AI Director, choose **Music sections** and listen to Take A. Each detected verse keeps one background and lead effect while individual props answer the music. Stops and lyric cues can still interrupt it. Check the verse boundaries in the timeline if a section ends early. Takes B and C keep the shorter phrase changes. Explicit style overrides, custom rotations, favorite-only effects and Slow & Gentle keep their own arrangements.

With Sound Effects Intelligence enabled, a short opening build that swells into the first verse can keep the same lead and palette. The lights brighten through the swell and change at its peak. Electronic, Pop and Rock can align an automatic build-to-verse change with a nearby impact when volume and bass stay higher. House shapes can finish on that hit. Manual section timing and Deep Analysis timing take priority.

## Calm down a busy show

Open **Auto Generate → Advanced → AI Director → Choreography**. Start with **Movement** at 32. Lower it for slower, steadier effects, and lower **Effect frequency** for longer phrases. The rest of this section describes the earlier planner, with **Follow the music** off.

At 32, active phrases alternate with short holds and occasional solos. Lower it to keep the background steady more often. At zero the automatic background stays still. Individual performers, sound cues and **House shapes** can still move. Raise Movement to allow longer motion and faster prop effects. Use **Effect frequency** separately to change phrase length.

With coordinated props on, **Negative space** dims the background behind the lead. In an intro or break, the background follows the recorded volume. A solo by itself no longer blanks the other props. A musical stop can still go dark.

With Sound Effects Intelligence and Musical response enabled, AI Director looks for repeated bass swells in Electronic, Rock and Pop breaks. When it finds a series, it passes the lead between trees and the matrix, or uses other available props. The light rises toward each detected peak and falls away afterward. This estimates the timing of reverse-like sounds from their shape and can also respond to other rising sounds.

Matrix features alternate with accents on other groups. Generated sweep clips use **Single pass** so they travel once. Turn that off on a clip to loop it again. Generate a new take to hear and see the changes.

## Follow a repeating swell or a long build

This section describes the earlier planner. With **Follow the music** on, long builds can still get a Rising fill, whatever Anticipate and Movement are set to.

When the opening swell repeats in the first verse, AI Director compares the volume and bass contours around each likely beat. Matching sounds can pass the lead to another prop while the background holds its color. With coordinated props enabled, displays with six or more active props get up to four quieter partners for featured solos. **Negative space** adjusts their brightness.

With **Anticipate** enabled, a long break and build leading into a detected drop can add a **Sweep up** layer with **Rising fill** enabled. The leading edge climbs the whole layout once, leaving color below it. The layer reaches the top at the drop or chorus. Edit its light level or remove the layer to change only the climb. Movement at zero disables automatic climbs.

## Finish with sparkles

**Auto Generate → Advanced → AI Director → Sparkle ending** is on by default. AI Director adds a Starfall clip with **Twinkle only** enabled over the last uninterrupted musical phrase. The other lights stay visible behind the sparkles. With **Follow the music** off, they give way to the sparkles on a gentle fade. The lights fade before trailing silence, without adding time to the song.

To customize an ending, select its Starfall clip on the All track and adjust its light level, speed or duration. Delete it to recover the underlying effects. Very short endings, blocked Starfall, favorite-only effects and custom rotations can skip the clip.

## Teach it a reference

Open **My sequencing styles** on Overview. Select an XSQ, an FSEQ or a same-name pair. Name the measurements, choose Save, then Apply. Enable the palette checkbox to use the closest available palette across the show. Use a saved generator preset to remember your settings together.

An XSQ supplies model timing, effect lengths and overlapping entrances. Named Looks, Scenes or Phrases tracks are especially useful for sequences with rendered clips. An FSEQ provides sampled RGB brightness, lit area, motion, dominant hues and the change in brightness near the end. With both files, the rendered estimate of spatial variation takes precedence over shared XSQ starts. The app uses channel groups as a proxy for prop independence. It cannot identify exact physical props from an FSEQ alone.

For accent comparisons load the same audio first. The duration check cannot distinguish different recordings of equal length. Color estimates assume consecutive RGB channels. Reference files stay on your machine. Only the measured settings go into your library. This is a local preset system. It does not train a model or copy the old timeline.

XSQ limit 24 MB. FSEQ limit 150 MB. Use Python 3.14 or newer for Zstandard renders. Uncompressed and zlib renders work without Zstandard.

## Fine-tune the choreography

Under **Advanced → AI Director**, adjust movement, effect frequency, prop independence, negative space, palette changes, musical response, house shapes, transition complexity and finale strength. Use the AI Director method for these settings. Quick Generate can follow the music too, without these sliders. Silent animations use the earlier planner. Enable coordinated props for solos. Custom rotations and favorite-only effects limit automatic choices. Slow & Gentle keeps its special candlelight arrangement.

- Classical and Acoustic favor longer phrases, sustained peaks and no automatic glitch cues. A Crest marks a musical high point. Your own section labels remain intact.
- Electronic keeps detected drops and prioritizes kicks and bass. Rock and Pop favor chorus entries. The instrument choices are estimates with Basic timing. Run Deep Analysis to use detected parts, then assign them under Instruments.
- With Follow the music off, enable recurring themes to bring back a chorus opening with new answers. The final peak can add more support and a larger arrival.
- Choose alternating, inward or outward reveals. Set the shape to Diamond for a tilted square. Select an individual effect to edit origin, width, tilt, turns, echo and inward motion. Inward 1 contracts the boundary. Inward 0 expands it.
- A reveal leads into a musical arrival. Marked rests stay clear. A quiet style or a low freedom setting can suppress reveals.
- Try typing “Main Stage, electronic, New Year, inward diamond reveal, more solos, big finale” in Describe your show. Review the applied settings before generation. This field uses local keyword matching.

Try a gentle acoustic song and a dance remix with the same occasion. The palette can stay festive while phrase length and prop assignments change.
