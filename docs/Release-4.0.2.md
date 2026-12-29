# LumaConductor 4.0.2

## More props

Layouts can now include xLights **Arches, Candy Canes, Icicles, Window Frames, Stars, Spinners, Circles, Wreaths and Spheres**. Earlier versions skipped them. Layered arches, alternate wiring, skew, start corners and direction are read from the layout.

If a prop still cannot be imported, a notice under the toolbar names it. Those props stay dark in the show. Cubes, channel blocks, DMX fixtures, props without RGB nodes, groups and submodels are not supported yet.

Trees and matrices with **Don't Zig Zag** turned on now follow the correct wiring.

**Existing projects:** open a project to use the props saved with its layout. Props that were skipped before join the show and follow effects aimed at the whole display, outlines or props. Turn any of them off in **Models**. Check the preview, then export again.

## Background work

- Closing the editor tab no longer stops an Analysis Pack install or a song analysis. Reopen LumaConductor to follow an install in progress.
- Letting the computer sleep no longer disconnects an open project.

## Deep Analysis

- If the graphics card is too new for the analysis tools or runs out of memory, the job retries on the processor. It takes longer but keeps instrument separation.
- The Analysis Pack installs a fixed set of tool versions. Existing installs keep working and do not need to be reinstalled.

Save your work and close the old app before updating. The installer is unsigned.
