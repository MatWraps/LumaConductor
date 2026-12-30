import { checkXlights } from "./settings.js";
import { register, inspector } from "./workbench.js";
import { restoreAnimation } from "./app.js";
import { paletteMenu } from "./picker.js";
import { controls, fitFade } from "./fades.js";
import { session } from "./session.js";
import { descriptor } from "./library.js";
import {
  validateTrack,
  remember,
  storeLayer,
  removeLayer,
  setupTimeline,
} from "./timeline.js";
import { validMix, matches } from "./motion.js";
import { isReveal } from "./signature.js";
import { fx, palettes, abs, banks, limitLights } from "./engine.js";
import {
  restorePropSettings,
  clearSelection,
  selectProp,
} from "./selection.js";
import {
  $,
  mapLayout,
  info,
  update,
  stop,
  hitMixers,
  optionSelect,
  button,
  draw,
} from "./app.js";
import { setupConductor } from "./conductor.js";

let bank = "Show",
  editID = -1,
  custom = null;
const roles = [
  "All",
  "Trees",
  "Tree 360",
  "Tree 180",
  "Matrix",
  "Props",
  "Snowflake",
  "Coro",
  "Outline",
];
const blends = ["Screen", "Add", "Max", "Replace"];
function saveDesign() {
  const referenced = JSON.stringify([
    session.master,
    session.layout.models.map((m) => m.settings),
  ]);
  return {
    ...session.master,
    version: 5,
    personal: Object.fromEntries(
      Object.entries(palettes).filter(
        ([n]) =>
          n.startsWith("My · ") && referenced.includes(JSON.stringify(n)),
      ),
    ),
    animation: !!session.silent,
    mediaName: session.silent
      ? undefined
      : session.song?.name || "Neon Drift · Demo",
    duration: session.track.duration,
    models: session.layout.models.map((m) => ({
      name: m.name,
      role: m.role,
      enabled: m.enabled,
      protected: !!m.protected,
      ...descriptor(m),
      settings: m.settings || {},
    })),
  };
}
function restoreDesign(d) {
  register(d.personal);
  const valid = (c) =>
    Array.isArray(c) &&
    c.length === 5 &&
    c.every((h) => typeof h === "string" && /^#[a-f0-9]{6}$/i.test(h));
  if (d.manual != null && typeof d.manual !== "boolean")
    throw Error("Invalid design mode.");
  if (
    d.dynamics != null &&
    (!Number.isFinite(d.dynamics) || d.dynamics < 0 || d.dynamics > 100)
  )
    throw Error("Invalid dynamics.");
  validateTrack(d);
  const clips = d.clips || [];
  if (
    Object.values(d.edits || {}).some(
      (e) => typeof e.palette !== "string" || (e.custom && !valid(e.custom)),
    )
  )
    throw Error("Invalid scene colors.");
  if (
    !Array.isArray(clips) ||
    clips.length > 1500 ||
    clips.some(
      (c) =>
        (c.hitMix != null && !validMix(c.hitMix)) ||
        (c.except !== undefined &&
          (!Array.isArray(c.except) ||
            !c.except.every((x) => typeof x === "string"))) ||
        !Number.isInteger(c.start) ||
        !Number.isInteger(c.end) ||
        c.start < 0 ||
        c.end <= c.start ||
        c.end > 72000 ||
        !Number.isInteger(c.effect) ||
        !fx[c.effect] ||
        !blends.includes(c.blend) ||
        typeof c.target !== "string" ||
        !Number.isInteger(c.lane) ||
        c.lane < 1 ||
        c.lane > 1500 ||
        !Number.isFinite(c.speed) ||
        c.speed < 0.1 ||
        c.speed > 4 ||
        !(c.opacity > 0 && c.opacity <= 100) ||
        (c.custom && !valid(c.custom)) ||
        (c.pick && !Object.hasOwn(palettes, c.pick)),
    ) ||
    !Object.values(d.tones || {}).every(valid)
  )
    throw Error("Invalid layers or colors.");
  const models = session.layout.models.map((m) => {
    const entry =
      Array.isArray(d.models) && d.models.find((e) => e.name === m.name);
    if (!entry) return null;
    if (!roles.includes(entry.role)) throw Error("Invalid model role.");
    return { ...entry, apply: restorePropSettings(m, entry) };
  });
  if (
    models.some((e, i) => (e ? e.enabled : session.layout.models[i].enabled))
  ) {
    models.forEach((e, i) => {
      if (e) {
        const m = session.layout.models[i];
        e.apply();
        m.role = e.role;
        m.enabled = e.enabled;
        m.protected = !!e.protected;
      }
    });
    session.layout.over = limitLights(session.layout.models);
  }
  restoreAnimation(d);
  if (d.duration && abs(d.duration - session.track.duration) < 0.05) {
    $("bpm").value = d.bpm;
    $("offset").value = d.offset;
  }
  clearSelection();
  session.cfg = { ...d, tones: { ...d.tones }, clips };
  delete session.cfg.models;
  delete session.cfg.personal;
  if (
    d.duration &&
    Math.ceil(d.duration * 40) !== Math.ceil(session.track.duration * 40)
  )
    delete session.cfg.musicSections;
  delete session.cfg.duration;
  session.master = session.cfg;
  session.historyStack = [];
  mapLayout();
  selectProp(null);
  info(
    "Design loaded · " +
      models.filter(Boolean).length +
      " prop settings matched.",
  );
}
function swatches(id, colors, change) {
  $(id).replaceChildren(
    ...colors.map((hex, i) => {
      const el = document.createElement("input");
      el.type = "color";
      el.value = hex;
      el.title = i === 4 ? "Highlight" : "Color " + (i + 1);
      el.oninput = () => change(i, el.value);
      return el;
    }),
  );
}
function colorsUI() {
  const id = $("scope").selectedIndex - 1;
  const colors =
    id < 0 ? session.cfg.colors : session.cfg.tones?.[id] || session.cfg.colors;
  $("inherit").hidden = id < 0 || !session.cfg.tones?.[id];
  $("palette").value =
    (id < 0 && palettes[session.cfg.palette]?.join() === colors.join()
      ? session.cfg.palette
      : Object.keys(palettes).find(
          (n) => palettes[n].join() === colors.join(),
        )) || "Custom";
  swatches("colors", colors, (i, val) => {
    const copy = (
      id < 0
        ? session.cfg.colors
        : session.cfg.tones?.[id] || session.cfg.colors
    ).slice();
    copy[i] = val;
    if (id < 0) session.cfg.colors = copy;
    else {
      session.cfg.tones[id] = copy;
      $("inherit").hidden = false;
    }
    $("palette").value = "Custom";
    update();
  });
}
function bankIds(key) {
  const ids=[],ranges=banks[key];
  for(let range=0;range<ranges.length;range+=2)
    for(let i=ranges[range];i<ranges[range+1];i++)ids.push(i);
  return ids;
}
function selectBank(key) {
  $("findFx").value = "";
  $("emptyFx").hidden = true;
  $("only").disabled = false;
  bank = key;
  const visible = new Set(bankIds(key));
  Array.from($("banks").children).forEach((b) =>
    b.setAttribute("aria-pressed", b.textContent === key),
  );
  Array.from($("effects").children).forEach(
    (b, i) => (b.hidden = !visible.has(i)),
  );
}
function snap(f) {
  if ($("snap").checked) {
    if ($("snapKind").value === "Edges") {
      const edges = [
        0,
        ...session.show.scenes.map((q) => q.end),
        ...session.show.clips.flatMap((c) => [c.start, c.end]),
      ];
      const best = edges.reduce((a, b) =>
        Math.abs(b - f) < Math.abs(a - f) ? b : a,
      );
      return Math.abs(best - f) <=
        (session.show.frames * 9) / Math.max(1, $("tracks").clientWidth)
        ? best
        : Math.round(f);
    }
    if (session.show.phase) {
      const bars=$("snapKind").value==="Bar";
      let closest=f<session.show.frames/2?0:session.show.frames;
      for(const beat of session.show.beats){
        if(bars && beat.label!=="1")continue;
        if(Math.abs(beat.start-f)<Math.abs(closest-f))closest=beat.start;
      }
      return closest;
    }
    if ($("snapKind").value === "Bar") {
      const size = session.show.step * 4;
      return Math.round(
        session.show.offset +
          Math.round((f - session.show.offset) / size) * size,
      );
    }
  }
  return $("snap").checked
    ? Math.round(
        session.show.offset +
          Math.round((f - session.show.offset) / session.show.step) *
            session.show.step,
      )
    : Math.round(f);
}
function freeLane(clip, ignore = -1) {
  let i = 1;
  while (
    session.cfg.clips.some(
      (c, k) =>
        k !== ignore &&
        c.lane === i &&
        c.start < clip.end &&
        c.end > clip.start,
    )
  )
    i++;
  return i;
}
function layerColors() {
  const i = $("layerFx").selectedIndex;
  $("revealHelp").hidden=!isReveal(i);
  const colors =
    custom ||
    palettes[$("layerPalette").value] ||
    session.cfg.tones[i] ||
    session.cfg.colors;
  swatches("layerColors", colors, (j, val) => {
    custom ??= colors.slice();
    custom[j] = val;
    $("layerPalette").value = "Custom";
  });
}
import {describeScope} from "./arrange.js";
function layerEditor(id = -1, fromClip = null) {
  stop();
  editID = id;
  const c = fromClip || session.cfg.clips[id],
    frame = Math.min(session.show.frames - 1, Math.floor(session.cursor * 40));
  const s = session.show.scenes[session.show.lookup[frame]];
  session.dialogClip = c;
  hitMixers.layerHits.set(c?.hitMix);
  $("layerTitle").textContent = c ? "Edit layer" : "Add layer";
  $("remove").hidden = $("copy").hidden = !c;
  $("layerFx").selectedIndex =
    c?.effect ?? (bank === "Show" ? 10 : banks[bank][0]);
  optionSelect("target", [
    ...roles,
    ...session.active.map((m) => "@" + m.name),
  ]);
  $("target").value =
    (session.selected ? "@" + session.selected.name : null) || c?.target ||
    {
      "Mega trees": "Trees",
      "360°": "Trees",
      "180°": "Trees",
      Panels: "Matrix",
      Coro: "Props",
    }[bank] ||
    "All";
  if (!$("target").value) $("target").value = "All";
  $("from").value = (c?.start ?? s.start) / 40;
  $("until").value = Math.min(c?.end ?? s.end, session.show.frames) / 40;
  $("blend").value = c?.blend || (bank === "Mega trees" ? "Replace" : "Screen");
  motionSpeed("speed", c?.speed, "layerFx", () =>
    Math.max(0, Math.round(($("until").value - $("from").value) * 40)),
  );
  $("strength").value = c?.opacity || (bank === "Mega trees" ? 100 : 85);
  $("strength").oninput();
  custom = c?.custom?.slice() || null;
  $("layerPalette").value = custom ? "Custom" : c?.pick || "Inherit";
  $("hint").textContent = "Change a swatch to give this clip its own colors.";
  layerColors();
  controls(
    "layerFades",
    c?.fades,
    Math.round(($("until").value - $("from").value) * 40),
  );
  const resizeFades = () => {
    $("speed").oninput();
    const length = Math.round(($("until").value - $("from").value) * 40);
    if (length > 0) controls("layerFades", $("layerFades").readFade(), length);
  };
  $("until").onchange = $("from").onchange = resizeFades;
  inspector("layerParams", "layerFx", c);
  const refreshScope=()=>{
    const target=$("target").value;
    const prior=c?.target===target;
    describeScope("layerImpact",{c:session.selected&&c?c:{...c,target,except:prior?c.except:[]}});
    if(!session.selected && c && !prior){
      const removed=session.active.filter(m=>matches(m,c.target)&&!c.except?.includes(m.name)&&!matches(m,target));
      if(removed.length)$("layerImpact").textContent+=" · Removes this layer from "+removed.map(m=>m.name).join(", ");
    }
  };
  $("target").onchange=refreshScope;
  refreshScope();
  $("layer").showModal();
}
function commit(copy = false) {
  const start = Math.round($("from").value * 40),
    end = Math.round($("until").value * 40);
  const target = session.selected
    ? "@" + session.selected.name
    : $("target").value;
  if (start < 0 || end <= start || end > session.show.frames)
    return ($("hint").textContent =
      "Choose times inside the song, with the end after the start.");
  if (!session.active.some((m) => matches(m, target)))
    return ($("hint").textContent =
      "No enabled props match this target. Choose another target or change a model role.");
  const c = {
    start,
    end,
    effect: $("layerFx").selectedIndex,
    ...$("layerParams").read(),
    locked: !copy && session.dialogClip?.locked,
    fades: fitFade($("layerFades").readFade(), end - start),
    opacity: +$("strength").value,
    speed: +$("speed").value,
    blend: $("blend").value,
    target,
    custom,
    trimBefore: session.dialogClip?.trimBefore,
    trimAfter: session.dialogClip?.trimAfter,
    elapsed: session.dialogClip?.elapsed,
    hitMix: hitMixers.layerHits.read(),
    pick: palettes[$("layerPalette").value] ? $("layerPalette").value : null,
  };
  if (copy && end * 2 - start <= session.show.frames) {
    c.start = end;
    c.end = end * 2 - start;
  }
  remember();
  storeLayer(copy ? null : session.dialogClip, c);
  session.dialogClip = null;
  session.cursor = (c.start + Math.min(16, (c.end - c.start) / 2)) / 40;
  $("layer").close();
  update();
}
function modeNote() {
  if (!session.sendMode) {
    const fseq = $("mode").value === "fseq";
    if (fseq && session.connection && !session.connection.installed)
      checkXlights().then((found) => found && modeNote()).catch(() => {});
    $("create").disabled = fseq && !session.connection?.installed;
    $("create").textContent = fseq ? "Render FSEQ" : "Create sequence";
    if (!$("modes").hidden)
      $("message").textContent = fseq
        ? "Uses the linked show folder. No playback or output to lights."
        : "Open the XSQ with the matching layout, then Render All in xLights.";
    if (fseq) {
      $("note").textContent = session.connection?.installed
        ? "Renders the exact preview with local xLights. Keeps the XSQ alongside the FSEQ."
        : session.connection
        ? "xLights was not found. Open Settings, go to xLights, click Browse and choose xLights.exe."
        : "Needs a linked layout. Use Layout > Choose show or Import last xLights show instead of offline XML.";
      return;
    }
  }
  if ($("mode").value === "split") {
    $("note").textContent =
      "Creates " +
      session.active.length * session.masterShow.scenes.length +
      " RGB files. Use this for separate scene clips in xLights. Large projects can take longer to open.";
    return;
  }
  $("note").textContent =
    $("mode").value === "native"
      ? "Editable approximates motion, fades and blends. Custom keyframes require Exact or FSEQ. Choose Exact to preserve the preview."
      : "One RGB file per prop for quicker loading. Scene timing marks stay available. Keep the Clips folder beside the XSQ.";
}
function setupStudio() {
  optionSelect("scope", ["Whole show", ...fx.map((n) => "Effect · " + n)]);
  $("palette").add(new Option("Custom", "Custom"));
  $("palette").lastChild.disabled = true;
  $("scope").onchange = colorsUI;
  $("palette").onchange = () => {
    const n = $("palette").value,
      i = $("scope").selectedIndex - 1;
    if (i < 0) {
      session.cfg.palette = n;
      session.cfg.preferredPalette = n;
      session.cfg.colors = palettes[n].slice();
    } else session.cfg.tones[i] = palettes[n].slice();
    colorsUI();
    update();
  };
  $("inherit").onclick = () => {
    delete session.cfg.tones[$("scope").selectedIndex - 1];
    colorsUI();
    update();
  };
  $("banks").append(
    ...Object.keys(banks).map((k) => button(k, () => selectBank(k))),
  );
  selectBank(bank);
  $("only").onclick = () => {
    session.cfg.effects = bankIds(bank);
    update();
  };
  $("auto").onchange = () => {
    session.cfg.auto = $("auto").checked;
    update();
  };
  setupWorkspace();
  $("addLayer").onclick = () => layerEditor();
  optionSelect("layerFx", fx);
  optionSelect("blend", blends);

  paletteMenu("layerPalette", true);
  $("layerPalette").lastChild.disabled = true;
  $("layerFx").onchange = ()=>{
    if(isReveal($("layerFx").selectedIndex)){
      $("strength").value=100;
      $("strength").oninput?.();
    }
    layerColors();
  };
  $("layerPalette").onchange = () => {
    custom = null;
    layerColors();
  };
  $("strength").oninput = () =>
    ($("strengthVal").value = $("strength").value + "%");
  $("cancelLayer").onclick = () => $("layer").close();
  $("commit").onclick = () => commit();
  $("copy").onclick = () => commit(true);
  $("remove").onclick = () => {
    remember();
    removeLayer(session.dialogClip);
    $("layer").close();
    session.dialogClip = null;
    update();
  };
  $("fill").onclick = () => {
    $("from").value = 0;
    $("until").value = session.show.frames / 40;
    $("until").onchange();
  };
  setupTimeline();
  $("mode").onchange = modeNote;
  setupConductor();
}

// At least 40 pixels a second at full zoom, however long the song is.
const zoomLimit = () => Math.max(16, (40 * (session.track?.duration || 0)) / Math.max(1, $("scroll").clientWidth));
function zoomWidth() {
  $("tracks").style.width = session.zoom * 100 + "%";
  $("zoom").textContent = +session.zoom.toFixed(2) + "×";
  $("less").disabled = session.zoom <= 1;
  $("more").disabled = session.zoom >= zoomLimit();
}
function setupWorkspace() {
  const tabs = [...document.querySelectorAll(".panelTabs button")];
  for (const tab of tabs)
    tab.onclick = () => {
      for (const b of tabs) {
        b.setAttribute("aria-pressed", b === tab);
        $(b.getAttribute("aria-controls")).hidden = b !== tab;
      }
      document.querySelector("aside").scrollTop = 0;
    };
  $("findFx").oninput = () => {
    const query = $("findFx").value.trim().toLowerCase();
    if (!query) {
      selectBank(bank);
      return;
    }
    $("only").disabled = true;
    for (const b of $("banks").children)
      b.setAttribute("aria-pressed", "false");
    let count = 0;
    for (const b of $("effects").children) {
      b.hidden = !b.textContent.toLowerCase().includes(query);
      if (!b.hidden) count++;
    }
    $("emptyFx").hidden = count !== 0;
  };
  const sc = $("scroll"),
    tracks = $("tracks");
  function manual() {
    if (session.playing && $("follow").checked) {
      $("follow").checked = false;
      info("Manual timeline view · Check Follow to return to playback.");
    }
  }
  function magnify(value, x) {
    const next = Math.max(1, Math.min(zoomLimit(), value));
    if (next === session.zoom) return;
    const fraction =
      x == null
        ? session.cursor / session.track.duration
        : (sc.scrollLeft + x) / tracks.clientWidth;
    if (x != null) manual();
    session.zoom = next;
    zoomWidth();
    sc.scrollLeft = fraction * tracks.clientWidth - (x ?? sc.clientWidth / 2);
    draw();
  }
  $("less").onclick = () => magnify(session.zoom / 2);
  $("more").onclick = () => magnify(session.zoom * 2);
  $("zoom").onclick = () => magnify(1);
  $("follow").onchange = () => {
    if ($("follow").checked)
      sc.scrollLeft =
        (tracks.clientWidth * session.cursor) / session.track.duration -
        sc.clientWidth / 2;
  };
  document.querySelector(".deck").addEventListener(
    "wheel",
    (e) => {
      if (
        e.altKey ||
        session.rendering ||
        (!e.shiftKey && !e.ctrlKey && !e.metaKey)
      )
        return;
      const delta =
        Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      if (!delta) return;
      e.preventDefault();
      const pixels =
        delta *
        (e.deltaMode === 1 ? 24 : e.deltaMode === 2 ? sc.clientWidth : 1);
      if (e.ctrlKey || e.metaKey) {
        const x = Math.max(
          0,
          Math.min(sc.clientWidth, e.clientX - sc.getBoundingClientRect().left),
        );
        magnify(
          session.zoom *
            2 ** (-Math.sign(pixels) * Math.min(1, Math.abs(pixels) / 120)),
          x,
        );
      } else if (session.zoom > 1) {
        manual();
        sc.scrollLeft += pixels;
      }
    },
    { passive: false },
  );
}

export {
  colorsUI,
  modeNote,
  saveDesign,
  setupStudio,
  restoreDesign,
  roles,
  blends,
  freeLane,
  layerEditor,
  snap,
  zoomWidth,
};

export function motionSpeed(id, initial, effectId, duration) {
  const slider = $(id),
    box = slider.parentElement,
    fxSelect = $(effectId);
  const [half, normal, twice] = box.querySelectorAll("button");
  const hint = box.querySelector(".speedHint");
  function refresh() {
    const rate = Number(slider.value),
      effect = fxSelect.selectedIndex;
    const audio = effect >= 58 && effect <= 65;
    slider.disabled = normal.disabled = audio;
    half.disabled = audio || rate <= 0.1;
    twice.disabled = audio || rate >= 4;
    box.querySelector("output").textContent = audio ? "Live" : rate + "×";
    const cycles = (duration() * rate) / (2 * session.show.step);
    hint.textContent = audio
      ? "This effect follows the recording directly."
      : effect >= 50 && effect <= 57
        ? Number(cycles.toFixed(2)) +
          (effect === 57 ? " round trips" : " sweeps") +
          " over this clip"
        : "Speed changes motion only. Clip length stays fixed.";
  }
  function set(n) {
    slider.value = n;
    refresh();
  }
  half.onclick = () => set(+slider.value / 2);
  normal.onclick = () => set(1);
  twice.onclick = () => set(+slider.value * 2);
  slider.oninput = refresh;
  fxSelect.onchange = () => {
    if (id === "speed") layerColors();
    refresh();
  };
  set(initial ?? 1);
}
