// Problem report: facts about the setup, shown to the user first and copied only when they click.
// Everything in it comes from fixed lists or numbers. Free text such as messages, names and
// folders is never copied in, because it can hold a song, prop, show or person's name.
import { $, post } from "./app.js";
import { session as s } from "./session.js";

const errors = [];
const CAUSES = [
  ["not found", /not found|missing|no such file|does not exist|cannot find/i], ["access denied", /denied|permission|not permitted/i],
  ["file in use", /in use|locked|another process/i], ["disk full", /no space|disk full|not enough space/i],
  ["timed out", /timed? ?out|took too long/i], ["no connection", /failed to fetch|network|offline|connection|unreachable/i],
  ["out of memory", /memory/i], ["over a limit", /too large|too many|limit|under \d+/i], ["not supported", /unsupported|not supported|supported/i],
  ["could not be read", /cannot decode|could not read|cannot read|corrupt|invalid|unreadable/i], ["xLights problem", /xlights/i], ["busy", /already running|busy|wait/i],
];
// Words xLights itself uses for prop types, and the reasons LumaConductor gives for skipping one.
const TYPES = /^(Cube|Channel Block|Image|Label|Multi ?Point|Model Group|Submodel|Viewpoint|Dmx(?:General|Moving ?Head|Moving ?Head ?Adv|Servo|Servo3d|Servo3Axis|Skull|Skulltronix|Floodlight|Flood ?Area)?|Tree (?:Flat|Ribbon|360|270|180|120|90)|Sphere|Star|Matrix|Custom|Arches|Icicles|Spinner|Circle|Wreath|Window Frame|Candy Canes|Poly Line|Single Line)$/;
const REASONS = new Set(["Shadow model", "Inactive or unassigned", "Requires RGB nodes", "Unsupported strand configuration", "Invalid grid size",
  "Unsupported line configuration", "Missing line points", "No active pixels", "Unknown model type", "Invalid coordinates", "Unsupported arch layers",
  "Unsupported drop pattern", "Unsupported window frame", "Unsupported star points"]);

export function cause(message) {
  const found = CAUSES.filter(([, r]) => r.test(String(message ?? ""))).map(([name]) => name);
  return found.slice(0, 3).join(", ") || "other";
}

export function skipReason(text) {
  const reason = String(text).split(" · ").at(-1).trim();
  if (REASONS.has(reason)) return reason;
  if (TYPES.test(reason)) return "type " + reason;
  return /limit|lights/i.test(reason) ? "over the light limit" : "other reason";
}

function note(where, what) {
  const last = errors.at(-1);
  if (last && last.where === where && last.what === what) return void last.count++;
  errors.push({ at: new Date().toTimeString().slice(0, 8), where, what, count: 1 });
  if (errors.length > 8) errors.shift();
}
// A server request that failed. The request names are LumaConductor's own.
export const noteError = (where, message) => note(/^[a-z/-]{1,30}$/.test(where) ? where : "request", cause(message));

// A script error: its kind and where in the program it happened, without its text.
export function notePage(error, file, line) {
  const kind = /^[A-Za-z]{1,24}$/.test(error?.name || "") ? error.name : "Error";
  const spot = String(error?.stack || "").match(/\/([\w-]{1,30}\.js):(\d+)/) || String(file || "").match(/\/([\w-]{1,30}\.js)()$/);
  note("page", kind + (spot ? " at " + spot[1] + ":" + (spot[2] || line || 0) : "") + (error?.message ? ", " + cause(error.message) : ""));
}

export function layoutFacts(layout) {
  if (!layout) return ["Layout: none"];
  const on = layout.models.filter((m) => m.enabled), kinds = new Map();
  for (const text of layout.skipped || []) kinds.set(skipReason(text), (kinds.get(skipReason(text)) || 0) + 1);
  const roles = new Map();
  for (const m of on) roles.set(m.role, (roles.get(m.role) || 0) + 1);
  return [
    "Props on: " + on.length + " of " + layout.models.length + ", " + on.reduce((n, m) => n + m.points.length, 0).toLocaleString("en-US") + " lights",
    "Roles: " + ([...roles].filter(([r]) => /^(Tree 360|Tree 180|Matrix|Snowflake|Coro|Outline)$/.test(r)).map(([r, n]) => n + " " + r).join(", ") || "none"),
    "Skipped props: " + (kinds.size ? [...kinds].map(([k, n]) => n + " × " + k).join("; ") : "none"),
    ...(layout.over?.length ? ["Turned off by the light limit: " + layout.over.length] : []),
  ];
}

export async function buildReport() {
  const info = await post("report", "{}").catch(() => ({ problem: true }));
  const x = info.xlights || {}, show = s.masterShow;
  return [
    "LumaConductor problem report",
    "Version: " + (info.version || "unknown"),
    "Computer: " + (info.system || "unknown"),
    "Browser: " + (navigator.userAgent.match(/(?:Edg|OPR|Firefox|Chrome|Version)\/[\d.]+/g)?.at(-1) || "unknown"),
    "xLights: " + (info.problem ? "could not check" : x.found ? "found" + (x.version ? " " + x.version : "") + ", " + x.place + (x.custom ? ", chosen by hand" : "")
      : x.windows === false ? "not needed on this system" : "NOT FOUND") + (x.missing ? "; the chosen file is missing" : ""),
    ...(s.demo ? ["Layout: demo yard"] : layoutFacts(s.layout)),
    "Show: " + (s.silent ? "silent animation" : s.song ? "own song" : "demo track") + (s.track ? ", " + Math.round(s.track.duration) + " s" : "") +
      (s.analysis?.deep ? ", Deep Analysis" : ", basic timing") + (show ? ", " + show.scenes.length + " scenes, " + (s.master?.clips?.length || 0) + " layers" : ""),
    "Analysis Pack: " + (info.pack || "unknown"),
    "Recent errors: " + (errors.length ? "" : "none"),
    ...errors.map((e) => "  " + e.at + " " + e.where + ": " + e.what + (e.count > 1 ? " (" + e.count + " times)" : "")),
  ].join("\n");
}

async function open() {
  const box = $("reportText"), copy = $("reportCopy");
  box.value = "Collecting…";
  copy.disabled = true;
  $("reportState").textContent = "";
  if (!$("reportDialog").open) $("reportDialog").showModal();
  box.value = await buildReport();
  copy.disabled = false;
}

async function copy() {
  const box = $("reportText");
  try { await navigator.clipboard.writeText(box.value); }
  catch {
    // Older browsers, or clipboard access turned off.
    box.focus(); box.select();
    if (!document.execCommand("copy")) return ($("reportState").textContent = "Press Ctrl+C to copy the selected text.");
  }
  $("reportState").textContent = "Copied. Paste it into your message.";
}

export function setupReport() {
  addEventListener("error", (e) => notePage(e.error, e.filename, e.lineno));
  addEventListener("unhandledrejection", (e) => { if (!e.reason?.refused) notePage(e.reason); });
  $("openReport").onclick = open;
  $("reportCopy").onclick = copy;
  $("reportClose").onclick = () => $("reportDialog").close();
}
