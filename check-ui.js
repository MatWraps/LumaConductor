// The Show check window: what was measured in the current version, and what was fixed.
import { $, info, seek } from "./app.js";
import { session as s } from "./session.js";
import { paint } from "./motion.js";
import { songDrops } from "./conductor.js";
import { ruleState } from "./rules-core.js";
import { judge, measure, clockText } from "./showcheck.js";

let busy = false;

// A few of a prop's lights show whether it moved.
function place(m) {
  const n = m.points.length, out = [];
  for (let i = 0; i < n; i += Math.max(1, Math.floor(n / 6))) out.push(+m.points[i].X.toFixed(4), +m.points[i].Y.toFixed(4));
  return out;
}
function hash(value) {
  const text = JSON.stringify(value);
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (Math.imul(h, 31) + text.charCodeAt(i)) | 0;
  return h + "/" + text.length;
}
// Analysis data is large and is replaced, never changed in place, so each piece is worked out once.
const known = new WeakMap();
function once(value) {
  if (!value || typeof value !== "object") return value ?? null;
  if (!known.has(value)) known.set(value, hash(value));
  return known.get(value);
}
// The song, the rules and the yard: what all three versions share.
// A new version clears the props' own edits, so its check is stored as if there were none.
export function checkContext(fresh = false) {
  const d = s.analysis?.deep;
  return hash([once(s.analysis?.hits), once(d?.sections), once(d?.beats), once(d?.downbeats), once(d?.silences), s.analysis?.bpm, s.master?.musicSections, !!s.silent, s.track?.duration, ruleState.active,
    s.active?.map((x) => [x.name, x.role, x.points.length, place(x), !fresh && Object.keys(x.settings || {}).length ? x.settings : null])]);
}
// Changes whenever something that affects the picture changes, so an old result is never shown as current.
function stamp() {
  const m = s.master;
  return checkContext() + " " + hash([m.clips, m.arrangement, m.edits, m.effects, m.colors, m.tones, m.palette, m.style, m.bars, m.cycle, m.auto, m.fade,
    m.intensity, m.dynamics, m.hitMix, m.masterFade, m.bpm, m.offset, m.relay, m.omit, m.manual, m.stage, m.directed, !!m.finished, s.masterShow?.sections, s.masterShow?.frames]);
}
// Rows for the show on screen, or null when it was never checked or has changed since.
function current() {
  const check = s.master?.check;
  if (!Array.isArray(check?.rows)) return null;
  return check.key === stamp() ? check.rows : null;
}
// Called once a freshly generated version is on screen.
export function stampCheck() {
  const check = s.master?.check;
  // Versions B and C are first shown later. Their result counts only if song, rules and yard are still the same.
  if (check?.rows && !check.key && check.context === checkContext()) check.key = stamp();
  showCheck();
}

function rowFor(r) {
  const li = document.createElement("li"), state = document.createElement("span"), name = document.createElement("span"), detail = document.createElement("small");
  li.className = r.ok ? "" : "look";
  state.className = "state";
  state.textContent = r.fixed ? "✓ Fixed" : r.ok ? "✓ OK" : "Look here";
  name.textContent = r.name;
  detail.textContent = r.detail;
  li.append(state, name, detail);
  if (!r.ok && r.times?.length) {
    const row = document.createElement("div");
    row.className = "row mini";
    row.append(...r.times.map((f) => {
      const b = document.createElement("button");
      b.type = "button"; b.textContent = clockText(f); b.title = "Go to this moment";
      b.onclick = () => { $("checkDialog").close(); seek(f / 40); };
      return b;
    }));
    li.append(row);
  }
  return li;
}

function render() {
  const rows = current() || [], bad = rows.filter((r) => !r.ok).length, fixed = rows.filter((r) => r.fixed).length;
  $("checkRows").replaceChildren(...rows.map(rowFor));
  $("checkSummary").textContent = !rows.length ? "Not checked since the last change."
    : (bad ? bad + (bad === 1 ? " thing" : " things") + " worth a look." : "Everything measured looks good.") +
      (fixed ? " " + fixed + " fixed for you." : "") + " This measures timing and light, not taste.";
}

// The button label sums up the version on screen.
export function showCheck() {
  const button = $("checkShow");
  if (!button) return;
  button.hidden = !s.versions?.length && !s.master?.check;
  if (button.hidden) return;
  const rows = current(), bad = rows?.filter((r) => !r.ok).length;
  button.textContent = !rows ? "Check show" : bad ? "Show check · " + bad + " to look at" : "✓ Show check";
}

async function again() {
  if (busy) return;
  busy = true;
  $("checkAgain").disabled = true;
  try {
    const show = s.masterShow, master = s.master, models = s.active, key = stamp();
    show.cast = models;
    show.impacts = songDrops();
    // Props with their own edits play their own program, as in the preview.
    const play = (m, f, _, rgb, pos) => paint(m, f, m.program || show, rgb, pos);
    const m = await measure(show, models, play, { tick: (x) => ($("checkSummary").textContent = "Checking… " + Math.round(100 * x) + "%") });
    if (s.master !== master || stamp() !== key) return ($("checkSummary").textContent = "The show changed while checking. Try again.");
    const rows = judge(master, show, s.analysis, m).map((r) => ({ id: r.id, name: r.name, ok: r.ok, detail: r.detail, times: r.times.slice(0, 8), fixed: false }));
    master.check = { rows, key };
    showCheck(); render();
  } catch (e) { info(e.message); }
  finally { busy = false; $("checkAgain").disabled = false; }
}

export function setupCheck() {
  $("checkShow").onclick = () => { render(); $("checkDialog").showModal(); if (!current()) again(); };
  $("checkAgain").onclick = again;
  $("checkClose").onclick = () => $("checkDialog").close();
}
