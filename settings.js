// Settings: where files are saved, and update checks with a prompt at startup.
import { $, info, post } from "./app.js";
import { session } from "./session.js";

const NAMES = {
  exports: ["Exports", "Sequences you export (XSQ, clips and the song copy)"],
  projects: ["Projects", "Saved LumaConductor projects"],
  analysis: ["Song analyses", "Deep analysis results, reused when you load the same song"],
  pack: ["Analysis Pack", "The optional analysis tools and AI models (several GB)"],
};
let view = null;

const call = (url, body = {}) => post(url, JSON.stringify(body));

function chooseFolder(input, name) {
  const dialog = $("folderDialog"), path = $("folderPath"), items = $("folderItems");
  const status = $("folderStatus"), filter = $("folderFilter"), choose = $("folderChoose");
  let current, serial = 0;
  function button(label, target) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = label;
    b.title = target;
    b.onclick = () => load(target);
    return b;
  }
  function render() {
    if (!current) return;
    const q = filter.value.toLowerCase();
    const names = current.folders.filter(n => n.toLowerCase().includes(q));
    const sep = current.path.startsWith("/") ? "/" : String.fromCharCode(92);
    const prefix = current.path.endsWith(sep) ? current.path : current.path + sep;
    items.replaceChildren(...names.slice(0,500).map(n => button(n, prefix + n)));
    items.scrollTop = 0;
    status.textContent = names.length > 500 ? "Showing 500 folders. Filter to narrow the list."
      : !names.length ? (q ? "No matches." : "No subfolders. You can select this folder.")
      : "Open a subfolder or select the current folder. Save in Settings to apply.";
  }
  async function load(target, initial = false) {
    const ticket = ++serial;
    choose.disabled = $("folderUp").disabled = filter.disabled = true;
    items.replaceChildren();
    path.value = target;
    filter.value = "";
    status.textContent = "Loading folders…";
    try {
      const result = await call("folders", {path:target, initial});
      if (!dialog.open || ticket !== serial) return;
      current = result;
      path.value = result.path;
      $("folderRoots").replaceChildren(...result.roots.map((r,i) => button(i?r:"Home",r)));
      $("folderUp").disabled = result.parent === result.path;
      filter.disabled = choose.disabled = false;
      render();
    } catch (e) {
      if (dialog.open && ticket === serial) status.textContent = e.message;
    }
  }
  $("folderTitle").textContent = "Choose folder · " + name;
  $("folderRoots").replaceChildren(button("Home",""));
  $("folderGo").onsubmit = e => { e.preventDefault(); load(path.value.trim()); };
  $("folderUp").onclick = () => load(current.parent);
  path.oninput = () => { ++serial; choose.disabled = true; status.textContent = "Press Go to open this path."; };
  filter.oninput = render;
  dialog.onclose = () => { ++serial; };
  $("folderCancel").onclick = () => dialog.close();
  choose.onclick = () => {
    input.value = current.path;
    $("settingsError").textContent = "";
    dialog.close();
  };
  dialog.showModal();
  load(input.value, true);
}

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
    browse.onclick = () => chooseFolder(input, name);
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

function showXlights(x) {
  const state = $("xlightsState");
  if (session.connection) session.connection.installed = !!x.path;
  state.className = x.path ? "found" : x.windows ? "lost" : "";
  state.textContent = x.path ? "Found xLights" + (x.version ? " " + x.version : "")
    : x.windows ? "xLights was not found on this computer."
    : "Rendering with xLights needs Windows. Export the XSQ and open it in xLights.";
  $("xlightsPath").textContent = x.missing && x.path
      ? "The xLights you chose is missing: " + x.missing + ". Using " + x.path + " instead."
    : x.missing ? "The xLights you chose is missing: " + x.missing + ". Browse again, or reconnect the drive it was on."
    : x.path ? x.path + (x.custom ? " (chosen by you)" : "")
    : x.windows ? "Click Browse and choose xLights.exe in the folder where you installed it." : "";
  $("xlightsBrowse").hidden = $("xlightsHint").hidden = !x.windows;
  $("xlightsAuto").hidden = !x.custom;
}

let picking = false;
async function updateXlights(action) {
  if (action === "browse") picking = true;
  const buttons = [$("xlightsBrowse"), $("xlightsAuto")];
  for (const b of buttons) b.disabled = true;
  if (action === "browse") $("xlightsPath").textContent = "Choose xLights.exe in the Windows file picker.";
  try {
    showXlights(await call("xlights", { action }));
    $("settingsError").textContent = "";
  } catch (e) {
    $("settingsError").textContent = e.message;
    await call("xlights").then(showXlights).catch(() => {});
  }
  // Reopening Settings must not re-enable Browse while a picker is still open.
  if (action === "browse") picking = false;
  for (const b of buttons) b.disabled = picking;
}

// Looks again, in case xLights was installed or chosen after the show was linked.
export async function checkXlights() {
  const x = await call("xlights");
  showXlights(x);
  return !!x.path;
}

// Used by Send: opens Settings if xLights is still missing.
export async function findXlights() {
  if (await checkXlights()) return true;
  await openSettings();
  $("xlightsBrowse").scrollIntoView({ block: "center" });
  $("xlightsBrowse").focus();
  return false;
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
  await updateXlights("status");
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
  $("xlightsBrowse").onclick = () => updateXlights("browse");
  $("xlightsAuto").onclick = () => updateXlights("auto");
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
