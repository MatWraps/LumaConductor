import { profiles, holiday, club, categories, categoryOf, profileLabel, descriptions } from "./profiles.js";
import { browse, chips as colorStrip } from "./picker.js";
import { session } from "./session.js";
import {
  $,
  stop,
  clearArrangement,
  mapLayout,
  info,
  post,
  clock,
  hitMixers,
  draw,
  openExport,
  optionSelect,
} from "./app.js";
import {
  bounds,
  TAU,
  parseLayout,
  carrySelection,
  MAX_LIGHTS,
  presets,
  palettes,
  timeline,
} from "./engine.js";
import { archiveSession } from "./recovery.js";
import { clearSelection, selectProp } from "./selection.js";
import { timeOf } from "./timeline.js";
import { saveDesign, restoreDesign } from "./studio.js";
import { matches, score, paint } from "./motion.js";
import { finish } from "./finish.js";
import { checkTake } from "./showcheck.js";
import { checkContext, showCheck, stampCheck } from "./check-ui.js";

let previousDesign = null;

function rotate3([x, y, z], ax, ay, az) {
  const rad = Math.PI / 180;
  function turn(a, b, t) {
    const c = Math.cos(t * rad),
      s = Math.sin(t * rad);
    return [a * c - b * s, a * s + b * c];
  }
  [x, y] = turn(x, y, az);
  [z, x] = turn(z, x, ay);
  [y, z] = turn(y, z, ax);
  return [x, y, z];
}
function savedView(doc) {
  const setting = (k) =>
    doc.querySelector("settings > " + k)?.getAttribute("value");
  const width = Number(setting("previewWidth")),
    height = Number(setting("previewHeight"));
  const is3d = setting("LayoutMode3D") === "1";
  const cam = doc.querySelector(is3d ? "DefaultCamera3D" : "DefaultCamera2D");
  if ((is3d && !cam) || !(width > 0 && height > 0)) return null;
  const n = (k, d = 0) => Number(cam?.getAttribute(k) ?? d);
  const zoom = n("zoom", 1),
    distance = n("distance", -2000) * zoom;
  const px = n("posX") + n("panx"),
    py = n("posY") + n("pany"),
    pz = n("posZ") + n("panz");
  const rx = n("angleX"),
    ry = n("angleY"),
    rz = n("angleZ");
  return {
    is3d,
    width,
    height,
    project(p) {
      if (!is3d)
        return [
          (p.x + px) * zoom - n("zoom_corrx"),
          (p.y + py) * zoom - n("zoom_corry"),
        ];
      const [x, y, z] = rotate3(
        [p.x + px, p.y + py, (p.z || 0) + pz],
        rx,
        ry,
        rz,
      );
      const f =
        height / (2 * Math.tan(Math.PI / 8) * Math.max(1, -z - distance));
      return [width / 2 + (x + 1) * f, height / 2 + (y + 1) * f];
    },
  };
}
function projectLayout() {
  const view = session.layout.view;
  $("camera").hidden = !view;
  $("camera").textContent = session.fit ? "Saved framing" : "Fit props";
  if (!view) return;
  for (const p of session.stage.pts) {
    const [x, y] = view.project(p);
    p.camX = x;
    p.camY = y;
  }
  if (view.is3d) {
    // Use the projected house for cross-model effects even when the editor is zoomed.
    const [x, w] = bounds(session.stage.pts, "camX"),
      [y, h] = bounds(session.stage.pts, "camY");
    session.stage.w = w;
    session.stage.h = h;
    let far = 0;
    for (const p of session.stage.pts) {
      p.X = (p.camX - x) / w;
      p.Y = (p.camY - y) / h;
      const dx = (p.X - 0.5) * w,
        dy = (p.Y - 0.5) * h;
      p.r = Math.hypot(dx, dy);
      p.angle = Math.atan2(dy, dx) / TAU;
      far = Math.max(far, p.r);
    }
    for (const p of session.stage.pts) p.r /= far || 1;
  }
}
function resetGeneration() {
  session.versions = [];
  $("takes").hidden = true;
  previousDesign = null;
  $("uncompose").hidden = true;
  showCheck();
}
function useLayout(next, link, label, refresh = false) {
  const old = new Map(session.layout.models.map((m) => [m.name, m]));
  if (refresh) {
    for (const m of next.models) {
      const prev = old.get(m.name);
      if (prev) {
        m.settings = prev.settings;
        m.protected = prev.protected;
        if (prev.type === m.type) m.role = prev.role;
      }
    }
    carrySelection(session.layout, next);
  }
  const name = refresh ? session.selected?.name : null;
  archiveSession();
  stop();
  clearSelection();
  resetGeneration();
  session.layout = next;
  session.connection = link;
  session.demo = false;
  session.fit = !!next.view;
  if (!refresh) {
    clearArrangement();
    session.priorPreview = null;
    session.latestTitle = "";
  }
  mapLayout();
  selectProp(session.active.find((m) => m.name === name));
  $("layoutName").textContent = label;
  $("refresh").hidden = !link;
  $("send").textContent = session.priorPreview
    ? "Update in xLights ↗"
    : "Send to xLights ↗";
  $("linkStatus").textContent =
    (link ? "xLights · " : "XML · ") +
    (session.layout.view?.is3d
      ? "Saved 3D camera"
      : session.layout.view
        ? "Saved 2D view"
        : "Fit props") +
    " · " +
    session.layout.group;
  $("linkStatus").title = link?.folder || label;
  info(
    (refresh ? "Layout refreshed" : "Layout imported") +
      " · " +
      session.active.length +
      " models · " +
      session.layout.skipped.length +
      " skipped. Review Models for details." +
      (session.layout.over?.length
        ? " " + session.layout.over.length + " props are off because the preview is over " +
          MAX_LIGHTS.toLocaleString("en-US") + " lights."
        : "") +
      (session.layout.notice ? " " + session.layout.notice : ""),
  );
}
async function connectShow(action) {
  const dialog = $("connect");
  $("lastShow").disabled =
    $("browseShow").disabled =
    $("refresh").disabled =
      true;
  try {
    const res = await post(
      "connect",
      JSON.stringify({ action, link: session.connection?.link }),
    );
    const data = { ...parseLayout(res.xml), xml: res.xml };
    delete res.xml;
    const label = res.folder.split(/[\\/]/).pop();
    useLayout(
      data,
      res,
      label,
      action === "refresh" ||
        session.connection?.folder === res.folder ||
        (!session.connection &&
          !session.demo &&
          session.layout.models.length === data.models.length &&
          data.models.every((m) =>
            session.layout.models.some(
              (n) => n.name === m.name && n.points.length === m.points.length,
            ),
          )),
    );
    if (dialog.open) dialog.close();
  } catch (e) {
    if (!dialog.open) dialog.showModal();
    $("connection").textContent = e.message;
  } finally {
    $("lastShow").disabled =
      $("browseShow").disabled =
      $("refresh").disabled =
        false;
  }
}
// Each row follows the same order as the six section roles below.
function palettePlan(cues, style, mode) {
  const roles = ["Intro", "Verse", "Break", "Build", "Chorus", "Drop"];
  const themes = {
    "Laser show": ["Deep space","Lagoon","Aurora","Blacklight","Supernova","Acid wash"],
    "Modern Christmas": ["Royal gold","Candy cane","First snow","Polar lights","Holly","Cherry frost"],
    Afterburn: [
      "Cranberry gold",
      "Solar flare",
      "Royal gold",
      "Supernova",
      "Acid wash",
      "Monochrome",
    ],
    "Deep orbit": [
      "Deep space",
      "Aurora",
      "Lagoon",
      "Blacklight",
      "Supernova",
      "Polar lights",
    ],
    "Garden party": [
      "Blush and sage",
      "Champagne toast",
      "Something blue",
      "Cotton candy",
      "Rose gold",
      "Silver anniversary",
    ],
    "Snow Globe": [
      "First snow",
      "Cherry frost",
      "Monochrome",
      "Royal gold",
      "Polar lights",
      "Holly",
    ],
    Classic: [
      "Royal gold",
      "Holly",
      "First snow",
      "Monochrome",
      "Candy cane",
      "Royal gold",
    ],
    Winter: [
      "Monochrome",
      "Lagoon",
      "First snow",
      "Aurora",
      "Royal gold",
      "First snow",
    ],
    Glacier: [
      "First snow",
      "Deep space",
      "Monochrome",
      "Lagoon",
      "Aurora",
      "First snow",
    ],
    Orchestral: [
      "Royal gold",
      "Deep space",
      "Monochrome",
      "First snow",
      "Solar flare",
      "Royal gold",
    ],
    Broadway: [
      "Royal gold",
      "Blacklight",
      "Monochrome",
      "Solar flare",
      "Supernova",
      "Royal gold",
    ],
    Noir: [
      "Monochrome",
      "Deep space",
      "First snow",
      "Blacklight",
      "Monochrome",
      "Royal gold",
    ],
    Cosmic: [
      "Deep space",
      "Lagoon",
      "First snow",
      "Blacklight",
      "Aurora",
      "Supernova",
    ],
    Rave: [
      "Blacklight",
      "Deep space",
      "Lagoon",
      "Solar flare",
      "Acid wash",
      "Supernova",
    ],
    Disco: [
      "Blacklight",
      "Lagoon",
      "Deep space",
      "Acid wash",
      "Supernova",
      "Solar flare",
    ],
    Studio: [
      "First snow",
      "Aurora",
      "Deep space",
      "Blacklight",
      "Lagoon",
      "Acid wash",
    ],
    Synthwave: [
      "Deep space",
      "Aurora",
      "Lagoon",
      "Solar flare",
      "Blacklight",
      "Supernova",
    ],
    Carnival: [
      "Solar flare",
      "Aurora",
      "Lagoon",
      "Blacklight",
      "Supernova",
      "Acid wash",
    ],
  };
  const counts = {},
    last = {};
  let prior;
  return cues.map(({ label, style: override }) => {
    const profile = profiles[override || style];
    const theme = profile?.colors || themes[override || style];
    const n = (counts[label] = (counts[label] || 0) + 1);
    const index = roles.indexOf(label);
    const pool = index < 3 ? [2, 1, 0] : [4, 5, 3];
    const choices = [
      ...new Set([
        theme[index] || theme[1],
        ...pool.map((k) => theme[k]),
        ...(profile ? theme : index < 3
          ? ["First snow", "Monochrome"]
          : ["Royal gold", "Aurora"]),
      ]),
    ];
    let pick = mode === "single" ? null : choices[0];
    if (mode === "vary") {
      const offset = (n - 1) % choices.length;
      pick = choices
        .slice(offset)
        .concat(choices.slice(0, offset))
        .find((p) => p !== prior && p !== last[label]);
    }
    prior = last[label] = pick;
    return { name: label + " " + n, pick };
  });
}
// Group style choices independently from audio markers. Keep the original
// marker on every fragment so a bar cut cannot restart a drop or a build.
function sectionGrid(show, bars) {
  const counts = {};
  if (!bars)
    return show.sections.map(({ start, end, label }) => {
      const n = (counts[label] = (counts[label] || 0) + 1);
      return { start, end, label, name: label + " " + n };
    });
  const rows = [];
  const performed=show.phase ? show.beats.filter(b=>b.label==="1").map(b=>b.start) : null;
  for (let i = 0, start = 0; start < show.frames; i++) {
    const end = performed ? (performed[(i+1)*bars] ?? show.frames) : Math.min(
      show.frames,
      Math.round(show.offset + (i + 1) * 4 * bars * show.step),
    );
    const last = performed ? Math.min((i+1)*bars,performed.length) : Math.min(
      (i + 1) * bars,
      Math.ceil((end - show.offset) / (4 * show.step) - 1e-6),
    );
    const name =
      last <= i * bars + 1
        ? "Bar " + (i * bars + 1)
        : "Bars " + (i * bars + 1) + "–" + last;
    let label = "Verse",
      best = 0;
    for (const q of show.sections) {
      const overlap = Math.min(q.end, end) - Math.max(q.start, start);
      if (overlap > best) {
        label = q.label;
        best = overlap;
      }
    }
    rows.push({ start, end, name, label });
    start = end;
  }
  return rows;
}
function splitCues(cues, rows) {
  let i = 0;
  const result = [];
  for (const cue of cues) {
    for (let start = cue.start; start < cue.end;) {
      while (rows[i].end <= start) i++;
      const end = Math.min(cue.end, rows[i].end);
      result.push({ start, end, label: cue.label, origin: cue, part: rows[i] });
      start = end;
    }
  }
  return result;
}
let fixedPalette = "";
let styleRows = [],
  drafts = {};
function styleSettings() {
  return {
    grid: $("styleGrid").value,
    mode: $("paletteMode").value,
    fixedPalette,
    custom: $("myRotation").checked,
    parts: $("parts").checked,
    frames: session.masterShow.frames,
    bpm: session.master.bpm,
    offset: session.master.offset,
    rows: styleRows.map(({ start, end, style, color, label, strength, accents }) => ({
      strength, accents,
      label,
      start,
      end,
      style,
      color,
    })),
  };
}
function openStyleGrid() {
  const saved = session.master.sectionPlan;
  fixedPalette =
    session.master.preferredPalette ||
    saved?.fixedPalette ||
    session.master.palette;
  if (!Object.hasOwn(palettes, fixedPalette))
    fixedPalette = session.master.palette;
  $("paletteMode").value = session.master.preferredPalette ? "single" : "vary";
  drafts = {};
  const grid = $("styleGrid");
  grid.value = "0";
  if (session.silent) grid.value = "4";
  if (
    saved &&
    saved.frames === session.masterShow.frames &&
    saved.bpm === session.master.bpm &&
    saved.offset === session.master.offset &&
    Array.isArray(saved.rows) &&
    ["0", "2", "4", "8", "16", "32"].includes(saved.grid)
  ) {
    grid.value = saved.grid;
    drafts[grid.value] = saved.rows;
    if (
      !session.master.preferredPalette &&
      ["vary", "repeat", "single"].includes(saved.mode)
    )
      $("paletteMode").value = saved.mode;
    $("myRotation").checked = !!saved.custom;
    $("parts").checked = !!saved.parts;
  }
  loadGrid();
}
function loadGrid() {
  const id = $("styleGrid").value,
    prior = drafts[id];
  styleRows = sectionGrid(session.masterShow, +id);
  styleRows.forEach((row, i) => {
    const r =
      id === "0"
        ? (prior?.find(
            (p) =>
              p &&
              p.label === row.label &&
              (p.start === row.start || p.end === row.end),
          ) ??
          prior?.find((p) => p && p.start === row.start && p.end === row.end))
        : prior?.[i];
    if (r && (id === "0" || (r.start === row.start && r.end === row.end))) {
      if([65,85,100,115,135].includes(r.strength))row.strength=r.strength;
      if(r.accents===false)row.accents=false;
      if (typeof r.style === "string" && Object.hasOwn(presets, r.style))
        row.style = r.style;
      if (typeof r.color === "string" && Object.hasOwn(palettes, r.color))
        row.color = r.color;
    }
  });
  drafts[id] = styleRows;
  previewPalettes();
}
import {stagePalette,stageOptions,classify,ownSections} from "./stage.js";
function plannedPalette(rows,base,mode){
  const automatic=$("method").value==="director"&&!session.silent;
  const raw=session.master.musicSections||session.analysis.map?.cues||session.masterShow.sections;
  const o=stageOptions(session,$);
  if($("styleGrid").value==="0"&&raw.length===rows.length){
    const tally={},labels=automatic?classify(raw,o.g,ownSections(session)):raw;
    rows.forEach((r,i)=>{
      r.label=labels[i].label;
      tally[r.label]=(tally[r.label]||0)+1;
      r.name=r.label+" "+tally[r.label];
    });
  }
  const normal=palettePlan(rows,base,mode);
  if(!automatic||$("myRotation").checked||$("favColors").checked)return normal;
  return stagePalette(rows,normal,o,presets[base][0],mode);
}
function previewPalettes() {
  const base = $("autoStyle").value,
    mode = $("paletteMode").value,
    custom = $("myRotation").checked;
  $("profileHint").textContent = (profiles[base]?.description || descriptions[base] || "Sets the default look for all sections.") +
    (custom ? " Your custom rotation is on." : "") +
    (styleRows.some(r=>r.style || r.color) ? " Individual section overrides stay in effect." : "");
  const list = $("sectionList"),
    scroll = list.scrollTop;
  list.replaceChildren();
  $("sectionCount").textContent = styleRows.length + " sections";
  let suggestions = plannedPalette(styleRows, base, mode);
  $("oneColor").hidden = mode !== "single";
  $("fixedName").textContent = fixedPalette;
  colorStrip($("fixedSwatches"), palettes[fixedPalette]);
  $("fixedPick").onclick = () =>
    browse(fixedPalette, (n) => {
      fixedPalette = n;
      previewPalettes();
    });
  const refreshers = [];
  styleRows.forEach((part, i) => {
    const row = document.createElement("div"),
      stamp = document.createElement("time");
    const name = document.createElement("span"),
      chips = document.createElement("span"),
      menu = document.createElement("button");
    const style = document.createElement("select");
    stamp.textContent = clock(part.start / 40);
    stamp.title = timeOf(part.start) + " – " + timeOf(part.end);
    name.textContent = part.name;
    name.title = stamp.title + " · " + part.label;
    style.setAttribute("aria-label", part.name + " style");
    style.add(new Option(custom ? "My rotation" : "Default · " + profileLabel(base), ""));
    for(const [label,keys] of Object.entries(categories)){
      const group=document.createElement("optgroup");
      group.label=label;
      for(const key of keys)group.append(new Option(profileLabel(key),key));
      style.append(group);
    }
    style.value = part.style || "";
    style.onchange = () => {
      part.style = style.value;
      suggestions = plannedPalette(styleRows, base, mode);
      refreshers.slice(i).forEach((fn) => fn());
    };
    menu.setAttribute("aria-label", part.name + " palette");
    chips.className = "sectionSwatches";
    menu.className = "sectionPalette";
    menu.onclick = () =>
      browse(
        part.pick || "",
        (n) => {
          part.color = n;
          refresh();
        },
        "Use automatic colors",
      );
    function refresh() {
      const own = custom && !part.style;
      const auto = own ? null : suggestions[i].pick;
      part.pick = mode === "single" ? null : part.color || auto;
      const colorName =
        part.pick || (custom ? session.master.palette : presets[base][0]);
      menu.disabled = mode === "single";
      menu.textContent = menu.disabled
        ? fixedPalette
        : part.color || (own ? "My colors" : "Auto · " + (auto || colorName));
      menu.title = menu.textContent;
      style.title = style.selectedOptions[0].text;
      row.classList.toggle("different", !!part.style);
      const colors = menu.disabled
        ? palettes[fixedPalette]
        : !part.pick && custom
          ? session.master.colors
          : palettes[colorName];
      workspace?.changed();
      chips.replaceChildren(
        ...colors.map((color) => {
          const chip = document.createElement("i");
          chip.style.background = color;
          return chip;
        }),
      );
    }
    refreshers.push(refresh);
    refresh();
    row.append(stamp, name, style, chips, menu);
    list.append(row);
  });
  list.scrollTop = scroll;
  workspace?.changed();
}
function suggestStyles() {
  const base = $("autoStyle").value;
  const quiet = ["Christmas Eve", "Midnight Snow", "Classic", "Winter", "Glacier", "Orchestral", "Noir"].includes(
    base,
  );
  const seasonal=holiday.includes(base), dance=club.includes(base);
  const slowHoliday=seasonal&&quiet;
  const looks = slowHoliday ? {
    Intro:[base,"Christmas Eve"], Verse:[base,"Classic"], Break:["Midnight Snow",base],
    Build:[base,"Winter"], Chorus:[base,"Christmas Eve"], Drop:[base,"Classic"]
  } : base==="Christmas Rock" ? {
    Intro:["Christmas Eve"], Verse:[base,"Modern Christmas"], Break:["Midnight Snow"],
    Build:["Modern Christmas"], Chorus:[base], Drop:[base]
  } : categoryOf(base)==="Pop & Rock" ? {
    Intro:[base], Verse:[base,"Studio"], Break:["Studio",base], Build:[base], Chorus:[base], Drop:[base]
  } : seasonal ? {
    Intro:[base,"Midnight Snow"], Verse:[base,"Christmas Eve"], Break:["Midnight Snow",base],
    Build:[base,"Modern Christmas"], Chorus:[base,"Modern Christmas"], Drop:[base,"Candy Cane Swing"]
  } : dance ? {
    Intro:[base,"Synthwave"], Verse:[base,"Studio"], Break:["Synthwave",base],
    Build:["Signal Break",base], Chorus:[base,"Trance Circuit"], Drop:[base,"Laser show"]
  } : quiet
    ? {
        Intro: ["Winter"],
        Break: ["Glacier", "Noir"],
        Build: ["Orchestral"],
        Chorus: [base, "Broadway"],
        Drop: ["Broadway", base],
        Verse: ["Classic", base],
      }
    : {
        Intro: ["Cosmic"],
        Break: ["Noir", "Glacier"],
        Build: ["Synthwave", "Studio"],
        Chorus: [base, "Disco"],
        Drop: ["Rave", "Carnival"],
        Verse: ["Studio", base],
      };
  const seen = {};
  let previous = "";
  for (const row of styleRows) {
    const pool = looks[row.label] ?? looks.Verse,
      n = seen[row.label] || 0;
    let pick = pool[n % pool.length];
    if (previous === pick && categoryOf(base)!=="Pop & Rock" && base!=="Christmas Rock")
      pick =
        pool.find((x) => x !== pick) ||
        (pick === base ? (seasonal ? (base==="Christmas Eve"?"Midnight Snow":"Christmas Eve") : dance ? (base==="Rave"?"Trance Circuit":"Rave") : quiet ? "Winter" : "Cosmic") : base);
    row.style = previous = pick;
    seen[row.label] = n + 1;
  }
  previewPalettes();
}

function chooseTake(i) {
  stop();
  if (session.versions[session.currentTake])
    session.versions[session.currentTake] = structuredClone(saveDesign());
  session.currentTake = i;
  restoreDesign(structuredClone(session.versions[i]));
  $("takes").selectedIndex = i;
  stampCheck();
  info(
    (session.master.directed?.freedom ? session.master.directed.freedom+" · " : "") + $("takes").value +
      " · " +
      session.masterShow.scenes.length +
      " scenes · " +
      session.master.clips.length +
      " layers. Save design keeps this version.",
  );
}
import { prepareRange, readGeneration, refine, generationStart } from "./arrange.js";
import {setupComposer} from "./composer.js";
let workspace;
function makePlan(i,current){
  const models = structuredClone(current.models);
  const blocked = new Set(activeRule()?.blocked || []);
  const plan = workspace.customize(scoreInstruments(buildTake(i), i));
  if(plan.stage?.sparkle&&!blocked.has(1)&&!$("myRotation").checked&&!$("favEffects").checked)
    addSparkleEnding(plan,session.analysis,session.masterShow.frames);
  const polish=$("finish").checked&&!$("myRotation").checked&&!$("favEffects").checked;
  const result=refine(plan,i,models,blocked,polish?p=>{
    finish(p,{show:programOf(p),analysis:session.analysis,models:session.active,blocked});
  }:null);
  // Locked clips, protected props and partial regeneration keep the user's own work, so repairs stay off there.
  if(polish&&result===plan&&models.every(m=>!Object.keys(m.settings||{}).length))repairable.add(i);else repairable.delete(i);
  return { ...result, models, personal: current.personal };
}
// Closing Auto Generate cancels a check that is still running, even if it is opened again right away.
let checking=0;
const repairable=new Set();
function programOf(p){
  const show=score(timeline(session.track.duration,p,session.analysis.env),session.analysis);
  show.impacts=songDrops();
  return show;
}
export const songDrops=()=>(session.master.musicSections||session.analysis?.map?.cues||[]).filter(q=>q.label==="Drop").map(q=>q.start);
async function generateShow() {
  $("generate").disabled = true;
  $("planError").textContent="";
  const mine=++checking,stopped=()=>{if(mine!==checking)throw Object.assign(Error("Generation canceled."),{canceled:true})};
  try {
    await readGeneration();
    stopped();
    const current = saveDesign();
    const plans = [0,1,2].map(i=>makePlan(i,current));

    if (
      plans.some(
        (p) =>
          p.clips.length > 1500 ||
          p.arrangement.length >
            Math.min(1000, Math.floor(50000 / session.active.length)),
      )
    ) {
      $("planError").textContent =
        "Too many cuts or layers. Choose longer blocks or turn off coordinated prop layers.";
      return;
    }
    const label=$("generate").textContent,blocked=new Set(activeRule()?.blocked||[]);
    try{
      // Shows that keep locked or protected parts are checked on request, once every prop has its own program.
      for(const [i,p] of plans.entries())if(repairable.has(i)){
        const rows=await checkTake(p,programOf,session.active,session.analysis,paint,{blocked,
          tick:x=>{stopped();$("generate").textContent="Checking version "+(i+1)+" of 3 · "+Math.round(100*x)+"%"}});
        p.check={rows,context:checkContext(true)};
      }
      stopped();
    }finally{$("generate").textContent=label}
    archiveSession();
    previousDesign = structuredClone(saveDesign());

    session.versions = plans.map((plan) => ({
      ...plan,
      animation: !!session.silent,
      duration: session.track.duration,
    }));
    session.currentTake = -1;
    $("composer").close();
    $("takes").hidden = $("uncompose").hidden = false;
    session.cursor = 0;
    chooseTake(0);
  } catch (e) {
    if(e.canceled)return;
    $("planError").textContent = e.message;
    info(e.message);
  } finally {
    $("generate").disabled = false;
  }
}
function buildTake(take) {
  const styleName = $("autoStyle").value;
  const custom = $("myRotation").checked;
  const [basePalette, , bars, effects] = custom
      ? [session.master.palette, 0, session.master.bars, session.master.effects]
      : presets[styleName],
    power = +$("power").value;
  const fixed = $("paletteMode").value === "single",
    palette = fixed ? fixedPalette : basePalette;
  const pace = [1, 1.7, 0.62][take];
  const soft = (name) =>
    ["Christmas Eve", "Midnight Snow", "Classic", "Winter", "Glacier", "Orchestral", "Noir"].includes(name);
  const gentle = soft(styleName);
  const plan = {
    musicSections: session.master.musicSections,
    manual: false,
    style: styleName,
    palette,
    bars,
    colors: [...(custom && !fixed ? session.master.colors : palettes[palette])],
    intensity: power,
    hitMix: hitMixers.autoHits.read(),
    dynamics: +$("contrast").value,
    effects: effects.slice(),
    tones: custom && !fixed ? structuredClone(session.master.tones) : {},
    clips: [],
    auto: false,
    cycle: false,
    fade: session.master.fade,
    masterFade: session.master.masterFade,
    edits: {},
    bpm: session.master.bpm,
    offset: session.master.offset,
  };
  const draft = timeline(session.track.duration, plan, session.analysis.env);
  plan.sectionPlan = styleSettings();
  const sourceCues=session.master.musicSections||session.analysis.map?.cues||session.masterShow.sections;
  if(!styleRows.length||styleRows.at(-1).end!==draft.frames)throw Error("The song changed. Reopen Auto Generate once the waveform is ready.");
  // A prior take may have snapped automatic boundaries to sound cues.
  // Pair by section before splitting so regenerating cannot create slivers.
  const gridRows=plan.sectionPlan.grid==="0"&&sourceCues.length===styleRows.length
    ? styleRows.map((r,i)=>({...r,start:sourceCues[i].start,end:sourceCues[i].end}))
    : styleRows;
  const cues = splitCues(sourceCues, gridRows);
  if (followsMusic(plan)) return followTake(plan, cues, draft, take, new Set(activeRule()?.blocked || []));
  if ($("method").value !== "quick" || (styleName==="Christmas Eve"&&!custom&&!$("favEffects").checked)) return direct(plan, cues, draft, take);
  // Keep the actual impact frame, even when the tempo estimate is half-time.
  const byPart = {
    Drop: gentle ? [2, 54] : [10, 15],
    Build: gentle ? [52, 67] : [28, 55, 69],
    Chorus: gentle ? [0, 5, 18] : [7, 54, 58, 56],
    Break: gentle ? [9, 1, 5] : [1, 67, 5],
    Intro: [5, 0],
  };
  plan.arrangement = [];
  let last = -1,
    impacts = 0;
  const limit = Math.min(1000, Math.floor(50000 / session.active.length));

  for (const [section, q] of cues.entries()) {
    const { pick, style } = q.part;
    const gentle = soft(style || styleName);
    const rotation = style ? presets[style][3] : effects;
    const normalLength = Math.max(
      4 * draft.step * (style ? presets[style][2] : bars) * pace,
      draft.frames / Math.max(1, limit * 0.65),
    );
    const loud = q.label === "Chorus",
      quiet = q.label === "Break";
    const length = normalLength * (quiet ? 1.65 : loud && !gentle ? 0.72 : 1);
    const count =
      q.label === "Drop"
        ? 1
        : Math.max(1, Math.round((q.end - q.start) / length));
    for (let k = 0; k < count; k++) {
      const i = plan.arrangement.length;
      const aim = q.start + Math.round(((q.end - q.start) * (k + 1)) / count);
      const room = Math.floor((q.end-q.start)/count*.4);
      const end = k+1===count ? q.end : alignCut(aim,aim-room,aim+room,draft.step);
      const profile = !custom && profiles[style || styleName];
      const choices = profile
        ? (["Break","Intro"].includes(q.label) ? profile.quiet : loud ? profile.peak : rotation)
        : style
        ? rotation
        : custom
          ? effects
          : take === 1
            ? {
                Drop: [54, 2],
                Build: [52, 67],
                Chorus: [0, 7, 30],
                Break: [5, 9, 67],
                Intro: [1, 5],
              }[q.label] || effects
            : take === 2
              ? {
                  Drop: [15, 10],
                  Build: [69, 58, 55],
                  Chorus: [73, 57, 62, 49],
                  Break: [1, 68],
                  Intro: [4, 3],
                }[q.label] || effects
              : byPart[q.label] || effects;
      let effect = choices[(i + take) % choices.length];
      if (q.label === "Drop") effect = choices[impacts++ % choices.length];
      else if ((loud && i % 2 === 0) || q.label === "Verse")
        effect = rotation[(i + take) % rotation.length];
      if (effect === last)
        effect =
          choices.find((x) => x !== last) ??
          rotation.find((x) => x !== last) ??
          effect;
      const speed =
        quiet || take === 1
          ? 0.5
          : style && gentle
            ? take === 2
              ? 1
              : 0.5
            : take === 2
              ? loud
                ? 2
                : 1.5
              : q.label === "Build" && !gentle
                ? 1.5
                : 1;
      plan.arrangement.push({
        end,
        source: i,
        look: style || styleName,
        edit: { effect, palette: pick || palette, inherit: !pick, speed },
      });
      last = effect;
    }
  }
  // Only merge within a cue so that every requested style boundary survives.
  if (plan.arrangement.length > limit) {
    const importance = new Set(cues.map((q) => q.start));
    const remove = new Set(
      plan.arrangement
        .slice(0, -1)
        .map((s, i) => ({
          i,
          weight:
            (importance.has(s.end) ? 1e7 : 0) +
            s.end -
            (plan.arrangement[i - 1]?.end || 0),
        }))
        .filter((x) => x.weight < 1e7)
        .sort((a, b) => a.weight - b.weight)
        .slice(0, plan.arrangement.length - limit)
        .map((s) => s.i),
    );
    plan.arrangement = plan.arrangement.filter((s, i) => !remove.has(i));
  }
  const parts = $("parts").checked;
  let layerPalette;
  const add = (
    start,
    end,
    target,
    effect,
    opacity,
    speed,
    lane,
    elapsed = 0,
  ) => {
    if (start >= end || !session.active.some((m) => matches(m, target))) return;
    if (take === 1) {
      if (lane > 1 && target === "Props") return;
      opacity = Math.round(opacity * 0.76);
      speed = 0.5;
    } else if (take === 2) {
      speed = Math.min(4, speed * 2);
      opacity = Math.min(100, opacity + 10);
    }
    plan.clips.push({
      start,
      end,
      target,
      effect,
      elapsed,
      pick: layerPalette,
      opacity,
      speed,
      blend: "Screen",
      lane,
    });
  };
  for (const [i, q] of cues.entries()) {
    if (plan.clips.length > 1500) break;
    const { start, end, label, part, origin } = q;
    const gentle = soft(part.style || styleName);
    layerPalette = part.pick;
    const accent = (a, b, ...args) =>
      add(
        Math.max(start, a),
        Math.min(end, b),
        ...args,
        Math.max(0, start - a),
      );
    if (take === 2 && ["Chorus", "Drop"].includes(label))
      add(start, end, "All", label === "Drop" ? 62 : 56, 46, 1, 7);
    if (label === "Drop") {
      const tail = Math.min(
        origin.end,
        origin.start + Math.round(2 * draft.step),
      );
      accent(origin.start, tail, "All", gentle ? 54 : 2, 98, 1, 1);
      accent(tail, origin.end, "All", gentle ? 0 : 54, 76, 1, 1);
    }
    if (label === "Build") {
      const mid = Math.round((origin.start + origin.end) / 2);
      const lastBeat = Math.max(mid, origin.end - Math.round(draft.step));
      accent(origin.start, mid, "All", gentle ? 52 : 55, 40, 0.5, 1);
      accent(mid, lastBeat, "All", gentle ? 54 : 55, 68, gentle ? 1 : 2, 1);
      accent(
        lastBeat,
        origin.end,
        "All",
        gentle ? 52 : 55,
        88,
        gentle ? 1.5 : 4,
        1,
      );
    }
    if (!parts) continue;
    const j = i + take;
    const loud = ["Chorus", "Drop", "Build"].includes(label);
    if ((part.style || styleName) === "Snow Globe") {
      const pair = {
        Intro: [74, 83],
        Verse: [77, 78],
        Break: [83, 74],
        Build: [80, 76],
        Drop: [79, 75],
        Chorus: [82, 81],
      }[label] || [74, 83];
      const calm = label === "Intro" || label === "Break";
      const motif = pair[j % 2];
      const alternate = pair[1 - (j % 2)];
      for (const [role, effect, lane] of [
        ["Tree 360", motif, 2],
        ["Tree 180", alternate, 3],
      ]) {
        const count = plan.clips.length;
        add(start, end, role, effect, 100, calm ? 0.5 : 1, lane);
        if (plan.clips.length > count)
          Object.assign(plan.clips.at(-1), {
            blend: "Replace",
            opacity: 100,
            fades: {
              rise: calm ? 12 : 0,
              fall: calm ? 12 : 0,
              curve: "smooth",
            },
          });
      }
      if (loud) {
        add(start, end, "Matrix", 43, 75, 1, 4);
        add(start, end, "Props", 44, 80, 1, 5);
      }
      continue;
    }
    if (label === "Break" || label === "Intro") continue;
    // Coordinated signatures for explicitly assigned styles.
    const signature = {
      Classic: [17, 25, 11, 43],
      Winter: [20, 27, 9, 44],
      Glacier: [18, 28, 41, 42],
      Cosmic: [18, 30, 40, 47],
      Rave: [19, 29, 33, 48],
      Studio: [22, 28, 58, 46],
      Noir: [21, 26, 67, 47],
      Orchestral: [23, 30, 52, 43],
      Synthwave: [16, 31, 34, 49],
      Disco: [19, 24, 59, 44],
      Broadway: [21, 27, 66, 45],
      Carnival: [22, 25, 49, 46],
    }[part.style];
    if (signature) {
      ["Tree 360", "Tree 180", "Matrix", "Props"].forEach((target, k) =>
        add(
          start,
          end,
          target,
          signature[k],
          loud ? 84 : 48,
          gentle ? 0.5 : 1,
          k + 2,
        ),
      );
    } else {
      add(
        start,
        end,
        "Tree 360",
        (gentle ? [18, 17, 0] : [16, 19, 22, 20])[j % (gentle ? 3 : 4)],
        loud ? 81 : 44,
        gentle ? 0.5 : 1,
        2,
      );
      add(
        start,
        end,
        "Tree 180",
        [24, 25, 26, 28][j % 4],
        loud ? 80 : 43,
        gentle ? 0.5 : 1,
        3,
      );
      add(
        start,
        end,
        "Matrix",
        (gentle ? [11, 41, 13] : [58, 59, 33, 63])[j % (gentle ? 3 : 4)],
        loud ? 97 : 60,
        1,
        4,
      );
      add(
        start,
        end,
        "Props",
        [42, 43, 44, 45, 47][j % 5],
        loud ? 88 : 49,
        gentle ? 0.5 : 1,
        5,
      );
    }
    if (loud)
      add(
        start,
        end,
        "Outline",
        label === "Drop" ? 54 : i % 2 ? 50 : 51,
        label === "Drop" ? 98 : 63,
        1,
        6,
      );
  }
  return plan;
}
async function sendProject(id, path) {
  session.pendingSend = { id, path };
  $("message").textContent =
    "Rendering and waiting for xLights to open. Large layouts can take a minute or more. Please check for startup prompts…";
  $("modes").hidden = $("playOption").hidden = true;
  const res = await post(
    "deliver",
    JSON.stringify({
      play: $("autoplay").checked,
      prior: session.priorPreview,
    }),
    id,
  );
  session.priorPreview = res.preview;
  session.pendingSend = null;
  $("send").textContent = "Update in xLights ↗";
  $("message").textContent = res.note + "\n" + path;
  $("create").hidden = true;
  info("Rendered in xLights · " + session.latestTitle);
}
import { setupDirector, openDirector, addSparkleEnding, direct, followTake, followsMusic, scoreInstruments, alignCut } from "./director.js";

import { activeRule } from "./rules.js";
import { findXlights } from "./settings.js";
function setupConductor() {
  setupDirector();
  workspace=setupComposer({
    start:generationStart, rows:()=>styleRows, fixed:()=>fixedPalette,
    setFixed:n=>{if(Object.hasOwn(palettes,n))fixedPalette=n},
    refresh:previewPalettes,loadGrid,
    preview:async()=>{await readGeneration(true);return makePlan(0,saveDesign())}
  });
  $("layout").onclick = () => {
    $("connection").textContent =
      "Import the show folder last saved in xLights, or choose another saved layout. To correct wiring or positions, edit and save in xLights, then refresh here.";
    $("connect").showModal();
  };
  $("dismiss").onclick = () => $("connect").close();
  $("lastShow").onclick = () => connectShow("last");
  $("browseShow").onclick = () => connectShow("browse");
  $("refresh").onclick = () => connectShow("refresh");
  $("composer").addEventListener("close",()=>{checking++});
  $("camera").onclick = () => {
    session.fit = !session.fit;
    projectLayout();
    draw();
  };
  $("offline").onclick = () => {
    $("connect").close();
    $("xml").click();
  };
  $("send").onclick = async () => {
    if (!session.connection) {
      $("layout").click();
      $("connection").textContent =
        "Select the matching saved xLights show to enable rendering. XML-only import cannot identify a show folder.";
      return;
    }
    if (!session.connection.installed) {
      try { if (!(await findXlights())) return; }
      catch (e) { return info(e.message); }
    }
    if (!session.song && !session.silent) {
      info("Choose your song before sending.");
      $("music").click();
      return;
    }
    openExport(true);
  };
  for(const label of Object.keys(categories))$("showCategory").add(new Option(label,label));
  function showProfiles(category, selected){
    $("showCategory").value=category;
    $("autoStyle").replaceChildren(...categories[category].map(key=>new Option(profileLabel(key),key)));
    if(selected)$("autoStyle").value=selected;
  }
  $("showCategory").onchange=()=>{
    showProfiles($("showCategory").value);
    previewPalettes();
  };
  optionSelect("takes", ["A · Balanced", "B · Flow", "C · High energy"]);
  $("takes").onchange = () => chooseTake($("takes").selectedIndex);
  $("myRotation").onchange = previewPalettes;
  $("styleGrid").onchange = loadGrid;
  $("suggestStyles").onclick = suggestStyles;
  $("resetStyles").onclick = () => {
    for (const row of styleRows) delete row.style;
    previewPalettes();
  };
  $("paletteMode").onchange = $("autoStyle").onchange = previewPalettes;
  $("contrast").oninput = () =>
    ($("contrastVal").value = $("contrast").value + "%");
  $("power").oninput = () => ($("powerVal").value = $("power").value + "%");
  $("compose").onclick = () => {
    prepareRange();
    stop();
    showProfiles(categoryOf(session.master.style) || "Christmas",session.master.style);
    $("power").value = session.master.intensity;
    $("power").oninput();
    hitMixers.autoHits.set(session.master.hitMix);
    $("contrast").value = session.master.dynamics ?? 85;
    $("contrast").oninput();
    const count = (t) =>
      session.masterShow.sections.filter((c) => c.label === t).length;
    $("musicSummary").textContent =
      session.master.bpm +
      " BPM · " +
      ["Build", "Drop", "Break"]
        .map(
          (t) => count(t) + " " + t.toLowerCase() + (count(t) === 1 ? "" : "s"),
        )
        .join(" · ");
    if (session.silent)
      $("musicSummary").textContent =
        "Animation · " +
        session.track.duration +
        " seconds · " +
        session.master.bpm +
        " BPM";
    $("planError").textContent = "";
    openStyleGrid();
    openDirector();
    $("composer").showModal();
    workspace.open();
  };
  $("uncompose").onclick = () => {
    if (previousDesign) {
      archiveSession();
      restoreDesign(previousDesign);
      resetGeneration();
    }
  };
  $("generate").onclick = generateShow;
  $("cancelCompose").onclick = () => $("composer").close();
  post("status", "")
    .then((s) => {
      if (s.windows === false) {
        $("send").hidden = true;
        $("mode").querySelector('option[value="fseq"]')?.remove();
      }
      $("lastShow").hidden = !s.saved;
      $("browseShow").hidden = s.windows === false;
      if (session.demo && s.saved)
        $("linkStatus").textContent = "Demo · Import your xLights layout below";
    })
    .catch(() => {});
}

export {
  projectLayout,
  sendProject,
  useLayout,
  resetGeneration,
  savedView,
  rotate3,
  setupConductor,
  palettePlan,
  sectionGrid,
  splitCues,
};
