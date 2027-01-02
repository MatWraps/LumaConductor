// The user's own corrections to a deep analysis. They are kept apart from the
// analysis itself, so analyzing the song again never loses them.
// Nothing here changes its input. No DOM access, so it is easy to test.
//
// fixes = {
//   sections: null, or the full corrected list [{start, end, label, group}] in seconds
//   hits: { kick: { add: [[time, strength]], cut: [time] }, ... }
// }
const FPS = 40;
export const LANES = ["kick", "snare", "hats", "cymbals", "toms"];
// Section names shown in the analysis row, and the editor's own type for each.
export const APP = {
  Intro: "Intro", Verse: "Verse", "Pre-chorus": "Build", Build: "Build", Chorus: "Chorus",
  Drop: "Drop", Breakdown: "Break", Bridge: "Verse", Instrumental: "Verse", Outro: "Break", Silence: "Break",
};
export const MIN = 0.1;    // shortest section in seconds
export const NEAR = 0.03;  // a hit found again this close is the same hit
const r3 = (v) => Math.round(v * 1000) / 1000;

export const noFixes = () => ({ sections: null, hits: {} });
export const isEmpty = (f) => !f || (!f.sections && !LANES.some((k) => f.hits?.[k]?.add.length || f.hits?.[k]?.cut.length));

// ---------------------------------------------------------------- hits

function closest(list, t) {
  let best = -1;
  for (let i = 0; i < list.length; i++)
    if (Math.abs(list[i][0] - t) <= NEAR + 1e-6 && (best < 0 || Math.abs(list[i][0] - t) < Math.abs(list[best][0] - t))) best = i;
  return best;
}

function patch(list, fix) {
  if (!fix) return list;
  const out = list.slice(), gone = [], added = new Set();
  const drop = (t) => {
    const i = closest(out, t);
    if (i < 0) return;
    // Detectors sometimes report one hit twice in the same frame. Both go.
    const hit = out[i], at = hit[0];
    gone.push(at);
    for (let k = out.length - 1; k >= 0; k--) if (out[k] === hit || (!added.has(hit) && !added.has(out[k]) && Math.abs(out[k][0] - at) < 0.0125)) out.splice(k, 1);
  };
  fix.cut.forEach(drop);
  // An added hit replaces the one it sits on. If that one is already deleted, its neighbor stays.
  const cut = gone.slice();
  for (const [t, v] of fix.add) { if (!cut.some((x) => Math.abs(x - t) <= NEAR + 1e-6) || out.some((x) => Math.abs(x[0] - t) < 0.0125)) drop(t); const hit = [t, v]; added.add(hit); out.push(hit); }
  return out.sort((a, b) => a[0] - b[0]);
}

const nothing = { add: [], cut: [] };
const isAt = (list, t) => list.some((x) => x[0] === t);

// The Hi-hats row also holds every cymbal, so it follows the corrections of both rows.
// Detected hits are removed first. An added cymbal then replaces at most one hit near it,
// and that hit returns when the cymbal is moved away.
export function fixedHits(base, fixes, lane) {
  const list = base.events?.[lane] || [], own = fixes.hits?.[lane], cymbals = fixes.hits?.cymbals;
  if (lane !== "hats" || !cymbals) return patch(list, own);
  const hats = own || nothing, cut = [...new Set([...cymbals.cut, ...hats.cut.filter((t) => !isAt(cymbals.add, t))])];
  // Deleting an added cymbal here also deletes the detected hit it stood on, but not a second one.
  for (const t of hats.cut)
    if (isAt(cymbals.add, t) && (isAt(list, t) || !cut.some((x) => Math.abs(x - t) <= NEAR + 1e-6))) cut.push(t);
  const shown = cymbals.add.filter(([t]) => !hats.cut.includes(t) && !isAt(hats.add, t));
  return patch(list, { cut, add: [...hats.add, ...shown] });
}

// The same shape as hit_envelope() in deep_analyze.py: instant rise, 90 ms fall.
export function hitCurve(events, n) {
  const peaks = new Float64Array(n), out = new Array(n), decay = Math.exp(-1 / (0.09 * FPS));
  for (const [t, v] of events) {
    const f = Math.round(t * FPS);
    if (f >= 0 && f < n) peaks[f] = Math.max(peaks[f], v);
  }
  let tail = 0;
  for (let i = 0; i < n; i++) {
    tail = Math.max(peaks[i], tail * decay);
    out[i] = Math.round(255 * Math.min(1, tail));
  }
  return out;
}

// The kicks heard straight from the song, with the user's deleted and added kicks applied.
export function heardWith(heard, fix) {
  if (!heard || !fix || (!fix.add.length && !fix.cut.length)) return heard;
  const out = Float32Array.from(heard), n = out.length;
  for (const t of fix.cut) {
    const at = Math.round(t * FPS);
    let f = Math.max(0, at - 3);
    for (; f < n && f <= at + 3; f++) out[f] = 0;
    for (; f < n && heard[f] <= heard[f - 1]; f++) out[f] = 0; // and the rest of its tail
  }
  for (const [t, v] of fix.add) {
    const at = Math.round(t * FPS);
    for (let j = 0; j < 10 && at + j < n; j++) if (at + j >= 0) out[at + j] = Math.max(out[at + j], Math.max(0.5, v) * 0.76 ** j);
  }
  return out;
}

// Change a light curve only where the hits changed. Other methods shape their curves
// further, so rebuilding the whole song would alter lights the user never touched.
export function patchCurve(old, before, after, n) {
  const a = hitCurve(before, n), b = hitCurve(after, n), out = new Array(n);
  for (let i = 0; i < n; i++) {
    const now = old?.[i] || 0;
    out[i] = a[i] === b[i] ? now : b[i] > a[i] ? Math.max(now, b[i]) : Math.round(now * b[i] / a[i]);
  }
  return out;
}

function editLane(fixes, lane, change) {
  const old = fixes.hits?.[lane] || { add: [], cut: [] };
  const next = { add: old.add.slice(), cut: old.cut.slice() };
  change(next);
  return { ...fixes, hits: { ...fixes.hits, [lane]: next } };
}

// A cymbal added exactly where a hi-hat was deleted is noted in the Hi-hats row too, so the older
// deletion does not hide it. The note goes when the cymbal is moved or removed; the deletion stays.
function overHats(fixes, lane, times, added) {
  const cut = lane === "cymbals" && fixes.hits?.hats?.cut;
  if (!cut || !times.some((t) => cut.includes(t))) return fixes;
  return editLane(fixes, "hats", (h) => {
    h.add = h.add.filter(([t]) => !(times.includes(t) && cut.includes(t)));
    if (added) h.add.push(added);
  });
}

export function cutHits(base, fixes, lane, times) {
  const next = cutOnce(base, fixes, lane, times);
  if (lane !== "hats") return next;
  // A cymbal can cover an added hi-hat. Deleting what is shown deletes that one as well.
  const before = fixedHits(base, fixes, lane);
  const under = fixedHits(base, next, lane).map((x) => x[0])
    .filter((t) => !isAt(before, t) && times.some((x) => Math.abs(x - t) <= NEAR + 1e-6));
  return under.length ? cutOnce(base, next, lane, under) : next;
}

function cutOnce(base, fixes, lane, times) {
  return editLane(overHats(fixes, lane, times), lane, (h) => {
    for (const t of times) {
      const own = h.add.findIndex((x) => x[0] === t);
      if (own >= 0) h.add.splice(own, 1);
      // Removing the user's own hit must not bring back a detected one underneath it.
      // One that is already deleted does not count, or its neighbor would go instead.
      const gone = { add: [], cut: h.cut }, under = own < 0 ? [] : fixedHits(base, { hits: { cymbals: fixes.hits?.cymbals, [lane]: gone } }, lane);
      if ((own < 0 || closest(under, t) >= 0) && !h.cut.includes(t)) h.cut.push(t);
    }
  });
}

export function addHit(base, fixes, lane, t, strength = 0.8, seconds = base.duration) {
  const frames = Math.ceil(Math.min(base.duration, seconds) * FPS);
  t = r3(Math.max(0, Math.min((frames - 1) / FPS, t)));   // the last frame that can light up
  if (closest(fixedHits(base, fixes, lane), t) >= 0) return null; // there is already a hit here
  const hit = [t, r3(strength)];
  return editLane(overHats(fixes, lane, [t], hit), lane, (h) => h.add.push(hit));
}

export function moveHit(base, fixes, lane, from, to, seconds) {
  const hit = fixedHits(base, fixes, lane).find((x) => x[0] === from);
  if (!hit) return null;
  return addHit(base, cutHits(base, fixes, lane, [from]), lane, to, hit[1], seconds);
}

// Move a clicked time to the sharpest rise in the drums nearby, so hits land on the sound.
export function nearestAttack(base, t, reach) {
  const c = base.curves?.energy?.drums || base.curves?.energy?.mix;
  if (!c?.length) return r3(t);
  let best = -1, size = 8; // ignore ripples under about 3%
  for (let f = Math.max(1, Math.ceil((t - reach) * FPS)); f <= Math.min(c.length - 1, Math.floor((t + reach) * FPS)); f++)
    if (c[f] - c[f - 1] > size) { size = c[f] - c[f - 1]; best = f; }
  return best < 0 ? r3(t) : r3(best / FPS);
}

// ---------------------------------------------------------------- sections

// Saved lists always run from 0 to the end of the song without gaps.
const plain = (rows) => rows.map(({ end, label, group }, i) => ({ start: i ? rows[i - 1].end : 0, end, label, group: String(group ?? "") }));
const rowsOf = (base, fixes) => plain(fixedSections(base, fixes));

export function fixedSections(base, fixes) {
  if (!fixes.sections) return base.sections;
  const total = base.duration, bars = base.bars || [], out = [];
  for (const s of fixes.sections) {
    if (s.start >= total - 0.01) break;
    const start = out.length ? s.start : 0, end = Math.min(s.end, total);
    const same = base.sections.find((b) => Math.abs(b.start - start) < 0.001 && Math.abs(b.end - end) < 0.001 && b.label === s.label);
    out.push({
      ...(same || { confidence: 1, energy: 0, vocals: 0 }), start, end, label: s.label, app: APP[s.label] || "Verse",
      group: s.group, bars: bars.filter((t) => t >= start - 0.05 && t < end - 0.05).length, ...(same ? {} : { fixed: true }),
    });
  }
  if (!out.length) return base.sections;
  out.at(-1).end = total;
  return out;
}

const withRows = (fixes, rows) => ({ ...fixes, sections: rows });

export function moveEdge(base, fixes, i, t) {
  const rows = rowsOf(base, fixes), a = rows[i - 1], b = rows[i];
  if (!a || !b) return null;
  t = r3(Math.max(a.start + MIN, Math.min(b.end - MIN, t)));
  if (t <= a.start || t >= b.end || t === b.start) return null;
  a.end = b.start = t;
  return withRows(fixes, rows);
}

export function renameSection(base, fixes, i, label, group) {
  const rows = rowsOf(base, fixes);
  if (!rows[i] || !APP[label]) return null;
  rows[i].label = label;
  rows[i].group = String(group ?? rows[i].group).trim().slice(0, 12);
  return withRows(fixes, rows);
}

// Name and exact times together. Null when a neighbor would get too short.
export function setSection(base, fixes, i, { start, end, label, group }) {
  const next = renameSection(base, fixes, i, label, group);
  if (!next) return null;
  const rows = next.sections, last = rows.length - 1;
  const a = i ? r3(start) : 0, b = i < last ? r3(end) : rows[last].end;
  if (!(b - a >= MIN - 1e-9) || (i && a - rows[i - 1].start < MIN - 1e-9) || (i < last && rows[i + 1].end - b < MIN - 1e-9)) return null;
  rows[i].start = a; rows[i].end = b;
  if (i) rows[i - 1].end = a;
  if (i < last) rows[i + 1].start = b;
  return next;
}

export function splitSection(base, fixes, t) {
  const rows = rowsOf(base, fixes), i = rows.findIndex((s) => t > s.start && t < s.end);
  if (i < 0 || t - rows[i].start < MIN || rows[i].end - t < MIN) return null;
  t = r3(t);
  rows.splice(i + 1, 0, { ...rows[i], start: t });
  rows[i].end = t;
  return withRows(fixes, rows);
}

// Delete a section by giving its time to the one before it, or after it.
export function mergeSection(base, fixes, i, previous = true) {
  const rows = rowsOf(base, fixes);
  if (rows.length < 2 || !rows[i]) return null;
  if (!i) previous = false;
  if (i === rows.length - 1) previous = true;
  const [gone] = rows.splice(i, 1);
  if (previous) rows[i - 1].end = gone.end;
  else rows[i].start = gone.start;
  return withRows(fixes, rows);
}

// The same rule as snare_roll() in deep_analyze.py.
function snareRoll(snares, { start, end }, bar, meter) {
  const times = snares.map((h) => h[0]).filter((t) => t >= Math.max(start, end - 4 * bar) && t < end);
  return times.filter((t) => t >= end - bar).length >= 1.5 * meter ||
    times.some((t) => times.filter((u) => u >= t && u < t + bar).length >= 3 * meter);
}

// Builds and drops follow the corrected sections.
function buildsFor(base, sections) {
  const at = (rows, t) => rows.find((s) => t >= s.start && t < s.end) || rows.at(-1);
  const landing = (s) => {
    const next = sections[sections.indexOf(s) + 1];
    return next && ["Drop", "Chorus"].includes(next.label) ? s.end : null;
  };
  const out = [], used = new Set();
  for (const b of base.builds || []) {
    const mid = (b.start + b.end) / 2, was = at(base.sections, mid), now = at(sections, mid);
    if (now.label === "Build") {
      if (used.has(now)) continue;
      used.add(now);
      out.push({ ...b, start: now.start, end: now.end, drop: landing(now) });
    } else if (was.label !== "Build") {
      out.push({ ...b, drop: b.drop != null && sections.some((s) => Math.abs(s.start - b.drop) < 0.05) ? b.drop : null });
    }
  }
  for (const s of sections)
    if (s.label === "Build" && !used.has(s)) out.push({ start: s.start, end: s.end, riser: false, roll: false, drop: landing(s) });
  return out.sort((a, b) => a.start - b.start);
}

// ---------------------------------------------------------------- everything together

// The analysis with the corrections applied. base is a refineAnalysis() result.
export function correct(base, fixes) {
  if (isEmpty(fixes)) return base;
  const d = { ...base };
  if (fixes.sections) {
    d.sections = fixedSections(base, fixes);
    d.drops = d.sections.filter((s) => s.label === "Drop").map((s) => s.start);
    d.builds = buildsFor(base, d.sections);
    d.fixedSections = true;
  }
  const touched = LANES.filter((k) => fixes.hits?.[k] && (fixes.hits[k].add.length || fixes.hits[k].cut.length));
  if (touched.includes("cymbals") && !touched.includes("hats")) touched.push("hats");
  if (touched.length) {
    d.events = { ...base.events };
    const hits = (base.curves.hits || []).slice(), n = Math.ceil(base.duration * FPS);
    for (const lane of touched) {
      d.events[lane] = fixedHits(base, fixes, lane);
      const i = ["kick", "snare", "hats"].indexOf(lane);
      if (i >= 0) hits[i] = patchCurve(hits[i], base.events?.[lane] || [], d.events[lane], n);
    }
    d.curves = { ...base.curves, hits };
  }
  if ((touched.includes("snare") || fixes.sections) && d.builds && base.events?.snare) {
    const meter = base.meter || 4, bar = meter * 60 / (base.tempo?.bpm || 120);
    d.builds = d.builds.map((b) => {
      const now = snareRoll(d.events.snare, b, bar, meter);
      const same = base.builds?.some((o) => Math.abs(o.start - b.start) < 0.0005 && Math.abs(o.end - b.end) < 0.0005);
      return same && now === snareRoll(base.events.snare, b, bar, meter) ? b : { ...b, roll: now };
    });
  }
  return d;
}

export function describe(fixes) {
  if (isEmpty(fixes)) return "";
  let add = 0, cut = 0;
  for (const k of LANES) { add += fixes.hits?.[k]?.add.length || 0; cut += fixes.hits?.[k]?.cut.length || 0; }
  return [fixes.sections && "sections edited", cut && cut + " removed", add && add + " added"].filter(Boolean).join(" · ") +
    (cut || add ? " (drum hits)" : "");
}
