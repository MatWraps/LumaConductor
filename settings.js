// Settings: where files are saved, and update checks with a prompt at startup.
import { $, info, post } from "./app.js";

const NAMES = {
  exports: ["Exports", "Sequences you export (XSQ, clips and the song copy)"],
  projects: ["Projects", "Saved LumaConductor projects"],
  analysis: ["Song analyses", "Deep analysis results, reused when you load the same song"],
  pack: ["Analysis Pack", "The optional analysis tools and AI models (several GB)"],
};
let view = null;

const call = (url, body = {}) => post(url, JSON.stringify(body));

function locationRows() {
  $("locationRows").replaceChildren(...Object.entries(NAMES).map(([key, [name, hint]]) => {
    const row = document.createElement("div");
    row.className = "locationRow";
    const label = document.createElement("label");
    label.htmlFor = "loc-" + key;
    label.innerHTML = "<b></b><small></small>";
    label.querySelector("b").textContent = name;
    label.querySelector("small").textContent = hint;
    const input = document.createElement("input");
    input.id = "loc-" + key; input.dataset.key = key; input.spellcheck = false;
    input.value = view.locations[key];
    const browse = document.createElement("button");
    browse.type = "button"; browse.textContent = "Browse…";
    browse.onclick = async () => {
      browse.disabled = true;
      try {
        const { path } = await call("pick-folder", { title: "Choose the " + name + " folder", start: input.value });
        if (path) input.value = path;
      } catch (e) { $("settingsError").textContent = e.message; }
      finally { browse.disabled = false; }
    };
    const open = document.createElement("button");
    open.type = "button"; open.textContent = "Open";
    open.onclick = () => call("open-folder", { key }).catch((e) => ($("settingsError").textContent = e.message));
    const reset = document.createElement("button");
    reset.type = "button"; reset.textContent = "Default"; reset.title = view.defaults[key];
    reset.onclick = () => (input.value = view.defaults[key]);
    const buttons = document.createElement("div");
    buttons.className = "row mini";
    buttons.append(browse, open, reset);
    row.append(label, input, buttons);
    return row;
  }));
}

async function openSettings() {
  try { view = await call("settings"); }
  catch (e) { return info(e.message); }
  locationRows();
  $("updateCheck").checked = view.updates.check;
  $("appVersion").textContent = view.version;
  $("settingsError").textContent = "";
  $("updateResult").textContent = "";
  $("settingsDialog").showModal();
}

async function saveSettings() {
  const locations = {};
  for (const input of $("locationRows").querySelectorAll("input"))
    locations[input.dataset.key] = input.value.trim();
  try {
    view = await call("settings", { locations, updates: { check: $("updateCheck").checked } });
  } catch (e) {
    return ($("settingsError").textContent = e.message);
  }
  $("settingsDialog").close();
  info("Settings saved. New exports go to " + view.locations.exports);
  const hint = $("locationHint");
  if (hint && $("destination").value === "home") hint.textContent = "Saves in " + view.locations.exports;
}

function showUpdate(u) {
  $("updateTitle").textContent = "LumaConductor " + u.latest + " is available";
  $("updateMeta").textContent = "You have " + u.current + (u.published ? " · Released " + u.published : "");
  $("updateNotes").textContent = u.notes || "See the release page for what changed.";
  $("updateDownload").onclick = () => {
    window.open(u.download || u.page, "_blank", "noopener");
    $("updateDialog").close();
    info("Download started. Close LumaConductor before running the new installer. Your projects and settings are kept.");
  };
  $("updatePage").onclick = () => window.open(u.page, "_blank", "noopener");
  $("updateSkip").onclick = async () => {
    await call("settings", { updates: { skip: u.latest } }).catch(() => {});
    $("updateDialog").close();
  };
  $("updateLater").onclick = () => $("updateDialog").close();
  if (!document.querySelector("dialog[open]")) $("updateDialog").showModal();
}

async function checkNow(force) {
  const u = await call("updates", { force }).catch(() => null);
  if (!u) return null;
  if (force) {
    $("updateResult").textContent = u.error ? u.error
      : u.newer ? "Version " + u.latest + " is available."
      : "You have the latest version (" + u.current + ").";
  }
  return u;
}

export function setupSettings() {
  $("openSettings").onclick = openSettings;
  $("settingsCancel").onclick = () => $("settingsDialog").close();
  $("settingsSave").onclick = saveSettings;
  $("updateNow").onclick = async () => {
    $("updateNow").disabled = true;
    const u = await checkNow(true);
    $("updateNow").disabled = false;
    if (u?.newer) { $("settingsDialog").close(); showUpdate(u); }
  };
  if ($("destination")?.options[0]) $("destination").options[0].textContent = "My exports folder (Settings)";
  // Startup check: quietly, a few seconds after opening, once per session.
  setTimeout(async () => {
    const u = await checkNow(false);
    if (u?.enabled && u.newer && !u.skipped) showUpdate(u);
  }, 2500);
}
