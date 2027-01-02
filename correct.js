// Correct mode for the deep analysis rows: drag section edges, rename, split and
// merge sections, and select, delete, move or add drum hits. The rules live in
// corrections.js. This file handles the mouse, the toolbar, undo and saving.
import { session as s } from "./session.js";
import { $, info, clock, post, seek, stop } from "./app.js";
import { LANES, APP, noFixes, isEmpty, correct, describe, addHit, cutHits, moveHit, nearestAttack,
  moveEdge, setSection, splitSection, mergeSection } from "./corrections.js";

const EDGE = 6;       // pixels either side of an edge or hit that count as touching it
const CLOSE = 30;     // pixels per second needed to place a hit by hand
let host;             // supplied by deep.js: { lanes, height, redraw, apply }
let doc = null;       // { hash, name, rev, fixes, error, blocked } for the loaded song
let base = null;      // the analysis before corrections
let on = false, focus = false, picked = null, drag = null, preview = null;
let undo = [], redo = [], saving = Promise.resolve();
const unsaved = new Map();   // songs whose newest corrections are not on disk yet

export const fixing = () => on;
export const fixView = () => preview;
export const fixPicked = () => picked;
export const kickFixes = () => doc?.fixes.hits?.kick;
export const fixSummary = () => (doc ? describe(doc.fixes) : "");

export function resetFixes() {
  doc = base = null;
  undo = []; redo = [];
  finish();
  $("fixStart").hidden = true;
}

// Read this song's corrections. Without them, correcting stays off so nothing is overwritten.
export async function loadFixes(hash, current) {
  await saving;                       // a save for this same song may still be on its way
  if (!current()) return;
  if (unsaved.has(hash)) { doc = unsaved.get(hash); showSaving(); return; }   // newer than the disk
  const next = { hash, name: s.song?.name || "this song", rev: 0, fixes: noFixes(), error: "" };
  try {
    const saved = await post("deep/corrections", JSON.stringify({ hash }));
    next.rev = saved.rev;
    next.fixes = saved.fixes;
  } catch (e) {
    next.error = e.message;
    next.blocked = true;              // never save over something that could not be read
  }
  if (!current()) return;
  doc = next;
  showSaving();
}

export function withFixes(refined) {
  base = refined;
  // A new analysis can move every section, so an edit already under way no longer fits.
  if (drag?.moved || $("fixDialog").open) setTimeout(() => info("A new analysis arrived while you were editing. Check the row and make that last change again."));
  if ($("fixDialog").open) $("fixDialog").close();
  picked = drag = preview = null;
  $("fixStart").hidden = !doc || !!doc.blocked;
  if (on) requestAnimationFrame(toolbar);
  return doc ? correct(base, doc.fixes) : base;
}

// One save at a time, each building on the revision the last one returned.
function save(mine = doc) {
  mine.error = "";
  unsaved.set(mine.hash, mine);
  showSaving();
  saving = saving.then(async () => {
    if (mine.blocked || unsaved.get(mine.hash) !== mine) return;   // an earlier turn already sent the newest
    try {
      // When a reply is lost, the server may or may not have that save. Repeating the same
      // request settles it, so newer edits wait until it has been answered.
      let sent;
      do {
        sent = mine.sent ||= { hash: mine.hash, rev: mine.rev, fixes: mine.fixes };
        mine.rev = (await post("deep/corrections", JSON.stringify(sent))).rev;
        mine.sent = null;
      } while (mine.fixes !== sent.fixes);
      mine.error = "";
      unsaved.delete(mine.hash);
    } catch (e) {
      if (e.refused) mine.sent = null;   // a clear no: nothing was written
      mine.error = e.message;
      mine.blocked = /another window|could not be read/.test(e.message);
      if (mine.blocked && doc === mine) { finish(); $("fixStart").hidden = true; }
    }
    showSaving();
  });
}

// Problems stay on screen until they are solved, even after another song is opened.
function showSaving() {
  const failed = [...unsaved.values()].find((d) => d.error), bad = failed || (doc?.error ? doc : null);
  $("fixState").textContent = unsaved.size ? "Saving…" : "Saved";
  $("fixAlert").hidden = !bad;
  if (!bad) return;
  $("fixAlertText").textContent = !failed ? "Corrections are off for this song. " + bad.error
    : failed.blocked ? `Your last corrections to ${failed.name} are not saved. ${failed.error}`
    : `Corrections to ${failed.name} are not saved yet. ${failed.error}`;
  $("fixRetry").hidden = !failed;
  $("fixRetry").textContent = failed?.blocked ? "Use the saved ones" : "Save again";
  $("fixRetry").onclick = async () => {
    if (!failed.blocked) return save(failed);
    if (!confirm(`Drop your unsaved corrections to ${failed.name} and use the saved ones?`)) return;
    unsaved.delete(failed.hash);
    if (doc !== failed) return showSaving();
    const mine = s.track, first = base;
    undo = []; redo = [];
    await loadFixes(failed.hash, () => s.track === mine);
    if (s.track === mine && base === first && first) host.apply(withFixes(first), true);
  };
}

function use(fixes, message) {
  stop();
  const sections = JSON.stringify(doc.fixes.sections) !== JSON.stringify(fixes.sections);
  doc.fixes = fixes;
  preview = null;
  host.apply(correct(base, fixes), sections);
  save();
  toolbar();
  if (message) info(message + (sections
    ? s.master.musicSections
      ? " · The Music row keeps its own edits. Restore detected sections there to follow this."
      : " · Auto Generate rebuilds existing clips."
    : ""));
}

function change(fixes, message) {
  if (!fixes) { host.redraw(); return false; }
  undo.push(doc.fixes);
  if (undo.length > 200) undo.shift();
  redo = [];
  use(fixes, message);
  return true;
}

function step(from, to) {
  if (!from.length) return;
  to.push(doc.fixes);
  picked = null;
  use(from.pop(), from === undo ? "Correction undone" : "Correction redone");
}

// ---------------------------------------------------------------- toolbar

function hint(text) { $("fixHint").textContent = text; }

function toolbar() {
  if (!on || !base) return;
  const section = picked?.lane === "sections" ? s.analysis.deep.sections[picked.i] : null;
  $("fixUndo").disabled = !undo.length;
  $("fixRedo").disabled = !redo.length;
  $("fixEdit").disabled = !section;
  $("fixDelete").disabled = !picked;
  $("fixDelete").textContent = section ? "Merge into " + (picked.i ? "previous" : "next") : picked?.times.length > 1 ? "Delete " + picked.times.length + " hits" : "Delete";
  $("fixReset").disabled = isEmpty(doc.fixes);
  hint(section
    ? `${section.label} ${section.group} · ${clock(section.start)}–${clock(section.end)} · Drag its edges, or double-click to rename`
    : picked ? picked.times.length === 1
      ? `${picked.lane} at ${picked.times[0].toFixed(3)} s · Drag to move, Delete to remove`
      : `${picked.times.length} ${picked.lane} hits selected · Delete removes them`
    : "Sections: drag an edge, double-click to rename. Drums: click a hit, drag from an empty spot to select several, double-click to add. Shift turns off snapping.");
}

function finish() {
  on = focus = false;
  picked = drag = preview = null;
  $("fixBar").hidden = true;
  $("deepLanes").classList.remove("fixing");
  $("fixStart").textContent = "Correct…";
  if ($("fixDialog").open) $("fixDialog").close();
  host?.redraw();
}

function start() {
  if (on) return finish();
  if (!doc || doc.blocked || !base || !s.analysis?.deep) return;
  on = focus = true;
  $("fixBar").hidden = false;
  $("deepLanes").classList.add("fixing");
  $("fixStart").textContent = "Stop correcting";
  host.showRows();
  toolbar();
  host.redraw();
}

function remove() {
  if (!picked) return;
  const { lane, i, times } = picked;
  picked = null;
  if (lane === "sections") {
    const name = s.analysis.deep.sections[i].label;
    if (!change(mergeSection(base, doc.fixes, i), name + " merged into its neighbor")) info("The only section cannot be removed. Rename it instead.");
  } else change(cutHits(base, doc.fixes, lane, times), times.length + " " + lane + (times.length > 1 ? " hits" : " hit") + " removed");
  toolbar();
}

function split() {
  const t = snapBeat(s.cursor, 0.05);
  picked = null;
  if (!change(splitSection(base, doc.fixes, t), "Section split at " + clock(t))) info("Move the playhead inside a section, away from its edges.");
  toolbar();
}

function editSection(i) {
  const rows = s.analysis.deep.sections, row = rows[i], from = $("fixFrom"), to = $("fixTo");
  if (!row) return;
  stop();
  $("fixLabel").replaceChildren(...Object.keys(APP).map((t) => new Option(t, t)));
  $("fixLabel").value = row.label;
  $("fixGroup").value = row.group;
  from.value = row.start; to.value = row.end;
  from.disabled = !i;
  to.disabled = i === rows.length - 1;
  $("fixPrev").disabled = !i;
  $("fixNext").disabled = i === rows.length - 1;
  $("fixError").textContent = "";
  const merge = (previous) => () => {
    $("fixDialog").close();
    picked = null;
    change(mergeSection(base, doc.fixes, i, previous), row.label + " merged into its neighbor");
  };
  $("fixPrev").onclick = merge(true);
  $("fixNext").onclick = merge(false);
  $("fixSave").onclick = () => {
    const a = from.valueAsNumber, b = to.valueAsNumber;
    const next = setSection(base, doc.fixes, i, { start: a, end: b, label: $("fixLabel").value, group: $("fixGroup").value });
    if (!next) {
      $("fixError").textContent = "Keep at least 0.1 s in this section and its neighbors. Merge a neighbor to extend farther.";
      return;
    }
    $("fixDialog").close();
    if (JSON.stringify(next.sections) !== JSON.stringify(rows.map(({ start, end, label, group }) => ({ start, end, label, group }))))
      change(next, "Section corrected");
  };
  $("fixDialog").showModal();
}

// ---------------------------------------------------------------- mouse

function where(e) {
  const c = $("deepLanes"), box = c.getBoundingClientRect(), lanes = host.lanes();
  const perSecond = box.width / s.track.duration;
  return {
    lane: lanes[Math.max(0, Math.min(lanes.length - 1, Math.floor((e.clientY - box.top) / host.height())))]?.[0],
    t: Math.max(0, Math.min(s.track.duration, (e.clientX - box.left) / perSecond)),
    slack: EDGE / perSecond, perSecond,
  };
}

function snapBeat(t, reach) {
  let best = t, gap = reach;
  for (const b of base.beats || []) if (Math.abs(b - t) < gap) { gap = Math.abs(b - t); best = b; }
  return best;
}

const hitsOf = (lane) => s.analysis.deep.events?.[lane] || [];
const nearHits = (lane, t, slack) => hitsOf(lane).filter((h) => Math.abs(h[0] - t) <= slack);

function edgeAt(t, slack) {
  const rows = s.analysis.deep.sections;
  let best = 0;
  for (let i = 1; i < rows.length; i++)
    if (Math.abs(rows[i].start - t) <= slack && (!best || Math.abs(rows[i].start - t) < Math.abs(rows[best].start - t))) best = i;
  return best;
}

function down(e) {
  if (e.button !== 0) return;
  const p = where(e), c = $("deepLanes");
  c.setPointerCapture(e.pointerId);
  drag = { x: e.clientX, from: p.t, lane: p.lane, moved: false };
  if (p.lane === "sections") {
    const rows = s.analysis.deep.sections;
    drag.edge = edgeAt(p.t, p.slack);
    const inside = rows.findIndex((r) => p.t < r.end);
    picked = { lane: "sections", i: inside < 0 ? rows.length - 1 : inside };
  } else if (LANES.includes(p.lane)) {
    const near = nearHits(p.lane, p.t, p.slack);
    const best = near.sort((a, b) => Math.abs(a[0] - p.t) - Math.abs(b[0] - p.t))[0];
    // Too zoomed out to tell two hits apart: never guess which one was meant.
    if (near.length > 1 && p.perSecond < CLOSE) { drag.crowded = true; picked = null; }
    else if (best) { picked = { lane: p.lane, times: [best[0]] }; drag.hit = best[0]; }
    else picked = null;
  } else picked = null;
  toolbar();
  if (drag.crowded) hint("Hits are too close together at this zoom. Zoom in with Ctrl + wheel, or drag across them all.");
  host.redraw();
}

function move(e) {
  const p = where(e), c = $("deepLanes");
  if (!drag) {
    c.style.cursor = p.lane === "sections" ? (edgeAt(p.t, p.slack) ? "ew-resize" : "pointer")
      : LANES.includes(p.lane) ? (nearHits(p.lane, p.t, p.slack).length ? "pointer" : "crosshair") : "pointer";
    return;
  }
  if (!drag.moved && Math.abs(e.clientX - drag.x) < 4) return;
  drag.moved = true;
  const box = $("scroll").getBoundingClientRect();
  if (e.clientX < box.left + 15) $("scroll").scrollLeft -= 10;
  if (e.clientX > box.right - 15) $("scroll").scrollLeft += 10;
  const reach = Math.min(0.25, 10 / p.perSecond);
  if (drag.edge) {
    drag.to = e.shiftKey ? p.t : snapBeat(p.t, reach);
    const next = moveEdge(base, doc.fixes, drag.edge, drag.to);
    preview = next ? { ...s.analysis.deep, sections: correct(base, next).sections } : null;
    hint("Edge at " + (next ? next.sections[drag.edge].start : drag.to).toFixed(3) + " s" + (e.shiftKey ? "" : " · Hold Shift to ignore the beat"));
  } else if (drag.hit !== undefined && p.perSecond >= CLOSE) {
    drag.to = e.shiftKey ? p.t : nearestAttack(base, p.t, reach);
    const events = { ...s.analysis.deep.events };
    events[drag.lane] = hitsOf(drag.lane).map((h) => (h[0] === drag.hit ? [drag.to, h[1]] : h));
    preview = { ...s.analysis.deep, events };
    hint(drag.lane + " to " + drag.to.toFixed(3) + " s" + (e.shiftKey ? "" : " · Hold Shift to place it exactly"));
  } else if (drag.hit !== undefined) {
    hint("Zoom in with Ctrl + wheel to move a hit.");
  } else if (LANES.includes(drag.lane)) {
    const a = Math.min(drag.from, p.t), b = Math.max(drag.from, p.t);
    const times = hitsOf(drag.lane).filter((h) => h[0] >= a && h[0] <= b).map((h) => h[0]);
    picked = times.length ? { lane: drag.lane, times, a, b } : { lane: drag.lane, times: [], a, b };
    hint(times.length + " " + drag.lane + " hits · " + clock(a) + "–" + clock(b));
  }
  host.redraw();
}

function up() {
  const g = drag;
  drag = null;
  preview = null;
  if (!g) return;
  if (!g.moved) { seek(g.from); host.redraw(); return; }
  if (g.edge && g.to !== undefined) {
    picked = null;
    change(moveEdge(base, doc.fixes, g.edge, g.to), "Section edge moved");
  } else if (g.hit !== undefined && g.to !== undefined) {
    picked = null;
    if (Math.abs(g.to - g.hit) > 0.0005 && !change(moveHit(base, doc.fixes, g.lane, g.hit, g.to, s.track.duration), g.lane + " moved"))
      info("There is already a hit there.");
  } else if (picked?.times) {
    picked = picked.times.length ? { lane: picked.lane, times: picked.times } : null;
  }
  toolbar();
  host.redraw();
}

function cancelDrag() {
  drag = preview = null;
  toolbar();
  host.redraw();
}

function double(e) {
  const p = where(e);
  if (p.lane === "sections") return editSection(s.analysis.deep.sections.findIndex((r) => p.t < r.end));
  if (!LANES.includes(p.lane) || nearHits(p.lane, p.t, p.slack).length) return;
  if (p.perSecond < CLOSE) return hint("Zoom in with Ctrl + wheel to add a hit in the right place.");
  const t = e.shiftKey ? p.t : nearestAttack(base, p.t, Math.min(0.12, 12 / p.perSecond));
  const near = hitsOf(p.lane).filter((h) => Math.abs(h[0] - t) < 4).map((h) => h[1]).sort((a, b) => a - b);
  picked = null;
  if (!change(addHit(base, doc.fixes, p.lane, t, near[near.length >> 1] || 0.8, s.track.duration), p.lane + " added at " + t.toFixed(3) + " s"))
    info("There is already a hit there.");
  toolbar();
}

// Keys go to the corrections only while the analysis rows were the last thing touched.
function keys(e) {
  if (!on || !focus || s.rendering || document.querySelector("dialog[open]") || e.target.matches("input,select,textarea")) return;
  const key = e.key.toLowerCase(), ctrl = e.ctrlKey || e.metaKey;
  if (ctrl && (key === "z" || key === "y")) key === "z" && !e.shiftKey ? step(undo, redo) : step(redo, undo);
  else if (key === "delete" || key === "backspace") { if (!picked) return; remove(); }
  else if (key === "escape") {
    if (drag) cancelDrag();
    else if (picked) { picked = null; toolbar(); host.redraw(); }
    else finish();
  } else return;
  e.preventDefault();
  e.stopImmediatePropagation();
}

export function setupCorrect(h) {
  host = h;
  const c = $("deepLanes");
  c.addEventListener("pointerdown", (e) => { if (on) down(e); });
  c.addEventListener("pointermove", (e) => { if (on) move(e); });
  c.addEventListener("pointerup", () => { if (on) up(); });
  c.addEventListener("pointercancel", () => { if (on) cancelDrag(); });
  c.addEventListener("dblclick", (e) => { if (on) double(e); });
  document.addEventListener("pointerdown", (e) => {
    focus = on && !!e.target.closest?.("#deepLanes, #fixBar, #fixDialog");
    if (on && !focus && picked) { picked = null; toolbar(); host.redraw(); }
  }, true);
  window.addEventListener("keydown", keys, true);
  window.addEventListener("beforeunload", (e) => {
    if (unsaved.size) { e.preventDefault(); e.returnValue = true; }
  });
  $("fixStart").onclick = start;
  $("fixDone").onclick = finish;
  $("fixCancel").onclick = () => $("fixDialog").close();
  $("fixUndo").onclick = () => step(undo, redo);
  $("fixRedo").onclick = () => step(redo, undo);
  $("fixDelete").onclick = remove;
  $("fixSplit").onclick = split;
  $("fixEdit").onclick = () => editSection(picked.i);
  $("fixReset").onclick = () => {
    if (!confirm("Remove all of your corrections for this song? Undo can bring them back until you close it.")) return;
    picked = null;
    change(noFixes(), "Corrections removed");
  };
}
