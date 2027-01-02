import {
  analyze,
  parseLayout,
  carrySelection,
  prepare,
  palettes,
  timeline,
  fx,
  presets,
  sin,
  TAU,
  demoLayout,
  kicks,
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
import { deepMusic, deepTracks, gridFrom, deepWords, validDeep } from "./deep-core.js";
import { compileRules, PRESETS, applyBlocked, ruleState } from "./rules-core.js";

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
    '<model name="Other" DisplayAs="Cube"/></models></xrgb>',
);
assert(layout.skipped.length === 2, "skipped models");
assert(prepare(layout.models).pts.length === 10, "active pixels");
assert(layout.models[0].points[0].x === 0, "visual line order");
assert(
  layout.models[1].points.map((p) => p.v).join() === "0,1,1,0",
  "serpentine and gaps",
);
assert(layout.models[2].points[1].u === -1, "cone projection");
assert(layout.models.map((m) => m.deep).join() === "false,false,true", "3D custom models are marked for export");
const props = parseLayout(
  '<xrgb><models>' +
    '<model name="Arch" DisplayAs="Arches" NumArches="2" NodesPerArch="5" X2="100"/>' +
    '<model name="Old arch" DisplayAs="Arches" parm1="1" parm2="5" parm3="1" X2="-100"/>' +
    '<model name="Cane" DisplayAs="Candy Canes" NumCanes="2" NodesPerCane="18" X2="60"/>' +
    '<model name="Ice" DisplayAs="Icicles" NumStrings="1" NodesPerString="16" DropPattern="3,4,5,4" X2="90"/>' +
    '<model name="Win" DisplayAs="Window Frame" TopNodes="4" SideNodes="3" BottomNodes="4" StartSide="B" Dir="L" Rotation="CW"/>' +
    '<model name="Topper" DisplayAs="Star" NumStrings="1" NodesPerString="50" StarPoints="5" StarStartLocation="Top Ctr-CW"/>' +
    '<model name="Spin" DisplayAs="Spinner" NumStrings="1" NodesPerArm="4" ArmsPerString="3"/>' +
    '<model name="Ring" DisplayAs="Circle" NumStrings="1" NodesPerString="30" LayerSizes="10,20"/>' +
    '<model name="Wreath" DisplayAs="Wreath" NumStrings="1" NodesPerString="20"/>' +
    '<model name="Ball" DisplayAs="Sphere" NumStrings="4" NodesPerString="10"/></models></xrgb>',
);
assert(!props.skipped.length, "ready-made props import: " + props.skipped.join());
const [arch, oldArch, cane, ice, win, topper, , ring] = props.models.map((m) => m.points);
assert(props.models.map((m) => m.points.length).join() === "10,5,36,16,14,50,12,30,20,40", "prop pixel counts");
assert(props.models.map((m) => m.role).join() === "Outline,Outline,Coro,Outline,Outline,Coro,Coro,Coro,Coro,Coro", "prop roles");
assert(arch[2].y > arch[0].y && arch[5].x > arch[4].x, "arches in order");
assert(oldArch[0].x > oldArch[4].x && oldArch[2].y > 0, "arch drawn right to left stays upright");
assert(cane[11].y > cane[0].y && cane[17].x > cane[0].x, "cane hook");
assert(ice[0].y > ice[2].y && ice[3].x > ice[2].x, "icicles hang down");
assert(win[0].x < win[3].x && win[0].y < win[2].y && win[13].y === win[0].y, "window runs clockwise");
assert(Math.max(...topper.map((p) => p.y)) === topper[0].y, "star starts at the tip");
assert(Math.hypot(ring[0].x, ring[0].y) > Math.hypot(ring[25].x, ring[25].y), "outer circle first");
assert(parseLayout('<xrgb><models><model name="Huge arch" DisplayAs="Arches" NumArches="1" NodesPerArch="120000" X2="100"/></models></xrgb>').models[0].points.length===120000,"ready-made props over 100,000 lights");
{
  const line=(name,group,n=10)=>'<model name="'+name+'" DisplayAs="Single Line" StringType="RGB Nodes" parm1="1" parm2="'+n+'" X2="9" LayoutGroup="'+group+'"/>';
  const yard=(group,...m)=>'<xrgb><settings><storedLayoutGroup value="'+group+'"/></settings><models>'+m.join("")+"</models></xrgb>";
  const on=l=>l.models.filter(m=>m.enabled).map(m=>m.name).join();
  const props=[line("Porch","Default"),line("Barn","Farm",90),line("Star","All Previews")];
  assert(on(parseLayout(yard("Default",...props)))==="Porch,Star","unselected preview stays off");
  const tight=parseLayout(yard("Default",...props),95);
  assert(on(tight)==="Porch,Star"&&!tight.over.length,"unselected props do not use the limit");
  const over=parseLayout(yard("Farm",line("Shed","Farm",30),...props),100);
  assert(on(over)==="Shed,Star"&&over.over.join()==="Barn","only props that do not fit are turned off");
  const again=parseLayout(yard("Farm",line("Shed","Farm",30),...props),100);
  carrySelection(over,again,100);
  assert(on(again)==="Shed,Star"&&again.over.join()==="Barn","refresh still says what is over the limit");
  const small=parseLayout(yard("Default",line("Porch","Default",60)),100),grown=parseLayout(yard("Default",line("Porch","Default",60),line("New","Default",70)),100);
  carrySelection(small,grown,100);
  assert(on(grown)==="Porch"&&grown.over.join()==="New","refresh names a new prop that does not fit");
  const two=parseLayout(yard("Default",line("A","Default",60),line("B","Default",30)),100);
  two.models[0].enabled=false;
  const room=parseLayout(yard("Default",line("A","Default",60),line("B","Default",30),line("C","Default",50)),100);
  carrySelection(two,room,100);
  assert(on(room)==="B,C"&&!room.over.length,"a new prop uses the room the user made");
  const away=parseLayout(yard("Default",line("Porch","Default",60),line("Barn","Farm",70)),100),home=parseLayout(yard("Default",line("Barn","Default",70),line("Porch","Default",60)),100);
  carrySelection(away,home,100);
  assert(on(home)==="Porch"&&home.over.join()==="Barn","a prop moved into the preview does not push out one in use");
  const stand=parseLayout(yard("Side",line("Porch","Default"))),filled=parseLayout(yard("Side",line("Porch","Default"),line("Gate","Side")));
  carrySelection(stand,filled);
  assert(on(filled)==="Gate","a stand-in preview gives way when the chosen one gets props");
  const other=parseLayout(yard("Gone",line("Gate","Side"),line("Barn","Farm"),line("Shed","Farm")));
  assert(on(other)==="Barn,Shed","an empty preview never mixes the others");
  const empty=parseLayout(yard("Gone",line("Porch","Default"),line("Barn","Farm")));
  assert(on(empty)==="Porch"&&empty.notice.includes("Gone"),"empty preview shows Default, not everything");
  const before=parseLayout(yard("Default",line("Porch","Default"),line("Gate","Default"),line("Barn","Farm")));
  before.models[1].enabled=false;before.models[2].enabled=true;
  const same=parseLayout(yard("Default",line("Porch","Default"),line("Gate","Default"),line("Barn","Farm")));
  carrySelection(before,same);
  assert(on(same)==="Porch,Barn","refresh keeps the user's choices");
  const moved=parseLayout(yard("Farm",line("Porch","Default"),line("Gate","Default"),line("Barn","Farm")));
  carrySelection(before,moved);
  assert(on(moved)==="Barn","refresh follows a newly chosen preview");
  assert(parseLayout(yard("Default",line("Long","Default",150000))).models[0].points.length===150000,"more than 100,000 lights");
}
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
      a.some((x) => x > 0) === (fx[i] !== "Blackout"),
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
  const fir=(name,x,enabled)=>({name,role:"Tree 180",type:"Tree 180",x,y:0,nodes:50,enabled});
  const picked=matchModels([fir("Oak",0,true),fir("Elm",9,true)],[fir("Spare",0,false),fir("Left",1,true),fir("Right",9,true)]);
  assert(picked.get("Left")==="Oak"&&picked.get("Right")==="Elm","unselected props do not take a match");
  const spread=remapDesign({models:[fir("Oak",0,true)],clips:[{target:"@Oak"}]},[fir("Spare",0,false),fir("Left",1,true)],new Map([["Spare","Oak"],["Left","Oak"]]));
  assert(spread.clips.map(c=>c.target).join()==="@Left","layers are not copied to unselected props");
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
  const ping = (speed,effect=57,params={}) =>
    score(
      timeline(
        12,
        {
          ...conf,
          fade: false,
          bars: 2,
          clips: [],
          effects: [57],
          edits: { 0: { speed, effect, params, palette: "Aurora" } },
        },
        env,
      ),
      { env },
    );
  const sample=(show,f)=>{
    const rgb=new Uint8ClampedArray(panel.points.length*3);
    paint(panel,f,show,rgb);
    return rgb.join(",");
  };
  const climb=ping(1,52,{"Single pass":[[0,1]],"Rising fill":[[0,1]]});
  const probe={...panel,points:[{...panel.points[0],Y:.05},{...panel.points[0],Y:.95}]};
  const pixels=new Uint8ClampedArray(6);
  paint(probe,Math.floor(climb.scenes[0].end/2),climb,pixels);
  assert(pixels.slice(0,3).some(Boolean)&&!pixels.slice(3).some(Boolean),"ground lights before roof");
  paint(probe,climb.scenes[0].end-1,climb,pixels);
  assert(pixels.slice(0,3).some(Boolean)&&pixels.slice(3).some(Boolean),"full height before drop");
  const stars=ping(1,1,{"Twinkle only":[[0,1]],"Light level":[[0,1],[1,0]]});
  const lastStar=stars.scenes[0].end-1;
  assert(!sample(stars,lastStar).split(",").some(Number),"sparkles reach black");
  assert(Array.from({length:40},(_,f)=>sample(stars,f)).some(x=>x.split(",").some(Number)),"sparkles visible");
  const wash=ping(1,67,{"Still wash":[[0,1]]});
  assert(sample(wash,8)===sample(wash,53),"stationary Silk");
  const pass=ping(1,57,{"Single pass":[[0,1]]});
  const rapid=ping(3,57,{"Single pass":[[0,1]]});
  assert(sample(pass,8)!==sample(pass,75),"sweep moves");
  for(const f of [8,33,75,111])
    assert(sample(pass,f)===sample(rapid,f),"single pass follows clip length");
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
import { partyNames, party, partyFields, isParty } from "./party.js";
import { fields as partyOptions } from "./spatial.js";
import { isTreeLook, timed } from "./finish.js";
assert(fx[127] === "Blackout" && fx[128] === partyNames[0], "older shows keep their effect numbers");
prepare(props.models);
for (const [n, name] of partyNames.entries()) {
  const id = fx.indexOf(name);
  assert(id === 128 + n && isParty(id) && !timed(id) && isTreeLook(id) === (name !== "Runway dashes"), name + " is listed");
  assert(partyFields[id].every(([key]) => partyOptions(id).some((f) => f[0] === key)), name + " has its settings");
  for (const [m, round, flat] of [[panels[0], true, false], [panels[1], false, false], [props.models[0], false, true]]) {
    let high = 0;
    // Forward and reversed, over 40 beats, at 40 frames a second and 138 BPM.
    for (const way of [1, -1]) for (let f = 0; f < 700; f += 1) {
      const b = (way * f * 138) / 2400;
      let sum = 0;
      for (const p of m.points) {
        const v = party(id, p, { flat, round, b, line: p.line, rank: 1, o: {} });
        assert(v.length === 3 && v.every(Number.isFinite), name + " finite channels");
        sum += Math.min(1, Math.max(0, v[1]) + Math.max(0, v[2]));
      }
      sum /= m.points.length;

      high = Math.max(high, sum);
    }
    assert(high > 0.03, name + " lights up");
  }
}
{
  const at = (id, b, q = {}) => party(id, { u: 0, v: 0.5, az: 0.5, X: 0.5, Y: 0.5, seed: 0.3, ...q.p }, { flat: false, round: true, b, line: 0, ...q });
  // Real black between shapes on big props.
  let dark = 0;
  for (let i = 0; i < 100; i++) dark += at(138, 1, { flat: true, line: i / 99 })[1] === 0;
  assert(dark > 30, "dashes leave real black");
  // Polka pop never changes more than 3 times a second, however fast the song.
  for (const speed of [1, 2.3, 4, 9]) {
    const rate = speed * 0.4;
    let turns = 0;
    for (let f = 1; f < 400; f++) turns += at(129, (f * speed) / 40, { rate })[0] !== at(129, ((f - 1) * speed) / 40, { rate })[0];
    assert(turns <= 30, "calm color changes at " + speed);
  }
  // A dash carries its white tip in front, both ways, and has one color across the seam.
  const tip = (b) => { let w = 0, mid = 0, n = 0, all = 0; for (let i = 0; i < 400; i++) { const v = at(138, b, { flat: true, line: i / 400, o: { Dashes: 1, Length: 0.3 } }); w += v[2] * i; mid += v[2]; n += v[1] * i; all += v[1]; } return w / mid - n / all; };
  assert(tip(1.5) > 0 && tip(-1.5) < 0 && tip(0) > 0 && tip(-0) < 0, "dash tip leads, from the first frame");
  assert(at(138, 3.6, { p: { az: 0.999 } })[0] === at(138, 3.6, { p: { az: 0.001 } })[0], "no seam in a dash");
  // Hearts leave before they return: no large step between two frames.
  const sum = (b) => { let t = 0; for (let i = 0; i < 900; i++) t += Math.min(1, at(136, b, { p: { u: ((i % 15) / 7) - 1, v: Math.floor(i / 15) / 59, seed: 0 } })[1]); return t / 900; };
  // Gate 2: the doors stand further apart right after a kick, and never shut fully.
  const wide = (kick) => { let n = 0; for (let i = 0; i < 100; i++) n += at(133, 1, { kick, o: { Gate: 2 }, p: { v: i / 99, u: 0.3 } })[1] > 0.02 || at(133, 1, { kick, o: { Gate: 2 }, p: { v: i / 99, u: -0.3 } })[1] > 0.02; return n; };
  assert(wide(0) > 5 && wide(1) > wide(0) * 2, "gate opens on the kick " + wide(0) + " " + wide(1));
  // New looks: nothing jumps between two frames at 138 BPM, forward or reversed. Halos and balls meet at the back.
  for (const id of [139, 140, 141, 142, 143, 144]) for (const way of [1, -1]) {
    const view = (f) => { const v = []; for (let i = 0; i < 300; i++) { const a = (i % 15) / 15; v.push(at(id, (way * f * 138) / 2400, { p: { az: a, u: Math.sin((a - 0.5) * Math.PI * 2), v: Math.floor(i / 15) / 19 } })); } return v; };
    let old = view(0), jump = 0;
    for (let f = 1; f < 700; f++) { const now = view(f); jump = Math.max(jump, now.reduce((n, v, i) => n + Math.abs(Math.min(1, v[1]) - Math.min(1, old[i][1])), 0) / 300); old = now; }
    assert(jump < 0.2, fx[id] + " moves without popping " + jump.toFixed(2));
    for (const b of [0.3, 2.7]) assert(Math.abs(at(id, b, { p: { az: 0.9999, u: 0 } })[1] - at(id, b, { p: { az: 0.0001, u: 0 } })[1]) < 0.05 || id === 141, fx[id] + " has no seam");
  }
  // The zigzag is only the ribbon unless the beam is switched on.
  const beams = (o) => { let n = 0; for (let i = 0; i < 400; i++) n += at(131, 9, { o, p: { u: (i % 20) / 10 - 1, v: Math.floor(i / 20) / 19 } })[0] === 0.5; return n; };
  assert(beams({}) === 0 && beams({ Beam: 1 }) > 0, "zigzag beam is off by default");
  let last = sum(0), worst = 0;
  for (let f = 1; f < 1400; f++) { const v = sum(f / 17); worst = Math.max(worst, Math.abs(v - last)); last = v; }
  assert(worst < 0.03, "hearts drift without popping " + worst.toFixed(3));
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

// Deep analysis conversion and Show Rules.
{
  const n = 1600; // 40 s
  const mix = Array.from({ length: n }, (_, i) => (i < 400 ? 40 : i < 800 ? 120 : i < 1000 ? 90 : 230));
  const deep = {
    format: "LumaAnalysis/1", duration: 40, meter: 4,
    tempo: { bpm: 119.8, steady: true }, beats: Array.from({ length: 80 }, (_, i) => 0.25 + i * 0.5),
    downbeats: Array.from({ length: 20 }, (_, i) => 0.25 + i * 2), bars: Array.from({ length: 21 }, (_, i) => i * 2),
    sections: [
      { start: 0, end: 10, label: "Intro", app: "Intro", group: "A", confidence: 1, bars: 5 },
      { start: 10, end: 20, label: "Verse", app: "Verse", group: "B", confidence: .8, bars: 5 },
      { start: 20, end: 25, label: "Build", app: "Build", group: "C", confidence: .7, bars: 2 },
      { start: 25, end: 40, label: "Drop", app: "Drop", group: "D", confidence: .9, bars: 8 },
    ],
    events: { kick: [[25, 1], [25.5, .9], [25.5, .5]], snare: [], hats: [], bass: [] },
    lyrics: { words: [{ word: "Snow,", start: 11, end: 11.4 }], lines: [{ text: "Snow", start: 11, end: 11.4 }] },
    key: { spans: [{ start: 0, end: 40, name: "C minor" }] }, drops: [25], builds: [{ start: 20, end: 25, riser: true }],
    curves: { energy: { mix }, hits: [[], [], []] },
  };
  assert(validDeep(deep), "deep result accepted");
  const grid = gridFrom(deep);
  assert(grid.bpm === deep.tempo.bpm && grid.offset === 250, "deep beat grid");
  const show = { frames: n, step: 20 };
  const music = deepMusic(show, deep);
  assert(music.cues.map((q) => q.label).join() === "Intro,Verse,Build,Drop", "deep sections");
  assert(music.cues[3].start === 1000 && music.cues.at(-1).end === n, "deep section frames");
  assert(music.intensity[1001] > music.intensity[900], "drop is brighter than the build");
  assert(deepWords(deep)[0].word === "snow", "deep lyric words");
  const tracks = deepTracks(deep, n);
  for (const t of tracks)
    for (const l of t.layers)
      l.forEach((m, i) => assert(m.end > m.start && (!i || m.start >= l[i - 1].end), "timing marks " + t.name));
  assert(tracks.find((t) => t.name === "Deep Lyrics").layers.length === 2, "lyrics phrases and words");
  assert(tracks.find((t) => t.name === "Deep Kick").layers[0].length === 2, "duplicate hits merged");
  show.sections = music.cues;
  const r = compileRules(PRESETS.Headliner, show, null);
  assert(r.gain[999] < 0.3 && r.gain[1000] === 1, "clear-out completes on the drop frame");
  assert(Math.abs(r.gain[1300] - 0.6) < 0.01, "settles after the drop");
  assert(r.gain[n - 1] === 0, "ends dark");
  assert(r.white[500] === 0 && r.white[1400] === 1, "white only at peaks");
  assert(r.weight({ role: "Tree 360", name: "T" }) === 1 && r.weight({ role: "Outline", name: "O" }) === 0.7, "featured props");
  assert(compileRules(null, show, null) === null, "rules off");
  const plan = applyBlocked({ effects: [3, 4, 5], clips: [{ effect: 4 }], edits: { 1: { effect: 4 } } }, new Set([4]));
  assert(!JSON.stringify(plan).includes('"effect":4') && plan.effects.join() === "3,5", "blocked effects replaced");
  ruleState.active = null;
}
import {refineAnalysis, performedClock} from "./deep-core.js";
{
  const beats=Array.from({length:96},(_,i)=>i*.5);
  const downbeats=beats.filter((_,i)=>i%4===0);
  const source={
    format:"LumaAnalysis/1",duration:48,beats,downbeats,bars:[...downbeats,48],
    tempo:{bpm:118.9},meter:3,methods:{stems:"demucs-htdemucs"},
    sections:[{label:"Build",start:0,end:15.5},{label:"Drop",start:15.5,end:32},
              {label:"Drop",start:32,end:48}],
    builds:[{start:0,end:15.5,drop:15.5}],
    events:{kick:[[15.5,.28],[16,.81],[16.5,.95],[17,.95],[17.5,.9]],snare:[[3,.9]]},
    curves:{energy:{mix:[1],drums:Array.from({length:1920},(_,i)=>i<600?0:98)}}
  };
  const result=refineAnalysis(source);
  assert(result.tempo.bpm===120 && result.meter===4,"dominant pulse and meter");
  assert(result.drops.join()==="16" && result.sections[0].end===16 &&
    result.builds[0].drop===16 && result.builds[0].end===16,"pickup vs sustained kick train");
  assert(source.sections.length===3&&source.meter===3,"preserve source analysis");
  assert(!result.events.snare.length,"suppress hits without drum support");
  const triple=refineAnalysis({...source,meter:3,downbeats:beats.filter((_,i)=>i%3===0)});
  assert(triple.meter===3,"preserve triple meter");
  const c=performedClock({beats:[.5,1,1.6,2.3],downbeats:[.5],meter:3},120);
  assert(c.phase[64]===2 && c.phase[52]===1.5 && c.beats[2].label==="3","performed beat clock");
  let rejected=false;
  try{applyBlocked({effects:[10]},new Set([10]))}catch{rejected=true}
  assert(rejected,"never silently generate a completely blocked rotation");
}
import {deepAccents} from "./deep-core.js";
import {accentCurve} from "./stage.js";
{
  const base={format:"LumaAnalysis/1",duration:10,beats:[1,2],downbeats:[1],tempo:{bpm:60},meter:4,
    sections:[{label:"Verse",app:"Verse",group:"A",start:0,end:10,bars:2}],
    events:{kick:[[1,.1]],snare:[[2,.2]],hats:[[3,.2]],cymbals:[[3,.2]],toms:[[4,.2]],bass:[[5,.7]]},
    notes:{melody:[{start:6,end:6.5,midi:60}]},vocals:[[7,9]],
    curves:{energy:{mix:Array(400).fill(90),drums:Array(400).fill(0)},hits:[[9],[9],[9]]}};
  const model=refineAnalysis({...base,methods:{stems:"demucs-htdemucs",drums:"adtof"}});
  assert(model.events.kick.length===1&&model.curves.hits[0][0]===9,"keep quiet hits from the drum model");
  const bands=refineAnalysis({...base,methods:{stems:"demucs-htdemucs",drums:"bands"}});
  assert(!bands.events.kick.length,"still filter frequency-band hits");
  const names=deepTracks(model,400).map(t=>t.name);
  assert(names.includes("Deep Cymbals")&&names.includes("Deep Toms"),"cymbal and tom timing tracks");
  const a={hits:[new Float32Array(400),new Float32Array(400),new Float32Array(400)]};
  assert(accentCurve(a,"snare")===a.hits[2],"standard analysis keeps its ranges");
  a.deep=model;
  assert(accentCurve(a,"snare")===a.hits[1],"snare lights follow the snare");
  assert(accentCurve(a,"bass")[200]>.6&&accentCurve(a,"melody")[240]>.8&&accentCurve(a,"vocals")[280]===1,
    "bass, melody and vocals follow their own parts");
  assert(deepAccents({},"bass",10).length===10,"missing parts are silent");
}
import {classify,resolvePulse,stagePalette,stageMotion,alignReturns,swellPeaks,backingLevels,openingSwell,recurringSwells,supportSolo} from "./stage.js";
{
  const track=[{label:"Build",start:0,end:80},{label:"Drop",start:80,end:160}];
  assert(classify(track,"Classical")[1].label==="Crest","orchestral climax");
  assert(classify(track,"Rock")[1].label==="Chorus","rock chorus");
  assert(classify(track,"Electronic")[1].label==="Drop","dance drop");
  assert(classify(track,"Acoustic",true)===track,"preserve manual timing");
  const a={bpm:60,offset:520,hits:[new Float32Array(1200)]};
  for(let f=1;f<1200;f+=40)a.hits[0][f]=1;
  resolvePulse(a);assert(a.bpm===60,"no midpoint attacks");
  for(let f=21;f<1200;f+=40)a.hits[0][f]=1;
  resolvePulse(a);assert(a.bpm===120&&a.offset===20,"verify half time");
  const picks=stagePalette(track,[{pick:"Lagoon"},{pick:"Aurora"}],{occasion:"Halloween",color:0},"Lagoon","vary");
  assert(picks[0].pick==="Witching hour"&&picks[1].pick===picks[0].pick,"hold occasion palette");
}
{
  const phrase=(motion,effect,turn)=> {
    const edit={effect,speed:1,params:{}};
    motion({edit,start:turn*80,end:turn*80+80,peak:true,turn});
    return edit;
  };
  const cues=[{label:"Build",start:0,end:122,part:{}},{label:"Verse",start:122,end:280,part:{}}];
  const signal=new Float32Array(280).fill(.2);
  signal[120]=1;
  alignReturns(cues,[120],{rms:signal,bass:signal},20);
  assert(!cues[1].arrival,"ignore isolated drum");
  signal.fill(.55,120);
  alignReturns(cues,[120],{rms:signal,bass:signal},20);
  assert(cues[0].end===120&&cues[1].start===120&&cues[1].arrival,"land on sustained return");
  const release=[{label:"Verse",start:0,end:240,part:{}},{label:"Break",start:240,end:400,part:{}}];
  const envelope=new Float32Array(400).fill(.4);
  envelope.fill(.65,160,240);
  alignReturns(release,[160],{rms:envelope,bass:envelope},20);
  assert(release[0].end===160&&release[1].start===160&&release[1].breakHit,"break on attack before decay");
  const flat=release.map(r=>({...r,start:r.label==="Verse"?0:240,end:r.label==="Verse"?240:400}));
  envelope.fill(.65,240);
  alignReturns(flat,[160],{rms:envelope,bass:envelope},20);
  assert(flat[1].start===240,"no early break without a sustained fall");
  const envelopeTest=new Float32Array(360).fill(.12);
  for(const f of [60,140,220,300])envelopeTest[f]=1;
  assert(!swellPeaks(envelopeTest,0,360,20).length,"ignore isolated kicks");
  for(const f of [60,140,220,300]){
    for(let j=-20;j<=8;j++)envelopeTest[f+j]=.12+.7*(1-Math.abs(j)/(j<0?20:8));
  }
  const peaks=swellPeaks(envelopeTest,0,360,20);
  assert(peaks.length===4&&Math.abs(peaks[0]-60)<=3,"follow repeated swells");
  const bed=backingLevels(new Float32Array(120).fill(.4,40,80),1,0,120,55);
  assert(!bed[0][1]&&bed[4][1]>.5&&!bed.at(-1)[1],"backing follows audio");
  const intro=[{label:"Intro",start:0,end:100,part:{}},{label:"Build",start:100,end:180,part:{}},{label:"Verse",start:180,end:500,part:{}}];
  const rise=new Float32Array(500).fill(.2);
  rise[182]=1;
  assert(!openingSwell(intro,[182],{rms:rise,bass:rise},20),"isolated hit is not a swell");
  for(let i=182;i<222;i++)rise[i]=.2+(i-182)*.014;
  const edge=openingSwell(intro,[182],{rms:rise,bass:rise},20);
  assert(edge?.onset===182&&edge.peak>=217&&edge.peak<=222,"hold until opening swell crests");
  intro[1].part.color="Lagoon";
  assert(!openingSwell(intro,[182],{rms:rise,bass:rise},20),"respect custom opening palette");
  const cast=Array.from({length:30},(_,i)=>({points:[{X:i/30}]}));
  const partners=supportSolo(cast,cast[0],0,55);
  assert(partners.length===3&&partners.every(p=>p.model!==cast[0]&&p.opacity<60),"spread solo support");
  assert(!supportSolo(cast.slice(0,3),cast[0],0,55).length,"small layout stays simple");
  const phraseAudio=new Float32Array(600).fill(.1);
  for(const f of [60,220,380,540])for(let i=-28;i<=8;i++)phraseAudio[f+i]=1-Math.abs(i)/36;
  const echoes=recurringSwells({rms:phraseAudio,bass:phraseAudio},60,600,20);
  assert(echoes.join(",")==="220,380,540","follow the sound, skip intervening bars");
  const normal=stageMotion(32);
  assert(phrase(normal,55,0).params["Still wash"],"no looping gather background");
  assert(phrase(normal,84,1).effect===84,"allow a peak");
  assert(phrase(normal,18,2).params["Still wash"],"separate motion phrases");
  assert(phrase(stageMotion(0),84,1).params["Still wash"],"stationary background");
  assert(phrase(stageMotion(95),18,1).speed>1,"active movement");
}
import * as fix from "./corrections.js";
import {ownSections} from "./stage.js";
{
  const base={format:"LumaAnalysis/1",duration:40,meter:4,tempo:{bpm:120},beats:[],downbeats:[],bars:Array.from({length:21},(_,i)=>i*2),
    sections:[["Intro",0,10],["Verse",10,20],["Build",20,25],["Drop",25,40]].map(([label,start,end],i)=>({label,app:label,start,end,group:"ABCD"[i],confidence:.7,bars:5})),
    drops:[25],builds:[{start:20,end:25,riser:true,roll:true,drop:25}],
    events:{kick:[[1,.9],[2,.8],[2,.5],[3,.7]],snare:[[1.5,.6]],hats:[[1,.5],[4,.6]],cymbals:[[4,.6]],toms:[]},
    curves:{energy:{mix:Array(1600).fill(90),drums:Array.from({length:1600},(_,i)=>i===402?200:0)},hits:[Array(1600).fill(0),Array(1600).fill(0),Array(1600).fill(0)]}};
  {const heard=new Float32Array(200);for(let j=0;j<8;j++)heard[40+j]=heard[80+j]=.8*.76**j;
  const f=fix.heardWith(heard,{cut:[1],add:[[3,.6]]});
  assert(f.slice(35,60).every(v=>v===0)&&f[80]===heard[80]&&f[120]>.5&&fix.heardWith(heard,undefined)===heard,"kick corrections reach the heard kicks");}
  {const heard=new Float32Array(200);heard[40]=.8;heard[60]=.2;
  assert(kicks({heard,step:20})[60]>0&&kicks({heard,step:30})[60]===0&&kicks({heard,step:20})[60]>0,"a soft kick counts only at the song's own tempo");}
  base.curves.hits=["kick","snare","hats"].map(k=>fix.hitCurve(base.events[k],1600));
  const before=JSON.stringify(base), none=fix.noFixes(), times=(d,k)=>d.events[k].map(h=>h[0]).join();
  assert(fix.correct(base,none)===base&&fix.isEmpty(none),"no corrections change nothing");
  let f=fix.cutHits(base,none,"kick",[2]);
  let d=fix.correct(base,f);
  assert(times(d,"kick")==="1,3","delete a hit reported twice");
  assert(d.curves.hits[0][40]===Math.round(255*.9)&&d.curves.hits[0][80]<10&&d.curves.hits[1]===base.curves.hits[1],"lights follow the corrected hits");
  const again={...base,events:{...base.events,kick:[[1.01,.9],[2.012,.8],[3,.7]]}};
  assert(times(fix.correct(again,f),"kick")==="1.01,3","a new analysis keeps the deletion");
  f=fix.addHit(base,f,"snare",7.5,.8);
  assert(times(fix.correct(base,f),"snare")==="1.5,7.5"&&fix.addHit(base,f,"snare",7.51)===null,"add a hit once");
  const found={...base,events:{...base.events,snare:[[1.5,.6],[7.52,.4]]}};
  assert(times(fix.correct(found,f),"snare")==="1.5,7.5","an added hit is not doubled when it is found later");
  assert(times(fix.correct(found,fix.cutHits(found,f,"snare",[7.5])),"snare")==="1.5","deleting it removes both");
  f=fix.moveHit(base,none,"kick",3,3.4);
  assert(times(fix.correct(base,f),"kick")==="1,2,2,3.4"&&fix.correct(base,f).events.kick.at(-1)[1]===.7,"move keeps the strength");
  f=fix.cutHits(base,none,"cymbals",[4]);
  assert(times(fix.correct(base,f),"hats")==="1"&&fix.correct(base,f).curves.hits[2][160]<10,"the hi-hat row holds the cymbals too");
  assert(fix.nearestAttack(base,10,.1)===10.05&&fix.nearestAttack(base,12,.1)===12,"snap to the sound");
  f=fix.moveEdge(base,none,3,26.5);d=fix.correct(base,f);
  assert(d.sections[2].end===26.5&&d.drops.join()==="26.5"&&d.builds[0].end===26.5&&d.builds[0].drop===26.5&&d.builds[0].riser,"drop and build follow the edge");
  f=fix.renameSection(base,f,3,"Chorus","C");d=fix.correct(base,f);
  assert(!d.drops.length&&d.sections[3].app==="Chorus"&&d.sections[3].group==="C"&&d.sections[3].fixed&&!d.sections[0].fixed,"rename a drop");
  d=fix.correct(base,fix.renameSection(base,none,2,"Verse"));
  assert(!d.builds.length,"a build that is not a build goes away");
  d=fix.correct(base,fix.renameSection(base,none,1,"Build"));
  assert(d.builds.length===2&&d.builds[0].drop===null&&d.builds[1].riser,"a new build is added");
  f=fix.splitSection(base,none,15);
  assert(f.sections.length===5&&f.sections[2].start===15&&fix.splitSection(base,none,10.05)===null,"split at the playhead");
  assert(fix.mergeSection(base,f,2).sections.length===4&&fix.mergeSection(base,none,0).sections[0].label==="Verse","merge into a neighbor");
  assert(fix.moveEdge(base,none,1,999).sections[0].end===19.9&&fix.moveEdge(base,none,0,5)===null,"edges stay inside their neighbors");
  const longer=fix.correct({...base,duration:40.2},f).sections, shorter=fix.correct({...base,duration:39},f).sections;
  assert(longer.at(-1).end===40.2&&shorter.at(-1).end===39,"always cover the whole song");
  for(const row of [f.sections,fix.moveEdge(base,none,2,18).sections])row.forEach((r,i)=>assert(r.start===(i?row[i-1].end:0)&&r.end>r.start,"no gaps"));
  // Points from the first review
  const weak={...base,curves:{...base.curves,hits:[base.curves.hits[0].map(v=>Math.round(v/2)),[],[]]}};
  d=fix.correct(weak,fix.cutHits(weak,none,"kick",[3]));
  assert(d.curves.hits[0][40]===weak.curves.hits[0][40]&&d.curves.hits[0][120]<5,"other lights keep their level");
  f=fix.cutHits(base,none,"hats",[4]);f=fix.cutHits(base,f,"cymbals",[4]);f=fix.addHit(base,f,"cymbals",4);d=fix.correct(base,f);
  assert(times(d,"hats")==="1,4"&&times(d,"cymbals")==="4"&&d.curves.hits[2][160]>150,"a cymbal put back shows in both rows");
  f=fix.setSection(base,none,1,{start:19.95,end:24,label:"Verse",group:"B"});
  assert(f.sections[1].start===19.95&&f.sections[1].end===24&&f.sections[0].end===19.95&&f.sections[2].start===24,"exact times are kept exactly");
  assert(!fix.setSection(base,none,1,{start:10,end:25,label:"Verse",group:"B"})&&!fix.setSection(base,none,1,{start:NaN,end:24,label:"Verse",group:"B"}),"refuse times that squash a neighbor");
  const rolling={...base,events:{...base.events,snare:Array.from({length:16},(_,i)=>[23+i*.125,.6])}};
  d=fix.correct(rolling,fix.cutHits(rolling,none,"snare",rolling.events.snare.map(h=>h[0])));
  assert(d.builds[0].roll===false&&d.builds[0].riser&&rolling.builds[0].roll,"no roll without its snares");
  f=fix.addHit(base,none,"toms",39.999);
  assert(deepTracks(fix.correct(base,f),1600).find(t=>t.name==="Deep Toms").layers[0].length===1,"a hit at the very end still exports");
  // Points from the second review
  const hat={...base,events:{...base.events,hats:[[4,.6]],cymbals:[]}};
  f=fix.addHit(hat,fix.cutHits(hat,none,"hats",[4]),"cymbals",4);
  assert(times(fix.correct(hat,f),"hats")==="4","a cymbal added over a deleted hi-hat shows in both rows");
  assert(times(fix.correct(hat,fix.moveHit(hat,f,"cymbals",4,5)),"hats")==="5"&&times(fix.correct(hat,fix.cutHits(hat,f,"cymbals",[4])),"hats")==="","moving or removing it does not bring the hi-hat back");
  f=fix.moveEdge(rolling,none,3,22);f=fix.cutHits(rolling,f,"snare",rolling.events.snare.map(h=>h[0]));
  assert(fix.correct(rolling,f).builds[0].end===22&&fix.correct(rolling,f).builds[0].roll===false,"a shortened build loses its roll");
  // Points from the third review
  const edge={...rolling,events:{...base.events,snare:[23.1,23.5,23.9,24.3,24.7,24.98].map(t=>[t,.6])}};
  assert(fix.correct(edge,fix.moveEdge(edge,none,3,24.96)).builds[0].roll===false,"a small edge move is checked too");
  const pair={...base,events:{...base.events,hats:[[4,.6],[4.05,.6]],cymbals:[]}};
  f=fix.addHit(pair,fix.cutHits(pair,none,"hats",[4]),"cymbals",4.02);
  assert(times(fix.correct(pair,f),"hats")==="4.02,4.05","a neighboring hi-hat stays");
  assert(times(fix.correct(pair,fix.moveHit(pair,f,"cymbals",4.02,5)),"hats")==="4.05,5","and still does after a move");
  // Points from the merge review
  f=fix.addHit(pair,fix.cutHits(pair,none,"hats",[4]),"cymbals",4.025);
  assert(times(fix.correct(pair,f),"hats")==="4.025,4.05","a cymbal between two hi-hats appears once");
  assert(times(fix.correct(pair,fix.cutHits(pair,f,"hats",[4.025])),"hats")==="4.05","deleting it leaves the neighbor");
  f=fix.addHit(pair,none,"cymbals",4.02);
  assert(times(fix.correct(pair,f),"hats")==="4.02,4.05"&&times(fix.correct(pair,fix.moveHit(pair,f,"cymbals",4.02,5)),"hats")==="4,4.05,5","the replaced hi-hat returns when the cymbal moves");
  const lone={...base,events:{...base.events,hats:[[4,.6]],cymbals:[]}};
  f=fix.addHit(lone,fix.moveHit(lone,none,"hats",4,4.02),"cymbals",4.045);f=fix.addHit(lone,f,"hats",4.01);
  assert(times(fix.correct(lone,f),"hats")==="4.01,4.045","a new hi-hat is never swallowed by a hidden one");
  const beside={...base,events:{...base.events,hats:[[4,.6],[4.045,.6]],cymbals:[[4.045,.6]]}};
  f=fix.moveHit(beside,none,"cymbals",4.045,4.02);f=fix.cutHits(beside,f,"cymbals",[4.02]);
  assert(times(fix.correct(beside,f),"hats")==="4"&&times(fix.correct(beside,f),"cymbals")==="","deleting a moved cymbal leaves the hi-hat beside it");
  const over={...base,duration:40.01};
  f=fix.addHit(over,none,"toms",39.995,.8,40);
  assert(deepTracks(fix.correct(over,f),1600).find(t=>t.name==="Deep Toms").layers[0].length===1,"a last hit fits the editor, not only the analysis");
  assert(fix.moveHit(over,fix.addHit(over,none,"toms",5),"toms",5,40.01,40).hits.toms.add[0][0]===39.975,"a moved hit fits too");
  const shown=timeline(40,{bpm:120,offset:0,seed:1,bars:1,effects:[0],colors:["#ffffff"],stageSections:[{start:0,end:1600,label:"Chorus"}]},new Float32Array(4000).fill(.5));
  score(shown,{deep:fix.correct(base,fix.renameSection(base,none,1,"Drop")),hits:[],rms:null});
  assert(shown.sections.length===4&&shown.sections[1].label==="Drop","an older generated show cannot cover corrected sections");
  assert(JSON.stringify(base)===before,"the analysis itself is never changed");
  const cue=deepMusic({frames:1600,step:20},fix.correct(base,fix.renameSection(base,none,1,"Drop")));
  assert(cue.manual&&cue.cues[1].label==="Drop","show sections use the correction");
  const st={master:{},analysis:{map:cue}};
  assert(classify(cue.cues,"Rock",ownSections(st))[1].label==="Drop"&&!ownSections({master:{},analysis:{map:deepMusic({frames:1600,step:20},base)}}),"genre never renames a corrected section");
}

// Show finish, show check and problem report.
import { finish, bigMoments, musicEnd, BLACKOUT } from "./finish.js";
import { flashes, checkTake, judge, measure } from "./showcheck.js";
import { cause, skipReason, layoutFacts } from "./report.js";
{
  const cast=(names,trees)=>names.map((n,i)=>({name:n,role:trees.includes(n)?"Tree 360":"Outline",enabled:true,rank:i,count:names.length,
    points:Array.from({length:40},(_,k)=>({x:i*10+k%5,y:k>>3,X:(i+.5)/names.length,Y:k/40,r:.3,angle:0,u:(k%5)/2-1,v:k/40,az:(k%5)/5,line:k/39,dist:.4,theta:0,seed:(k*37%41)/41}))}));
  const frames=2400,rms=new Float32Array(frames).fill(.5),env=new Float32Array(6000).fill(.6);rms.fill(0,2320);
  const flat=()=>new Float32Array(frames).fill(.6);
  const analysis={rms,env,levels:flat(),bass:flat(),treble:flat(),hits:[flat(),flat(),flat()].map(h=>h.fill(0))};
  const cues=[["Verse",600],["Build",960],["Drop",1500],["Verse",1800],["Chorus",frames]];
  const make=(style="Rave")=>{
    const sections=cues.map(([label,end],i)=>({label,start:i?cues[i-1][1]:0,end}));
    return {style,palette:"Acid wash",colors:palettes["Acid wash"].slice(),effects:[0],intensity:80,bars:4,bpm:120,offset:0,fade:true,dynamics:0,tones:{},musicSections:sections,
      arrangement:sections.map((q,i)=>({end:q.end,source:i,look:style,edit:{effect:0,palette:"Acid wash",speed:1,fades:{rise:12,fall:0,curve:"smooth"}}})),
      clips:sections.map(q=>({start:q.start,end:q.end,effect:16,target:"Trees",lane:2,opacity:100,blend:"Replace",speed:1,pick:"Acid wash"}))};
  };
  const build=p=>score(timeline(60,p,env),analysis);
  const run=(plan,models,extra={})=>finish(plan,{show:build(plan),analysis,models,...extra});
  const names=["Left","TreeA","TreeB","TreeC","Roof","Right"],yard=cast(names,["TreeA","TreeB","TreeC"]);
  const plan=run(make(),yard),black=plan.clips.filter(c=>c.effect===BLACKOUT);
  assert(black.some(c=>c.target==="All"&&!c.except&&c.end===960&&c.start===940),"one beat of black ends exactly on the drop");
  assert(plan.arrangement[2].edit.fades.rise===0,"the drop scene starts at full strength");
  const steps=black.filter(c=>c.except).sort((a,b)=>a.start-b.start);
  assert(steps.length===3&&steps[0].except.length>steps[2].except.length&&steps[2].except.every(n=>n.startsWith("Tree")),"the house clears first and trees go last");
  const shown=build(plan),rgb=new Float32Array(120);
  for(const m of yard){
    paint(m,950,shown,rgb,0);assert(rgb.every(v=>v===0),"blackout is truly black");
    paint(m,960,shown,rgb,0);assert(rgb.some(v=>v>20),"light is back on the drop frame");
    paint(m,frames-1,shown,rgb,0);assert(rgb.every(v=>v===0),"ends dark");
  }
  const first=plan.clips.filter(c=>c.start===0&&c.target.startsWith("@Tree"));
  assert(first.length===3&&new Set(first.map(c=>!!c.reverse+"/"+c.speed)).size===3&&new Set(first.map(c=>c.lane)).size===3,"three trees move three ways on their own lanes");
  const looks=at=>plan.clips.find(c=>c.start===at&&c.target==="@TreeA").effect;
  assert(looks(0)===16&&looks(1500)!==16,"a returning verse gets another tree look");
  assert(plan.clips.every(c=>Number.isInteger(c.start)&&Number.isInteger(c.end)&&c.end>c.start&&c.speed>=.1&&c.speed<=4&&c.tree===undefined),"finish makes valid clips");
  assert(!run(make("Classic"),yard).clips.some(c=>c.effect===BLACKOUT&&c.end===960),"gentle styles keep flowing");
  assert(!run(make(),yard,{blocked:new Set([BLACKOUT])}).clips.some(c=>c.effect===BLACKOUT),"Show rules can block blackouts");
  for(const [who,trees] of [[["Only"],[]],[["TreeA"],["TreeA"]],[["Left","Right"],[]],[names,[]]]){
    const models=cast(who,trees),p=run(make(),models);
    assert(p.clips.filter(c=>c.except).every(c=>c.except.length<models.length+1)&&p.clips.some(c=>c.end===960&&c.effect===BLACKOUT),"finish works with "+who.length+" props and "+trees.length+" trees");
  }
  const chorus=make();chorus.musicSections=chorus.musicSections.map(q=>q.label==="Drop"?{...q,label:"Chorus"}:q);
  const chorusPlan=structuredClone(chorus);
  const kept=run(chorus,yard).clips.find(c=>c.effect===BLACKOUT&&c.end===960);
  assert(kept.except.length===3&&kept.except.every(n=>n.startsWith("Tree")),"a chorus after a build keeps its trees lit");
  const loud=new Float32Array(frames).fill(.5),end=make(),show=build(end);finish(end,{show,analysis:{...analysis,rms:loud},models:yard});
  assert(end.masterFade.fall===60&&!end.clips.some(c=>c.effect===BLACKOUT&&c.end===frames),"music to the last second fades out");
  const over=make();run(over,yard);
  over.clips.push({start:700,end:955,effect:124,target:"All",lane:4,opacity:100,blend:"Screen",speed:1,pick:"Acid wash"});
  const covered=build(over);for(const m of yard){paint(m,950,covered,rgb,0);assert(rgb.every(v=>v===0),"nothing draws over a blackout")}
  const stack=make();stack.clips=[[0,100,0],[10,200,1],[110,180,2]].map(([start,end,effect])=>({start,end,effect,target:"All",lane:1,opacity:100,blend:"Replace",speed:1,pick:"Acid wash"}));
  const [low,mid,high]=run(stack,[yard[3]]).clips;
  assert(low.lane<mid.lane&&mid.lane<high.lane,"opening up a lane keeps what covers what");
  const alone4=cast(["Roof","Door","Path","Wall"],[]),some=run(structuredClone(chorusPlan),alone4).clips.find(c=>c.effect===BLACKOUT&&c.end===960);
  assert(some.except?.length===1,"a chorus never goes fully black, even without trees");
  const full=make();full.clips=Array.from({length:1400},(_,i)=>({start:0,end:600,effect:i%2,target:"All",lane:1+(i%3)*700,opacity:100,blend:"Screen",speed:1,pick:"Acid wash"}));
  const packed=run(full,[yard[3]]).clips;
  assert(packed.every(c=>Number.isInteger(c.lane)&&c.lane>=1&&c.lane<=1500),"very full shows stay inside the lane limit");
  const strobe=await measure({frames:400},yard,(m,f,_,rgb,pos)=>rgb.fill(f%8===1?255:0,pos,pos+3*m.points.length));
  assert(flashes(strobe.mean).worst>=5,"a strobe of single frames is seen");
  const mixed=cast(["Roof","Door","Path","T1","T2","T3"],["T1","T2","T3"]),stages=run(structuredClone(chorusPlan),mixed).clips.filter(c=>c.effect===BLACKOUT&&c.end<=960);
  assert(stages.length>1&&stages.every(c=>["T1","T2","T3"].every(n=>c.except.includes(n))),"trees never blink off before a chorus");
  // Bigger yards, level meters on the base layer, and blocked effects.
  const forest=Array.from({length:12},(_,i)=>"T"+i),wood=cast(forest,forest),many=run(make(),wood);
  const ways=forest.map(n=>many.clips.filter(c=>c.start===0&&c.effect===16&&!c.except?.includes(n)));
  assert(ways.every(w=>w.length===1)&&new Set(ways.slice(0,4).map(w=>w[0])).size===4,"twelve trees move in four ways, each lit once");
  for(const models of [yard,wood]){
    const meters=make();meters.clips=[];meters.arrangement[0].edit.effect=58;
    const ban=new Set([17,67]),p=run(meters,models,{blocked:ban});
    assert(models.filter(m=>m.role==="Tree 360").every(m=>p.clips.some(c=>c.start===0&&c.end===600&&(c.target==="Trees"||c.target==="@"+m.name)&&!c.except?.includes(m.name))),"meters never show on trees");
    await checkTake(p,build,models,analysis,paint,{blocked:ban});
    assert(!p.clips.some(c=>ban.has(c.effect)),"blocked effects stay out");
  }
  assert(run(make(),yard,{limit:5}).clips.length<=6,"finish respects the layer limit");
  const section=(label,start,end)=>({label,start,end});
  assert(bigMoments({step:20,sections:[section("Break",0,400),section("Chorus",400,900)]}).length===0&&
    bigMoments({step:20,impacts:[401],sections:[section("Break",0,400),section("Chorus",400,900)]}).length===1,"a renamed drop still counts");
  assert(bigMoments({step:20,sections:[section("Build",0,400),section("Drop",400,500),section("Build",500,600),section("Drop",600,900)]}).length===1,"blackouts stay special");
  assert(musicEnd(analysis,frames)===2320,"silence at the end is not music");
  assert(flashes(Array.from({length:100},(_,i)=>i%4<2?.9:.1)).windows.length>0&&flashes(Array(100).fill(.5)).worst===0&&
    flashes(Array.from({length:200},(_,i)=>i%20<10?.9:.1)).worst<=3,"flash counting");
  // A take with a hole, a late drop and a prop that never lights gets repaired.
  const broken=make();broken.finished={};broken.arrangement[2].edit.fades={rise:200,fall:0,curve:"smooth"};
  broken.arrangement[3].empty=true;broken.clips=[{start:0,end:frames,effect:67,target:"@Roof",lane:3,opacity:100,blend:"Replace",speed:1,params:{"Light level":[[0,0]]}}];
  const before=judge(broken,Object.assign(build(broken),{cast:yard}),analysis,await measure(build(broken),yard,paint));
  const bad=before.filter(r=>!r.ok).map(r=>r.id);
  assert(["land","gaps","props"].every(id=>bad.includes(id)),"problems are found: "+bad);
  const fixed=await checkTake(broken,build,yard,analysis,paint);
  assert(["land","gaps","props"].every(id=>fixed.find(r=>r.id===id).ok&&fixed.find(r=>r.id===id).fixed),"problems are repaired: "+JSON.stringify(fixed.filter(r=>!r.ok)));
  const alone=make(),count=alone.clips.length;await checkTake(alone,build,yard,analysis,paint,{fix:false});
  assert(alone.clips.length===count,"report-only checks change nothing");
  assert(cause('Cannot find "Our Song.mp3" in D:\\Shows\\Smith Family')==="not found"&&cause("Acid wash · 1 effect · Smith Roof")==="other","errors become causes, never text");
  assert(skipReason("A · DmxSmith")==="other reason"&&skipReason("A · DmxSkull")==="type DmxSkull","only known types");
  assert(skipReason("Smith Roof · Cube")==="type Cube"&&skipReason("Roof · Smith special")==="other reason"&&skipReason("A · B · Shadow model")==="Shadow model","skip reasons come from a fixed list");
  const facts=layoutFacts({models:[{enabled:true,points:[1,2]},{enabled:false,points:[1]}],skipped:["Smith cube · Cube","Other · Cube"]}).join("|");
  assert(facts.includes("1 of 2, 2 lights")&&facts.includes("2 × type Cube")&&!facts.includes("Smith"),"layout facts: "+facts);
}
{
  const demo=demoLayout().models,has=(role,n)=>demo.filter(m=>m.role===role&&m.name.startsWith("Coro ")).length===n;
  assert(has("Snowflake",2)&&has("Coro",6)&&demo.some(m=>m.name==="Coro Singing Tree"),"the demo yard has coro props");
  assert(new Set(demo.map(m=>m.name)).size===demo.length&&demo.every(m=>m.points.every(p=>Number.isFinite(p.x)&&Number.isFinite(p.y)&&p.y>=0&&p.x>=0&&p.x<=1040)),"demo props have their own names and stay in the yard");
}
// Follow the music: the song map finds real changes, and the planner acts only on them.
import { value as paramValue } from "./spatial.js";
import { songMap, partCurves, HOME } from "./songmap.js";
import { follow, followLevel, attacks } from "./follow.js";
{
  const frames=3840,step=20,on=(spans,v)=>Array.from({length:frames},(_,f)=>spans.some(([a,b])=>f>=a&&f<b)?v:0);
  // 120 BPM, 48 bars of 80 frames. Voice alone, band enters at 960, one bar out at 1760, voice returns 2560, silence 3200-3400.
  const drums=on([[960,1760],[1840,2560]],180),bass=on([[960,1760],[1840,2560]],170),vocals=on([[0,960],[2560,3200],[3400,frames]],150),other=on([[0,3200],[3400,frames]],60);
  const mix=drums.map((v,f)=>v||bass[f]?220:vocals[f]?90:other[f]?40:0);
  const deep={format:"LumaAnalysis/1",duration:96,meter:4,methods:{stems:"demucs"},tempo:{bpm:120},beats:Array.from({length:192},(_,i)=>i/2),downbeats:Array.from({length:48},(_,i)=>i*2),
    vocals:[[0,24],[64,80],[85,96]],events:{snare:[],kick:[]},curves:{energy:{mix,drums,bass,vocals,other},hits:[[],[],[]]},silences:[[80,85]]};
  const sections=[["Verse",960],["Drop",2560],["Verse",3000],["Chorus",frames]].map(([label,end],i,all)=>({label,start:i?all[i-1][1]:0,end,part:{}}));
  const map=songMap({deep},{frames,step,sections});
  const starts=map.scenes.map(q=>q.start);
  assert([960,1760,1840,2560].every(f=>starts.includes(f)),"real changes start scenes: "+starts);
  assert(!starts.some(f=>f>0&&f<960||f>960&&f<1760||f>1840&&f<2560),"nothing changes while the music holds: "+starts);
  const drop=map.scenes.find(q=>q.start===960),gap=map.scenes.find(q=>q.start===1760);
  assert(drop.enters.includes("drums")&&drop.enters.includes("bass")&&drop.leaves.includes("vocals")&&drop.size===3,"instruments that enter and leave are named");
  assert(gap.short&&gap.leaves.includes("drums"),"one bar without the band is its own moment");
  const fixed=songMap({deep},{frames,step,sections,fixed:true}).scenes.map(q=>q.start);
  assert(sections.every(q=>fixed.includes(q.start)),"sections set by hand always start a scene: "+fixed);
  const basic=songMap({rms:Float32Array.from(mix,v=>v/600),bass:Float32Array.from(bass,v=>v/255),treble:Float32Array.from(other,v=>v/255),hits:[Float32Array.from(drums,v=>v/255),new Float32Array(frames),new Float32Array(frames)]},{frames,step,sections});
  assert([960,2560].every(f=>basic.scenes.some(q=>Math.abs(q.start-f)<=step)),"works without Deep Analysis");
  assert(songMap({rms:new Float32Array(200),bass:new Float32Array(200),treble:new Float32Array(200)},{frames:200,step:20,sections:[{label:"Verse",start:0,end:200}]}).scenes.length===1,"a silent file is one scene");
  const keys=followLevel(map,i=>map.level.mix[i],900,1100);
  assert(keys[0][0]===0&&keys.at(-1)[0]===1&&keys.every(([x,v],i)=>v>=0&&v<=2&&(!i||x>keys[i-1][0])),"valid keyframes");
  const jump=keys.findIndex(([x])=>x*199+900>=959.5);
  assert(keys[jump][1]>keys[jump-1][1]*1.8,"a jump in the music stays a jump in the lights");
  assert(followLevel(map,i=>i%2,0,frames).length<=101,"never more keyframes than a clip can hold");
  const plucks=new Float32Array(400);for(const f of [40,120,200,280])for(let k=0;k<30;k++)plucks[f+k]=Math.exp(-k/8);
  assert(attacks(plucks,0,400,10).map(q=>q.f).every((f,i)=>Math.abs(f-[40,120,200,280][i])<=1)&&attacks(plucks,0,400,10).length===4,"finds each note once");
  const cast=["Left","TreeA","TreeB","TreeC","Pole","Star","Roof"].map((name,i)=>({name,role:name.startsWith("Tree")?"Tree 360":name==="Pole"?"Matrix":name==="Star"?"Snowflake":"Outline",enabled:true,points:[{X:i/6,Y:.5}]}));
  const plan=(extra={},models=cast)=>follow({style:"Main Stage",palette:"Acid wash",effects:[0,18,67],clips:[]},{map,curves:partCurves({deep},frames),sections,frames,step,models,take:0,freedom:1,gentle:false,
    look:()=>({trees:[16,18,25],quiet:[67],peak:[84,0],effects:[0,67]}),rests:[[3200,3400]],routes:HOME,parts:true,events:deep.events,options:{},...extra});
  const valid=p=>p.arrangement.at(-1).end===frames&&p.arrangement.every((r,i)=>r.end>(p.arrangement[i-1]?.end||0))&&p.clips.every(c=>Number.isInteger(c.start)&&Number.isInteger(c.end)&&c.end>c.start&&c.end<=frames&&c.speed>=.1&&c.speed<=4&&c.lane>=1&&c.lane<=1500&&c.opacity>0&&c.opacity<=100&&c.fades.rise>=0&&c.fades.rise+c.fades.fall<c.end-c.start&&c.fades.rise<=400&&c.fades.fall<=400&&(c.elapsed||0)<=c.start&&(!c.hitMix||c.hitMix.length===3)&&Object.values(c.params||{}).every(k=>k.length<=101)&&
    (c.elapsed===undefined||Number.isInteger(c.elapsed)&&c.elapsed>0)&&(!c.hitMix||c.hitMix.every(v=>v>=0&&v<=100))&&(c.params?.["Light level"]||[]).every(([x,v],i,k)=>x>=0&&x<=1&&v>=0&&v<=2&&(!i||x>k[i-1][0])));
  const show=plan();
  assert(valid(show),"follow makes valid clips");
  const house=show.clips.filter(c=>c.target==="Outline"&&c.hitMix);
  assert(house.length&&house.every(c=>c.start>=960&&c.end<=2560)&&!house.some(c=>c.start<1840&&c.end>1760),"the kick's props light only while drums play");
  assert(new Set(house.map(c=>c.effect)).size===1,"a sound keeps its look all song");
  assert(!show.clips.some(c=>c.start<3400&&c.end>3200)&&show.arrangement.some(r=>r.empty&&r.end===3400),"silence stays dark");
  const trees=show.clips.filter(c=>c.lane>=2&&c.lane<=8&&c.start>=1840&&c.start<2560),before=show.clips.filter(c=>c.lane>=2&&c.lane<=8&&c.start===960);
  assert(trees.length&&before[0].effect===trees[0].effect,"the look comes back after a one-bar gap");
  for(const take of [0,1,2])for(const freedom of [0,1,2,3])for(const gentle of [false,true])assert(valid(plan({take,freedom,gentle})),"version "+take+", freedom "+freedom);
  assert(valid(plan({parts:false}))&&!plan({parts:false}).clips.length,"one shared look when prop layers are off");
  assert(valid(plan({},cast.filter(m=>m.role==="Outline")))&&valid(plan({},cast.slice(0,1)))&&valid(plan({},Array.from({length:20},(_,i)=>({...cast[1],name:"T"+i})))),"yards without trees, with one prop and with 20 trees");
  const few=plan({blocked:new Set([16,17,18,67,8,10])});
  assert(valid(few)&&!few.clips.some(c=>[16,17,18,8,10].includes(c.effect))&&few.arrangement.every(r=>r.edit.effect!==67),"blocked effects stay out");
  assert(plan({limit:9}).clips.length<=9,"layer limit");
  const tiny=[0,40,45,200].map((start,i,all)=>({label:"Verse",start,end:all[i+1]??frames,part:i===1?{color:"Aurora",pick:"Aurora"}:{}}));
  const small=songMap({deep},{frames,step,sections:tiny,fixed:true});
  assert(tiny.every(q=>small.scenes.some(v=>v.start===q.start)),"sections shorter than a beat survive: "+small.scenes.map(q=>q.start));
  assert(plan({map:small,sections:tiny}).arrangement.find(r=>r.end===45).edit.palette==="Aurora","and keep their own colors");
  // Alternate kick-only and snare-only stretches: each one opens only its own props.
  const hits=[0,1].map(k=>Float32Array.from({length:frames},(_,f)=>f%20===0&&(f<1360)===(k===0)?1:0)).concat(new Float32Array(frames));
  const split=plan({hits}),opens=(target,f)=>{const c=split.clips.find(c=>c.target===target&&c.hitMix&&c.start<=f&&c.end>f);return c?paramValue(c.params["Light level"],(f-c.start)/(c.end-c.start-1),0):0};
  assert(opens("Outline",1200)>2*opens("Props",1200)&&opens("Props",1600)>2*opens("Outline",1600),"kick props rest while only the snare plays");
  const off=plan({routes:{},events:{snare:[880,890,900,910,920].map(f=>[f/40,.9]),cymbals:[[30,1]]}});
  assert(!off.clips.some(c=>c.hitMix||[20,23].includes(c.lane)||c.target==="Outline"),"no accents at all when they are switched off");
  assert(plan({routes:{...HOME,vocals:"Outline"}}).clips.some(c=>c.target==="Outline"&&c.start===0),"a sound sent to a prop plays there");
  const one=plan({routes:{...HOME,kick:"@TreeA"}});assert(one.clips.some(c=>c.target==="@TreeA"&&c.hitMix?.[0])&&!one.clips.some(c=>c.target==="Trees"&&c.hitMix?.[0]),"a sound sent to one tree stays on it");
  // Beats every half second but no bar lines, and a section that starts between two beats.
  const loose={...deep,downbeats:[]};
  assert(songMap({deep:loose},{frames,step,sections:tiny,fixed:true}).bars.every(f=>f%80===0),"extra section starts do not move the bar lines");
  for(const [name,only] of [["kick",{kick:"x"}],["bass",{bass:"x"}],["vocals",{vocals:"x"}],["melody",{melody:"x"}]]){
    const alone=name==="melody"?vocals.map(()=>0):vocals,soft={...deep,vocals:name==="melody"?[]:deep.vocals,curves:{...deep.curves,energy:{mix:mix.map(v=>v>200?v:v*.6),drums,bass,vocals:alone,other}}};
    const as=t=>JSON.stringify(plan({routes:{[name]:t},map:songMap({deep:soft},{frames,step,sections}),curves:partCurves({deep:soft},frames)}).clips);
    assert(as("Solo")!==as("Trees"),name+": passing between trees differs from all trees");
    if(name==="kick"||name==="bass")assert(as("Trees")!==as("Off"),name+": all trees differs from off");
  }
  // Half an hour that swings between loud and quiet every eight seconds.
  {const F=72000,wave=Array.from({length:F},(_,f)=>Math.floor(f/320)%2?10:180),zero=new Array(F).fill(0),long={format:"LumaAnalysis/1",duration:1800,meter:4,methods:{stems:"demucs"},tempo:{bpm:120},beats:Array.from({length:3600},(_,i)=>i/2),downbeats:[],vocals:[],events:{},curves:{energy:{mix:wave,drums:wave,bass:wave,vocals:zero,other:wave},hits:[[],[],[]]},silences:[]};
   const eight=Array.from({length:8},(_,i)=>({...cast[1],name:"T"+i,points:[{X:i/8,Y:.5}]})),one=[{label:"Verse",start:0,end:F,part:{}}];let p;
   for(const coarse of [1,1.6,2.6,4.5,9,20]){p=plan({frames:F,sections:one,map:songMap({deep:long},{frames:F,step,sections:one,calm:coarse*.65*.7}),curves:partCurves({deep:long},F),coarse,take:2,freedom:3,rests:[],events:{},models:eight},eight);if(!p.follow.full)break}
   assert(!p.follow.full&&Math.max(...p.clips.map(c=>c.end))===F,"a restless half hour is lit to the end")}
  const quietPart=plan({routes:{...HOME,kick:"Trees"},sections:sections.map(q=>({...q,part:{accents:false}}))});assert(!quietPart.clips.some(c=>c.hitMix),"accents off for a section reaches the trees too");
  const panels=plan({take:2},Array.from({length:9},(_,i)=>({...cast[4],name:"P"+i})));assert(panels.clips.some(c=>c.target==="Matrix")&&!panels.clips.some(c=>c.target==="Matrix"&&(c.blend==="Replace"||c.effect===63)),"a sound that owns the whole yard does not black it out");
  // Passing between trees changes tree on real bar lines, even with a section that starts between beats.
  {const even={...loose,vocals:[],silences:[],curves:{...deep.curves,energy:Object.fromEntries(["mix","drums","bass","other"].map(k=>[k,new Array(frames).fill(180)]).concat([["vocals",new Array(frames).fill(0)]]))}};
   const r=plan({routes:{bass:"Solo"},sections:tiny,rests:[],map:songMap({deep:even},{frames,step,sections:tiny,fixed:true}),curves:partCurves({deep:even},frames)});
   const turns=r.clips.filter(c=>c.lane===24&&c.start>45&&!tiny.some(q=>q.start===c.start));assert(turns.length>9&&turns.every(c=>c.start%80===0),"tree passes land on bar lines: "+turns.slice(0,5).map(c=>c.start))}
  for(const n of [1,9,60]){const many=Array.from({length:n},(_,i)=>({...cast[1],name:"T"+i,points:[{X:i/n,Y:.5}]}));assert(JSON.stringify(plan({routes:{bass:"Solo"}},many).clips)!==JSON.stringify(plan({routes:{}},many).clips),"bass still shows on "+n+" trees")}
  assert(!plan({take:2},[cast[4]]).clips.some(c=>c.blend==="Replace"&&c.target==="Matrix"),"a single matrix is not blacked out");
  // Two dropouts one beat apart share a cut. No scene may be empty.
  {const out=f=>f>=740&&f<800||f>=820&&f<880,on2=v=>Array.from({length:frames},(_,f)=>out(f)?0:v),twice={...deep,vocals:[],silences:[],curves:{...deep.curves,energy:{mix:Array.from({length:frames},(_,f)=>out(f)?30:200),drums:on2(180),bass:on2(180),vocals:on2(0),other:on2(60)}}};
   const m=songMap({deep:twice},{frames,step,sections:[{label:"Verse",start:0,end:frames}]});assert(m.scenes.every(q=>q.end>q.start&&q.y>q.x),"no empty scenes: "+m.scenes.map(q=>q.start))}
  for(const [shape,tilt] of [["diamond",45],["121",0]]){const r=plan({options:{shapes:100},reveal:{shape}}).clips.filter(c=>c.lane===19);assert(r.length&&r.every(c=>c.effect===121&&c.params.Tilt[0][1]===tilt),shape+" reveal keeps its shape")}
  assert(plan({limit:12}).follow.full&&!show.follow.full,"running out of layers is reported");
  const outline=plan({},cast.filter(m=>m.role==="Outline"));assert(outline.clips.length&&!outline.clips.some(c=>c.target==="All"&&c.blend==="Replace"),"a yard without trees keeps its base look visible");
  const word=plan({marks:[{start:400,kind:"Star topper"}]});assert(word.clips.some(c=>c.lane===40&&c.start===400),"lyric cues still show");
}
results.textContent =
  "Passed • keyframes, range regeneration, locks, 230 palettes, editable sections, motion speed, fades, crossfades, stereo beat detection, music hits, style sections, remapping, presets, section palettes, dynamics, drops, breaks, model mapping, ready-made props, timing, gaps, layers, deep analysis, show rules and all " + fx.length + " effects";
