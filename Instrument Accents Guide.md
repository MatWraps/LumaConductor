# Instrument accents in LumaConductor 4

## First run

1. Save your project and [set up Deep Analysis](docs/Deep-Analysis.md).
2. Load your layout and music. Open Music → Deep analysis. Choose Analyze song if a saved analysis did not load. The timing refinements run when the analysis loads. You can reuse existing results.
3. Look at the meter, sections, builds and drops in the summary. Use the beat, bar and kick rows to compare an entrance with the recording. Treat the labels as estimates.
4. Open Auto Generate. Choose AI Director for returning musical themes and shape reveals. Choose **Advanced → Instruments**, enable coordinated props and look under **Instrument accents · Deep Analysis**.
5. Choose a density and destinations. Generate three versions and compare them. Use Undo generation to return to the previous design.

![Where each sound plays](docs/Instruments.png)

## Where sounds start

In 4.2 a new setup sends the kick to the outline, the snare to small props, the bass to the matrix, and melody and vocal phrases to the trees. Hi-hats start off. With **Follow the music** on, each sound keeps that home all song and rests when it stops playing.

## Try these combinations

| Control | Dance track | Slow Christmas vocal |
|---|---|---|
| Profile | Main Stage | Slow & Gentle |
| Creative Freedom | Expressive | Balanced |
| Accent density | Balanced | Sparse |
| Kick | Trees | Off |
| Snare | Outline | Off |
| Bass | Matrix | Off |
| Melody | Pass between trees | Pass between trees |
| Vocal phrases | Props or a specific matrix | A single star or snowflake |
| Hi-hats | Off or a small prop | Off |

Only destinations available in your active layout appear. The selector also includes individual models. Off skips extra clips for that instrument. Base effects and the Bass, Mid and Treble response controls remain independent. The generated design keeps its instrument selections. Custom rotations and favorite effects take priority over instrument accents.

## Timing and editing

- The editor follows detected beat times for snapping, beat-driven motion and Pulse timing export. Manually editing BPM or offset switches those functions to a constant grid. Restore the analyzed values to follow the recording again.
- The bar grouping menu uses performed bars. Splits within a musical section favor nearby bar starts. Entered cues and section edits still take priority.
- For a transition into a major drop, Director can start a shape in the preceding phrase. With **Follow the music** off, the incoming colors appear inside the shape. With it on, the shape's edge carries them. A rest before the entrance suppresses the lead-in.
- With **Follow the music** off, enable **Repeat musical themes** to reuse related visuals when a detected riff covers most of a phrase. **Sound Effects Intelligence** handles glitches separately. Review its suggested intervals before generating.
- With Follow the music on, sounds that share a prop can share one clip, and density sets how strongly the lights react to hits. With it off, extra clips start on lanes 21 through 26 for kick, snare, bass, melody, vocals and hi-hats respectively. Edit or delete them like other layers. In that mode the density setting limits how many accents are added. Strong events take priority.
- Quick Generate and Choreographer also support instrument accents. The shape options above belong to AI Director.

## Troubleshooting

If you cannot see Instrument accents, check that the song has finished Deep Analysis. Silent animations and the basic analyzer do not provide these instrument tracks. If the timing is wrong, compare the suggested drop with the kick and bass rows and adjust the music section boundary before generating again. The timing tracks preserve detected events separately from hand-edited sections.

Editable xLights effects approximate the preview. Use Exact export when matching the composited light output matters.
