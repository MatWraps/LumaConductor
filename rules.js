// Show Rules dialog: pick a preset or a saved rule set, edit it, save it, share it.
import { session as s } from "./session.js";
import { $, info, update, draw, post } from "./app.js";
import { fx } from "./engine.js";
import { PRESETS, DESCRIPTIONS, ROLE_CHOICES, ruleState, withDefaults } from "./rules-core.js";

let custom = [];
let editing = null;

const all = () => [...Object.keys(PRESETS), ...custom.map((r) => r.name)];
const find = (name) => (Object.hasOwn(PRESETS, name) ? PRESETS[name] : custom.find((r) => r.name === name)) ?? null;

function activate(name, save = true) {
  const rule = find(name);
  ruleState.name = rule || name === "Off" ? name : "Off";
  ruleState.active = withDefaults(rule);
  $("rulesQuick").value = ruleState.name;
  $("rulesNote").textContent = DESCRIPTIONS[ruleState.name] ?? describe(ruleState.active);
  if (s.analysis) s.analysis.key = s.analysis.key; // sections stay; rules recompile in update()
  if (s.cfg) { update(); draw(); }
  if (save) post("rules", JSON.stringify({ active: ruleState.name, custom })).catch(() => {});
}

function describe(r) {
  if (!r) return "";
  const bits = [];
  if (r.featured.length) bits.push(r.featured.map((f) => f.replace(/^@/, "")).join(", ") + " lead, others at " + r.others + "%");
  if (r.clearOut) bits.push("clear out " + r.clearOut + "% before drops");
  if (r.settle < 100) bits.push("settle to " + r.settle + "%");
  if (r.white !== "any") bits.push(r.white === "never" ? "no white" : "white only at peaks");
  if (r.quiet < 100) bits.push("quiet parts " + r.quiet + "%");
  if (r.silence) bits.push("dark in silences");
  if (r.ending === "dark") bits.push("ends dark over " + r.endFade + " s");
  if (r.blocked.length) bits.push(r.blocked.length + " effects never used");
  return bits.join(" · ") || "No changes.";
}

function fillMenus() {
  for (const id of ["rulesQuick", "rulesPick"]) {
    const sel = $(id), keep = sel.value;
    sel.replaceChildren(...all().map((n) => new Option(n, n)));
    sel.value = all().includes(keep) ? keep : ruleState.name;
  }
}

function chip(text, on, toggle) {
  const b = document.createElement("button");
  b.type = "button"; b.className = "ruleChip"; b.textContent = text;
  b.setAttribute("aria-pressed", String(on));
  b.onclick = () => { toggle(); b.setAttribute("aria-pressed", b.getAttribute("aria-pressed") !== "true"); };
  return b;
}

function form(rule) {
  editing = structuredClone(withDefaults(rule) ?? { ...withDefaults(PRESETS.Balanced), name: "My rules" });
  const r = editing;
  $("ruleName").value = Object.hasOwn(PRESETS, r.name) ? "My " + r.name : r.name;
  // Featured props: roles plus every prop in the layout.
  const toggle = (key) => () => {
    const list = r.featured, i = list.indexOf(key);
    i < 0 ? list.push(key) : list.splice(i, 1);
    sync();
  };
  const props = (s.active || []).map((m) => "@" + m.name);
  $("ruleFeatured").replaceChildren(
    ...ROLE_CHOICES.map((role) => chip(role, r.featured.includes(role), toggle(role))),
  );
  $("ruleProps").replaceChildren(new Option("Add a single prop…", ""),
    ...props.filter((p) => !r.featured.includes(p)).map((p) => new Option(p.slice(1), p)));
  $("ruleProps").onchange = () => {
    if ($("ruleProps").value) { r.featured.push($("ruleProps").value); form(r); }
  };
  $("rulePicked").replaceChildren(...r.featured.filter((f) => f.startsWith("@")).map((f) =>
    chip("× " + f.slice(1), true, () => { r.featured.splice(r.featured.indexOf(f), 1); form(r); })));
  for (const [id, key] of [["ruleOthers", "others"], ["ruleQuiet", "quiet"], ["ruleClear", "clearOut"],
    ["ruleClearBeats", "clearBeats"], ["ruleSettle", "settle"], ["ruleWhiteEase", "whiteEase"], ["ruleEndFade", "endFade"]]) {
    $(id).value = r[key];
    $(id).oninput = () => { r[key] = +$(id).value; sync(); };
  }
  $("ruleWhite").value = r.white;
  $("ruleWhite").onchange = () => { r.white = $("ruleWhite").value; sync(); };
  $("ruleSilence").checked = r.silence;
  $("ruleSilence").onchange = () => { r.silence = $("ruleSilence").checked; sync(); };
  $("ruleEnding").checked = r.ending === "dark";
  $("ruleEnding").onchange = () => { r.ending = $("ruleEnding").checked ? "dark" : "keep"; sync(); };
  blockedList();
  sync();
}

function blockedList() {
  const r = editing, q = $("ruleFind").value.trim().toLowerCase();
  const items = fx.map((name, id) => ({ name, id })).filter((e) => e.name && (!q || e.name.toLowerCase().includes(q)));
  $("ruleBlocked").replaceChildren(...items.slice(0, 160).map((e) =>
    chip(e.name, r.blocked.includes(e.id), () => {
      const i = r.blocked.indexOf(e.id);
      i < 0 ? r.blocked.push(e.id) : r.blocked.splice(i, 1);
      sync();
    })));
}

function sync() {
  const r = editing;
  const out = (id, text) => ($(id).textContent = text);
  out("ruleOthersOut", r.others + "%");
  out("ruleQuietOut", r.quiet + "%");
  out("ruleClearOut", r.clearOut ? r.clearOut + "% over " + r.clearBeats + " beats" : "Off");
  out("ruleSettleOut", r.settle < 100 ? r.settle + "%" : "Off");
  out("ruleWhiteEaseOut", r.whiteEase + " s");
  out("ruleEndFadeOut", r.endFade + " s");
  $("ruleOthers").disabled = !r.featured.length;
  $("ruleClearBeats").disabled = !r.clearOut;
  $("ruleWhiteEase").disabled = r.white === "any";
  $("ruleEndFade").disabled = r.ending !== "dark";
  out("ruleBlockedCount", r.blocked.length ? r.blocked.length + " blocked" : "None blocked");
  out("ruleSummary", describe(r));
}

async function saveRule() {
  const name = $("ruleName").value.trim().slice(0, 40);
  if (!name) return ($("ruleError").textContent = "Name your rule set.");
  if (Object.hasOwn(PRESETS, name)) return ($("ruleError").textContent = "Built-in names are reserved. Choose another name.");
  const rule = { ...editing, name };
  const list = custom.filter((r) => r.name !== name);
  list.push(rule);
  try {
    const saved = await post("rules", JSON.stringify({ active: name, custom: list }));
    custom = saved.custom;
  } catch (e) {
    return ($("ruleError").textContent = e.message);
  }
  $("ruleError").textContent = "";
  fillMenus();
  $("rulesPick").value = name;
  activate(name, false);
  $("rulesDialog").close();
}

function download() {
  const blob = new Blob([JSON.stringify({ format: "LumaRules/1", rules: [{ ...editing, name: $("ruleName").value.trim() || editing.name }] }, null, 2)],
    { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = ($("ruleName").value.trim() || "Show rules").replace(/[^\w -]/g, "") + ".rules.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

async function importFile(file) {
  try {
    const data = JSON.parse(await file.text());
    const rule = data?.format === "LumaRules/1" ? data.rules?.[0] : null;
    if (!rule || typeof rule.name !== "string") throw Error("This is not a LumaConductor rules file.");
    form(rule);
    $("ruleName").value = rule.name.slice(0, 40);
    $("ruleError").textContent = "Imported. Review, then Save to keep it.";
  } catch (e) {
    $("ruleError").textContent = e.message;
  }
}

export async function setupRules() {
  try {
    const saved = await post("rules", "{}");
    custom = Array.isArray(saved.custom) ? saved.custom : [];
    ruleState.name = saved.active || "Off";
  } catch { custom = []; }
  fillMenus();
  activate(ruleState.name, false);
  $("rulesQuick").onchange = () => activate($("rulesQuick").value);
  $("openRules").onclick = () => {
    fillMenus();
    $("rulesPick").value = ruleState.name;
    form(find(ruleState.name) ?? PRESETS.Balanced);
    $("ruleError").textContent = "";
    $("rulesDialog").showModal();
  };
  $("rulesPick").onchange = () => form(find($("rulesPick").value) ?? PRESETS.Balanced);
  $("ruleFind").oninput = blockedList;
  $("ruleSave").onclick = saveRule;
  $("ruleCancel").onclick = () => $("rulesDialog").close();
  $("ruleShare").onclick = download;
  $("ruleImport").onclick = () => $("ruleFile").click();
  $("ruleFile").onchange = (e) => { const f = e.target.files[0]; e.target.value = ""; if (f) importFile(f); };
  $("ruleDelete").onclick = async () => {
    const name = $("rulesPick").value;
    if (Object.hasOwn(PRESETS, name)) return ($("ruleError").textContent = "Built-in presets cannot be deleted.");
    if (!confirm("Delete the rule set “" + name + "”?")) return;
    custom = custom.filter((r) => r.name !== name);
    const saved = await post("rules", JSON.stringify({ active: ruleState.name === name ? "Off" : ruleState.name, custom })).catch(() => null);
    if (saved) custom = saved.custom;
    fillMenus();
    activate(ruleState.name === name ? "Off" : ruleState.name, false);
    form(PRESETS.Balanced);
  };
}

// The rule set in use, for generation (blocked effects).
export function activeRule() {
  return ruleState.active;
}
