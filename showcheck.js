// Plays a take at low resolution, measures what the yard does, and repairs what it can.
import { BLACKOUT, bigMoments, blackLength, isGentle, mainLook, musicEnd, treesOf } from "./finish.js";

const FPS = 40, STEP = 1; // Every frame: a strobe can be a single frame long.
const TARGETS = { flashes: 3, gap: 3 }; // Whole-yard flashes per second, and seconds of unplanned dark.
const pause = () => new Promise((r) => setTimeout(r));
export const clockText = (f) => Math.floor(f / 2400) + ":" + String(Math.floor((f % 2400) / FPS)).padStart(2, "0");

// A few evenly spaced lights stand in for each prop. Trees keep more, to compare their patterns.
function thin(m, count) {
  const step = Math.max(1, m.points.length / count);
  const points = [];
  for (let i = 0; i < m.points.length; i += step) points.push(m.points[Math.floor(i)]);
  return { ...m, points };
}

// paint(model, frame, show, rgb, pos) is passed in so this file has no page dependencies.
export async function measure(show, models, paint, { from = 0, to = show.frames, tick, dense = false } = {}) {
  const trees = new Set(treesOf(models).map((m) => m.name));
  const each = dense ? 120 : Math.max(4, Math.min(12, Math.floor(900 / Math.max(1, models.length))));
  // Trees go from left to right, so the ones compared are real neighbors.
  const cast = [...models.filter((m) => m.points?.length && !trees.has(m.name)), ...treesOf(models)].map((m) => thin(m, dense ? (trees.has(m.name) ? 240 : each) : trees.has(m.name) && trees.size <= 8 ? 48 : each));
  const n = Math.ceil((to - from) / STEP), mean = new Float32Array(n), lit = new Float32Array(cast.length);
  const rgb = new Float32Array(3 * Math.max(1, ...cast.map((m) => m.points.length)));
  const pairs = { same: 0, seen: 0 };
  let total = 0, clock = performance.now();
  for (const m of cast) total += trees.has(m.name) ? 2 : 1;
  for (let i = 0; i < n; i++) {
    const f = from + i * STEP, shapes = [];
    for (const [k, m] of cast.entries()) {
      paint(m, f, show, rgb, 0);
      let sum = 0;
      const tree = trees.has(m.name) && i % 10 === 0 ? new Float32Array(m.points.length) : null;
      for (let p = 0; p < m.points.length; p++) {
        const v = Math.min(1, Math.max(rgb[3 * p], rgb[3 * p + 1], rgb[3 * p + 2]) / 255);
        sum += v;
        if (tree) tree[p] = v;
      }
      const level = sum / m.points.length;
      if (level > 0.08) lit[k] += STEP / FPS;
      mean[i] += (level * (trees.has(m.name) ? 2 : 1)) / total;
      if (tree) shapes.push({ tree, level });
    }
    if (shapes.length > 1) compare(shapes, pairs);
    if (performance.now() - clock > 40) {
      tick?.(i / n);
      await pause();
      clock = performance.now();
    }
  }
  // With so few lights a moving pattern can look like a flash. Look again at those moments with many more.
  if (!dense)
    for (const [a, b] of flashes(mean).windows.slice(0, 20)) {
      const start = Math.max(0, a - 4), stop = Math.min(n, b + 4, start + 400);
      mean.set((await measure(show, models, paint, { from: from + start * STEP, to: Math.min(to, from + stop * STEP), dense: true })).mean, start);
    }
  return { from, mean, lit: new Map(cast.map((m, k) => [m.name, lit[k]])), copies: pairs.seen > 20 ? pairs.same / pairs.seen : null };
}

// Counts lit moments when two neighboring trees show the same pattern at the same time.
function compare(shapes, pairs) {
  for (let i = 1; i < shapes.length; i++) {
    const a = shapes[i - 1], b = shapes[i];
    if (a.tree.length !== b.tree.length || a.level < 0.05 || b.level < 0.05) continue;
    let ab = 0, aa = 0, bb = 0;
    for (let p = 0; p < a.tree.length; p++) {
      const x = a.tree[p] - a.level, y = b.tree[p] - b.level;
      ab += x * y; aa += x * x; bb += y * y;
    }
    // A smooth wash has no pattern to copy.
    if (aa / a.tree.length < 0.004 || bb / b.tree.length < 0.004) continue;
    pairs.seen++;
    if (ab / Math.sqrt(aa * bb) > 0.97) pairs.same++;
  }
}

const at = (m, f) => m.mean[Math.max(0, Math.min(m.mean.length - 1, Math.round((f - m.from) / STEP)))] ?? 0;
function average(m, a, b) {
  let sum = 0, n = 0;
  for (let f = a; f < b; f += STEP) { sum += at(m, f); n++; }
  return n ? sum / n : 0;
}

// A flash is a pair of opposing changes of 10% or more where the darker side is below 80%.
export function flashes(mean, limit = TARGETS.flashes) {
  const turns = [];
  let low = mean[0] ?? 0, high = low, way = 0;
  for (let i = 1; i < mean.length; i++) {
    const v = mean[i];
    if (way >= 0) {
      high = Math.max(high, v);
      if (high - v >= 0.1 && v < 0.8) { turns.push(i); way = -1; low = v; }
    }
    if (way <= 0) {
      low = Math.min(low, v);
      if (v - low >= 0.1 && low < 0.8) { turns.push(i); way = 1; high = v; }
    }
  }
  const span = FPS / STEP, out = [];
  let worst = 0;
  for (let i = 0, j = 0; i < turns.length; i++) {
    while (turns[i] - turns[j] >= span) j++;
    const count = Math.floor((i - j + 1) / 2);
    worst = Math.max(worst, count);
    if (count > limit && (!out.length || turns[j] > out.at(-1)[1])) out.push([turns[j], turns[i] + 1]);
    else if (count > limit) out.at(-1)[1] = turns[i] + 1;
  }
  return { worst, windows: out };
}

export function judge(plan, show, analysis, m) {
  const { step, frames, sections = [] } = show, rows = [], gentle = isGentle(plan);
  const add = (id, name, bad, good, detail) => rows.push({ id, name, ok: !bad.length, times: bad, detail: bad.length ? detail : good });
  const beat = Math.max(4, Math.round(step)), end = musicEnd(analysis, frames);
  const planned = plan.clips.filter((c) => c.effect === BLACKOUT);
  const hits = bigMoments(show).filter((h) => h.start < end - beat);
  if (hits.length && !gentle && !analysis?.silent) {
    const late = hits.filter((h) => {
      let top = 0;
      for (let f = h.start; f < h.start + beat; f += STEP) top = Math.max(top, at(m, f));
      return Math.max(at(m, h.start), at(m, h.start + STEP)) < 0.6 * top || top < 0.12;
    }).map((h) => h.start);
    add("land", "Big moments land on time", late, hits.length + " of " + hits.length + " are bright on the hit", late.length + " of " + hits.length + " are late or dim");
    // Only real drops go fully dark. A chorus after a build may keep part of the yard lit.
    const drops = hits.filter((h) => h.drop);
    const flat = drops.filter((h) => average(m, h.start - blackLength(step), h.start) > 0.5 * average(m, h.start, h.start + beat)).map((h) => h.start);
    if (drops.length) add("contrast", "Lights clear out before drops", flat, "Dark just before each one", flat.length + " of " + drops.length + " have no dark moment first");
  }
  const rms = analysis?.rms, gaps = [];
  if (rms?.length) {
    let peak = 0, from = -1;
    for (const v of rms) peak = Math.max(peak, v);
    for (let f = 0; f <= end; f += STEP) {
      const dead = f < end - 60 && at(m, f) < 0.025 && rms[f] > peak * 0.1 && !planned.some((c) => c.start <= f && c.end > f);
      if (dead && from < 0) from = f;
      if (!dead && from >= 0) { if (f - from > TARGETS.gap * FPS) gaps.push([from, f]); from = -1; }
    }
  }
  add("gaps", "No dead spots while music plays", gaps.map((g) => g[0]), "Something is always lit", gaps.length + " stretches over " + TARGETS.gap + " seconds are almost dark");
  rows.at(-1).spans = gaps;
  const flash = flashes(m.mean);
  add("flash", "No fast whole-yard flashing", flash.windows.map((w) => m.from + w[0] * STEP), "At most " + flash.worst + " a second", "Up to " + flash.worst + " flashes a second");
  rows.at(-1).worst = flash.worst;
  rows.at(-1).spans = flash.windows.map((w) => w.map((i) => m.from + i * STEP));
  const unused = [...m.lit].filter(([, seconds]) => seconds < Math.min(1, (0.2 * frames) / FPS)).map(([name]) => name);
  add("props", "Every prop gets used", unused, "All " + m.lit.size + " props light up", unused.length + " never really light up: " + unused.slice(0, 4).join(", ") + (unused.length > 4 ? "…" : ""));
  rows.at(-1).props = unused; rows.at(-1).times = [];
  // Taste rules count only when the user asked for the finish that follows them.
  if (plan.finished && m.copies !== null && treesOf(show.cast || []).length > 1)
    add("trees", "Trees are not copies of each other", m.copies > 0.5 ? [0] : [], "They differ " + Math.round(100 * (1 - m.copies)) + "% of the time", "They match " + Math.round(100 * m.copies) + "% of the time");
  if (rows.at(-1).id === "trees") rows.at(-1).times = [];
  const trees = treesOf(show.cast || []), seen = new Map(), again = [];
  let visits = 0;
  for (const [i, q] of (trees.length ? sections : []).entries()) {
    // The song map found no change here: the same passage simply carries on under a second section label.
    if (plan.follow && i && sections[i - 1].label === q.label && !plan.follow.moments.some(([f]) => Math.abs(f - q.start) <= step)) continue;
    const look = q.end - q.start > step * 8 ? mainLook(plan, trees, q) : null;
    if (look === null) continue;
    if (!seen.has(q.label)) seen.set(q.label, new Set());
    else { visits++; if (seen.get(q.label).has(look)) again.push(q.start); }
    seen.get(q.label).add(look);
  }
  if (plan.finished && visits > 1)
    add("fresh", "Trees change when a section comes back", again.length > visits / 3 ? again : [], (visits - again.length) + " of " + visits + " returns have a new tree look", again.length + " of " + visits + " returns repeat an earlier tree look");
  if (plan.follow && rms?.length && !analysis?.silent) {
    // Two-beat windows: louder music has to mean brighter lights.
    const span = Math.max(8, Math.round(step * 2)), light = [], loud = [], when = [];
    for (let f = Math.max(0, m.from ?? 0); f + span <= end; f += span) {
      let s = 0;
      for (let i = f; i < f + span; i++) s += rms[i] || 0;
      light.push(average(m, f, f + span)); loud.push(s / span); when.push(f);
    }
    const norm = (v) => { const a = v.reduce((x, y) => x + y, 0) / v.length, d = Math.sqrt(v.reduce((x, y) => x + (y - a) ** 2, 0) / v.length); return { z: v.map((x) => (x - a) / (d || 1)), flat: d < 0.12 * a }; };
    if (light.length >= 16) {
      const a = norm(light), b = norm(loud), fit = a.z.reduce((s, x, i) => s + x * b.z[i], 0) / a.z.length;
      // A song that stays equally loud gives nothing to follow.
      if (!b.flat) add("music", "Brightness follows the music", fit < 0.5 ? a.z.map((x, i) => [Math.abs(x - b.z[i]), when[i]]).sort((x, y) => y[0] - x[0]).slice(0, 4).map((x) => x[1]).sort((x, y) => x - y) : [],
        "Louder parts are brighter (" + Math.round(100 * fit) + "% match)", "Only a " + Math.max(0, Math.round(100 * fit)) + "% match with how loud the song is");
    }
  }
  if (!analysis?.silent) {
    const left = average(m, frames - 6, frames);
    add("ending", "Ends dark", left > 0.02 ? [Math.max(0, frames - 1)] : [], "The last moment is dark", "Lights are still on at the end");
  }
  return rows;
}

// Small repairs, made with ordinary clips. Returns how many things were changed.
export function repair(plan, show, rows, models, { blocked = new Set(), limit = 1495, strength = 1 } = {}) {
  let made = 0;
  // A steady wash, or the closest soft look the user has not blocked.
  const soft = [67, 5, 0, 1].find((id) => !blocked.has(id));
  const { frames, sections = [] } = show;
  const lane = () => 1 + plan.clips.reduce((v, c) => Math.max(v, c.effect === BLACKOUT ? 0 : c.lane), 0);
  const palette = (f) => plan.arrangement.find((r) => r.end > f)?.edit?.palette || plan.palette;
  // Keep every blackout above whatever is added here.
  const push = (clip) => {
    if (soft === undefined || plan.clips.length >= limit || clip.end - clip.start < 4) return;
    const l = lane();
    for (const c of plan.clips) if (c.effect === BLACKOUT && c.lane <= l) c.lane = l + 1;
    plan.clips.push({ effect: soft, target: "All", lane: l, speed: 1, pick: palette(clip.start), opacity: 100, blend: "Screen", reverse: false, ...clip });
    made++;
  };
  const wash = (level) => ({ ...(soft === 67 ? { "Still wash": [[0, 1]], Drift: [[0, 0.3]] } : {}), "Light level": [[0, level]] });
  for (const row of rows) {
    if (row.ok) continue;
    if (row.id === "land")
      for (const f of row.times)
        push({ start: f, end: Math.min(frames, f + Math.round(2 * show.step)), params: wash(1.6),
          fades: { rise: 0, fall: Math.round(show.step), curve: "smooth" } });
    if (row.id === "gaps")
      for (const [a, b] of row.spans)
        push({ start: a, end: Math.min(frames, b), params: wash(1.7), opacity: 60, fades: { rise: 20, fall: 20, curve: "smooth" } });
    if (row.id === "flash")
      for (const [a, b] of row.spans) {
        // A low steady light raises the dark side, so the same pulse is no longer a hard flash.
        push({ start: Math.max(0, a - 10), end: Math.min(frames, b + 10), params: wash(1.1), opacity: 45 * strength, fades: { rise: 8, fall: 8, curve: "smooth" } });
        for (const c of plan.clips)
          if (c.start < b && c.end > a && c.end - c.start < 30 && c.effect !== BLACKOUT && !c.locked && c.opacity > 30) {
            c.opacity = Math.max(25, Math.round(c.opacity * 0.5));
            c.fades = { rise: Math.max(3, c.fades?.rise ?? 0), fall: c.fades?.fall ?? 0, curve: "smooth" };
            made++;
          }
      }
    if (row.id === "props") {
      const loud = sections.filter((q) => ["Chorus", "Drop", "Crest"].includes(q.label));
      const spots = (loud.length ? loud : sections).filter((q) => q.end - q.start > 60).slice(0, 4);
      const known = new Set(models.map((m) => m.name));
      for (const name of row.props.slice(0, 40)) if (known.has(name))
        for (const q of spots) push({ target: "@" + name, start: q.start, end: q.end, params: wash(1.5), fades: { rise: 0, fall: 12, curve: "smooth" } });
    }
  }
  return made;
}

export async function checkTake(plan, build, models, analysis, paint, { fix = true, tick, blocked } = {}) {
  let show = build(plan), rows, first;
  show.cast = models;
  rows = judge(plan, show, analysis, await measure(show, models, paint, { tick }));
  first = rows.filter((r) => !r.ok).map((r) => r.id);
  // One problem at a time, more firmly the second time. A repair is kept only if it helps and nothing
  // else got worse. Flashing may change as long as it stays within the limit.
  const size = (r) => (r.id === "gaps" ? r.spans.reduce((n, [a, b]) => n + b - a, 0) : r.id === "props" ? r.props.length : r.times.length);
  const worse = (list) => list.some((r) => size(r) > size(rows.find((x) => x.id === r.id) || r));
  const failed = (list) => list.filter((r) => !r.ok).map((r) => r.id);
  const worst = (list) => list.find((r) => r.id === "flash")?.worst ?? 0;
  for (const [n, id] of (fix ? [...first, ...first] : []).entries()) {
    const row = rows.find((r) => r.id === id);
    if (!row || row.ok) continue;
    const backup = structuredClone(plan.clips);
    if (!repair(plan, show, [row], models, { blocked, strength: n < first.length ? 1 : 1.6 })) continue;
    const next = build(plan);
    next.cast = models;
    const after = judge(plan, next, analysis, await measure(next, models, paint, { tick }));
    const now = failed(after), before = failed(rows);
    const harm = now.some((x) => !before.includes(x)) || worse(after) || worst(after) > Math.max(TARGETS.flashes, worst(rows));
    const then = after.find((r) => r.id === id);
    const help = now.length < before.length || !then || size(then) < size(row) || (id === "flash" && (worst(after) < worst(rows) || then.times.length < row.times.length));
    if (harm || !help) { plan.clips = backup; continue; }
    show = next; rows = after;
  }
  return rows.map((r) => ({ id: r.id, name: r.name, ok: r.ok, detail: r.detail, times: r.times.slice(0, 8), fixed: r.ok && first.includes(r.id) }));
}
