// Follow the music: plans a take from the song map. A new look starts only where the recording
// changes, a bigger change in the music makes a bigger change in the lights, every sound keeps
// its own props all song, and brightness and speed come from how loud each part is.
// No DOM: director.js collects the settings and passes them in.
import { JOBS } from "./songmap.js";
import { matches } from "./motion.js";
import { fx } from "./engine.js";
import { CALM, LIVELY, RIBBONS, BARS, isTreeLook, timed, treesOf } from "./finish.js";

const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
// How much light each look gives by itself, in percent (measured on two yards). Looks are evened out,
// so loudness decides how bright a passage is and not which pattern it happened to get.
const FILL = { 0: 41, 1: 18, 5: 48, 7: 42, 8: 32, 16: 37, 17: 46, 18: 22, 19: 34, 20: 10, 21: 22, 22: 28, 23: 36, 24: 35, 25: 33, 26: 32, 27: 34, 28: 22, 29: 21, 30: 30, 31: 32, 34: 30,
  42: 30, 43: 23, 46: 22, 47: 28, 48: 18, 49: 36, 61: 14, 62: 9, 63: 11, 66: 29, 67: 45, 74: 29, 75: 30, 76: 3, 77: 53, 78: 13, 79: 12, 80: 42, 81: 20, 82: 27, 83: 20, 84: 15, 89: 32, 96: 19, 97: 32,
  103: 8, 104: 13, 105: 20, 108: 18, 113: 35, 114: 42, 115: 23, 116: 22, 118: 67, 119: 34,
  128: 40, 129: 38, 130: 15, 131: 18, 132: 39, 133: 34, 134: 29, 135: 27, 136: 18, 137: 45, 138: 21, 139: 39, 140: 24, 141: 18, 142: 35, 143: 31, 144: 21 };
const even = (id) => clamp((32 / (FILL[id] ?? 30)) ** 0.8, 0.6, 1.9);
const story = (id) => id >= 92 && id <= 102;

// Brightness for a clip, one value per beat. Real jumps stay sharp; everything else glides.
export function followLevel(map, value, start, end) {
  const { beats } = map, spans = [];
  for (let i = 0; i < beats.length - 1; i++) {
    const a = Math.max(start, beats[i]), b = Math.min(end, beats[i + 1]);
    if (b - a >= 3 || (b > a && !spans.length && b === end)) spans.push({ a, b, v: value(i) });
  }
  if (!spans.length) return [[0, 1]];
  // A clip holds 101 keyframes: one per beat, two at a jump. Longer clips share a value between two beats.
  const keysNeeded = () => spans.reduce((n, s, i) => n + (i && Math.abs(s.v - spans[i - 1].v) > 0.28 ? 2 : 1), 3);
  while (keysNeeded() > 98) {
    for (let i = 0; i < spans.length - 1; i++) {
      spans[i] = { a: spans[i].a, b: spans[i + 1].b, v: (spans[i].v + spans[i + 1].v) / 2 };
      spans.splice(i + 1, 1);
    }
  }
  const jump = (i) => i > 0 && i < spans.length && Math.abs(spans[i].v - spans[i - 1].v) > 0.28;
  const smooth = spans.map((s, i) => {
    const before = i && !jump(i) ? spans[i - 1].v : s.v, after = i + 1 < spans.length && !jump(i + 1) ? spans[i + 1].v : s.v;
    return clamp(0.25 * before + 0.5 * s.v + 0.25 * after, 0, 2);
  });
  const width = Math.max(1, end - start - 1), out = [];
  const key = (f, v) => {
    const x = clamp((f - start) / width);
    if (!out.length || x > out.at(-1)[0]) out.push([x, Math.round(v * 1000) / 1000]);
  };
  key(start, smooth[0]);
  spans.forEach((s, i) => {
    if (jump(i)) { key(s.a - 1, smooth[i - 1]); key(s.a, smooth[i]); }
    else if (i) key((s.a + s.b) / 2, smooth[i]);
  });
  key(end - 1, smooth.at(-1));
  return out;
}

// Attacks of a single part, for passages where separate notes carry the music.
export function attacks(curve, start, end, gap) {
  let top = 0;
  for (let f = start; f < end; f++) top = Math.max(top, curve[f]);
  const found = [];
  if (top < 0.02) return found;
  for (let f = start + 2; f < end - 2; f++) {
    const rise = Math.max(curve[f], curve[f + 1]) - Math.min(curve[f - 1], curve[f - 2]);
    if (rise < top * 0.16) continue;
    const last = found.at(-1);
    if (last && f - last.f < gap) { if (rise > last.rise * 1.4 && f - last.f < 3) Object.assign(last, { f, rise }); }
    else found.push({ f, rise });
  }
  return found.map(({ f, rise }) => ({ f, power: clamp(rise / top) }));
}

// Long stretches develop at the bar where the music moves most. Sections inside them count first.
export function phases(map, scene, sections, bars) {
  const { beats, level, meter } = map, onBar = new Set(map.bars), cuts = [];
  const move = (i) => ["mix", "drums", "bass", "vocals", "other"].reduce((sum, k) => {
    let a = 0, b = 0;
    for (let j = 1; j <= meter; j++) { a += level[k][i - j] || 0; b += level[k][i + j - 1] || 0; }
    return sum + Math.abs(a - b) / meter;
  }, 0);
  const least = meter * 2;
  for (const q of sections) {
    if (q.start <= scene.start || q.start >= scene.end) continue;
    let i = scene.x;
    while (i < scene.y && beats[i] < q.start - 3) i++;
    if (i - scene.x >= least && scene.y - i >= least) cuts.push({ i, start: q.start, section: q });
  }
  const edges = [{ i: scene.x }, ...cuts, { i: scene.y }], size = bars * meter;
  for (let e = 1; e < edges.length; e++) {
    const from = edges[e - 1].i, to = edges[e].i, count = Math.round((to - from) / size);
    let last = from;
    for (let k = 1; k < count; k++) {
      const aim = from + ((to - from) * k) / count, room = Math.max(1, ((to - from) / count) * 0.3);
      let best = -1, most = -1;
      for (let i = Math.ceil(aim - room); i <= aim + room; i++) {
        const score = (onBar.has(beats[i]) || onBar.has(beats[i] - 1) || onBar.has(beats[i] + 1) ? 1 : 0) + move(i) - (0.2 * Math.abs(i - aim)) / room;
        if (i - last >= least && to - i >= least && score > most) { most = score; best = i; }
      }
      if (best > 0) { cuts.push({ i: best, start: beats[best] }); last = best; }
    }
  }
  return [{ i: scene.x, start: scene.start }, ...cuts.sort((a, b) => a.i - b.i).map((cut) => ({ ...cut, moved: move(cut.i) }))];
}

export function follow(plan, c) {
  const { map, sections, frames, step, models, take, freedom, gentle, routes, look } = c;
  const o = { movement: 45, solo: 68, space: 45, response: 70, shapes: 0, finale: 60, pace: 50, ...c.options };
  const blocked = c.blocked || new Set(), rests = (c.rests || []).filter(([a, b]) => b - a >= 24);
  const trees = treesOf(models), has = (t) => models.some((m) => matches(m, t));
  const leads = trees.length ? trees : models.filter((m) => m.role !== "Outline" && m.points?.length).slice(0, 8);
  const cast = leads.length ? leads : models.filter((m) => m.points?.length).slice(0, 6);
  const each = cast.length > 1 && cast.length <= 8, whole = trees.length ? "Trees" : "All";
  // Finishing turns one clip for all trees into one clip per tree, so those count for more.
  const limit = c.limit ?? 1380, copies = trees.length > 1 && (c.coarse || 1) < 9 ? Math.min(trees.length, trees.length > 8 ? 4 : 8) : 1, coarse = c.coarse || 1;
  let load = 0;
  const share0 = trees.length ? {} : { blend: "Screen" };
  const { level, scenes, beats, meter } = map;
  // The kick's props rest while only the snare plays, and the other way round.
  const plays = {};
  for (const [name, k] of [["kick", 0], ["snare", 1], ["hats", 2]]) {
    const curve = c.hits?.[k], top = new Float32Array(beats.length + 1);
    if (curve) for (let i = 0; i < beats.length - 1; i++) for (let f = beats[i]; f < beats[i + 1]; f++) top[i] = Math.max(top[i], curve[f] || 0);
    plays[name] = (i) => (!curve || Math.max(top[i - 1] || 0, top[i], top[i + 1] || 0) > 0.2 ? 1 : 0.15);
  }
  const sings = routes.vocals === "Off" ? 0 : 1, tune = routes.melody === "Off" ? 0 : 0.85;
  const lead = (i) => Math.max(sings * level.vocals[i], tune * level.other[i] * Math.min(1, level.mix[i] * 2), 0.8 * level.drums[i], 0.5 * level.bass[i]);
  const at = (f) => sections.find((q) => q.end > f) || sections.at(-1);
  const allowed = (list) => list.filter((id) => !blocked.has(id));
  const styleOf = (q) => look(q?.part?.style || plan.style);
  plan.arrangement = [];
  plan.clips = [];
  plan.follow = { moments: scenes.slice(1).map((s) => [s.start, s.size]) };

  function layer(target, effect, lane, start, end, extra = {}) {
    if (blocked.has(effect) || !has(target)) return [];
    const { value, gain = 1, from = start, rise = 0, fall = 0, except, ...rest } = extra, made = [];
    let pieces = [[start, end]];
    for (const [a, b] of rests) pieces = pieces.flatMap(([x, y]) => (b <= x || a >= y ? [[x, y]] : [[x, a], [b, y]]));
    for (const [a, b] of pieces) {
      if (b - a < 4) continue;
      const cost = target.startsWith("Tree") ? copies : 1;
      if (load + cost > limit) { plan.follow.full = true; continue; }
      load += cost;
      const room = Math.floor((b - a) / 3), elapsed = a - from;
      const clip = {
        start: a, end: b, target, effect, lane, speed: 1, opacity: 100, blend: "Replace", reverse: false, ...rest,
        fades: { rise: a === start ? Math.min(rise, room) : 0, fall: b === end ? Math.min(fall, room) : 0, curve: "smooth" },
        params: { ...(effect === 17 ? structuredClone(RIBBONS) : {}), ...rest.params },
      };
      clip.speed = Math.round(clamp(clip.speed, 0.1, 4) * 1000) / 1000;
      if (value) clip.params["Light level"] = followLevel(map, (i) => value(i) * gain, a, b);
      if (elapsed > 0) clip.elapsed = elapsed;
      if (except?.length) clip.except = except;
      plan.clips.push(clip);
      made.push(clip);
    }
    return made;
  }

  // One job per sound for the whole song. The effect changes with the version, never mid-song.
  const mild = gentle ? 0.45 : 1, amount = clamp((c.density ?? 1) * 0.35 + 0.6) * (o.response / 70) * mild;
  const barNo = [];
  for (let i = 0, k = 0; i < beats.length; i++) { while (k < map.bars.length && map.bars[k] <= beats[i] + 2) k++; barNo.push(k); }
  const jobs = [], passes = [], treeHits = [0, 0, 0];
  const jobFx = gentle ? { kick: [67], snare: [46, 43], bass: [5, 67], hats: [1], vocals: [67], melody: [5] }
    : { kick: [8, 0, 47], snare: [48, 47, 42], bass: [49, 7, 63], hats: [1], vocals: [67, 46, 5], melody: [0, 5, 47] };
  for (const [name, [part, mix]] of Object.entries(JOBS)) {
    let target = routes[name] || "Off";
    if (target === "Off") continue;
    // "Pass between trees": the sound moves to the next tree every bar. Voice and melody do that in solo().
    if (target === "Solo" && each) {
      if (name !== "vocals" && name !== "melody") passes.push({ part, busy: plays[name] || (() => 1), mix: mix.map((v) => Math.round(clamp(v * 100 * amount, 0, 100))) });
      continue;
    }
    // Bass has no hits of its own, so on the trees it opens a second look instead.
    if ((target === "Solo" && name !== "bass") || (name !== "bass" && target.startsWith("Tree"))) { mix.forEach((v, k) => { treeHits[k] = Math.max(treeHits[k], v * 60 * amount); }); continue; }
    // One tree, or a whole forest, has nothing to pass between.
    if (target === "Solo") target = whole;
    if (!has(target)) continue;
    const busy = plays[name] || (() => 1);
    // A sound that owns most of the yard must not black it out or make all of it blink.
    const most = models.filter((m) => matches(m, target)).length > models.length * 0.5;
    const pool = allowed(jobFx[name]).filter((id) => !most || id !== 63);
    if (pool.length) jobs.push({ name, most, busy, part, target, effect: pool[take % pool.length], over: jobs.some((j) => j.target === target), mix: mix.map((v) => Math.round(clamp(v * 100 * amount, 0, 100))) });
  }

  // Tree looks: every visit to the same kind of section gets one it has not used yet.
  const used = new Map();
  let lastLook = -1;
  function nextLook(q, calm) {
    const own = styleOf(q), seen = used.get(q.label) || new Set();
    used.set(q.label, seen);
    const list = allowed([...new Set([...(calm ? [] : own.trees || []), ...(calm ? CALM : LIVELY)])].filter((id) => isTreeLook(id) && !BARS.has(id) && !timed(id) && (FILL[id] ?? 30) >= (calm ? 13 : 18)));
    if (!list.length) return null;
    const turn = list.map((_, i) => list[(i + take * 3) % list.length]);
    let id = turn.find((x) => !seen.has(x) && x !== lastLook);
    if (id === undefined) { seen.clear(); id = turn.find((x) => x !== lastLook) ?? turn[0]; }
    seen.add(id);
    return (lastLook = id);
  }
  function baseLook(q, quiet, loud) {
    const own = styleOf(q), pool = allowed((quiet ? own.quiet : loud ? own.peak : own.effects) || []).filter((id) => !isTreeLook(id) && !timed(id) && !story(id) && !BARS.has(id) && id !== 10 && id !== 15);
    const kind = [...new Set(sections.map((s) => s.label))].indexOf(q.label);
    return gentle && !quiet && !pool.length ? 67 : pool.length ? pool[(kind + take) % pool.length] : blocked.has(67) ? (plan.effects.find((id) => !blocked.has(id)) ?? 0) : 67;
  }

  const pace = [1, 0.65, 1.3][take] * [0.75, 1, 1.1, 1.3][freedom] * (0.55 + o.movement * 0.01) * (gentle ? 0.7 : 1);
  const barTime = (meter * step) / 40, bars = Math.max(2, Math.round((barTime * 8 > 17 ? 4 : 8) * [1, 2, 0.5][take] * [1.5, 1, 1, 0.5][freedom] * 2 ** ((50 - o.pace) / 50) * coarse));
  const order = cast.map((_, i) => i).sort((a, b) => Math.abs(a - (cast.length - 1) / 2) - Math.abs(b - (cast.length - 1) / 2));
  const peakScene = scenes.reduce((best, s, i) => (!s.short && s.parts.mix >= scenes[best].parts.mix - 0.06 ? i : best), 0);
  let drumHits;
  let held = null, turnNo = take, notes = 0, reveals = 0, lastReveal = -Infinity;

  for (const [n, s] of scenes.entries()) {
    const q = at(s.start), prev = scenes[n - 1], next = scenes[n + 1], e = clamp(s.parts.mix), own = styleOf(q);
    const peak = ["Drop", "Chorus", "Crest"].includes(q.label), loud = e > 0.66, quiet = e < 0.36;
    const grows = next && next.parts.mix > s.parts.mix + 0.18, build = !s.short && s.y - s.x >= meter * 2 && grows && (s.rises || q.label === "Build");
    const palette = q.part?.pick || plan.palette, inherit = !q.part?.pick;
    const accents = q.part?.accents !== false;
    const rise = !prev || s.size === 3 ? 0 : s.size === 2 ? Math.min(4, Math.round(step / 4)) : Math.round(step / 2);
    const finale = n === peakScene ? 1 + o.finale * 0.0025 : 1;
    // A bar without the band is a held breath: the look before it waits and comes straight back.
    const resume = held && !s.section && (s.short || (prev?.short && held.scene === n - 2 && Math.abs(scenes[n - 2].parts.mix - s.parts.mix) < 0.25));
    if (!resume) held = { id: nextLook(q, gentle || quiet), start: s.start, speed: clamp((0.42 + 0.85 * e) * pace * (own.pace || 1), 0.1, 3), reverse: n % 2 === 1, base: baseLook(q, quiet, loud && !gentle) };
    if (!s.short) held.scene = n;
    const steps = s.short || build ? [{ i: s.x, start: s.start }] : phases(map, s, sections, bars);

    for (const [k, p] of steps.entries()) {
      const start = p.start, end = steps[k + 1]?.start ?? s.end, y = steps[k + 1]?.i ?? s.y, soft = Math.round(step / 2);
      // Inside a held scene one thing changes at a time.
      if (k) {
        if (p.section || (loud && (p.moved > 0.4 || k % 4 === 0))) Object.assign(held, { id: nextLook(at(start), gentle || quiet), start });
        else held.reverse = !held.reverse;
      }
      const enter = k ? soft : rise, wash = held.base === 67;
      const houseFloor = (0.3 - o.space * 0.0014) * (c.parts ? 1 : 1.6), house = (c.parts ? 0.78 : 1.3) * (s.short && s.leaves.length ? 0.45 : 1);
      const base = (i) => (houseFloor + house * level.mix[i]) * finale * even(held.base) * (gentle ? 1.2 : 1);
      const edit = {
        effect: held.base, palette, inherit, speed: Math.round(clamp(held.speed * (wash ? 0.4 : 0.7), 0.1, 4) * 1000) / 1000, reverse: false,
        fades: { rise: Math.min(enter, Math.floor((end - start) / 3)), fall: 0, curve: "smooth", cross: enter > 0 },
        params: { ...(wash ? (o.movement ? { Drift: [[0, clamp(0.15 + e * 0.5)]] } : { "Still wash": [[0, 1]] }) : {}),
          "Light level": followLevel(map, base, start, end) },
      };
      row(start, end, edit, n, q, base);
      if (!c.parts) continue;

      if (accents && coarse < 20) for (const [j, job] of jobs.entries()) {
        let top = 0, sum = 0;
        for (let i = p.i; i < y; i++) { const v = level[job.part][i] * job.busy(i); top = Math.max(top, v); sum += v; }
        if (top < 0.25 || sum / Math.max(1, y - p.i) < 0.12) continue;
        // The part's own loudness opens the prop, and each hit makes it jump.
        layer(job.target, job.effect, 9 + j, start, end, { pick: palette, speed: clamp(held.speed * 0.8, 0.1, 2),
          // Hits land on top of the house light. The matrix is a picture of its own.
          blend: job.over || job.most || !job.target.startsWith("Matrix") ? "Screen" : "Replace", from: s.start, rise: k ? 0 : rise,
          hitMix: job.mix, value: (i) => (0.06 + 0.95 * level[job.part][i] * job.busy(i)) * (0.5 + 0.5 * level.mix[i]), gain: finale * even(job.effect) * (job.target.startsWith("Matrix") ? 1.15 : 0.8) });
      }

      if (held.id === null) continue;
      const share = { pick: palette, speed: held.speed, reverse: held.reverse, from: held.start, rise: k && !p.section && held.start !== start ? 0 : enter,
        ...share0, ...(accents && treeHits.some(Boolean) ? { hitMix: treeHits.map((v) => Math.round(clamp(v, 0, 100))) } : {}) };
      const bright = 1.75 * finale * even(held.id), main = (i) => (0.4 + 0.65 * lead(i)) * (0.36 + 0.64 * Math.min(1, level.mix[i]) ** 0.65);
      if (accents && coarse < 9 && held.id !== null) for (const [j, pass] of passes.entries())
        for (let i = p.i, to; i < y; i = to) {
          // The next bar line, or the next few in a very long song.
          to = i + 1;
          while (to < y && !(barNo[to] > barNo[to - 1] && barNo[to] % Math.ceil(coarse) === 0)) to++;
          let top = 0;
          for (let b = i; b < to; b++) top = Math.max(top, level[pass.part][b] * pass.busy(b));
          if (top < 0.25) continue;
          const who = cast[(Math.floor(barNo[i] / Math.ceil(coarse)) + j + take) % cast.length];
          layer("@" + who.name, held.id, 24 + j, i === p.i ? start : beats[i], to === y ? end : beats[to], { pick: palette, speed: held.speed, reverse: held.reverse, from: held.start,
            blend: "Screen", hitMix: pass.mix, value: (b) => 0.9 * level[pass.part][b] * pass.busy(b), gain: finale * even(held.id) });
        }
      if (build && each && coarse < 9) {
        // Trees join one at a time and everything speeds up toward the change.
        const total = s.y - s.x, marks = [0, 0.5, 0.75].map((t) => s.x + Math.round((t * total) / meter) * meter).filter((v, i, all) => v < s.y && all.indexOf(v) === i);
        for (const [place, who] of order.entries()) {
          const join = s.x + Math.round((place * total * 0.6) / cast.length / meter) * meter;
          for (const [m, from] of marks.entries()) {
            const x = Math.max(from, join), to = marks[m + 1] ?? s.y;
            if (x >= to) continue;
            layer("@" + cast[who].name, held.id, 2 + who, x === s.x ? s.start : beats[x], to === s.y ? s.end : beats[to],
              { ...share, speed: held.speed * [0.8, 1.25, 1.9][m], rise: 0, value: (i) => main(i) * (0.85 + (0.25 * (i - s.x)) / total), gain: bright });
          }
        }
        // The trees still waiting keep a low glow, so the start of a build is never an empty yard.
        for (const [place, who] of order.entries()) {
          const join = s.x + Math.round((place * total * 0.6) / cast.length / meter) * meter;
          if (join > s.x) layer("@" + cast[who].name, held.id, 2 + who, s.start, beats[join], { ...share, speed: held.speed * 0.6, rise: 0, value: (i) => main(i) * 0.35, gain: bright });
        }
        layer("All", 52, 17, s.start, s.end, { pick: next.section?.part?.pick || palette, opacity: 80, blend: "Screen",
          params: { "Rising fill": [[0, 1]], "Single pass": [[0, 1]], "Light level": [[0, 0.05], [0.5, 0.3], [0.85, 0.6], [1, 0.9]] } });
        continue;
      }
      // A voice or melody sent to all trees stays on all trees.
      const route = s.lead === "vocals" ? routes.vocals : s.lead === "other" ? routes.melody : "Solo";
      if (quiet && each && o.solo > 20 && coarse < 9 && !route?.startsWith("Tree")) { solo(s, start, end, p.i, y, share, bright, palette); continue; }
      layer(whole, held.id, 2, start, end, { ...share, value: main, gain: bright });
    }

    // Loud arrivals get one hit from the whole yard. Quiet arrivals never do.
    const arrives = coarse < 20 && prev && s.size === 3 && s.delta.mix > 0.2 && e > 0.5;
    if (arrives && !gentle && freedom > 0 && c.parts) {
      const id = allowed([10, 2, 15])[0];
      if (id !== undefined) layer("All", id, 18, s.start, Math.min(s.end, s.start + Math.round(step * 2.5)), { pick: palette, opacity: n === peakScene ? 95 : 82, blend: "Screen", fall: Math.round(step * 1.5) });
      if (c.reveal && o.shapes > 0 && s.section && peak && s.start - lastReveal > 40 * (44 - o.shapes * 0.36) && s.start > 320) reveal(s, prev, q, palette);
    }
    if (accents && c.parts && !gentle && !s.short && coarse < 3) crashes(s, palette);
    // The yard goes dark before a drop, so a fill there would not be seen.
    if (accents && c.parts && coarse < 3 && next && next.size >= 2 && !build && !gentle && !darkBefore(q, next)) fill(s, next, palette);
  }
  for (const [i, m] of (c.marks || []).entries()) word(m, c.marks[i + 1]);
  return plan;

  function row(start, end, edit, source, q, base) {
    // Silences inside a scene stay dark.
    let from = start;
    const put = (to, empty) => {
      if (to <= from) return;
      const own = structuredClone(edit);
      if (!empty && (from !== start || to !== end)) own.params["Light level"] = followLevel(map, base, from, to);
      if (from !== start || empty) own.fades = { rise: 0, fall: 0, curve: "smooth", cross: false };
      plan.arrangement.push({ source, end: to, edit: own, empty, look: q.part?.style || plan.style });
      from = to;
    };
    for (const [a, b] of rests) if (b > start && a < end) { put(Math.max(start, a), false); put(Math.min(end, b), true); }
    put(end, false);
  }

  // Quiet passages: one tree carries the line and the others keep a low glow.
  function solo(s, start, end, x, y, share, bright, palette) {
    const part = s.lead === "vocals" ? "vocals" : s.lead === "bass" ? "bass" : "other";
    const picks = attacks(c.curves[part], start, end, Math.max(6, step * 0.45)), density = picks.length / Math.max(1, y - x);
    const plucked = part !== "vocals" && s.parts.drums < 0.3 && density >= 0.2 && density <= 1.6 && coarse < 2 && notes + picks.length < 420;
    cast.forEach((m, k) => layer("@" + m.name, held.id, 2 + k, start, end, { ...share, speed: share.speed * 0.7, value: (i) => 0.12 + 0.3 * lead(i), gain: bright }));
    if (plucked) {
      // Every note lights the next tree, back and forth across the yard.
      const round = Math.max(1, 2 * cast.length - 2);
      for (const [i, { f, power }] of picks.entries()) {
        const spot = (i + turnNo) % round, m = cast[spot < cast.length ? spot : round - spot];
        const to = Math.min(end, picks[i + 1] ? Math.max(picks[i + 1].f, f + 6) : end, f + Math.round(step * 2));
        notes += layer("@" + m.name, held.id, 22, f, to, { ...share, from: held.start, rise: 0, fall: Math.floor((to - f) * 0.8), params: { "Light level": [[0, clamp(1.1 + power * 0.8, 0, 1.9)]] } }).length;
      }
      turnNo += picks.length;
      return;
    }
    // Otherwise the solo moves on with each sung phrase, or every other bar with the melody.
    const turns = [start];
    const wanted = part === "vocals" ? map.spans.vocals.map(([a]) => a) : beats.slice(x, y).filter((_, i) => i && i % (meter * 2) === 0);
    for (const f of wanted) if (f - turns.at(-1) >= step * 4 && end - f >= step * 3) turns.push(f);
    for (const [i, f] of turns.entries()) {
      const m = cast[(order[turnNo++ % cast.length])];
      layer("@" + m.name, held.id, 22, f, turns[i + 1] ?? end, { ...share, rise: i ? Math.round(step / 3) : share.rise, value: (j) => 0.5 + 0.75 * lead(j), gain: bright });
    }
  }

  function darkBefore(q, next) {
    const label = next.section?.label;
    return label === "Drop" || (["Chorus", "Crest"].includes(label) && (q.label === "Build" || (c.impacts || []).some((f) => Math.abs(f - next.start) <= 4)));
  }

  // Crash cymbals ring on the small props. The one that opens a scene already has the scene change.
  function crashes(s, palette) {
    const id = allowed([48, 46, 1])[0], target = ["Props", "Outline"].find(has);
    if (id === undefined || !target || !routes.snare || routes.snare === "Off") return;
    let last = s.start;
    for (const [t, power] of c.events?.cymbals || []) {
      const f = Math.round(t * 40);
      if (power < 0.5 || f - last < step * 4 || f >= s.end - step) continue;
      last = f;
      layer(target, id, 20, f, Math.min(s.end, f + Math.round(step * 2)), { pick: palette, blend: "Screen", speed: 1.2, fall: Math.round(step * 1.5), params: { "Light level": [[0, 1.7]] } });
    }
  }

  // A drum fill runs around the yard, one prop per hit, and ends exactly on the change.
  function fills() {
    const out = [];
    for (const [f, power] of [...(c.events?.snare || []), ...(c.events?.toms || [])].map(([t, v]) => [Math.round(t * 40), v]).sort((a, b) => a[0] - b[0]))
      if (power > 0.3 && (!out.length || f - out.at(-1) > 3)) out.push(f);
    return out;
  }
  function fill(s, next, palette) {
    if (routes.snare === "Off" || !routes.snare) return;
    const from = Math.max(s.start, beats[Math.max(s.x, s.y - meter)]), hits = (drumHits ??= fills()).filter((f) => f >= s.start && f < next.start);
    const late = hits.filter((f) => f >= from), usual = (hits.length - late.length) / Math.max(1, (s.y - s.x) / meter - 1);
    if (late.length < 5 || late.length < usual * 1.7) return;
    const props = models.filter((m) => m.points?.length).sort((a, b) => a.points[0].X - b.points[0].X), id = allowed([48, 46, 1])[0];
    if (id === undefined) return;
    late.forEach((f, i) => {
      const to = Math.min(next.start, late[i + 1] ?? next.start, f + Math.round(step * 0.75));
      if (to - f >= 4) layer("@" + props[Math.floor((i * props.length) / late.length)].name, id, 23, f, to, { pick: palette, speed: 1.5, fall: Math.floor((to - f) / 2), params: { "Light level": [[0, 1.7]] } });
    });
  }

  function reveal(s, prev, q, palette) {
    // A diamond is the square on its corner.
    const shapes = ["diamond", 123, 124, 125, 122, 121].filter((x) => !blocked.has(x === "diamond" ? 121 : x));
    const chosen = c.reveal.shape === "diamond" ? "diamond" : Number(c.reveal.shape) || 0;
    const pick = shapes.includes(chosen) ? chosen : shapes[(reveals + take) % shapes.length], id = pick === "diamond" ? 121 : pick;
    const from = Math.max(prev.start, beats[Math.max(0, s.x - meter)]);
    if (id === undefined || s.start - from < step * 1.75) return;
    const inward = o.direction === "In" || (o.direction === "Alternate" && reveals % 2 === 1);
    layer("All", id, 19, from, s.start, { pick: palette, blend: "Screen", params: { Turns: [[0, pick === "diamond" ? 0 : 0.6]], Aspect: [[0, 1.65]], Tilt: [[0, pick === "diamond" ? 45 : 0]], Inward: [[0, +inward]], Echo: [[0, 0.5]] } });
    reveals++;
    lastReveal = s.start;
  }

  // Timed lyric cues keep their picture on the trees until the next cue.
  function word(m, after) {
    const s = scenes.find((v) => v.end > m.start), id = m.kind === "Count" ? 96 : fx.indexOf(m.kind);
    if (!s || id < 0) return;
    const long = m.kind === "Explosion" ? 3 : 8, end = Math.min(frames, after?.start ?? frames, m.start + Math.round(step * long));
    layer(m.kind === "Explosion" ? "All" : whole, id, 40, m.start, end, { pick: m.palette || at(m.start).part?.pick || plan.palette, blend: m.kind === "Explosion" ? "Screen" : "Replace", rise: 3, fall: 6, params: { "Light level": [[0, 1.6]] } });
  }
}
