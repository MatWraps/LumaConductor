// Pixel positions for the ready-made xLights props. Each function returns points in
// xLights node order, because Exact export writes one RGB value per node in that order.
const PI = Math.PI, RAD = PI / 180;
const whole = (v, what, max = 100000) => {
  if (!Number.isInteger(v) || v < 1 || v > max) throw Error("Unsupported " + what);
  return v;
};
const limit = (n) => whole(n, "pixel count");

export const PROP_TYPES = ["Arches", "Candy Canes", "Icicles", "Window Frame", "Star",
  "Spinner", "Circle", "Wreath", "Sphere"];

// Wiring that runs up the even positions and back down the odd ones.
const alternate = (i, n) => i < Math.ceil(n / 2) ? 2 * i : 2 * (n - 1 - i) + 1;

// Props drawn between two handles: scale to the handle distance, then turn to match.
function between(points, width, num, { shear = 0, height = 1 } = {}) {
  const dx = num("X2"), dy = num("Y2"), dz = num("Z2");
  const length = Math.hypot(dx, dy, dz) || 0.001, scale = length / (width || 1);
  const flip = dx < 0 ? -1 : 1;
  const a = [(flip * dx) / length || (dy || dz ? 0 : 1), (flip * dy) / length, (flip * dz) / length];
  const tilt = num("RotateX") * RAD, k = 1 / (1 + a[0]);
  // Shortest turn from the X axis to the handle direction, applied to Y and Z.
  const up = [-a[1], 1 - a[1] * a[1] * k, -a[1] * a[2] * k];
  const out = [-a[2], -a[1] * a[2] * k, 1 - a[2] * a[2] * k];
  return points.map((p) => {
    const x = p.x * scale, h = p.y * scale * height + shear * x;
    const y = h * Math.cos(tilt), z = h * Math.sin(tilt) * flip;
    const at = (i) => flip * a[i] * x + up[i] * y + out[i] * z;
    return { x: num("WorldPosX") + at(0), y: num("WorldPosY") + at(1), z: num("WorldPosZ") + at(2) };
  });
}

// Props drawn around a center point. The importer applies rotation afterwards.
const centered = (points, num) => points.map((p) => ({
  x: num("WorldPosX") + p.x * num("ScaleX", 1),
  y: num("WorldPosY") + p.y * num("ScaleY", 1),
  z: num("WorldPosZ") + (p.z || 0) * num("ScaleZ", 1),
}));

function layerSizes(text) {
  return (text || "").split(",").map((n) => parseInt(n, 10)).filter((n) => n > 0);
}

function arches(a, num, count) {
  const arcs = count("NumArches", "parm1"), nodes = count("NodesPerArch", "parm2"),
    lights = whole(count("LightsPerNode", "parm3"), "lights per node", 1000);
  const layers = layerSizes(a("LayerSizes")), arc = num("Arc", num("arc", 180)) * RAD;
  const height = num("Height", 1), skew = num("ArchesSkew") * RAD;
  const steps = layers.length ? Math.max(...layers) : nodes;
  const span = steps * lights, reach = span - 1;
  const width = span + reach * Math.sin(arc / 2), gap = num("Gap");
  const base = span * Math.cos(arc / 2), drop = base > 1 ? base : 0;
  const at = (i, offset, size) => {
    const t = reach ? (i * lights + (lights - 1) / 2) / reach : 0.5, turn = (t - 0.5) * arc;
    const y = span * Math.cos(turn) * height * size;
    return {
      x: offset + span + reach * Math.sin(turn) * size - y * Math.sin(skew),
      y: y * Math.cos(skew) - drop,
    };
  };
  const points = [];
  if (!layers.length) {
    limit(arcs * nodes);
    for (let j = 0; j < arcs; j++)
      for (let i = 0; i < nodes; i++) points.push(at(i, j * (width + gap), 1));
    return between(points, width * arcs + (arcs - 1) * gap, num);
  }
  if (layers.reduce((n, v) => n + v, 0) !== limit(nodes)) throw Error("Unsupported arch layers");
  const version = a("SourceVersion") || "";
  // xLights 2026.04 changed what a missing ZigZag setting means.
  const zigzag = a("ZigZag") ? a("ZigZag") === "true" : version < "2026.04";
  const order = layers.map((_, i) => i);
  if ((a("StartSide") || "B") === "B") order.reverse();
  const inset = layers.length > 1 ? (1 - num("Hollow", 70) / 100) / (layers.length - 1) : 0;
  let forward = a("Dir") !== "R";
  for (const layer of order) {
    const n = layers[layer], size = 1 - inset * (layers.length - 1 - layer);
    for (let i = 0; i < n; i++) {
      if (n === 1) { points.push(at(Math.floor(steps / 2), 0, size)); continue; }
      const step = Math.round((i * (steps - 1)) / (n - 1));
      points.push(at(forward ? step : steps - 1 - step, 0, size));
    }
    if (zigzag) forward = !forward;
  }
  return between(points, width, num);
}

function canes(a, num, count) {
  const canes = count("NumCanes", "parm1"), nodes = count("NodesPerCane", "parm2"),
    lights = whole(count("LightsPerNode", "parm3"), "lights per node", 1000);
  limit(canes * nodes);
  const total = nodes * lights, straight = Math.floor((nodes * 2) / 3) * lights, hook = total / 3;
  const height = num("Height", 1), tall = num("CandyCaneHeight", 1), skew = num("CandyCaneSkew") * RAD;
  const side = a("CandyCaneReverse") === "true" ? -1 : 1, sticks = a("CandyCaneSticks") === "true";
  const points = [];
  for (let j = 0; j < canes; j++) {
    const left = j * (hook + 2);
    const foot = left + (sticks ? hook / 2 : side < 0 ? hook : 0);
    for (let i = 0; i < nodes; i++) {
      const step = a("AlternateNodes") === "true" ? alternate(i, nodes) : i;
      const k = step * lights + (lights - 1) / 2;
      let x = 0, y = k * height;
      if (!sticks && k >= straight) {
        const turn = (PI * (k - straight + 1)) / (total - straight), r = (hook / 2) * height;
        x = side * r * (1 - Math.cos(turn));
        y = (straight - 1) * height + r * Math.sin(turn);
      }
      y *= tall;
      points.push({
        x: foot + x * Math.cos(skew) - y * Math.sin(skew),
        y: x * Math.sin(skew) + y * Math.cos(skew),
      });
    }
  }
  return between(points, canes * hook + (canes - 1) * 2, num);
}

function icicles(a, num, count) {
  const strings = count("NumStrings", "parm1"), nodes = count("NodesPerString", "parm2");
  limit(strings * nodes);
  let drops = (a("DropPattern") || "3,4,5,4").split(",").map((n) => parseInt(n, 10) || 0).filter((n) => n >= 0);
  if (!drops.some((n) => n > 0)) drops = [5];
  if (drops.length > 10000) throw Error("Unsupported drop pattern");
  const points = [];
  let column = -1;
  for (let s = 0; s < strings; s++) {
    let drop = 0, y = 0;
    column++;
    for (let i = 0; i < nodes; i++) {
      while (y >= drops[drop]) {
        column++;
        y = 0;
        drop = (drop + 1) % drops.length;
      }
      points.push({ x: column, y: a("AlternateNodes") === "true" ? alternate(y, drops[drop]) : y });
      y++;
    }
  }
  if (a("Dir") === "R") for (const p of points) p.x = column - p.x;
  if (!column) for (const p of points) p.x = 0.5;
  return between(points, column || 1, num, { shear: num("Shear"), height: num("Height", -0.5) });
}

function frame(a, num) {
  const read = (key, old) => Math.max(0, num(key, num(old)));
  const top = read("TopNodes", "parm1"), side = read("SideNodes", "parm2"), bottom = read("BottomNodes", "parm3");
  limit(top + bottom + 2 * side);
  const clockwise = ["CW", "Clockwise"].includes(a("Rotation") || "CW");
  const low = (a("StartSide") || "B") === "B", left = a("Dir") !== "R";
  // Walk the frame from its first corner. Whichever run comes first owns the corner pixels.
  const acrossFirst = clockwise ? low !== left : low === left;
  if (acrossFirst && side < 2) throw Error("Unsupported window frame");
  const w = Math.max(top, bottom) + 2, h = side - 1;
  const across = (n, y, forward) => {
    const run = [], from = acrossFirst ? 0 : 1, to = acrossFirst ? n + 1 : n;
    for (let i = from; i <= to; i++) run.push({ x: -w / 2 + (w * i) / (n + 1), y });
    return forward ? run : run.reverse();
  };
  const upright = (x, up) => {
    const run = [], trim = acrossFirst ? 1 : 0;
    for (let i = trim; i < side - trim; i++) run.push({ x, y: i - h / 2 });
    return up ? run : run.reverse();
  };
  const runs = clockwise
    ? [upright(-w / 2, true), across(top, h / 2, true), upright(w / 2, false), across(bottom, -h / 2, false)]
    : [upright(-w / 2, false), across(bottom, -h / 2, true), upright(w / 2, true), across(top, h / 2, false)];
  // Corners in the order those runs begin.
  const corners = clockwise ? ["BL", "TL", "TR", "BR"] : ["TL", "BL", "BR", "TR"];
  const first = corners.indexOf((low ? "B" : "T") + (left ? "L" : "R"));
  return centered([0, 1, 2, 3].flatMap((i) => runs[(first + i) % 4]), num);
}

function star(a, num, count) {
  const nodes = limit(count("NumStrings", "parm1") * count("NodesPerString", "parm2"));
  const tips = Math.max(2, num("StarPoints", num("parm3", 5))), ratio = Math.max(1, num("starRatio", 2.618034));
  if (!Number.isInteger(tips) || tips > 1000) throw Error("Unsupported star points");
  let layers = layerSizes(a("starSizes") || a("LayerSizes"));
  if (layers.length < 2) layers = [nodes];
  const n = layers.length;
  const start = a("StarStartLocation") ||
    ((a("StartSide") || "B") === "B" ? "Bottom Ctr-" : "Top Ctr-") +
    (((a("StartSide") || "B") === "B") === (a("Dir") !== "R") ? "CW" : "CCW");
  const outer = Math.max(...layers.map((size, i) => 1 + Math.floor(size * (1 + (n - i - 1) / n)))) / 2;
  const chosen = num("starCenterPercent", -1), center = chosen === -1 ? Math.floor(100 / n) : chosen;
  const inset = n > 1 ? (outer * (100 - center)) / (100 * (n - 1)) : 0;
  const half = PI / tips, turn = start.includes("-CCW") ? -half : half;
  const atTip = !start.includes("Bottom Ctr");
  const lean = tips % 2 ? half : 0;
  const angle = start.includes("Top") ? 0 : !atTip ? PI : start.includes("Left") ? PI + lean : PI - lean;
  // Layer sizes are saved from the inside out. Wiring usually starts on the outside.
  const order = layers.map((_, i) => i);
  if (!start.includes("Inside")) order.reverse();
  const points = [];
  for (const layer of order) {
    const radius = outer - inset * (n - 1 - layer), size = layers[layer];
    const corner = (i) => {
      const r = (i % 2 === 0) === atTip ? radius : radius / ratio, t = angle + i * turn;
      return [r * Math.sin(t), r * Math.cos(t)];
    };
    for (let i = 0; i < size && points.length < nodes; i++) {
      const along = (i * 2 * tips) / size, k = Math.floor(along + 1e-9), f = Math.max(0, along - k);
      const p = corner(k), q = corner(k + 1);
      points.push({ x: p[0] + (q[0] - p[0]) * f, y: p[1] + (q[1] - p[1]) * f });
    }
  }
  while (points.length < nodes) points.push({ x: 0, y: 0 });
  return centered(points, num);
}

function spinner(a, num, count) {
  const nodes = count("NodesPerArm", "parm2"), arms = count("NumStrings", "parm1") * count("ArmsPerString", "parm3");
  limit(nodes * arms);
  const arc = num("Arc", 360), start = (270 + num("StartAngle")) * RAD;
  const turn = ((a("Dir") === "R" ? -1 : 1) * arc * RAD) / (arc < 360 && arms > 1 ? arms - 1 : arms);
  const inward = (a("StartSide") || "B") === "B", points = [];
  for (let j = 0; j < arms; j++)
    for (let i = 0; i < nodes; i++) {
      const back = inward !== (a("ZigZag") === "true" && j % 2 > 0);
      const step = a("Alternate") === "true" ? alternate(i, nodes) : back ? nodes - 1 - i : i;
      const r = 0.5 + step + (num("Hollow", 20) * 2 * nodes) / 100, t = start + j * turn;
      points.push({ x: r * Math.cos(t), y: r * Math.sin(t) });
    }
  return centered(points, num);
}

function circle(a, num, count) {
  const nodes = limit(count("NumStrings", "parm1") * count("NodesPerString", "parm2"));
  let layers = a("circleSizes") ? layerSizes(a("circleSizes")).reverse() : layerSizes(a("LayerSizes"));
  if (layers.length < 2) layers = [nodes];
  let left = nodes;
  layers = layers.map((size) => { const used = Math.min(size, left); left -= used; return used; });
  const n = layers.length, outer = Math.max(...layers) / 2;
  const inner = (outer * num("CenterPercent", num("parm3"))) / 100;
  const order = layers.map((_, i) => i);
  if (a("InsideOut") !== "1") order.reverse();
  const low = a("StartSide") === "B", side = a("Dir") === "R" ? -1 : 1, points = [];
  for (const layer of order) {
    const r = n === 1 ? outer : inner + ((outer - inner) * layer) / (n - 1);
    for (let i = 0; i < layers[layer]; i++) {
      const t = side * ((low ? -PI : 0) + (2 * PI * i) / layers[layer]);
      points.push({ x: Math.sin(t) * r, y: Math.cos(t) * r });
    }
  }
  while (points.length < nodes) points.push({ x: 0, y: 0 });
  return centered(points, num);
}

function wreath(a, num, count) {
  const nodes = limit(count("NumStrings", "parm1") * count("NodesPerString", "parm2", 50));
  const low = (a("StartSide") || "B") === "B", side = low === (a("Dir") !== "R") ? 1 : -1;
  return centered(Array.from({ length: nodes }, (_, i) => {
    const t = (low ? PI : 0) + (side * 2 * PI * i) / nodes, r = Math.floor(nodes / 2);
    return { x: Math.sin(t) * r, y: Math.cos(t) * r };
  }), num);
}

function sphere(a, num, count) {
  const strings = count("NumStrings", "parm1"), nodes = count("NodesPerString", "parm2"),
    folds = count("StrandsPerString", "parm3");
  limit(strings * nodes);
  if (nodes % folds || a("AlternateNodes") === "true")
    throw Error("Unsupported strand configuration");
  const rows = nodes / folds, columns = strings * folds, big = Math.max(rows, columns);
  const missing = (360 - num("Degrees", 360)) * RAD, from = num("StartLatitude", -86), to = num("EndLatitude", 86);
  const points = [];
  for (let lane = 0; lane < columns; lane++)
    for (let i = 0; i < rows; i++) {
      const down = (a("StartSide") === "T") !== (a("NoZig") !== "true" && (lane % folds) % 2 === 1);
      const row = down ? rows - 1 - i : i, column = a("Dir") === "R" ? columns - 1 - lane : lane;
      const h = PI / 2 + 0.003 - missing / 2 - (column * (2 * PI - missing + missing / columns)) / columns;
      const v = ((rows > 1 ? from + (row * (to - from)) / (rows - 1) : (from + to) / 2) - 90) * RAD;
      const r = big / 3.6;
      points.push({ x: r * Math.cos(h) * Math.sin(v), y: r * Math.cos(v), z: r * Math.sin(h) * Math.sin(v) });
    }
  return centered(points, num);
}

const makers = { Arches: arches, "Candy Canes": canes, Icicles: icicles, "Window Frame": frame, Star: star,
  Spinner: spinner, Circle: circle, Wreath: wreath, Sphere: sphere };
const linear = ["Arches", "Icicles", "Window Frame"];

// Returns null for types handled elsewhere (lines, trees, matrices, custom models).
export function propPoints(type, a) {
  if (!PROP_TYPES.includes(type)) return null;
  const num = (key, fallback = 0) => {
    const text = a(key), value = parseFloat(text);
    return text === null || text === "" || !Number.isFinite(value) ? fallback : value;
  };
  // Older xLights versions saved the main counts as parm1, parm2 and parm3.
  const count = (key, old, fallback = 1) => Math.max(1, Math.trunc(num(key, num(old, fallback))));
  return {
    points: makers[type](a, num, count),
    role: linear.includes(type) ? "Outline" : "Coro",
    placed: ["Arches", "Candy Canes", "Icicles"].includes(type),
  };
}
