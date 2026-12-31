// Where the song itself changes: which instruments play, when they enter or leave, and how
// strong each change is. No DOM and no lights here, so it is easy to test.
const FPS = 40;
// What each sound does when it plays: the part whose loudness opens its props, and the drum hits that make them jump.
export const JOBS = { kick: ["drums", [1, 0, 0]], snare: ["drums", [0, 1, 0]], hats: ["drums", [0, 0, 1]], bass: ["bass", [0, 0, 0]],
  vocals: ["vocals", [0, 0, 0]], melody: ["other", [0, 0, 0]] };
export const HOME = { kick: "Outline", snare: "Props", bass: "Matrix", melody: "Solo", vocals: "Solo", hats: "Off" };
export const STEMS = ["drums", "bass", "vocals", "other"];
const WEIGHT = { mix: 1, drums: 0.9, bass: 0.9, vocals: 0.9, other: 0.55 };
const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));

function quantile(x, p) {
  const s = Float32Array.from(x).sort();
  return s[Math.floor((s.length - 1) * p)] || 0;
}

// Loudness of each part at 40 fps. Without Deep Analysis the three pitch ranges stand in.
export function partCurves(a, frames) {
  const fit = (v, scale = 1) => Float32Array.from({ length: frames }, (_, i) => (v?.[Math.min(v.length - 1, i)] || 0) * scale);
  const e = a.deep?.curves?.energy;
  if (e?.mix?.length) {
    const separated = a.deep.methods?.stems?.startsWith("demucs");
    return { mix: fit(e.mix, 1 / 255), drums: fit(e.drums, 1 / 255), bass: fit(e.bass, 1 / 255), vocals: separated ? fit(e.vocals, 1 / 255) : new Float32Array(frames), other: fit(e.other, 1 / 255), separated: !!separated };
  }
  const drums = new Float32Array(frames);
  let held = 0;
  for (let f = 0; f < frames; f++) drums[f] = held = Math.max(a.hits?.[0]?.[f] || 0, a.hits?.[2]?.[f] || 0, held * 0.95);
  const top = quantile(a.rms || [0], 0.95) || 1;
  return { mix: fit(a.rms, 0.7 / top), drums, bass: fit(a.bass), vocals: new Float32Array(frames), other: fit(a.treble), separated: false };
}

// Beat positions in frames, from 0 to the end. Rests without beats are filled with even steps.
export function beatGrid(a, frames, step, offset = 0) {
  const heard = (a.deep?.beats || []).map((t) => Math.round(t * FPS)).filter((f) => f > 0 && f < frames);
  const raw = heard.length > 3 ? heard : Array.from({ length: Math.floor((frames - offset) / step) }, (_, i) => Math.round(offset + i * step)).filter((f) => f > 0);
  const out = [0];
  for (const f of [...raw, frames]) {
    const last = out.at(-1), gap = f - last;
    if (gap < Math.max(4, step * 0.4) && f !== frames) continue;
    const pieces = gap > step * 2.2 ? Math.round(gap / step) : 1;
    for (let k = 1; k < pieces; k++) out.push(Math.round(last + (gap * k) / pieces));
    out.push(f);
  }
  if (out.length > 2 && out.at(-1) - out.at(-2) < 4) out.splice(-2, 1);
  return out;
}

// A part counts as playing until it has been away for more than a beat.
function playing(values, on, off) {
  const spans = [];
  let from = -1;
  for (let i = 0; i <= values.length; i++) {
    const v = i < values.length ? values[i] : 0;
    if (from < 0 && v >= on) from = i;
    else if (from >= 0 && v < off) { spans.push([from, i]); from = -1; }
  }
  const out = [];
  for (const [a, b] of spans) {
    if (out.length && a - out.at(-1)[1] <= 1) out.at(-1)[1] = b;
    else out.push([a, b]);
  }
  return out.filter(([a, b]) => b - a >= 2 || Math.max(...values.slice(a, b)) > 0.6);
}

export function songMap(a, { frames, step, offset = 0, sections = [], fixed = false, calm = 1 }) {
  const curves = partCurves(a, frames), beats = beatGrid(a, frames, step, offset);
  const meter = a.deep?.meter || 4;
  const heard = (a.deep?.downbeats || []).map((t) => Math.round(t * FPS));
  // Bars are counted on the real beats, before anything is added to the grid.
  const bars = new Set(heard.length > 2 ? heard : beats.filter((_, i) => i % meter === 0));
  // Sections set by hand can be shorter than a beat. Each one gets its own place on the grid.
  if (fixed) {
    for (const q of sections) if (q.start > 0 && q.start < frames && !beats.includes(q.start)) beats.push(q.start);
    beats.sort((x, y) => x - y);
  }
  const n = beats.length - 1;
  const near = (f, set, room) => { for (let d = 0; d <= room; d++) if (set.has(f - d) || set.has(f + d)) return true; return false; };

  // One value per beat for every part, against that part's own loud level.
  const level = {}, top = {};
  for (const k of ["mix", ...STEMS]) {
    const c = curves[k], v = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      let sum = 0;
      for (let f = beats[i]; f < beats[i + 1]; f++) sum += c[f];
      v[i] = sum / Math.max(1, beats[i + 1] - beats[i]);
    }
    top[k] = Math.max(0.09, quantile(v, 0.93));
    level[k] = v.map((x) => clamp(x / top[k], 0, 1.25));
  }
  // The voice detector is stricter than loudness, which can be leakage from other parts.
  if (a.deep?.vocals) {
    const sung = a.deep.vocals.map(([x, y]) => [x * FPS, y * FPS]);
    for (let i = 0; i < n; i++) {
      const cover = sung.reduce((s, [x, y]) => s + Math.max(0, Math.min(y, beats[i + 1]) - Math.max(x, beats[i])), 0) / Math.max(1, beats[i + 1] - beats[i]);
      level.vocals[i] *= clamp(cover * 1.6);
    }
  }
  const spans = {};
  for (const k of STEMS) spans[k] = playing(level[k], 0.3, 0.17).map(([x, y]) => [beats[x], beats[y]]);

  // Best split into steady stretches: a cut has to explain more than it costs.
  const keys = Object.keys(WEIGHT), sum = keys.map(() => new Float64Array(n + 1)), square = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) {
    let s = 0;
    keys.forEach((k, j) => { const v = level[k][i] * WEIGHT[k]; sum[j][i + 1] = sum[j][i] + v; s += v * v; });
    square[i + 1] = square[i] + s;
  }
  const spread = (x, y) => square[y] - square[x] - sum.reduce((s, c) => s + (c[y] - c[x]) ** 2, 0) / (y - x);
  const starts = new Map(sections.slice(1).map((q) => [q.start, q]));
  const sectionAt = new Map();
  for (const [f, q] of starts) {
    let best = 0;
    for (let i = 1; i < n; i++) if (Math.abs(beats[i] - f) < Math.abs(beats[best] - f)) best = i;
    if (best && Math.abs(beats[best] - f) <= Math.max(step, 24)) sectionAt.set(best, q);
  }
  const base = 2.3 * calm;
  const price = Array.from({ length: n }, (_, i) => {
    const q = sectionAt.get(i);
    if (q && fixed) return -1e6;
    return base * (q ? (q.label === "Drop" ? 0.25 : 0.55) : near(beats[i], bars, 2) ? 1 : 1.7);
  });
  const least = Math.max(2, Math.ceil(44 / step)), cost = new Float64Array(n + 1).fill(Infinity), from = new Int32Array(n + 1);
  cost[0] = 0;
  for (let y = 1; y <= n; y++)
    for (let x = Math.max(0, y - 420); x < y; x++) {
      if (y - x < least && !(x === 0 && y === n) && !(fixed && (sectionAt.has(x) || sectionAt.has(y)))) continue;
      const c = cost[x] + spread(x, y) + (x ? price[x] : 0);
      if (c < cost[y]) { cost[y] = c; from[y] = x; }
    }
  const cuts = [];
  if (cost[n] < Infinity) for (let y = n; y > 0; y = from[y]) cuts.unshift(from[y]);
  else cuts.push(0);

  // A bar where the band drops out and comes straight back is a moment of its own, however short.
  const holes = [];
  for (const [i, x] of cuts.entries()) {
    const y = cuts[i + 1] ?? n, whole = (k) => { let s = 0; for (let j = x; j < y; j++) s += level[k][j]; return s / (y - x); };
    if (y - x < meter * 4) continue;
    const mix = whole("mix"), bass = whole("bass"), out = (j) => (mix > 0.5 && level.mix[j] < mix * 0.62) || (bass > 0.5 && level.bass[j] < 0.2);
    const runs = [];
    for (let j = x + meter; j < y - meter; j++) {
      if (!out(j)) continue;
      const from = j;
      while (j < y - meter && out(j)) j++;
      if (j - from >= Math.max(2, meter - 1) && j - from <= meter * 1.5) runs.push([from, j]);
    }
    // Gaps that keep coming back are part of the groove, not an event.
    if (!runs.length || runs.length > 3 || runs.reduce((s, [p, q]) => s + q - p, 0) > (y - x) * 0.2) continue;
    // A bass note rings on into the gap. Start on the bar line when it is one beat away.
    const bar = (j) => (near(beats[j], bars, 2) ? j : near(beats[j - 1], bars, 2) ? j - 1 : j);
    for (const [from, to] of runs) holes.push(bar(from), to);
  }
  cuts.push(...new Set(holes.filter((i) => !cuts.includes(i))));
  cuts.sort((x, y) => x - y);

  const mean = (k, x, y) => { let s = 0; for (let i = x; i < y; i++) s += level[k][i]; return s / Math.max(1, y - x); };
  const bar = meter;
  const scenes = cuts.map((x, i) => {
    const y = cuts[i + 1] ?? n, q = sectionAt.get(x), parts = {};
    for (const k of ["mix", ...STEMS]) parts[k] = mean(k, x, y);
    return { x, y, start: q ? q.start : beats[x], section: q || null, parts };
  });
  if (scenes.length) scenes[0].start = 0;
  scenes.forEach((s, i) => {
    s.end = scenes[i + 1]?.start ?? frames;
    s.label = sections.find((q) => q.end > (s.start + s.end) / 2)?.label || "Verse";
    const prev = scenes[i - 1];
    // Compare the bars on either side of the cut, not the whole stretch.
    const delta = {};
    for (const k of ["mix", ...STEMS]) delta[k] = prev ? mean(k, s.x, Math.min(s.y, s.x + bar)) - mean(k, Math.max(prev.x, s.x - bar), s.x) : 0;
    s.delta = delta;
    s.enters = STEMS.filter((k) => delta[k] > 0.3);
    s.leaves = STEMS.filter((k) => delta[k] < -0.3);
    const moved = s.enters.length + s.leaves.length;
    s.size = !prev ? 3 : s.section?.label === "Drop" || Math.abs(delta.mix) > 0.33 || moved > 2 ? 3 : moved || Math.abs(delta.mix) > 0.15 ? 2 : 1;
    s.short = s.y - s.x <= bar * 1.5;
    const p = s.parts;
    s.lead = p.vocals > 0.3 ? "vocals" : p.drums > 0.4 && p.bass > 0.3 ? "drums" : p.other >= 0.25 || p.other >= p.bass ? "other" : p.bass > 0.25 ? "bass" : "other";
    // Rising: the second half is clearly louder or busier than the first, and something big follows.
    const half = Math.floor((s.x + s.y) / 2);
    s.rises = s.y - s.x >= bar * 2 && mean("mix", half, s.y) + mean("drums", half, s.y) - mean("mix", s.x, half) - mean("drums", s.x, half) > 0.16;
  });
  const index = new Uint32Array(frames);
  for (let i = 0; i < n; i++) index.fill(i, beats[i], beats[i + 1]);
  return {
    beats, bars: [...bars].filter((f) => f >= 0 && f < frames).sort((x, y) => x - y), meter, level, spans, scenes, separated: curves.separated,
    // Loudness of a part around a frame, eased over a beat so it breathes instead of flickering.
    at(k, f) {
      const i = index[clamp(Math.round(f), 0, frames - 1)], mid = (beats[i] + beats[i + 1]) / 2, j = clamp(f < mid ? i - 1 : i + 1, 0, n - 1);
      const t = clamp(Math.abs(f - mid) / Math.max(1, beats[i + 1] - beats[i]));
      return level[k][i] * (1 - t) + level[k][j] * t;
    },
  };
}
