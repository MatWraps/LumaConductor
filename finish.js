// Show finish: the last pass over a generated take. It works only with ordinary clips and
// arrangement rows, so everything it adds can be moved, edited or deleted on the timeline.
import { matches } from "./motion.js";

export const BLACKOUT = 127;
const FPS = 40;
const GENTLE = new Set(["Christmas Eve", "Midnight Snow", "Classic", "Winter", "Glacier", "Orchestral", "Noir"]);
export const BARS = new Set([32, 39, 58, 59, 60]); // Level-meter looks. They read as a bar graph on a tree.
export const isTreeLook = (id) => (id >= 16 && id <= 31) || (id >= 74 && id <= 83) || (id >= 128 && id <= 144 && id !== 138) || BARS.has(id);
// Effects that finish exactly at the end of their clip, or tell a story. Their timing is left alone.
export const timed = (id) => (id >= 50 && id <= 57) || (id >= 92 && id <= 102) || (id >= 121 && id <= 127);
export const LIVELY = [17, 128, 139, 16, 131, 140, 80, 132, 18, 134, 82, 28, 133, 76, 75, 129, 141, 19, 22, 130, 142, 20, 78];
export const CALM = [18, 137, 143, 80, 135, 78, 17, 81, 16, 74, 83];
export const RIBBONS = { Strands: [[0, 2]], Wraps: [[0, 1.6]] };

export const isGentle = (plan) =>
  GENTLE.has(plan.style) || !!plan.directed?.still || ["Classical", "Acoustic"].includes(plan.stage?.g);

// The tree look that fills most of a section, or null when the trees have no pattern of their own there.
export function mainLook(plan, trees, q) {
  const time = new Map();
  for (const c of plan.clips) {
    const span = Math.min(c.end, q.end) - Math.max(c.start, q.start);
    if (span <= 0 || !isTreeLook(c.effect)) continue;
    const share = trees.filter((m) => matches(m, c.target) && !c.except?.includes(m.name)).length;
    if (share && share <= trees.length) time.set(c.effect, (time.get(c.effect) || 0) + span * share);
  }
  const [id, total] = [...time].sort((a, b) => b[1] - a[1])[0] || [null, 0];
  return total >= 0.25 * (q.end - q.start) ? id : null;
}

export const treesOf = (models) =>
  models.filter((m) => m.role?.startsWith("Tree") && m.points?.length).sort((a, b) => a.points[0].X - b.points[0].X);

// The frame where the music really ends, before any silence at the end of the file.
export function musicEnd(analysis, frames) {
  const tail = analysis?.deep?.silences?.find(([, b]) => b * FPS >= frames - 4);
  if (tail) return Math.max(1, Math.round(tail[0] * FPS));
  const rms = analysis?.rms;
  if (!rms?.length) return frames;
  let peak = 0, end = Math.min(frames, rms.length);
  for (const v of rms) peak = Math.max(peak, v);
  if (!peak) return frames;
  while (end > 1 && rms[end - 1] <= peak * 0.012) end--;
  return end;
}

// Drops, and choruses that follow a build. Kept apart so a black beat stays special.
// AI Director renames drops to choruses in some genres. show.impacts keeps where the song really drops.
export function bigMoments({ sections = [], step, impacts = [] }) {
  const out = [], real = (f) => impacts.some((x) => Math.abs(x - f) <= 4);
  for (const [i, q] of sections.entries()) {
    const prev = sections[i - 1];
    const peak = ["Chorus", "Crest"].includes(q.label);
    if (!prev || !(q.label === "Drop" || (peak && (prev.label === "Build" || real(q.start))))) continue;
    if (q.start < 4 * FPS || prev.end - prev.start < step * 2) continue;
    if (out.length && q.start - out.at(-1).start < 10 * FPS) continue;
    out.push({ start: q.start, end: q.end, from: prev.start, drop: q.label === "Drop" || real(q.start) });
  }
  return out;
}

// One beat of black. Half a beat in slow songs, so it stays a held breath and not a gap.
export function blackLength(step) {
  return Math.max(8, Math.round(step > 30 ? step / 2 : step));
}

const blackout = (target, start, end, lane, except) => ({
  effect: BLACKOUT, target, start, end, lane, speed: 1, opacity: 100, blend: "Replace", reverse: false,
  fades: { rise: 0, fall: 0, curve: "smooth" }, ...(except?.length ? { except } : {}),
});

const topLane = (plan) => 1 + plan.clips.reduce((v, c) => Math.max(v, c.lane), 0);

// Rows and layers that begin on the hit start at full strength.
function landOn(plan, f) {
  let start = 0;
  for (const row of plan.arrangement || []) {
    if (Math.abs(start - f) <= 2 && row.edit)
      row.edit.fades = { rise: 0, fall: row.edit.fades?.fall ?? 0, curve: row.edit.fades?.curve ?? "smooth" };
    start = row.end;
  }
  for (const c of plan.clips)
    if (Math.abs(c.start - f) <= 2 && c.end - f > 4) {
      c.start = f;
      c.fades = { rise: 0, fall: c.fades?.fall ?? 0, curve: c.fades?.curve ?? "smooth" };
    }
}

function drops(plan, show, models, room) {
  const { step } = show;
  const spread = models.filter((m) => m.points?.length)
    .map((m) => ({ name: m.name, out: Math.abs(m.points[Math.floor(m.points.length / 2)].X - 0.5), tree: m.role?.startsWith("Tree") }))
    .sort((a, b) => a.tree - b.tree || b.out - a.out);
  const lane = topLane(plan), made = [];
  for (const hit of bigMoments(show)) {
    if (room() < 6) break;
    const dark = hit.start - blackLength(step);
    // Anything that builds into the hit finishes just before the black, not underneath it.
    for (const c of plan.clips)
      if (timed(c.effect) && c.effect !== BLACKOUT && c.end === hit.start && c.start < dark - 4) c.end = dark;
    // A real drop gets a beat of full black. A chorus after a build keeps its trees lit,
    // so a sung pickup is not cut off.
    // A yard without trees, or with nothing else, keeps its middle lit instead.
    const trees = spread.filter((m) => m.tree), some = trees.length && trees.length < spread.length;
    const stay = hit.drop ? [] : (some ? trees : spread.slice(-Math.ceil(spread.length / 4))).map((m) => m.name);
    if (stay.length < spread.length) plan.clips.push(blackout("All", dark, hit.start, lane, stay));
    // The house switches off from the outside in, one step per beat. The trees go last.
    if (spread.length >= 4 && hit.start - hit.from >= step * 8) {
      const beats = Math.max(8, Math.round(step));
      for (let k = 1; k <= 3; k++) {
        // Whatever stays lit in the last beat never blinks off on the way there.
        const keep = [...new Set([...spread.slice(Math.ceil((spread.length * k) / 4)).map((m) => m.name), ...stay])];
        const start = dark - beats * (4 - k);
        if (keep.length && keep.length < spread.length && start > hit.from) plan.clips.push(blackout("All", start, start + beats, lane, keep));
      }
    }
    landOn(plan, hit.start);
    made.push(hit.start);
  }
  return made;
}

// Each visit to the same kind of section gets a tree look that kind has not used yet.
function freshTrees(plan, sections, blocked, gentle) {
  const used = new Map(), pool = (gentle ? CALM : LIVELY).filter((id) => !blocked.has(id));
  if (!pool.length) return 0;
  let changed = 0;
  const own = (f) => plan.sectionPlan?.rows?.some((r) => r.style && r.start <= f && r.end > f);
  for (const q of sections) {
    const seen = used.get(q.label) || new Set(), here = new Map();
    used.set(q.label, seen);
    const clips = plan.clips.filter((c) => c.start >= q.start && c.start < q.end && isTreeLook(c.effect) &&
      (c.target.startsWith("Tree") || c.tree) && !own(c.start));
    for (const c of clips) {
      if (!here.has(c.effect)) {
        const taken = new Set(here.values());
        const stale = BARS.has(c.effect) || seen.has(c.effect);
        const next = stale
          ? pool.find((id) => !seen.has(id) && !taken.has(id)) ?? pool.find((id) => !taken.has(id) && id !== c.effect) ?? c.effect
          : c.effect;
        here.set(c.effect, next);
      }
      const next = here.get(c.effect);
      if (next === c.effect) continue;
      c.effect = next;
      const level = c.params?.["Light level"];
      c.params = { ...(level ? { "Light level": level } : {}), ...(next === 17 ? structuredClone(RIBBONS) : {}) };
      changed++;
    }
    for (const id of here.values()) seen.add(id);
    if (seen.size >= pool.length) seen.clear();
  }
  return changed;
}

// Trees that share a look turn against each other instead of moving as copies.
function partTrees(plan, trees, step, room) {
  if (trees.length < 2) return 0;
  let changed = 0;
  // Left and right mirror each other. Each pair further in moves at its own pace.
  const vary = (c, k, n) => {
    const pair = Math.min(k, n - 1 - k);
    c.reverse = plan.follow ? (k > pair) !== !!c.reverse : k > pair;
    if (pair) {
      c.speed = Math.min(4, Math.max(0.1, c.speed * [1, 0.72, 1.3, 0.56][pair % 4]));
      // The offset has to fit before the start of the song, or the tree would lose the performed beat.
      const head = (c.elapsed || 0) + Math.round(step * pair * 1.5);
      if (!plan.follow || head <= c.start) c.elapsed = head;
    }
    changed++;
  };
  const own = (c) => trees.filter((m) => matches(m, c.target) && !c.except?.includes(m.name));
  for (const c of [...plan.clips]) {
    // Short accents hit all trees together on purpose.
    if (!c.target.startsWith("Tree") || timed(c.effect) || c.end - c.start < step * 2) continue;
    const group = own(c);
    if (group.length > 8 && room() >= 4) {
      // Many trees: four sets of every fourth tree, so neighbors still differ without hundreds of clips.
      const sets = [0, 1, 2, 3].map((k) => {
        const mine = new Set(group.filter((_, i) => i % 4 === k).map((m) => m.name));
        const copy = { ...structuredClone(c), tree: true, except: [...new Set([...(c.except || []), ...group.filter((m) => !mine.has(m.name)).map((m) => m.name)])] };
        vary(copy, k, 4);
        return copy;
      });
      plan.clips.splice(plan.clips.indexOf(c), 1, ...sets);
      continue;
    }
    if (group.length < 2 || group.length > 8 || room() < group.length) continue;
    plan.clips.splice(plan.clips.indexOf(c), 1,
      ...group.map((m) => ({ ...structuredClone(c), target: "@" + m.name, tree: true })));
  }
  const names = new Map(trees.map((m, i) => ["@" + m.name, i])), groups = new Map();
  for (const c of plan.clips) {
    if (!names.has(c.target) || timed(c.effect)) continue;
    const key = c.start + "/" + c.end + "/" + c.effect;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(c);
  }
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    list.sort((a, b) => names.get(a.target) - names.get(b.target));
    list.forEach((c, k) => vary(c, k, list.length));
  }
  return changed;
}

// Level meters on the base layer would show on the trees too. Give the trees ribbons there.
function coverBars(plan, trees, room, blocked, gentle) {
  const effect = (gentle ? CALM : LIVELY).find((id) => !blocked.has(id));
  if (!trees.length || effect === undefined) return;
  let start = 0;
  for (const row of plan.arrangement) {
    const from = start, { edit } = row;
    start = row.end;
    if (row.empty || !BARS.has(edit?.effect)) continue;
    const bare = trees.filter((m) => !plan.clips.some((c) => c.blend === "Replace" && c.opacity >= 90 && matches(m, c.target) &&
        !c.except?.includes(m.name) && c.start <= from + 20 && c.end >= row.end));
    const many = bare.length > 8, targets = many ? ["Trees"] : bare.map((m) => "@" + m.name);
    const except = many ? trees.filter((m) => !bare.includes(m)).map((m) => m.name) : [];
    for (const target of targets) {
      if (room() < 1) break;
      plan.clips.push({ effect, target, ...(except.length ? { except } : {}), tree: true, start: from, end: row.end, lane: 2, speed: edit.speed || 1,
        pick: edit.palette || plan.palette, opacity: 100, blend: "Replace", reverse: false,
        fades: { rise: 0, fall: 0, curve: "smooth" }, ...(effect === 17 ? { params: structuredClone(RIBBONS) } : {}) });
    }
  }
}

function endDark(plan, analysis, frames, sections, blocked, room) {
  const end = musicEnd(analysis, frames), last = sections.at(-1);
  if (frames - end >= 20) {
    // Silence after the last note: go dark when the music stops.
    if (!blocked.has(BLACKOUT) && room() > 0) plan.clips.push(blackout("All", end, frames, topLane(plan)));
    return;
  }
  // Otherwise use the show's own fade, which every kind of export can do smoothly.
  const length = Math.min(Math.round(1.5 * FPS), Math.floor(((last?.end ?? frames) - (last?.start ?? 0)) / 2));
  const own = plan.masterFade || { rise: 0, fall: 0, curve: "linear" };
  if (length >= 4 && own.fall < length) plan.masterFade = { ...own, fall: length };
}

// Clips that overlap on one lane hide each other on the timeline. Open up lanes without changing what covers what.
function spreadLanes(plan) {
  const byLane = new Map();
  for (const c of plan.clips) byLane.set(c.lane, [...(byLane.get(c.lane) || []), c]);
  let next = 1;
  for (const [lane, clips] of [...byLane].sort((a, b) => a[0] - b[0])) {
    const base = Math.max(next, lane), done = [];
    // Within a lane a later start covers an earlier one, so each clip goes above everything it overlaps.
    for (const c of clips.sort((a, b) => a.start - b.start)) {
      const k = done.reduce((v, d) => (d.end > c.start ? Math.max(v, d.k + 1) : v), 0);
      done.push({ end: c.end, k });
      c.lane = base + k;
      next = Math.max(next, c.lane + 1);
    }
  }
  if (next < 1300) return;
  // Very full shows: close the unused lanes, in the same order, to stay inside the lane limit.
  const order = new Map([...new Set(plan.clips.map((c) => c.lane))].sort((a, b) => a - b).map((lane, i) => [lane, i + 1]));
  for (const c of plan.clips) c.lane = order.get(c.lane);
}

export function finish(plan, { show, analysis, models, blocked = new Set(), limit = 1490 }) {
  if (!plan.arrangement?.length) return plan;
  const { sections = [], step, frames } = show, gentle = isGentle(plan), trees = treesOf(models);
  const room = () => limit - plan.clips.length;
  const names = new Set(trees.map((m) => "@" + m.name));
  for (const c of plan.clips) if (names.has(c.target)) c.tree = true;
  coverBars(plan, trees, room, blocked, gentle);
  // Leave space for the dark moments and repairs that come after.
  partTrees(plan, trees, step, plan.follow ? () => room() - 90 : room);
  // A take that follows the music already chose its tree looks, one per visit.
  if (!plan.follow) freshTrees(plan, sections, blocked, gentle);
  const black = gentle || blocked.has(BLACKOUT) || analysis?.silent ? [] : drops(plan, show, models, room);
  if (!gentle) for (const hit of bigMoments(show)) if (!black.includes(hit.start)) landOn(plan, hit.start);
  if (!analysis?.silent) endDark(plan, analysis, frames, sections, blocked, room);
  for (const c of plan.clips) delete c.tree;
  spreadLanes(plan);
  plan.finished = { drops: black };
  return plan;
}
