# LumaConductor 4.2.0

Auto Generate now plans its shows from the recording itself, finishes them the way a careful sequencer would, and checks the result.

## Follow the music

New shows change where the song changes. It is on by default. Turn off **Follow the music** in Auto Generate for the old planner.

- A new look starts when instruments enter or leave, the energy shifts or a section begins. Long steady parts get a few smaller changes.
- Bigger changes in the music make bigger changes in the lights.
- Each sound keeps its own props all song. Out of the box the kick plays on outlines, the snare on small props, the bass on the matrix, and voice and melody on the trees. You can change this under instrument accents.
- Brightness and speed follow how loud each part is.
- In a build the trees join one at a time. In quiet parts one tree carries the tune while the others glow.

It works best after **Deep Analysis**. The Slow & Gentle style, your own effect rotation and favorite effects still use the old planner. It does not hear chord changes, or one melody instrument taking over from another.

## Show finish

New shows from Auto Generate get a last pass. It is on by default. Turn off **Show finish** in Auto Generate to skip it. Shows made from your own effect rotation or favorite effects are left alone.

- Before a drop, the house switches off from the outside in when there is room for it, then everything goes dark for one beat, or half a beat in slow songs. The drop lands on time without a slow fade in. A chorus after a build keeps the trees, or the middle of the yard, lit.
- Trees mirror each other or move at their own pace instead of showing three copies.
- When a verse or chorus comes back, the trees get a different look.
- Level meters stay off the trees, where they look like a bar graph.
- The show ends dark.
- Gentle styles, such as Slow & Gentle and Classic, get no blackouts before a drop. They can still go dark in the silence after the last note.

It works with ordinary clips and the show's own fade, so you can move, edit or delete everything it does. The new **Blackout** effect is also available for your own timelines.

## Show check

New shows with Show finish on are measured, and problems are repaired when a repair helps. Shows that keep locked layers, protected props or part of an earlier version are only checked when you ask. **Show check** lists what was measured: drops that land on time, dark before drops, dead spots, fast flashing, unused props, copied trees, brightness that follows the music, and the ending. Click a time to go there. After an edit, open it to check again. It measures timing and light, not taste.

Generating takes longer because of the check. A yard with 300,000 lights took about 25 seconds on our test computer.

## Exports

- **Editable** exports now carry brightness changes inside an effect, as xLights value curves. They are still an approximation. **Exact** remains the best match to the preview.
- Regenerating part of a show keeps brightness changes on the right beat.

## Demo yard

The demo has more of the props people own: spinners, snowflakes, a wreath, candy canes and a singing tree shape. The singing tree does not move its mouth to the words.

## Problem report

**Settings → Problem report** collects the version, system, xLights status, prop counts and recent errors in one text you can read and copy. It leaves out names of songs, props, folders and people. Nothing is sent.

## Guides

The user guide, quick start and GitHub guides are updated for 4.2. They have new screenshots and new pages for Follow the music, Show check, corrections and Settings.
