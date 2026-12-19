import {
  analyze,
  parseLayout,
  prepare,
  palettes,
  timeline,
  fx,
  presets,
  sin,
  TAU,
} from "./engine.js";
import {
  score,
  paint,
  musicalMap,
  detectHits,
  hitBoost,
  validMix,
} from "./motion.js";
import { palettePlan, sectionGrid, splitCues } from "./conductor.js";
import { matchModels, remapDesign, validatedPreset } from "./library.js";

const results = document.getElementById("results");
function assert(ok, what) {
  if (!ok) {
    results.textContent = "Failed: " + what;
    throw Error(what);
  }
}
const layout = parseLayout(
  "<xrgb><models>" +
    '<model name="Strip" DisplayAs="Single Line" NodesPerString="4" Dir="R" X2="9"/>' +
    '<model name="Pole" DisplayAs="Custom" CustomWidth="2" CustomHeight="2" CustomModel="2,4;1,5"/>' +
    '<model name="Tree" DisplayAs="Custom" CustomWidth="3" CustomHeight="2" Depth="3" CustomModelCompressed="2,1,0,1;1,0,1,1;"/>' +
    '<model name="Mirror" ShadowModelFor="Tree" DisplayAs="Custom"/>' +
    '<model name="Other" DisplayAs="Arches"/></models></xrgb>',
);
assert(layout.skipped.length === 2, "skipped models");
assert(prepare(layout.models).pts.length === 10, "active pixels");
assert(layout.models[0].points[0].x === 0, "visual line order");
assert(
  layout.models[1].points.map((p) => p.v).join() === "0,1,1,0",
  "serpentine and gaps",
);
assert(layout.models[2].points[1].u === -1, "cone projection");
const viewTest = parseLayout(
  '<xrgb><settings><LayoutMode3D value="1"/><previewWidth value="800"/><previewHeight value="400"/></settings>' +
    '<Viewpoints><DefaultCamera3D distance="-500" zoom="1" angleX="0" angleY="0"/></Viewpoints>' +
    '<models><model name="Depth" DisplayAs="Single Line" NodesPerString="2" X2="0" Z2="250" WorldPosX="50"/></models></xrgb>',
);
const [nearA, nearB] = viewTest.models[0].points.map(
  (p) => viewTest.view.project(p)[0],
);
assert(nearB > nearA && nearA > 400, "saved camera and Z perspective");
const panels = parseLayout(
  "<xrgb><models>" +
    '<model name="Fir" DisplayAs="Tree 360" parm1="2" parm2="8" parm3="2" Dir="L" StartSide="B"/>' +
    '<model name="Half" DisplayAs="Tree 180" NumStrings="2" NodesPerString="8" StrandsPerString="2"/>' +
    '<model name="Panel" DisplayAs="Horiz Matrix" parm1="2" parm2="8" parm3="2" Dir="R" StartSide="T"/>' +
    '<model name="Snowflake" DisplayAs="Custom" CustomWidth="2" CustomHeight="2" CustomModel="2,4;1,3"/></models></xrgb>',
).models;
assert(
  panels.map((m) => m.role).join() === "Tree 360,Tree 180,Matrix,Snowflake",
  "role detection",
);
assert(
  panels[0].points[4].v === 1 && panels[0].points[7].v === 0,
  "strand return",
);
const panel = panels[2];
assert(panel.points[0].row === 3 && panel.points[0].col === 3, "top right");
prepare(panels);
const conf = {
  bpm: 120,
  offset: 0,
  fade: true,
  intensity: 90,
  colors: palettes.Aurora,
  palette: "Aurora",
  bars: 1,
  effects: [0],
  clips: [
    {
      start: 0,
      end: 20,
      target: "@Panel",
      blend: "Replace",
      speed: 1,
      opacity: 100,
      effect: 10,
      lane: 1,
    },
  ],
};
const env = new Float32Array(1200).fill(0.3);
const mix = score(timeline(12, conf, env), { env }),
  base = timeline(12, conf, env);
for (const m of panels)
  for (const f of [10, 25]) {
    const a = new Uint8ClampedArray(3 * m.points.length),
      b = a.slice();
    paint(m, f, mix, a);
    paint(m, f, base, b);
    assert(
      a.some((x, i) => x !== b[i]) === (m === panel && f === 10),
      "targeting and timing",
    );
  }
for (let i = 0; i < fx.length; i++) {
  const cfg = {
    bpm: 137,
    offset: 110,
    fade: true,
    intensity: 90,
    colors: palettes.Aurora,
    palette: "Aurora",
    bars: 1,
    effects: [i],
    cycle: true,
  };
  const show = timeline(17, cfg, new Float32Array(1700).fill(0.5));
  assert(show.scenes.at(-1).end === 680, "last scene");
  for (const m of layout.models) {
    const a = new Uint8ClampedArray(m.points.length * 3);
    paint(m, i>=121&&i<=126?show.scenes[0].end-2:10, show, a);
    assert(
      a.some((x) => x > 0),
      fx[i] + " output",
    );
    paint(m, 679, show, a);
    assert(
      a.every((x) => x === 0),
      fx[i] + " fade",
    );
  }
}
const gaps = score(
  timeline(
    12,
    {
      ...conf,
      arrangement: [
        { end: 80, source: 0 },
        { end: 160, source: 1, empty: true },
        { end: 480, source: 2 },
      ],
      clips: [
        {
          start: 80,
          end: 160,
          target: "All",
          except: ["Fir"],
          effect: 0,
          opacity: 100,
          speed: 1,
          blend: "Screen",
          lane: 1,
        },
      ],
    },
    env,
  ),
  { env },
);
for (const m of panels) {
  const pixels = new Uint8ClampedArray(m.points.length * 3).fill(255);
  paint(m, 90, gaps, pixels);
  assert(
    pixels.some((v) => v > 0) === (m.name !== "Fir"),
    "base gap with targeted layer removal",
  );
}
{
  const analyze = (rms) =>
    musicalMap(
      { frames: rms.length, step: 20 },
      { rms, bass: rms, treble: rms },
    );
  const test = analyze(
    Float32Array.from({ length: 960 }, (_, i) =>
      i < 213 || (i >= 449 && i < 694) ? 0.02 : 0.5,
    ),
  );
  const impacts = test.cues.filter((q) => q.label === "Drop");
  assert(
    impacts.length === 2 &&
      Math.abs(impacts[0].start - 213) <= 1 &&
      Math.abs(impacts[1].start - 694) <= 1,
    "off-grid drops",
  );
  assert(
    test.cues.some(
      (q) => q.label === "Break" && Math.abs(q.start - 449) <= 1 && q.end > 510,
    ),
    "break",
  );
  assert(
    test.intensity[510] < 0.3 * test.intensity[325] && test.attack[694] > 0.8,
    "quiet contrast and attack",
  );
  for (const level of [0, 0.2]) {
    const even = analyze(new Float32Array(960).fill(level));
    assert(
      !even.cues.some((q) => q.label === "Drop"),
      "no false drop on constant audio",
    );
    if (!level)
      assert(
        even.intensity.every((v) => v === 0),
        "silent passage",
      );
  }
}
for (const style of Object.keys(presets)) {
  const parts = [
    "Verse",
    "Break",
    "Build",
    "Drop",
    "Chorus",
    "Break",
    "Chorus",
  ].map((label) => ({ label }));
  const varied = palettePlan(parts, style, "vary"),
    fixed = palettePlan(parts, style, "repeat");
  assert(
    varied.every((p, i) => palettes[p.pick] && p.pick !== varied[i - 1]?.pick),
    "distinct section colors",
  );
  assert(
    varied[4].pick !== varied[6].pick && varied[6].name === "Chorus 2",
    "returning chorus",
  );
  assert(
    fixed[4].pick === fixed[6].pick && fixed[1].pick === fixed[5].pick,
    "recurring colors",
  );
  assert(
    palettePlan(parts, style, "single").every((p) => p.pick === null),
    "inherit show colors",
  );
}
{
  const tree = (name, x) => ({
    name,
    x,
    y: 1,
    role: "Tree 360",
    nodes: 100,
    enabled: true,
  });
  const source = [tree("Birch", 20), tree("Cedar", 0)];
  const to = [
    tree("Pine", 0),
    tree("Fir", 80),
    { name: "Sign", role: "Matrix", enabled: true },
  ];
  const mapping = matchModels(source, to);
  assert(
    mapping.get("Pine") === "Cedar" &&
      mapping.get("Fir") === "Birch" &&
      !mapping.has("Sign"),
    "match by position and role",
  );
  const mapped = remapDesign(
    {
      models: source,
      clips: [{ target: "@Cedar" }, { target: "All", except: ["Birch"] }],
    },
    to,
    mapping,
  );
  assert(
    mapped.clips[0].target === "@Pine" && mapped.clips[1].except[0] === "Fir",
    "remap exclusions",
  );
  let refused = false;
  try {
    validatedPreset({
      name: "bad",
      format: "LumaConductor/1",
      kind: "Section",
      layers: [{ effect: 99 }],
    });
  } catch (e) {
    refused = true;
  }
  assert(refused, "preset validation");
}
{
  const song = {
    frames: 400,
    step: 20,
    offset: 5,
    sections: [
      { start: 0, end: 154, label: "Build" },
      { start: 154, end: 201, label: "Drop" },
      { start: 201, end: 400, label: "Break" },
    ],
  };
  const grid = sectionGrid(song, 2);
  assert(
    grid.length === 3 && grid[0].end === 165 && grid[2].end === 400,
    "bar offset and partial ending",
  );
  const cuts = splitCues(song.sections, grid);
  assert(
    cuts.every(
      (c, i) => c.start === (cuts[i - 1]?.end || 0) && c.end > c.start,
    ) && cuts.at(-1).end === 400,
    "no gaps",
  );
  assert(
    cuts[1].start === 154 &&
      cuts[2].origin === cuts[1].origin &&
      cuts[2].start === 165,
    "preserve off-grid drop",
  );
  const music = sectionGrid(song, 0);
  music[0].style = "Winter";
  music[1].style = "Rave";
  const colors = palettePlan(music, "Classic", "repeat");
  assert(
    colors[0].pick === "Aurora" && colors[1].pick === "Supernova",
    "styles drive palettes",
  );
}
{
  const rate = 44100,
    channels = [new Float32Array(4 * rate), new Float32Array(4 * rate)];
  for (let i = 0; i < 3 * rate; i++) {
    const t = i / rate,
      f = [70, 800, 7000][Math.floor(t)];
    if (t % 1 < 0.7) channels[1][i] = 0.6 * sin(TAU * f * t);
  }
  const hits = detectHits(
    {
      sampleRate: rate,
      numberOfChannels: 2,
      getChannelData: (i) => channels[i],
    },
    160,
  );
  hits.forEach((band, k) => {
    assert(
      band[k * 40] > 0.9 && band[k * 40 + 20] === 0,
      "attack and decay " + k,
    );
    for (let j = 0; j < 3; j++)
      if (j !== k) assert(band[j * 40] < 0.1, "band selectivity");
  });
  assert(
    hitBoost(hits, [0, 0, 0], 0) === 1 && hitBoost(hits, [100, 0, 0], 0) > 1.8,
    "boost controls",
  );
  assert(
    validMix([0, 45, 100]) && !validMix([0, NaN, 0]) && !validMix([0, 0, 101]),
    "mix validation",
  );
}
{
  const drum = new Float32Array(80000),
    silent = drum.slice();
  for (let i = 0; i < drum.length; i += 4800) drum.fill(1, i, i + 100);
  const estimate = (left, right) =>
    analyze({
      numberOfChannels: 2,
      sampleRate: 8000,
      duration: 10,
      getChannelData: (i) => (i ? right : left),
    });
  const right = estimate(silent, drum),
    left = estimate(drum, silent);
  assert(
    right.bpm === left.bpm && Math.abs(right.bpm - 100) < 1 && right.env[0] > 0,
    "stereo beat detection",
  );
}
import { ramp, fitFade } from "./fades.js";
{
  const envelope = { rise: 20, fall: 20, curve: "linear" };
  const build = (patch) =>
    score(timeline(12, { ...conf, fade: false, clips: [], ...patch }, env), {
      env,
    });
  function sample(show, frame) {
    const rgb = new Uint8ClampedArray(panel.points.length * 3);
    paint(panel, frame, show, rgb);
    return rgb;
  }
  const equals = (a, b, weight) =>
    a.every((v, i) => Math.abs(v - b[i] * weight) <= 1);
  const normal = build({});
  const faded = build({
    edits: { 0: { effect: 0, palette: "Aurora", fades: envelope } },
  });
  for (const [f, w] of [
    [0, 0],
    [10, 0.5],
    [20, 1],
    [59, 1],
    [69, 0.5],
    [79, 0],
  ])
    assert(equals(sample(faded, f), sample(normal, f), w), "scene fade " + f);
  const top = build({
    clips: [{ ...conf.clips[0], end: 80, fades: envelope }],
  });
  for (const f of [0, 79])
    assert(
      equals(sample(top, f), sample(normal, f), 1),
      "transparent Replace layer",
    );
  const master = build({ masterFade: envelope, clips: conf.clips });
  for (const f of [0, 479])
    assert(!sample(master, f).some(Boolean), "master blackout");
  const cross = build({
    effects: [0, 7],
    edits: {
      1: { effect: 7, palette: "Aurora", fades: { ...envelope, cross: true } },
    },
  });
  const old = build({ bars: 2 }),
    next = build({ effects: [0, 7] });
  const a = sample(old, 90),
    b = sample(next, 90),
    blend = sample(cross, 90);
  assert(
    a.some((v, i) => v !== b[i]) &&
      blend.every((v, i) => Math.abs(v - (a[i] + b[i]) / 2) <= 1),
    "moving crossfade",
  );
  assert(
    ramp(0.25, "smooth") < 0.25 && ramp(0.5, "exponential") < 0.25,
    "curves",
  );
  const short = fitFade(envelope, 11);
  assert(short.rise + short.fall === 10, "short clip");
}

import { resize, removeSection, validateSections } from "./sections.js";
{
  const rows = [
    { start: 0, end: 80, label: "Build" },
    { start: 80, end: 160, label: "Drop" },
    { start: 160, end: 480, label: "Verse" },
  ];
  resize(rows, 1, 65, 130);
  validateSections(rows, 480);
  const analyzeRows = () =>
    score(timeline(12, { ...conf, auto: true, musicSections: rows }, env), {
      env,
    });
  const early = analyzeRows();
  assert(
    early.attack[65] === 1 && early.clips.some((x) => x.auto && x.start === 65),
    "move drop and matching accent",
  );
  removeSection(rows, 1);
  validateSections(rows, 480);
  const noDrop = analyzeRows();
  assert(
    rows[1].start === 65 &&
      !noDrop.attack.some(Boolean) &&
      !noDrop.clips.some((x) => x.auto && x.start === 65),
    "delete false impact",
  );
  removeSection(rows, 1);
  removeSection(rows, 0);
  validateSections(rows, 480);
  assert(rows[0].label === "Unmarked", "clear final section");
  const ping = (speed) =>
    score(
      timeline(
        12,
        {
          ...conf,
          fade: false,
          bars: 2,
          clips: [],
          effects: [57],
          edits: { 0: { speed, effect: 57, palette: "Aurora" } },
        },
        env,
      ),
      { env },
    );
  const fast = ping(1),
    slow = ping(0.5);
  for (let i = 0; i < 80; i++) {
    const a = new Uint8ClampedArray(panel.points.length * 3),
      b = a.slice();
    paint(panel, i, fast, a);
    paint(panel, i * 2, slow, b);
    assert(
      a.every((v, j) => v === b[j]),
      "half speed at frame " + i,
    );
  }
}

import { megaNames, megaPattern } from "./mega.js";
for (const name of megaNames) {
  const id = fx.indexOf(name);
  assert(id >= 74, "stable tree effect IDs");
  for (const tree of panels.slice(0, 2)) {
    let changed = false;
    for (const point of tree.points) {
      const values = [0, 0.25, 0.7, 1.6, 3.2, 6.3].map((t) =>
        megaPattern(id, point, tree.role === "Tree 360", t),
      );
      assert(values.flat().every(Number.isFinite), name + " finite channels");
      if (values.some((v) => Math.abs(v[1] - values[0][1]) > 0.05))
        changed = true;
    }
    assert(changed, name + " movement on " + tree.role);
  }
}
import { groups, rotateColor } from "./colors.js";
const namesInGroups = Object.values(groups).flat();
assert(
  namesInGroups.length === 230 &&
    new Set(namesInGroups).size === Object.keys(palettes).length,
  "palette catalog",
);
for (const [category, entries] of Object.entries(groups)) {
  for (const name of entries) {
    const values = palettes[name];
    assert(
      values.length === 5 && values.every((hex) => /^#[a-f0-9]{6}$/i.test(hex)),
      name + " colors",
    );
    assert(
      category.startsWith("Sports|")
        ? rotateColor(name, 1) === name
        : entries.includes(rotateColor(name, 1)),
      name + " rotation",
    );
  }
}
import { parameters, validateParams } from "./spatial.js";
import { splitLocked } from "./arrange.js";
{
  const cfg = {
    palette: "Aurora",
    colors: palettes.Aurora,
    bars: 1,
    effects: [7],
    intensity: 90,
    bpm: 120,
    offset: 0,
    clips: [],
    edits: {
      0: {
        effect: 7,
        palette: "Aurora",
        params: {
          Arms: [
            [0, 2],
            [1, 12],
          ],
        },
        locked: true,
      },
    },
  };
  const analysis = { silent: true, env: new Float32Array(800).fill(0.7) };
  const run = (c) => score(timeline(8, c, analysis.env), analysis);
  const original = run(cfg);
  const rows = original.scenes.map((c, source) => ({
    source,
    end: c.end,
    edit: { effect: 87, palette: "Supernova" },
  }));
  const plan = { ...cfg, arrangement: rows, edits: {} };
  const result = run(splitLocked(plan, original, [], { start: 0, end: 140 }));
  assert(
    result.scenes[0].locked &&
      result.scenes[1].effect === 87 &&
      result.scenes[2].effect === 7,
    "regenerate respects protected clips and range",
  );
  assert(
    parameters(result.scenes[0], 0).Arms === 2 &&
      parameters(result.scenes[0], 79).Arms === 12,
    "keyframe endpoints",
  );
  assert(parameters(result.scenes[0], 40).Arms === 7, "animated arm count");
  let rejected = false;
  try {
    validateParams({
      Arms: [
        [1, 2],
        [0, 3],
      ],
    });
  } catch {
    rejected = true;
  }
  assert(rejected, "keyframe validation");
  for (const f of [0, 32, 79, 141, 183, 280]) {
    const m = layout.models[0],
      a = new Uint8ClampedArray(m.points.length * 3),
      b = a.slice();
    paint(m, f, original, a);
    paint(m, f, result, b);
    assert(
      a.every((v, i) => v === b[i]),
      "protected and outside pixels " + f,
    );
  }
}
results.textContent =
  "Passed • keyframes, range regeneration, locks, 230 palettes, editable sections, motion speed, fades, crossfades, stereo beat detection, music hits, style sections, remapping, presets, section palettes, dynamics, drops, breaks, model mapping, timing, gaps, layers and all " + fx.length + " effects";
