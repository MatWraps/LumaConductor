import { profiles } from "./profiles.js";
import {signatures,signature,isReveal,revealDistance} from "./signature.js";
import { parameters, spatial, spatialNames } from "./spatial.js";
import { palettes, rotateColor } from "./colors.js";
import { megaNames, megaPattern } from "./mega.js";
import { partyNames, party, isParty } from "./party.js";
import { level, defaults, fitFade } from "./fades.js";
import { savedView, rotate3 } from "./conductor.js";
import { hitBoost } from "./motion.js";
import { propPoints } from "./props.js";

const TAU = Math.PI * 2,
  sin = Math.sin,
  abs = Math.abs,
  clamp = (x) => Math.min(1, Math.max(0, x));
const fract = (x) => x - Math.floor(x),
  hash = (x) => fract(sin(x * 78.233 + 3.13) * 43758.5453);
const fx = [
  "Ribbons",
  "Starfall",
  "Shockwave",
  "Meteors",
  "Orbit",
  "Aurora",
  "Lasers",
  "Pinwheel",
  "Chase",
  "Snow",
  "Explosion",
  "Star",
  "Heart",
  "Diamond",
  "Hexagon",
  "Fireworks",
  "Double helix",
  "Barber pole",
  "Orbit rings",
  "Vortex",
  "Spiral rain",
  "Lighthouse",
  "DNA ladder",
  "Crown",
  "Peacock fan",
  "Mirror wings",
  "Chevron",
  "Curtain",
  "Fountain",
  "Pendulum",
  "Scallops",
  "Zipper",
  "Spectrum",
  "Warp tunnel",
  "Plasma",
  "Pixel rain",
  "Checker",
  "Radar",
  "Lissajous",
  "Equalizer",
  "Star gate",
  "Ripple tank",
  "Ice spokes",
  "Crystal bloom",
  "Snow spin",
  "Frost tips",
  "Petals",
  "Halo chase",
  "Spark burst",
  "Kaleidoscope",
  "Sweep right",
  "Sweep left",
  "Sweep up",
  "Sweep down",
  "Split sweep",
  "Gather",
  "Diagonal",
  "Ping pong",
  "VU bars",
  "Peak hold",
  "Stereo VU",
  "Waveform",
  "Bass bloom",
  "Spectral ring",
  "Volume trail",
  "Beat bounce",
  "Marquee",
  "Silk",
  "Lattice",
  "Searchlights",
  "Infinity",
  "Rainbows",
  "Heartbeat",
  "Tri prism",
  ...megaNames,
  ...spatialNames,
  "Snowman", "Gift wrap", "Bell swing", "Hearth", "Star topper", "Peppermint twist",
  "Signal loss", "Flatline", "Turntable", "Echo trail", "Standby",
  "Laser curtain", "Crossed lasers", "Fan of light", "Laser cage", "Chasing beams", "Diamond pulse", "Turning frames", "Star portal", "Hex tunnel", "Traveling halo",
  ...signatures,
  "Blackout",
  ...partyNames,
];
const banks = {
  Show: [0, 10],
  Shapes: [10, 16],
  "360°": [16, 24],
  "180°": [24, 32],
  Panels: [32, 42],
  Coro: [42, 50],
  Sweeps: [50, 58],
  Music: [58, 66],
  Stage: [66, 74],
  "Mega trees": [74, 84],
  "Street party": [128, 145],
  "Whole house": [84, 92, 103, 113, 121, 128],
  "Story": [92,98],
  Signature: [113,127],
  "Sound cues": [98,103],
};
const presets = {
  Cosmic: ["Aurora", 78, 4, [0, 1, 10, 3, 4, 5, 7, 15]],
  Rave: ["Acid wash", 96, 2, [6, 10, 8, 7, 0, 3, 4, 15]],
  Classic: ["Candy cane", 62, 8, [0, 8, 9, 2, 1]],
  Winter: ["First snow", 42, 8, [9, 5, 1, 0]],
  Disco: ["Supernova", 84, 2, [66, 58, 7, 57, 36, 54, 59, 15]],
  Orchestral: ["Royal gold", 66, 8, [67, 52, 30, 62, 2, 54, 0, 1]],
  Synthwave: ["Blacklight", 88, 4, [55, 61, 68, 33, 63, 56, 34, 51]],
  Studio: ["Lagoon", 80, 2, [58, 59, 60, 61, 62, 63, 64, 65]],
  Broadway: ["Royal gold", 81, 4, [69, 66, 27, 50, 51, 24, 56, 10]],
  Glacier: ["First snow", 54, 4, [53, 45, 67, 43, 55, 3, 18, 5]],
  Carnival: ["Supernova", 89, 2, [71, 73, 7, 28, 57, 46, 15, 54]],
  "Laser show": ["Blacklight", 88, 2, [103,108,104,109,105,110,106,111,107,112]],
  "Modern Christmas": ["Candy cane", 80, 2, [0,9,17,52,67,84,97,96]],
  "Snow Globe": ["Polar lights", 78, 2, [9, 18, 1, 52, 0, 45, 2, 67]],
  Afterburn: ["Solar flare", 88, 2, [90, 86, 84, 89, 10, 15, 91, 7]],
  "Deep orbit": ["Deep space", 77, 4, [87, 88, 85, 84, 18, 89, 91, 34]],
  "Garden party": ["Blush and sage", 55, 8, [89, 67, 1, 5, 46, 0, 18]],
  Noir: ["Monochrome", 70, 4, [72, 56, 69, 65, 50, 55, 37, 70]],
  ...Object.fromEntries(Object.entries(profiles).map(([name,p])=>[name,p.preset])),
};
function bounds(points, key) {
  let lo = Infinity,
    hi = -Infinity;
  for (const p of points) {
    lo = Math.min(lo, p[key]);
    hi = Math.max(hi, p[key]);
  }
  return [lo, hi - lo || 1];
}
function model(name, type, points, role) {
  const [x, w] = bounds(points, "x"),
    [y, h] = bounds(points, "y");
  points.forEach((p, i) => {
    p.u ??= ((p.x - x) / w) * 2 - 1;
    p.v ??= (p.y - y) / h;
    p.az ??= (p.u + 1) * 0.5;
    p.dist = Math.hypot(p.u, 2 * p.v - 1);
    p.theta = Math.atan2(2 * p.v - 1, p.u) / TAU;
    p.line = i / Math.max(1, points.length - 1);
    p.seed = hash(i + x * 2 + y);
    if (![p.x, p.y, p.u, p.v].every(Number.isFinite))
      throw Error("Invalid coordinates");
  });
  return { name, type, points, role, enabled: true };
}
// Keep physical data order separate from the xLights Single Line buffer.
function gridOrder(points, grid, w) {
  const rowMajor = w.axis === "Rows",
    down = w.corner[0] === "T",
    left = w.corner[1] === "L";
  const rank = (p) => {
    let x = left ? p.col : grid.w - 1 - p.col,
      y = down ? grid.h - 1 - p.row : p.row;
    let lane = rowMajor ? y : x,
      n = rowMajor ? grid.w : grid.h,
      place = rowMajor ? x : y;
    if (w.snake && (lane % (w.folds || Infinity)) % 2) place = n - 1 - place;
    return lane * n + place;
  };
  return points.slice().sort((a, b) => rank(a) - rank(b));
}
// Only props in the chosen preview count toward the limit. Unselected props are still listed
// under Models, so they get their own memory budget.
const MAX_LIGHTS = 500000;
// Turns off the props that do not fit in the limit and returns their names.
function limitLights(models, max = MAX_LIGHTS) {
  const over = [];
  let total = 0;
  for (const m of models)
    if (m.enabled) {
      if (total + m.points.length > max) {
        m.enabled = false;
        over.push(m.name);
      } else total += m.points.length;
    }
  return over;
}
// After a refresh, keep each prop as the user left it, unless another preview was chosen in xLights.
function carrySelection(prev, next, max = MAX_LIGHTS) {
  // "shown" differs from "group" when the chosen preview was empty and another one stood in.
  if ((prev.shown ?? prev.group) !== (next.shown ?? next.group)) return;
  const old = new Map(prev.models.map((m) => [m.name, m])),
    fresh = next.models.map((m) => m.enabled),
    limited = new Set(next.over || []),
    kept = [],
    added = [];
  for (const m of next.models) {
    const was = old.get(m.name),
      same = was && was.group === m.group;
    // The limit is applied again below, once the user's own choices are back.
    m.enabled = same ? was.enabled : m.enabled || limited.has(m.name);
    (same ? kept : added).push(m);
  }
  if (!next.models.some((m) => m.enabled))
    next.models.forEach((m, i) => (m.enabled = fresh[i]));
  // Props already in the show keep their place; new ones use the room that is left.
  const named = new Set([...(prev.over || []), ...limitLights([...kept, ...added], max)]);
  next.over = next.models.filter((m) => !m.enabled && named.has(m.name)).map((m) => m.name);
}
function parseLayout(text, max = MAX_LIGHTS) {
  const doc = new DOMParser().parseFromString(text, "application/xml");
  if (doc.querySelector("parsererror"))
    throw Error("Could not read XML. Choose xlights_rgbeffects.xml.");
  const models = [],
    skipped = [];
  const view = savedView(doc);
  const group =
    doc.querySelector("settings > storedLayoutGroup")?.getAttribute("value") ||
    "Default";
  const loaded = { on: 0, off: 0 };
  for (const el of doc.querySelectorAll("models > model")) {
    const a = (k) => el.getAttribute(k),
      num = (k, d = 0) => Number(a(k) || d);
    const name = a("name"),
      type = a("DisplayAs");
    try {
      if (!name || a("ShadowModelFor")) throw Error("Shadow model");
      if (
        a("LayoutGroup") === "Unassigned" ||
        a("Active") === "0" ||
        a("Active") === "false"
      )
        throw Error("Inactive or unassigned");
      if (a("StringType") && !/^[RGB]{3} Nodes$/i.test(a("StringType")))
        throw Error("Requires RGB nodes");
      const x = num("WorldPosX"),
        y = num("WorldPosY"),
        z = num("WorldPosZ"),
        sz = num("ScaleZ", 1),
        sx = num("ScaleX", 1),
        sy = num("ScaleY", 1);
      let pts = [],
        role = "Outline",
        placed = false;
      let grid = null;
      const ready = propPoints(type, a);
      if (ready) {
        pts = ready.points;
        role = ready.role;
        placed = ready.placed;
      } else if (/^(Tree( |$)|Vert Matrix|Horiz Matrix|Matrix)/i.test(type)) {
        const strings = num("NumStrings", num("Strings", num("parm1"))),
          length = num("NodesPerString", num("parm2"));
        const folds = num(
          "StrandsPerString",
          num("NumStrandsPerString", num("NumStrands", num("parm3", 1))),
        );
        const wide = /Horiz/i.test(type),
          tree = /^Tree/i.test(type);
        if (
          ![strings, length, folds].every(
            (n) => Number.isInteger(n) && n > 0,
          ) ||
          length % folds ||
          strings * length > max ||
          a("AlternateNodes") === "true"
        )
          throw Error("Unsupported strand configuration");
        const deg =
          parseFloat(type.split(" ")[1]) ||
          num("Degrees", num("TreeDegrees", 180));
        role = tree ? (deg > 180 ? "Tree 360" : "Tree 180") : "Matrix";
        const cols = wide ? length / folds : strings * folds,
          rows = wide ? strings * folds : length / folds;
        const wiring = {
          axis: wide ? "Rows" : "Columns",
          corner:
            (a("StartSide") === "T" ? "T" : "B") +
            (a("Dir") === "R" ? "R" : "L"),
          snake: folds > 1 && a("NoZig") !== "true",
          folds,
          reverse: false,
        };
        grid = { w: cols, h: rows, wiring };
        for (let row = 0; row < rows; row++)
          for (let col = 0; col < cols; col++) {
            const v = row / Math.max(1, rows - 1),
              az = col / Math.max(1, cols - (deg >= 360 ? 0 : 1));
            const ang =
              ((az - 0.5) * deg * TAU) / 360 +
              (num("TreeRotation") * TAU) / 360;
            const u = tree ? sin(ang) : (col / Math.max(1, cols - 1)) * 2 - 1;
            pts.push({
              u,
              v,
              az,
              z:
                z +
                (tree ? sz * Math.cos(ang) * cols * 0.5 * (1 - 0.95 * v) : 0),
              x: x + sx * u * cols * 0.5 * (tree ? 1 - 0.95 * v : 1),
              y: y + sy * (v - 0.5) * rows,
              col,
              row,
            });
          }
        pts = gridOrder(pts, grid, wiring);
      } else if (type === "Custom") {
        const ids = new Map(),
          w = num("CustomWidth", num("parm1")),
          h = num("CustomHeight", num("parm2")),
          d = num("Depth", 1);
        if (!(w > 0 && h > 0)) throw Error("Invalid grid size");
        role = /tree|fir/i.test(name)
          ? d > 1
            ? "Tree 360"
            : "Tree 180"
          : /snow.?flake|crystal/i.test(name)
            ? "Snowflake"
            : /star|spinner|wreath|coro|bulb|p[- ]?pix|cane|angel|bell|bow|flower|flake|prop/i.test(
                  name,
                )
              ? "Coro"
              : "Matrix";
        function add(id, r, c, z = 0) {
          if (!(id > 0) || ids.has(id)) return;
          const dx = c - (w - 1) / 2,
            dz = z - (d - 1) / 2;
          ids.set(id, {
            id,
            z: num("WorldPosZ") - dz * sz,
            col: c,
            row: h - 1 - r,
            az:
              d > 1
                ? fract(Math.atan2(dx, dz) / TAU + 0.5)
                : c / Math.max(1, w - 1),
            x: x + dx * sx,
            y: y + ((h - 1) / 2 - r) * sy,
            u:
              d > 1
                ? dx / (Math.hypot(dx, dz) || 1)
                : (2 * dx) / Math.max(1, w - 1),
            v: 1 - r / Math.max(1, h - 1),
          });
        }
        if (a("CustomModelCompressed")) {
          for (const row of a("CustomModelCompressed").split(";"))
            add(...row.split(",").map(Number));
        } else {
          (a("CustomModel") || "")
            .split("|")
            .forEach((layer, z) =>
              layer
                .split(";")
                .forEach((row, r) =>
                  row.split(",").forEach((id, c) => add(Number(id), r, c, z)),
                ),
            );
        }
        pts = Array.from(ids.keys())
          .sort((i, j) => i - j)
          .map((id) => ids.get(id));
        if (/matrix|panel|screen|tune.?to|sign|pixel.?pole/i.test(name))
          role = "Matrix";
        else if (/snow.?flake|flake|crystal/i.test(name)) role = "Snowflake";
        else if (/mega.?tree|mini.?tree|pine|spruce|tannenbaum/i.test(name))
          role = d > 1 || /360/.test(name) ? "Tree 360" : "Tree 180";
        else if (/arch|window|roof|eave|outline|gutter|ridge|fence/i.test(name))
          role = "Outline";
        else if (role === "Matrix" && d === 1 && pts.length < w * h * 0.55)
          role = "Coro";
        if (d === 1) grid = { w, h, wiring: null };
      } else if (type === "Single Line" || type === "Poly Line") {
        const n =
          num("NodesPerString", num("parm2")) *
          num("NumStrings", num("parm1", 1));
        if (
          !Number.isInteger(n) ||
          n < 1 ||
          n > max ||
          a("AlternateNodes") === "true" ||
          (a("DropPattern") && a("DropPattern") !== "1")
        )
          throw Error("Unsupported line configuration");
        let path = [
          [0, 0, 0],
          [num("X2", n), num("Y2"), num("Z2")],
        ];
        if (type === "Poly Line") {
          const v = (a("PointData") || "").split(",").map(Number);
          path = Array.from({ length: Math.floor(v.length / 3) }, (_, i) => [
            sx * v[i * 3],
            sy * v[i * 3 + 1],
            sz * v[i * 3 + 2],
          ]);
          if (path.length < 2) throw Error("Missing line points");
        }
        const lengths = [0];
        for (let i = 1; i < path.length; i++) {
          const dist = Math.hypot(
            path[i][0] - path[i - 1][0],
            path[i][1] - path[i - 1][1],
            path[i][2] - path[i - 1][2],
          );
          lengths.push(lengths[i - 1] + num("Seg" + i, dist));
        }
        for (let i = 0, j = 1; i < n; i++) {
          const t = (i / Math.max(1, n - 1)) * lengths.at(-1);
          while (j < path.length - 1 && lengths[j] < t) j++;
          const f = (t - lengths[j - 1]) / (lengths[j] - lengths[j - 1] || 1);
          const at = (k) => path[j - 1][k] * (1 - f) + path[j][k] * f;
          pts.push({ x: x + at(0), y: y + at(1), z: z + at(2) });
        }
      } else throw Error(type || "Unknown model type");
      if (!pts.length) throw Error("No active pixels");
      if (type !== "Poly Line" && type !== "Single Line" && !placed) {
        for (const p of pts) {
          const q = rotate3(
            [p.x - x, p.y - y, p.z - z],
            num("RotateX"),
            num("RotateY"),
            num("RotateZ"),
          );
          p.x = x + q[0];
          p.y = y + q[1];
          p.z = z + q[2];
        }
      }
      if (role === "Outline" && /snow.?flake|crystal/i.test(name))
        role = "Snowflake";
      else if (
        role === "Outline" &&
        /spinner|wreath|star\b|candy.?cane|angel/i.test(name)
      )
        role = "Coro";
      const home = a("LayoutGroup") || "Default",
        enabled =
          group === "All Models" || home === group || home === "All Previews",
        kind = enabled ? "on" : "off";
      if (loaded[kind] + pts.length > max * (enabled ? 2 : 1))
        throw Error(
          enabled
            ? "Over the light limit"
            : "Not in the chosen preview, and the layout is very large",
        );
      loaded[kind] += pts.length;
      const prop = model(name, type, pts, role);
      prop.group = home;
      prop.enabled = enabled;
      prop.grid = grid;
      prop.deep = type === "Custom" && num("Depth", 1) > 1;
      models.push(prop);
    } catch (err) {
      skipped.push(name + " · " + err.message);
    }
  }
  if (!models.length)
    throw Error(
      "No supported RGB models. Check that the layout has pixel props with RGB nodes.",
    );
  let notice = "",
    shown = group;
  if (!models.some((m) => m.enabled)) {
    // Show one other preview, never a mix: Default, or else the one with the most props.
    const sizes = new Map();
    for (const m of models) sizes.set(m.group, (sizes.get(m.group) || 0) + 1);
    const instead = sizes.has("Default")
      ? "Default"
      : [...sizes].sort((a, b) => b[1] - a[1])[0][0];
    for (const m of models) m.enabled = m.group === instead;
    shown = instead;
    notice =
      'The preview "' + group + '" has no usable props, so "' + instead + '" is shown.';
  }
  const over = limitLights(models, max);
  // One prop larger than the whole limit would otherwise leave nothing to show.
  if (!models.some((m) => m.enabled))
    throw Error(
      "A single prop is over the limit of " + max.toLocaleString("en-US") + " lights.",
    );
  return { models, skipped, view, group, shown, over, notice };
}
function prepare(models) {
  const pts = models.flatMap((m) => m.points),
    [x, w] = bounds(pts, "x"),
    [y, h] = bounds(pts, "y");
  let max = 0;
  for (const p of pts) {
    p.X = (p.x - x) / w;
    p.Y = (p.y - y) / h;
    p.r = Math.hypot((p.X - 0.5) * w, (p.Y - 0.5) * h);
    max = Math.max(max, p.r);
    p.angle = Math.atan2((p.Y - 0.5) * h, (p.X - 0.5) * w) / TAU;
  }
  for (const p of pts) p.r /= max || 1;
  return { w, h, pts };
}
function demoLayout() {
  const models = [];
  function line(name, ...path) {
    const pts = [];
    for (let j = 1; j < path.length; j++) {
      const [x, y] = path[j - 1],
        [a, b] = path[j],
        n = Math.ceil(Math.hypot(a - x, b - y) / 3.8);
      for (let i = 0; i < n; i++)
        pts.push({ x: x + ((a - x) * i) / n, y: y + ((b - y) * i) / n });
    }
    models.push(model(name, "Poly Line", pts, "Outline"));
  }
  function box(name, x, y, w, h) {
    line(name, [x, y], [x, y + h], [x + w, y + h], [x + w, y], [x, y]);
  }
  line(
    "Roof",
    [191, 149],
    [319, 251],
    [447, 149],
    [546, 237],
    [678, 237],
    [795, 146],
  );
  line(
    "Eaves",
    [198, 142],
    [319, 238],
    [445, 138],
    [550, 226],
    [671, 226],
    [790, 141],
  );
  line("Walls", [212, 18], [212, 132], [776, 132], [776, 18]);
  box("Garage", 239, 20, 157, 90);
  box("Door", 459, 18, 59, 96);
  for (let x of [561, 665]) {
    box("Window " + x, x, 49, 70, 60);
    line("Pane " + x, [x + 35, 49], [x + 35, 109]);
  }
  for (let i = 0; i < 5; i++) {
    let pts = [],
      cx = [69, 161, 828, 920, 995][i],
      h = [217, 145, 142, 236, 110][i];
    for (let row = 0; row < 55; row++)
      for (let col = 0; col < 19; col++) {
        let u = col / 9 - 1,
          v = row / 54;
        const az = col / 19,
          face = i % 2 ? u : sin(TAU * (az - 0.5));
        pts.push({
          x: cx + face * (1 - v) * h * 0.261,
          y: 15 + h * v,
          u: face,
          v,
          az,
        });
      }
    models.push(
      model("Fir " + (i + 1), "Custom", pts, i % 2 ? "Tree 180" : "Tree 360"),
    );
    const path = [];
    for (let j = 0; j <= 10; j++) {
      const t = (j * TAU) / 10,
        r = j % 2 ? 7 : 16;
      path.push([cx + r * sin(t), h + 31 + r * Math.cos(t)]);
    }
    line("Star " + (i + 1), ...path);
    models.at(-1).role = "Coro";
  }
  for (let x of [319, 607]) {
    const pts = [];
    for (let i = -12; i <= 12; i++)
      for (let j = -12; j <= 12; j++)
        if (i * i + j * j <= 144)
          pts.push({ x: x + 2.55 * i, y: 177 + j * 2.55 });
    models.push(model("Spinner " + x, "Custom", pts, "Matrix"));
  }
  for (let i = 0; i < 8; i++)
    line(
      "Arch " + i,
      ...Array.from({ length: 25 }, (_, j) => [
        211 + i * 71 + j * 2.94,
        7 + 25 * sin((j * Math.PI) / 24),
      ]),
    );
  line("Ground", [0, 0], [1040, 0]);
  // Flat coro props, the kind sold as kits. Saved demo projects check props by name and light count,
  // so add new ones here and leave the ones above as they are.
  const at = (x, y, r, a) => ({ x: x + r * sin(TAU * a), y: y + r * Math.cos(TAU * a) });
  const coro = (name, role, pts) => models.push(model(name, "Custom", pts, role));
  function spiral(name, x, y, size, turn) {
    const pts = [];
    for (let arm = 0; arm < 10; arm++)
      for (let i = 0; i < 13; i++) {
        const k = (i + 2) / 14;
        pts.push(at(x, y, size * k, arm / 10 + turn * 0.17 * k));
      }
    for (let i = 0; i < 10; i++) pts.push(at(x, y, size * 0.07, i / 10));
    coro(name, "Coro", pts);
  }
  function flake(name, x, y, size) {
    const pts = [{ x, y }];
    for (let arm = 0; arm < 6; arm++) {
      const a = arm / 6, n = Math.round(size / 3);
      for (let i = 1; i <= n; i++) pts.push(at(x, y, (size * i) / n, a));
      for (const [from, reach] of [[0.42, 0.3], [0.68, 0.24]])
        for (const side of [-1, 1]) {
          const root = at(x, y, size * from, a), m = Math.max(2, Math.round((size * reach) / 3));
          for (let i = 1; i <= m; i++) pts.push(at(root.x, root.y, (size * reach * i) / m, a + side / 6));
        }
    }
    coro(name, "Snowflake", pts);
  }
  spiral("Coro Spinner 1", 226, 250, 40, 1);
  spiral("Coro Spinner 2", 752, 250, 40, -1);
  flake("Coro Snowflake 1", 447, 224, 44);
  flake("Coro Snowflake 2", 526, 170, 25);
  const wreath = [];
  for (const [r, n] of [[25, 50], [20.5, 42], [16, 32]])
    for (let i = 0; i < n; i++) wreath.push(at(692, 170, r, i / n));
  coro("Coro Wreath", "Coro", wreath);
  for (const [i, x, way] of [[1, 432, -1], [2, 540, 1]]) {
    const pts = [];
    for (const wide of [-2.2, 2.2]) {
      for (let y = 38; y < 84; y += 3.2) pts.push({ x: x + way * wide, y });
      for (let k = 0; k <= 9; k++) {
        const t = (k / 9) * Math.PI, r = 9 - wide;
        pts.push({ x: x + way * (9 - r * Math.cos(t)) , y: 84 + r * sin(t) });
      }
    }
    coro("Coro Candy Cane " + i, "Coro", pts);
  }
  // A singing tree: a flat cutout with a zigzag edge, two oval eyes, a wide open grin and a star.
  const face = [], X = 318, Y = 35, W = 47, H = 82;
  const trace = (gap, ...path) => {
    for (let j = 1; j < path.length; j++) {
      const [x, y] = path[j - 1], [a, b] = path[j], n = Math.max(1, Math.round(Math.hypot(a - x, b - y) / gap));
      for (let i = 0; i < n; i++) face.push({ x: x + ((a - x) * i) / n, y: y + ((b - y) * i) / n });
    }
  };
  const side = [[0, 1], [0.5, 0.7], [0.34, 0.68], [0.78, 0.38], [0.58, 0.36], [1, 0.04]];
  const base = Array.from({ length: 13 }, (_, i) => [1 - i / 6, 0.04 - 0.05 * sin((i * Math.PI) / 12)]);
  trace(3.6, ...[...side, ...base.slice(1, -1), ...side.map(([x, y]) => [-x, y]).reverse()].map(([x, y]) => [X + x * W, Y + y * H]));
  const oval = (x, y, w, h, n) => { for (let i = 0; i < n; i++) face.push({ x: x + w * sin((TAU * i) / n), y: y + h * Math.cos((TAU * i) / n) }); };
  for (const way of [-1, 1]) {
    oval(X + way * 10, Y + 51, 6.5, 9, 16);
    oval(X + way * 10, Y + 49, 2, 3, 5);
  }
  const grin = (low) => Array.from({ length: 17 }, (_, i) => [X + 29 * (i / 8 - 1), Y + 32 - low * (1 - (i / 8 - 1) ** 2)]);
  trace(3, ...grin(7), ...grin(20).reverse());
  trace(3, ...Array.from({ length: 11 }, (_, i) => { const r = i % 2 ? 3.2 : 7; return [X + r * sin((TAU * i) / 10), Y + H + 7 + r * Math.cos((TAU * i) / 10)]; }));
  coro("Coro Singing Tree", "Coro", face);
  return { models, skipped: [] };
}

// 100 Hz amplitude envelope and onset autocorrelation. Constant-tempo estimate.
function analyze(buffer) {
  const data = buffer.getChannelData(0),
    right = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : data,
    step = buffer.sampleRate / 100;
  const env = new Float32Array(Math.ceil(buffer.duration * 100)),
    onset = env.slice();
  let peak = 0;
  for (let i = 0; i < env.length; i++) {
    let sum = 0,
      n = 0;
    for (
      let j = Math.floor(i * step);
      j < Math.min(data.length, (i + 1) * step);
      j += 3
    ) {
      sum += (data[j] ** 2 + right[j] ** 2) * 0.5;
      n++;
    }
    env[i] = Math.sqrt(sum / (n || 1));
    peak = Math.max(peak, env[i]);
    onset[i] = Math.max(0, env[i] - (env[i - 2] || 0));
  }
  for (let i = 0; i < env.length; i++)
    env[i] = clamp((env[i] * 1.55) / (peak || 1));
  let bpm = 120,
    score = 0;
  for (let tempo = 60; tempo <= 200; tempo += 0.5) {
    let s = 0;
    for (let mult of [1, 2, 4]) {
      const lag = Math.round((mult * 6000) / tempo);
      for (let i = lag; i < onset.length; i++)
        s += (onset[i] * onset[i - lag]) / Math.sqrt(mult);
    }
    if (s > score) {
      bpm = tempo;
      score = s;
    }
  }
  let offset = 0;
  score = 0;
  for (let start = 0; start < 6000 / bpm; start++) {
    let s = 0;
    for (let j = start; j < onset.length; j += 6000 / bpm)
      s += onset[Math.round(j)] || 0;
    if (s > score) {
      score = s;
      offset = start * 10;
    }
  }
  return { bpm, offset, env };
}
function timeline(duration, cfg, env) {
  const frames = Math.ceil(duration * 40),
    step = 2400 / cfg.bpm,
    offset = cfg.offset / 25;
  const scenes = [],
    beats = [];
  for (let i = 0; i * step + offset < frames; i++) {
    const start = Math.round(offset + i * step),
      end = Math.min(frames, Math.round(offset + (i + 1) * step));
    if (end > start) beats.push({ start, end, label: String((i % 4) + 1) });
  }
  let start = 0;
  while (start < frames) {
    const i = scenes.length;
    let end = Math.min(
      frames,
      Math.round(offset + (i + 1) * step * 4 * cfg.bars),
    );
    if (frames - end < step * 2) end = frames;
    const slot = cfg.arrangement?.[i];
    if (slot) end = Math.min(frames, slot.end);
    else if (cfg.arrangement) end = frames;
    if (!(end > start)) throw Error("Invalid scene duration.");
    const edit = slot ? slot.edit : cfg.edits?.[i];
    const source = slot?.source ?? i;
    const effect = edit?.effect ?? cfg.effects[source % cfg.effects.length],
      palette =
        (edit?.inherit ? null : edit?.palette) ??
        (cfg.cycle ? rotateColor(cfg.palette, source) : cfg.palette);
    const colors = (
      palette === cfg.palette ? cfg.colors : palettes[palette]
    ).map((hex) => [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16)));
    const empty = slot ? !!slot.empty : !!cfg.manual && !edit;
    scenes.push({
      start,
      end,
      source,
      empty,
      label: empty ? "Empty" : fx[effect],
      effect,
      colors,
      palette,
      edited: !!edit,
    });
    start = end;
  }
  return {
    frames,
    beats,
    scenes,
    cfg,
    env,
    step,
    offset,
    masterFade: fitFade(cfg.masterFade ?? defaults, frames),
  };
}
// The most beats a clip covers in any 16 frames (0.4 s), from the performed beats when the song has them.
const pace = new WeakMap();
function busiest(show, scene) {
  const phase = show.phase;
  if (!phase) return 16 / show.step;
  let known = pace.get(phase);
  if (!known) pace.set(phase, (known = new Map()));
  const key = scene.start + "-" + scene.end;
  let most = known.get(key);
  if (most === undefined) {
    most = 0;
    for (let f = scene.start; f < scene.end; f++) {
      const to = Math.min(f + 16, phase.length - 1);
      if (to > f) most = Math.max(most, ((phase[to] - phase[f]) * 16) / (to - f));
    }
    known.set(key, most);
  }
  return most;
}
// The bass drum as a meter: up in two frames, then a smooth fall. Hits closer than 0.35 s count as one, even added by hand, so the gate never turns into flashing.
const meters = new WeakMap(); // one per song and tempo
export function kicks(show) {
  const hits = show.heard || show.hits?.[0];
  if (!hits) return null;
  let known = meters.get(hits);
  if (!known) meters.set(hits, (known = new Map()));
  let meter = known.get(show.step);
  if (!meter) {
    meter = new Float32Array(hits.length);
    for (let f = 0, last = -99; f < hits.length; f++) {
      if (hits[f] <= (hits[f - 1] || 0) || (f - last < 14 && hits[f] < 2 * hits[last])) continue; // a pickup must not hide the real kick
      // A softer hit counts when it lands one beat after the last one.
      if (hits[f] < (abs(f - last - show.step) <= 3 ? 0.15 : 0.25)) continue;
      last = f;
      const top = 0.55 + 0.45 * Math.min(1, Math.max(hits[f], hits[f + 1] || 0));
      for (let j = 0; j < 18 && f + j < hits.length; j++)
        meter[f + j] = Math.max(meter[f + j], top * (j ? (1 - (j - 1) / 17) ** 1.6 : 0.6));
    }
    known.set(show.step, meter);
  }
  return meter;
}
const beam = (x, width) => Math.max(0, 1 - abs(fract(x + 0.5) - 0.5) / width);
function renderLayer(
  m,
  frame,
  show,
  rgb,
  pos,
  scene,
  index,
  overlay = false,
  crossMix = null,
) {
  const { frames, step, offset, cfg, env } = show;
  if (scene.trimBefore || scene.trimAfter)
    scene = {
      ...scene,
      start: scene.start - (scene.trimBefore || 0),
      end: scene.end + (scene.trimAfter || 0),
    };
  const opts = parameters(scene, frame);
  const direction = scene.reverse ? -1 : 1;
  const theta0 = ((opts.Angle || 0) * Math.PI) / 180;
  const relay = scene.order || cfg.relay || [];
  const place = Array.isArray(relay) ? relay.indexOf(m.name) : -1;
  const rank = place < 0 ? m.rank || 0 : place;
  const count = Math.max(1, m.count || 1);
  const beat = (show.phase?.[frame] ?? ((frame - offset) / step)) * (scene.speed || 1) * direction,
    t = (frame / 40) * (scene.speed || 1) * direction;
  const elapsed =
    Number.isInteger(scene.elapsed) &&
    scene.elapsed > 0 &&
    scene.elapsed <= 72000
      ? scene.elapsed
      : 0;
  const local =
    (show.phase && scene.start>=elapsed
      ? show.phase[frame]-show.phase[scene.start-elapsed]
      : (frame-scene.start+elapsed)/step) * (scene.speed || 1) * direction;
  const C = scene.colors;
  const pixel = [0, 0, 0];
  let tint = [1, 1, 1];
  if (show.rules?.white) {
    // The most saturated swatch, scaled so its brightest channel is 1.
    let best = -1;
    for (let j = 0; j < 4; j++) {
      const hi = Math.max(...C[j]), lo = Math.min(...C[j]), sat = hi ? (hi - lo) / hi : 0;
      if (sat > best) { best = sat; tint = C[j].map((v) => (hi ? v / hi : 1)); }
    }
  }
  const energy = env[Math.floor(frame * 2.5)] || 0;
  const pulse = opts["Still wash"] || opts["Single pass"] ? 0 : (1 - fract(beat)) ** 4,
    power = cfg.intensity / 100;
  const age = frame - scene.start,
    left = scene.end - 1 - frame;
  // User fades take priority over the short automatic scene dips.
  const transition =
    cfg.fade && !scene.fades
      ? Math.min(
          1,
          0.2 + Math.min(index ? age : 10, scene.crossOut ? 10 : left + 1) / 10,
        )
      : 1;
  const amount = level(scene.fades, age, scene.crossOut ? Infinity : left);
  const depth = show.response || 0,
    hit = (show.attack?.[frame] || 0) * depth;
  const drive =
    (1 + depth * ((show.drive?.[frame] ?? 1) - 1)) *
    hitBoost(show.hits, scene.hitMix ?? cfg.hitMix, frame);
  // Show Rules: overall level for this prop at this frame, and how much white is allowed.
  const rules = show.rules,
    ruleGain = rules ? rules.gain[frame] * rules.weight(m) : 1,
    whiteCap = rules?.white ? rules.white[frame] : 1;
  const gentle=scene.effect>=113&&scene.effect<=126;
  const opening=isReveal(scene.effect);
  // Rotation follows speed, but the opening always finishes at the clip end.
  const progress=clamp((age+elapsed)/Math.max(1,scene.end-scene.start+elapsed-1));
  const spin=(opts.Tilt||0)*TAU/360+TAU*(opts.Turns??(scene.effect===126?0:.95))*progress*(scene.speed||1)*direction;
  const cs=Math.cos(spin),sn=Math.sin(spin);
  const ox=opts["Origin X"]??.5,oy=opts["Origin Y"]??.5,aspect=opts.Aspect??1;
  const extent=opening?Math.hypot(Math.max(ox,1-ox)*aspect,Math.max(oy,1-oy)):1;
  const inward=opts.Inward===1;
  const size=extent*(inward?1.22*(1-progress)-.15*progress:.26*progress+.99*progress**2.3);
  const gain =
    ruleGain *
    power *
    Math.max(transition, Math.min(1, hit * 1.45)) *
    drive *
    // Steady keeps a layer from shaking with loud bass.
    (opts.Steady === 1 ? .84+.05*energy : gentle ? .96+.08*energy : .56 + .38 * energy + .35 * Math.max(hit, pulse));
  const turn = (scene.source ?? index) % 2 ? -1 : 1,
    phase = beat * turn,
    shift = Math.floor(beat / 4 + 10000) % 4;
  const tree = m.role.startsWith("Tree"),
    grid = m.role !== "Outline",
    detail = tree || grid;
  // Worked out once per layer, not once per light.
  const street=isParty(scene.effect)?{flat:!grid,round:m.role==="Tree 360",b:local,line:0,rank,rate:scene.effect===129?busiest(show,scene)*abs(scene.speed||1):1,kick:kicks(show)?.[frame]??0,few:m.points.length<60,o:opts}:null;
  for (const p of m.points) {
    const { X, Y, r, angle, u, v, seed, line, theta, dist } = p;
    const az = m.role === "Tree 360" ? p.az : (u + 1) * 0.5;
    const h = detail ? v : Y,
      a = detail ? u * 0.28 + X * 0.4 : X;
    let k = 0,
      lum = 0,
      white = 0;
    let reveal=1;
    if(scene.effect===127){
      // Blackout: k, lum and white stay at zero. Fades still ease into the dark.
    }else if(street){
      street.line=line;
      [k,lum,white]=party(scene.effect,p,street);
    }else if(opening){
      const dx=(X-ox)*aspect,dy=Y-oy;
      const rx=dx*cs-dy*sn, ry=dx*sn+dy*cs;
      const dist=revealDistance(scene.effect,rx,ry,opts.Points);
      const width=extent*(opts.Width??.033);
      const gap=inward?dist-size:size-dist;
      const rim=Math.exp(-((gap/width)**2));
      const echo=Math.exp(-((((inward?size*1.32:size*.68)-dist)/width)**2))*clamp((progress-.18)*5);
      reveal=clamp(gap/(width*1.3));
      const light=clamp(progress*14);
      k=.59*X+.32*Y+.48*progress;
      lum=light*(.73*rim+(opts.Echo??.45)*echo+(overlay?0:reveal*(.64+.3*sin(TAU*(k+t*.13)) )));
      white=light*.99*rim;
      if(scene.effect===124){
        const angle=Math.atan2(rx,ry);
        const glint=Math.pow(.5+.5*Math.cos(angle),14);
        k+=angle/TAU+1;
        white*=.24+.76*glint;
        lum+=light*glint*.45*echo;
      }
    }else if(gentle){
      [k,lum,white]=signature(scene.effect,p,tree,!grid,m.role==="Tree 360",t,
        (age+elapsed)/40*(scene.speed||1)*direction,opts,energy);
    } else if (scene.effect >= 98 && scene.effect <= 102) {
      const progress=clamp(age/Math.max(1,scene.end-scene.start-1));
      const sweep=progress*direction*(scene.speed||1);
      const row=Math.floor(h*16), x=detail?u:2*X-1;
      const glow=(d,w)=>clamp(1-abs(d)/w);
      if(scene.effect===98){
        // Stagger the interrupted scan lines between fixtures.
        const packet=Math.floor(local*3+rank*.31);
        const fragment=hash(row*13+Math.floor(x*4)+packet*11+rank*7);
        const fail=hash(rank*8+packet)<progress*.48;
        const tick=packet+(packet%5===3?-2:0);
        k=fract(.13*row+.11*tick);
        lum=fail||fragment<.15+.5*progress?0:
          (.13+.77*beam(h*2.1+.15*x+.19*tick,.23))*(.63+.37*energy);
        white=fail?0:glow(h-fract(tick*.23),.064)*(.5+.5*hit);
      } else if(scene.effect===99){
        white=glow(h-.5,tree?.049:.036);
        lum=.12*glow(h-.5,.12);
      } else if(scene.effect===100){
        const spin=sin(sweep*Math.PI)*1.26;
        const ring=(detail?theta:angle)*3+spin+(detail?dist:r)*.63;
        k=fract(ring/3);lum=.86*beam(ring,.2);white=.68*beam(ring-.18,.057);
      } else if(scene.effect===101){
        for(let bounce=0;bounce<3;bounce++){
          const time=(sweep-bounce/3)*3;
          if(time<0||time>=1)continue;
          k=bounce*.25;
          lum=glow(X-time,.31)*Math.pow(.64,bounce);
          white=glow(X-time,.078)*Math.pow(.52,bounce);
        }
      } else {
        // Power drains from the center. A status light survives on the pole.
        lum=glow(r-progress*4,.09)*clamp(1-progress*4);
        if(m.role==="Matrix"&&h<.065&&x<0)lum+=.27+.13*sin(local*2);
      }
      if(!overlay)lum+=.027;
    } else if (scene.effect >= 92 && scene.effect <= 97) {
      const x = detail ? u : X*2-1, y = h, z = Math.abs(x);
      const band = (n,w) => clamp(1-Math.abs(n)/w);
      const stripe = (n,w) => band(fract(n+.5)-.5,w);
      if (scene.effect === 92) {
        const a = x - .09*sin(local/4), b = y - .025*sin(local/2);
        const snow = Math.min(Math.hypot(a/.7,(b-.21)/.20),Math.hypot(a/.49,(b-.54)/.14));
        white = clamp((1-snow)*12) * clamp(((age/Math.min(72,(scene.end-scene.start)*.65))-b)*6);
        if (Math.abs(a)<.105 && (Math.abs(b-.2)<.028 || Math.abs(b-.30)<.028) ||
            Math.abs(Math.abs(a)-.20)<.105 && Math.abs(b-.58)<.032) white=0;
        if ((b>.67 && b<.82 && Math.abs(a)<.42) || (Math.abs(b-.67)<.023 && Math.abs(a)<.62) ||
            (Math.abs(b-.40)<.035 && Math.abs(a)<.63) || (Math.abs(b-.52)<.02 && a>=0 && a<.31)) {
          k=b<.45?.5:0;lum=clamp((age/Math.min(72,(scene.end-scene.start)*.65)-b)*6);white=0;
        }
      } else if(scene.effect===93) {
        const ribbon = Math.min(z/.18, Math.abs(y-.34)/.055);
        k=y>.34?0:.5;lum=y<.67?.74:0;
        if(y<.67 && ribbon<1){lum=0;white=.96}
        white+=band(Math.hypot((z-.32)/.3,(y-.73)/.12)-1,.38)*(.65+.35*pulse);
      } else if(scene.effect===94) {
        const a=Math.abs(x-.23*sin(local/2)*(1-y));
        lum=band(a-.28-.85*(.74-y)**2,.14)*(y>.24&&y<.74);
        white=band(y-.26,.05)*(a<.62)+band(Math.hypot(a,y-.18),.14);
        k=.75;
      } else if(scene.effect===95) {
        const heat=.52+.17*sin(x*.72+local*.25)+.11*sin(x*1.7-local*.4)+.19*energy;
        lum=.1+.9*clamp((heat-y)*4);k=.78+.22*y;
        white=.57*stripe(y-local*.21+seed,.043)*y;
      } else if(scene.effect===96) {
        const a=x*.42,b=(y-.57)*1.25;
        white=clamp((.29+.078*Math.cos(5*Math.atan2(b,a)-1.57)-Math.hypot(a,b))*24)*(.73+.27*pulse);
        lum=.55*stripe(y*3+x*x*.23-local*.10,.12);k=.5;
      } else {
        const d=2.45*y-.33*x-.22*local;
        k=stripe(d,.22)>0?0:.5;
        lum=.06+.92*Math.max(stripe(d,.17),stripe(d-.5,.15));white=.88*stripe(d-.19,.05);
      }
      // Keep a fine background shimmer visible on sparse outlines.
      lum+=.035+.055*stripe(seed+local*.12,.06);
    } else if (scene.effect >= 84) {
      [k, lum, white] = spatial(
        scene.effect,
        X,
        Y,
        local,
        opts,
        seed,
        rank,
        count,
      );
    } else if (scene.effect >= 74) {
      [k, lum, white] = megaPattern(
        scene.effect,
        p,
        m.role === "Tree 360",
        local,
      );
    } else
      switch (scene.effect) {
        case 50:
        case 51:
        case 52:
        case 53:
        case 54:
        case 55:
        case 56:
        case 57: {
          const target = scene.target?.startsWith("@") || show.local;
          const x = target ? (u + 1) * 0.5 : X,
            y = target ? v : Y;
          const id = scene.effect;
          if(id===52&&opts["Rising fill"]){
            // World-space elevation keeps one front across the entire yard.
            const d=progress*1.12-.06-Y;
            const rim=clamp(1-abs(d)/.075);
            k=.14+.42*Y+.16*X;
            lum=.56*clamp((d+.06)/.12)+.62*rim;
            white=.16*rim;
            break;
          }
          const pass = opts["Single pass"] ? (direction<0?1-progress:progress) : fract(local * 0.5);
          const z =
            id === 50
              ? x
              : id === 51
                ? 1 - x
                : id === 52
                  ? y
                  : id === 53
                    ? 1 - y
                    : id === 54
                      ? abs(2 * x - 1)
                      : id === 55
                        ? 1 - abs(2 * x - 1)
                        : id === 56
                          ? 0.58 * x + 0.42 * y
                          : x;
          const d =
            (id === 57 && !opts["Single pass"] ? 1 - abs(2 * pass - 1) : pass) *
              (opts.Travel ?? 1.34) -
            0.12 -
            (theta0
              ? 0.5 +
                (z - 0.5) * Math.cos(theta0) +
                (y - 0.5) * Math.sin(theta0)
              : z);
          k = (opts["Single pass"] ? 0 : 0.26 * Math.floor(local * 0.5)) + z * 0.52;
          lum =
            0.045 +
            clamp(1 - abs(d) / (opts.Width ?? 1 / 6)) ** (opts.Softness ?? 1) +
            0.48 * clamp(1 - abs(d - 0.19) * 7);
          white = clamp(1 - abs(d) * 24);
          break;
        }
        case 58:
        case 59:
        case 60:
        case 61:
        case 62:
        case 63:
        case 64:
        case 65: {
          const id = scene.effect,
            scoped = detail || show.local || scene.target?.startsWith("@");
          const x = scoped ? (u + 1) / 2 : X,
            y = scoped ? v : Y;
          const radial = id === 63;
          const slot = Math.min(
            15,
            Math.max(0, Math.floor(16 * (radial ? fract(theta + 0.5) : x))),
          );
          const bin =
            frame * 16 +
            Math.round(
              (opts["Low bin"] ?? 0) +
                (slot * ((opts["High bin"] ?? 15) - (opts["Low bin"] ?? 0))) /
                  15,
            );
          const amp = show.spectrum?.[bin] ?? energy;
          const peak = show.peaks?.[bin] ?? amp;
          const volume = show.levels?.[frame] ?? energy;
          const height = radial
            ? dist * 0.86
            : id === 62
              ? scoped
                ? dist
                : r
              : y;
          const trail = Math.max(0, frame - Math.round(48 * (1 - x)));
          let level =
            id === 60
              ? (show.stereo?.[frame * 2 + (x < 0.5 ? 0 : 1)] ?? volume)
              : id === 62
                ? (show.bass?.[frame] ?? volume)
                : id === 64
                  ? (show.levels?.[trail] ?? volume)
                  : id === 65
                    ? volume
                    : amp;
          for (let j = 1; j <= (opts.Hold || 0) && j <= frame; j++)
            level = Math.max(
              level,
              (show.spectrum?.[bin - j * 16] || 0) * (1 - j / (opts.Hold + 1)),
            );
          level *= opts.Sensitivity ?? 1;
          const stripe = fract(height * 14) < 0.84 ? 1 : 0.42;
          k = 0.05 + 0.78 * height + slot * 0.006;
          lum =
            0.025 +
            clamp((level - height) * 25) * stripe * (0.55 + 0.45 * level);
          white =
            level * clamp(1 - abs(height - (id === 59 ? peak : level)) * 28);
          if (id === 59) white = peak * clamp(1 - abs(height - peak) * 23);
          if (id === 61) {
            const sample =
              show.waveform?.[frame * 64 + Math.min(63, Math.floor(x * 64))] ??
              sin(16 * x) * volume;
            const delta = abs(2 * y - 1 - sample);
            lum = 0.04 + clamp(1 - delta * 4);
            white = clamp(1 - delta * 16);
            k = x * 0.8;
          }
          if (id === 62) {
            lum = 0.04 + clamp(1 - abs(level - height) * 5) * level;
            white *= 0.7;
          }
          if (id === 65) {
            const d = abs(y - level);
            lum = 0.035 + clamp(1 - d * 5);
            white = clamp(1 - d * 19);
          }
          break;
        }
        case 66: {
          const z = line * 8 - phase * 0.62;
          lum = 0.06 + beam(z, 0.3);
          white = beam(z * 0.25, 0.04);
          k = Math.floor(z + 0.5) * 0.25;
          break;
        }
        case 67: {
          if(opts["Still wash"]){
            const drift=opts.Drift||0;
            const wave=drift?sin(X*3+Y*2-t*drift*2):0;
            k=.08+.54*X+.28*Y+.055*wave;
            lum=.74+.12*wave;
            break;
          }
          const z =
            v * 0.55 +
            sin(4 * u + phase * 0.35) * 0.22 +
            sin(v * 4 - phase * 0.28) * 0.17;
          lum = 0.35 + 0.55 * Math.cos(z * 9) ** 2;
          k = z + phase * 0.04;
          break;
        }
        case 68: {
          const x = beam(2 * u + 2 * v + phase * 0.28, 0.19),
            y = beam(2 * u - 2 * v - phase * 0.38, 0.19);
          lum = 0.035 + Math.max(x, y);
          white = x * y;
          k = x > y ? 0.13 : 0.72;
          break;
        }
        case 69: {
          const z = abs(X - 0.5) - (0.18 + 0.42 * Y) * abs(sin(phase * 0.56));
          lum = 0.04 + clamp(1 - abs(z) * 10);
          white = clamp(1 - abs(z) * 32);
          k = Y * 0.66 + phase * 0.14;
          break;
        }
        case 70: {
          const z = abs((2 * v - 1) ** 2 - 2.7 * u * u * (1 - u * u));
          lum = 0.03 + clamp(1 - z * 4);
          white = clamp(1 - z * 14) * beam(theta * 2 - phase * 0.37, 0.29);
          k = theta + phase * 0.18;
          break;
        }
        case 71: {
          const z = Math.hypot(u, (v + 0.4) * 0.72) - 0.31 * sin(phase * 0.62);
          lum = 0.05 + beam(z, 0.43);
          k = z * 1.8 + phase * 0.12;
          white = 0.34 * beam(z, 0.055);
          break;
        }
        case 72: {
          const z = fract(X - phase * 0.3),
            d = Y - 0.48 - 0.46 * beam(z, 0.055) + 0.27 * beam(z - 0.07, 0.05);
          lum = 0.065 + clamp(1 - abs(d) * 6);
          white = clamp(1 - abs(d) * 15);
          k = z;
          break;
        }
        case 73: {
          const z = theta * 3 + phase * 0.38 + dist * 0.3;
          lum = 0.05 + beam(z, 0.46);
          k = Math.floor(z + 0.5) / 3;
          white = beam(z - 0.33, 0.075);
          break;
        }
        case 0: {
          const z =
            h * (opts["Ribbon count"] ?? 2.15) +
            (opts.Twist ?? 0.25) * sin(a * 6 + phase * 0.77) -
            phase * 0.22 +
            a * 0.52;
          k = z * 0.5 + X * 0.6;
          lum = 0.15 + 0.91 * beam(z, opts.Width ?? 0.42);
          white = 0.55 * beam(z - 0.07, 0.075);
          break;
        }
        case 1: {
          if(opts["Twinkle only"]){
            // Stagger smooth glints across the display without a beat pulse.
            const point=fract(seed*31.7+X*7.31+Y*11.93);
            const cycle=fract(point+t*(.21+.24*fract(seed*91.3)));
            const shine=(.5-.5*Math.cos(TAU*cycle))**16;
            k=fract(seed*17.3+X*.22);
            lum=shine*.95;
            white=shine**3*.78;
            break;
          }
          const z = fract(seed * 37 + t * (0.21 + seed * 0.7));
          k = Y * 0.6 + X * 0.44 + phase * 0.035;
          lum = 0.12 + 0.26 * beam(Y - X * 0.5 + beat * 0.09, 0.3);
          white = z ** 22 * 1.28;
          break;
        }
        case 2: {
          const z =
            (opts.Width
              ? Math.hypot(X - opts["Origin X"], Y - opts["Origin Y"]) * 1.5
              : r) *
              1.25 -
            beat * 0.5;
          k = r * 0.7 - beat * 0.12;
          lum =
            0.08 + beam(z, opts.Width ?? 0.27) + 0.42 * beam(z + 0.29, 0.13);
          white = beam(z, 0.075);
          break;
        }
        case 3: {
          const col = Math.floor(a * 36),
            z = fract(
              h * 0.77 + beat * (0.25 + hash(col) * 0.21) + hash(col) * 9,
            );
          k = hash(col) + beat * 0.035;
          lum = 0.075 + 1.2 * Math.max(0, 1 - z * 3) ** 2;
          white = clamp(1 - z * 28);
          break;
        }
        case 4: {
          const z =
            (detail ? Math.hypot(u * 0.42, v - 0.5) : r) +
            0.15 * sin(12 * a + beat) -
            phase * 0.2;
          k = z + Y * 0.4;
          lum = 0.1 + beam(z * 1.9, 0.31);
          white = beam(z * 1.9, 0.055);
          break;
        }
        case 5: {
          k = a * 0.59 + sin(h * 4 + phase * 0.32) * 0.28 + beat * 0.06;
          lum = 0.42 + 0.49 * sin(6 * k + Y * 2) ** 2;
          white = 0.35 * seed ** 24 * pulse;
          break;
        }
        case 6: {
          const z = h * 1.5 + a * sin(beat * 1.55) * 2.4 + phase * 0.46;
          k = Math.floor(z + 0.5) * 0.25 + shift * 0.25;
          lum = 0.055 + beam(z, 0.19);
          white = 0.77 * beam(z, 0.055);
          break;
        }
        case 7: {
          const z = detail ? Math.atan2(v - 0.5, u * 0.5) / TAU : angle;
          const q =
            z * (opts.Arms ?? 4) +
            (detail ? Math.hypot(v - 0.5, u * 0.5) : r) * (opts.Curl ?? 1.4) -
            phase * 0.37;
          k = q * 0.25;
          lum = 0.15 + beam(q, opts.Thickness ?? 0.39);
          white = 0.41 * beam(q, 0.075);
          break;
        }
        case 8: {
          const z = (detail ? h + a * 0.22 : line) * 2 - phase * 0.5;
          k = z * 0.25 + shift * 0.25;
          lum = 0.08 + 0.97 * beam(z, 0.32);
          white = beam(z, 0.075);
          break;
        }
        case 9: {
          const z = fract(
            h * (opts.Density ?? 1) +
              hash(Math.floor((a + (opts.Wind || 0) * t * 0.06) * 60)) * 16 +
              t * 0.28,
          );
          k = Y * 0.37 + X * 0.27;
          lum = 0.22 + 0.27 * beam(h + 0.18 * sin(phase * 0.5 + a * 7), 0.42);
          white =
            0.85 * beam(z, opts["Flake size"] ?? 0.09) + 0.53 * seed ** 16;
          break;
        }
        case 10:
        case 15:
        case 48: {
          const f = fract(local / 2),
            burst = scene.effect === 15,
            prop = scene.effect === 48;
          const x =
              X - (burst ? 0.16 + 0.68 * hash(Math.floor(local / 2)) : 0.5),
            y = Y - (burst ? 0.7 - 0.32 * f * f : 0.5);
          const radius = prop
            ? p.dist * 0.67
            : burst
              ? Math.hypot(x * 1.8, y) * 0.73
              : opts.Radius
                ? Math.hypot(X - opts["Origin X"], Y - opts["Origin Y"]) * 1.5
                : r;
          const spokes = prop
            ? p.theta
            : burst
              ? Math.atan2(y, x) / TAU
              : angle;
          const d = (opts.Radius ?? 1.15) * (1 - (1 - f) ** 2) - radius;
          const ray = hash(
            Math.floor((spokes + 0.5) * (opts.Particles ?? 45)) +
              Math.floor(local / 2) * 34,
          );
          k = ray + 0.36 * f;
          lum =
            0.025 +
            clamp(1 - abs(d) / 0.22) +
            clamp(1 - abs(d - ray * 0.29) / 0.11) * ray;
          lum *= Math.exp(-f * (opts.Decay || 0));
          white = clamp(1 - abs(d) / 0.06) + clamp(1 - f * 7) * 0.43;
          break;
        }
        case 11:
        case 12:
        case 13:
        case 14:
        case 40: {
          const x = detail ? u : 2 * X - 1,
            y = detail ? 2 * v - 1 : 2 * Y - 1;
          const q = Math.atan2(x, y),
            d = Math.hypot(x, y),
            z = scene.effect;
          let edge =
            d / (0.73 + 0.23 * Math.cos(5 * q + (z === 40 ? phase : 0)));
          if (z === 12)
            edge = Math.hypot(x * 1.1, y - 0.63 * Math.sqrt(abs(x)) + 0.34);
          if (z === 13) edge = abs(x) + abs(y);
          if (z === 14) edge = Math.max(abs(y), abs(x * 0.866) + abs(y * 0.5));
          const line =
            z === 40
              ? beam(edge * 2 - beat * 0.4, 0.22)
              : clamp(1 - abs(edge - 0.77 - 0.12 * sin(beat * 2)) / 0.17);
          k = q / TAU + beat * 0.04;
          lum = 0.03 + line + clamp(0.74 - edge) * 0.36;
          white = line ** 4 * 0.53;
          break;
        }
        case 16: {
          const z = 2 * az + phase * 0.38;
          const a = beam(z + v * (opts.Wraps ?? 1.9), opts.Spacing ?? 0.23),
            b = beam(z - v * (opts.Wraps ?? 1.9), opts.Spacing ?? 0.23);
          lum = 0.04 + a + b;
          k = (a > b ? 0.1 : 0.67) + v * 0.23;
          white = a * b;
          break;
        }
        case 17: {
          const z =
            (opts.Strands ?? 3) * az + v * (opts.Wraps ?? 2.6) - phase * 0.45;
          lum = 0.07 + beam(z, 0.48);
          k = Math.floor(z + 0.5) / 3;
          white = beam(z - 0.35, 0.085);
          break;
        }
        case 18: {
          const z = v * 3 + 0.42 * sin(TAU * az + phase) - beat * 0.32;
          lum = 0.03 + beam(z, 0.24);
          k = v + az;
          white = beam(z, 0.05);
          break;
        }
        case 19: {
          const z = az * 4 + v * v * 3.5 - phase * 0.7;
          lum = 0.08 + beam(z, 0.37);
          k = z / 4 + beat * 0.1;
          white = beam(z, 0.06) * v;
          break;
        }
        case 20: {
          const z = fract(v + beat * 0.42 + hash(Math.floor(az * 20)));
          lum =
            0.04 +
            clamp(1 - z * 3) * beam(az * 3 - v * 1.2 + phase * 0.31, 0.47);
          white = clamp(1 - z * 30);
          k = az + v * 0.45;
          break;
        }
        case 21: {
          const z = az - phase * 0.21;
          lum = 0.045 + beam(z, 0.18) + 0.49 * beam(z + 0.5, 0.11);
          white = beam(z, 0.035);
          k = v * 0.6 + phase * 0.06;
          break;
        }
        case 22: {
          const z = az * 2 - v * 2 + phase * 0.36;
          lum = 0.055 + beam(z, 0.2) + beam(v * 8 - beat * 0.3, 0.19) * 0.55;
          k = z * 0.5;
          white = beam(z, 0.05);
          break;
        }
        case 23: {
          const z = v - 0.52 - 0.34 * Math.cos(az * TAU * 6 + phase);
          lum = 0.08 + clamp(1 - abs(z) * 4) + 0.33 * v;
          white = clamp(1 - abs(z) * 17);
          k = az * 3 + phase * 0.13;
          break;
        }
        case 24: {
          const z = Math.atan2(u, v + 0.18) * 2.3;
          lum = 0.05 + beam(z + sin(phase) * 0.62, 0.4);
          k = 0.5 + z * 0.12 + v * 0.5;
          white = beam(z, 0.07) * pulse;
          break;
        }
        case 25: {
          const z = abs(u) * 1.8 - v * 1.25 + sin(phase) * 0.47;
          lum = 0.045 + beam(z, 0.34);
          k = abs(u) * 0.62 + v * 0.31;
          white = beam(z + 0.1, 0.065);
          break;
        }
        case 26: {
          const z = v * 2.7 + abs(u) * 1.2 - beat * 0.5;
          lum = 0.05 + beam(z, 0.34);
          k = Math.floor(z + 0.5) * 0.22;
          white = beam(z, 0.08);
          break;
        }
        case 27: {
          const z = abs(u) - 0.5 - 0.44 * sin(phase * 0.75 + v * 0.9);
          lum =
            0.045 +
            clamp(z * 5) * (0.6 + 0.3 * sin(u * 24)) +
            clamp(1 - abs(z) * 10);
          k = v * 0.47 + u * 0.5;
          white = clamp(1 - abs(z) * 21);
          break;
        }
        case 28: {
          const f = fract(local * 0.5),
            z = v - 4 * f * (1 - f) * (1 - 0.64 * u * u);
          lum = 0.035 + clamp(1 - abs(z) * 4);
          k = f * 0.7 + abs(u) * 0.28;
          white = clamp(1 - abs(z) * 15);
          break;
        }
        case 29: {
          const z = u - 0.9 * sin(phase + v * 1.8);
          lum = 0.07 + clamp(1 - abs(z) * 2.4);
          k = (u + 1) * 0.34 + phase * 0.09;
          white = clamp(1 - abs(z) * 9);
          break;
        }
        case 30: {
          const z =
            v * 2.3 + 0.47 * Math.cos(u * 8 + phase * 0.7) + beat * 0.31;
          lum = 0.04 + beam(z, 0.33);
          white = beam(z, 0.065);
          k = v * 0.75 + u * 0.16;
          break;
        }
        case 31: {
          const z = v - fract(beat * 0.33);
          lum =
            0.055 + beam(5 * (u + Math.sign(u) * clamp(z) * 2) + v * 3, 0.3);
          k = u * 0.25 + v * 0.67;
          white = clamp(1 - abs(z) * 11);
          break;
        }
        case 32:
        case 39: {
          const col = Math.min(15, Math.floor((u + 1) * 8));
          const amp = show.spectrum?.[frame * 16 + col] ?? energy;
          const z = scene.effect === 32 ? v : abs(2 * v - 1);
          lum =
            0.03 + clamp((amp - z) * 18) * (0.44 + 0.56 * beam(v * 14, 0.5));
          k = z * 0.77 + col * 0.025;
          white = clamp(1 - abs(z - amp) * 31) * amp;
          break;
        }
        case 33: {
          const z = Math.log(0.08 + dist) * 2.4 - beat * 0.65;
          lum =
            0.035 + beam(z, 0.2) + beam(theta * 12 + phase * 0.22, 0.16) * 0.64;
          k = theta + z * 0.1;
          white = beam(z, 0.05);
          break;
        }
        case 34: {
          const z =
            sin(u * 4 + phase) +
            sin(v * 9 - phase * 0.73) +
            sin(dist * 7 - beat);
          lum = 0.45 + 0.47 * sin(z * 2);
          k = z * 0.18 + phase * 0.077;
          white = clamp(z - 2);
          break;
        }
        case 35: {
          const col = Math.floor((u + 1) * 12),
            z = fract(v + local * (0.2 + 0.31 * hash(col)) + hash(col) * 5);
          lum = 0.04 + clamp(1 - z * 2) * (0.33 + seed * 0.67);
          white = clamp(1 - z * 20);
          k = hash(col);
          break;
        }
        case 36: {
          const z = sin(12 * u + phase) * sin(24 * v + beat * 0.65);
          lum = 0.04 + 0.96 * clamp(z * 4);
          k = Math.floor(v * 5) * 0.13 + phase * 0.12;
          white = clamp(z - 0.67);
          break;
        }
        case 37: {
          const z = fract(theta - beat * 0.25);
          lum = 0.035 + clamp(1 - z * 3) + 0.28 * beam(dist * 3, 0.15);
          white = beam(z, 0.03) + seed ** 32 * pulse;
          k = dist * 0.61;
          break;
        }
        case 38: {
          const z = sin(6 * u + phase) - sin(v * 15 - beat * 0.6);
          lum = 0.04 + clamp(1 - abs(z) * 2);
          white = clamp(1 - abs(z) * 9);
          k = theta * 2 + phase * 0.11;
          break;
        }
        case 41: {
          const z =
            Math.hypot(u - 0.55 * sin(phase), v * 2 - 1) * 2 +
            Math.hypot(u + 0.55 * sin(phase), v * 2 - 1) -
            beat * 0.6;
          lum = 0.08 + beam(z, 0.35);
          k = z * 0.23;
          white = beam(z, 0.065);
          break;
        }
        case 42: {
          const z = theta * 6 - phase * 0.23;
          lum = 0.05 + beam(z, 0.31);
          k = Math.floor(z + 0.5) / 6;
          white = beam(z, 0.09) * dist;
          break;
        }
        case 43: {
          const z = dist - fract(local * 0.38) * 1.4;
          lum = 0.045 + clamp(1 - abs(z) * 3);
          white = clamp(1 - abs(z) * 11);
          k = dist * 0.75;
          break;
        }
        case 44: {
          const z = theta * 3 + phase * 0.58;
          lum = 0.04 + beam(z, 0.39);
          k = theta + phase * 0.22;
          white = beam(z, 0.085);
          break;
        }
        case 45: {
          const z = dist - 0.74 - 0.2 * sin(beat * 2);
          lum = 0.08 + clamp(z * 6);
          white = seed ** 5 * clamp(z * 9) + pulse * 0.14;
          k = dist;
          break;
        }
        case 46: {
          const z = dist - 0.63 - 0.29 * sin(theta * TAU * 8 + phase);
          lum = 0.07 + clamp(1 - abs(z) * 4);
          k = theta * 4;
          white = clamp(1 - abs(z) * 15);
          break;
        }
        case 47: {
          const z = theta - phase * 0.27;
          lum = 0.05 + beam(z * 2, 0.25) + beam(dist - 0.89, 0.13) * 0.45;
          k = theta + phase * 0.2;
          white = beam(z * 2, 0.05);
          break;
        }
        case 49: {
          const z = abs(sin(TAU * theta * 3)) * 1.7 + dist * 2 - beat * 0.4;
          lum = 0.04 + beam(z, 0.41);
          white = beam(z, 0.07);
          k = z * 0.27;
          break;
        }
      }
    const mix = fract(k + (opts["Color offset"] || 0) / 4) * 4,
      i = Math.floor(mix),
      f = mix - i;
    // Keep the slow climb continuous between drum hits. Respect master
    // brightness, prop rules and actual silent frames.
    const lit = (opts["Twinkle only"] ? ruleGain*power : scene.effect===52&&opts["Rising fill"]
      ? ruleGain*power*(.80+.12*energy)*(show.cfg.animation?1:clamp(energy*80))
      : gain) * (opts["Light level"] ?? 1);
    for (let c = 0; c < 3; c++)
      pixel[c] = Math.min(
        255,
        lit *
          (lum * (C[i][c] * (1 - f) + C[(i + 1) % 4][c] * f) + white * C[4][c]),
      );
    if (whiteCap < 1) {
      // Turn the white part of the light into the scene's own color instead.
      const w = Math.min(pixel[0], pixel[1], pixel[2]) * (1 - whiteCap);
      if (w > 0) for (let c = 0; c < 3; c++) pixel[c] += w * (tint[c] - 1);
    }
    for (let c = 0; c < 3; c++) {
      const out = pixel[c];
      if (!overlay) {
        if (crossMix !== null)
          rgb[pos] = rgb[pos] * (1 - crossMix) + out * crossMix;
        else rgb[pos] = out * amount;
        pos++;
      } else {
        const b = rgb[pos],
          alpha = (scene.opacity / 100) * amount;
        if(opening){
          // Mask only the underlying pixels on this target. At the end they pass through untouched.
          const edge=out*clamp((1-progress)*9);
          rgb[pos++]=Math.min(255,b*(1-alpha*(1-reveal))+edge*alpha);
          continue;
        }
        const merged =
          scene.blend === "Add"
            ? b + out
            : scene.blend === "Screen"
              ? b + out - (b * out) / 255
              : scene.blend === "Max"
                ? Math.max(b, out)
                : out;
        rgb[pos++] = b + (merged - b) * alpha;
      }
    }
  }
}

export {
  demoLayout,
  presets,
  palettes,
  prepare,
  fract,
  sin,
  TAU,
  hash,
  clamp,
  analyze,
  bounds,
  fx,
  parseLayout,
  carrySelection,
  limitLights,
  MAX_LIGHTS,
  timeline,
  abs,
  renderLayer,
  banks,
};
