import { session } from "./session.js";
import { score, validMix, matches } from "./motion.js";
import { timeline, fx, palettes, presets, clamp, abs } from "./engine.js";
import { $, info, sync, draw, button } from "./app.js";
import { resetHistory, validateTrack, bindPropStrip } from "./timeline.js";

// Editing is separate from the camera. Only explicitly changed properties
// override the master, and targeted clips live on the shared timeline.

let viewport = null,
  hovered = null,
  previousSelection;
import { trackMenu } from "./arrange.js";
const scopeKeys = [
  "style",
  "palette",
  "colors",
  "intensity",
  "dynamics",
  "hitMix",
  "bars",
  "effects",
  "auto",
  "tones",
  "cycle",
  "fade",
  "masterFade",
  "edits",
  "arrangement",
  "omit",
];
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function localConfig(m) {
  const local = structuredClone({
    ...session.master,
    clips: [],
    ...m.settings,
  });
  local.clips = session.master.clips;
  return local;
}
function compileShows() {
  if (!session.selected) session.master = session.cfg;
  else {
    session.master.clips = session.cfg.clips;
    session.master.bpm = session.cfg.bpm;
    session.master.offset = session.cfg.offset;
    const overrides = {};
    for (const k of scopeKeys)
      if (!same(session.cfg[k], session.master[k]))
        overrides[k] = structuredClone(
          session.cfg[k] ??
            (k === "masterFade"
              ? { rise: 0, fall: 24, curve: "linear" }
              : k === "dynamics"
                ? 0
                : k === "omit"
                  ? []
                  : k === "arrangement"
                    ? null
                    : {}),
        );
    session.selected.settings = overrides;
  }
  const build = (c) =>
    score(
      timeline(session.track.duration, c, session.analysis.env),
      session.analysis,
    );
  session.masterShow = build(session.master);
  for (const m of session.active) {
    m.program = Object.keys(m.settings || {}).length
      ? build(m === session.selected ? session.cfg : localConfig(m))
      : session.masterShow;
  }
  for (const m of session.active)
    m.program.local = m.program !== session.masterShow;
  session.show = session.selected?.program || session.masterShow;
}
function selectProp(m, solo = false) {
  session.selected = m || null;
  session.soloMode = !!session.selected && solo;
  hovered = null;
  session.cfg = session.selected
    ? localConfig(session.selected)
    : session.master;
  $("focusProp").selectedIndex = session.selected
    ? session.active.indexOf(session.selected) + 1
    : 0;
  $("scope").selectedIndex = 0;
  $("applyMode").selectedIndex = session.selected || session.cfg.manual ? 1 : 0;
  $("all").hidden = $("only").hidden =
    !!session.selected || !!session.cfg.manual;
  $("scope").options[0].text = session.selected ? "This prop" : "Whole show";
  $("heading").textContent = session.selected
    ? session.selected.name
    : "Show design";
  $("heading").title = $("heading").textContent;
  $("reset").textContent = session.selected ? "Use show" : "Reset";
  $("reset").title = session.selected
    ? "Clear prop design overrides. Keep layers and placement."
    : "Reset show style";
  $("clearProp").hidden = $("solo").hidden = !session.selected;
  $("solo").textContent = session.soloMode ? "Show house" : "Close-up";
  $("target").disabled =
    $("bpm").disabled =
    $("offset").disabled =
      !!session.selected;
  $("bpm").title = $("offset").title = session.selected
    ? "Click empty preview space to edit song timing"
    : "";
  document
    .querySelector(".stage")
    .classList.toggle("scoped", !!session.selected);
  resetHistory();
  info(
    session.selected
      ? "Editing " +
          session.selected.name +
          " · Click empty space for the whole show."
      : "Click a prop to edit its effects. Layout and wiring come from xLights.",
  );
  sync();
  if(!$("jumpProp").hidden && m){
    $("jumpProp").value=String(session.active.indexOf(m));
    $("jumpProp").onchange();
  }else $("scroll").scrollTop=0;
}
function clearSelection() {
  session.selected = null;
  session.soloMode = false;
  hovered = null;
  previousSelection = null;
  if (session.master) session.cfg = session.master;
}
function restorePropSettings(m, entry) {
  const settings = entry.settings || {},
    props = {};
  validateTrack(settings);
  for (const k of scopeKeys)
    if (Object.hasOwn(settings, k)) props[k] = settings[k];
  const hex = (x) =>
    Array.isArray(x) &&
    x.length === 5 &&
    x.every((c) => typeof c === "string" && /^#[a-f0-9]{6}$/i.test(c));
  const effect = (i) => Number.isInteger(i) && !!fx[i];
  const bad = (k, test) => k in props && !test(props[k]);
  if (
    bad("hitMix", validMix) ||
    bad("dynamics", (v) => Number.isFinite(v) && v >= 0 && v <= 100) ||
    bad("colors", hex) ||
    bad(
      "effects",
      (v) =>
        Array.isArray(v) &&
        v.length &&
        v.length <= fx.length &&
        v.every(effect),
    ) ||
    bad("intensity", (v) => Number.isFinite(v) && v >= 5 && v <= 100) ||
    bad("bars", (v) => [1, 2, 4, 8].includes(v)) ||
    bad(
      "palette",
      (v) => typeof v === "string" && Object.hasOwn(palettes, v),
    ) ||
    bad("style", (v) => Object.hasOwn(presets, v)) ||
    bad("tones", (v) => v && Object.values(v).every(hex)) ||
    bad(
      "edits",
      (v) =>
        v &&
        Object.values(v).every(
          (e) =>
            e &&
            effect(e.effect) &&
            Object.hasOwn(palettes, e.palette) &&
            (!e.custom || hex(e.custom)),
        ),
    )
  )
    throw Error("Invalid prop settings for " + m.name);
  return () => {
    m.settings = props;
  };
}
function beginView(w, h, scale, dw, dh, solo) {
  viewport = { scale, w, h, solo, boxes: [] };
  for (const m of solo ? [solo] : session.active) {
    const box = {
      m,
      left: Infinity,
      right: -Infinity,
      top: Infinity,
      bottom: -Infinity,
    };
    for (const p of m.points) {
      const x = p.px,
        y = p.py;
      box.left = Math.min(box.left, x);
      box.right = Math.max(box.right, x);
      box.top = Math.min(box.top, y);
      box.bottom = Math.max(box.bottom, y);
    }
    viewport.boxes.push(box);
  }
}
function pick(x, y) {
  if (!viewport) return null;
  let best = Infinity,
    match = null;
  for (const b of viewport.boxes) {
    const { m, left, right, top, bottom } = b;
    if (x < left - 10 || x > right + 10 || y < top - 10 || y > bottom + 10)
      continue;
    let d = Infinity,
      prev;
    for (const p of m.points) {
      d = Math.min(d, (p.px - x) ** 2 + (p.py - y) ** 2);
      if (prev && m.role === "Outline") {
        const u = p.px - prev.px,
          v = p.py - prev.py;
        const t = clamp(
          ((x - prev.px) * u + (y - prev.py) * v) / (u * u + v * v || 1),
        );
        d = Math.min(
          d,
          (x - prev.px - u * t) ** 2 + (y - prev.py - v * t) ** 2,
        );
      }
      prev = p;
    }
    if (
      m.role !== "Outline" &&
      x >= left &&
      x <= right &&
      y >= top &&
      y <= bottom
    ) {
      const dx = (x - (left + right) / 2) / ((right - left) / 2 || 1),
        dy = (y - top) / (bottom - top || 1);
      if (
        m.role === "Matrix" ||
        (m.role.startsWith("Tree")
          ? abs(dx) < dy + 0.08
          : dx * dx + (2 * dy - 1) ** 2 < 1)
      )
        d = Math.min(d, 90);
    }
    if (d <= 100 && d < best) {
      best = d;
      match = m;
    }
  }
  return match;
}
function markView(ctx) {
  for (const b of viewport.boxes) {
    const on = b.m === session.selected;
    if (!on && b.m !== hovered) continue;
    ctx.save();
    ctx.strokeStyle = on ? "#75f1cf" : "#b9afff";
    ctx.lineWidth = on ? 1.5 : 1;
    ctx.setLineDash(on ? [] : [4, 3]);
    ctx.beginPath();
    ctx.roundRect(
      b.left - 6,
      b.top - 6,
      b.right - b.left + 12,
      b.bottom - b.top + 12,
      5,
    );
    ctx.stroke();
    ctx.restore();
  }
}
function setupSelection() {
  const c = $("preview");
  $("clearProp").onclick = () => selectProp(null);
  $("solo").onclick = () => selectProp(session.selected, !session.soloMode);
  c.onclick = (e) => selectProp(pick(e.offsetX, e.offsetY));
  c.onpointermove = (e) => {
    const m = pick(e.offsetX, e.offsetY);
    if (m !== hovered) {
      hovered = m;
      c.style.cursor = m ? "pointer" : "default";
      c.title = m ? m.name : "Whole show";
      if (!session.playing) draw();
    }
  };
  c.onpointerleave = () => {
    hovered = null;
    if (!session.playing) draw();
  };
  document.addEventListener("keydown", (e) => {
    if (
      e.key === "Escape" &&
      session.selected &&
      !document.querySelector("dialog[open]")
    )
      selectProp(null);
  });
}
function propRows() {
  const root = $("propRows"),
    top = root.scrollTop;
  root.replaceChildren();
  const colors = ["#b49aff", "#6ae5c9", "#72b5ff", "#ff9add", "#ffb865"];
  let current;
  for (const m of session.active) {
    const row = button("", () => selectProp(m === session.selected ? null : m));
    row.className = "propRow";
    row.setAttribute("aria-pressed", m === session.selected);
    const label = document.createElement("span");
    label.textContent = m.name;
    trackMenu(row, m);
    label.textContent =
      (m.protected ? "🔒 " : "") +
      (m.mute ? "M · " : "") +
      (m.listen ? "S · " : "") +
      m.name;
    const strip = document.createElement("span");
    strip.className = "strip";
    const c = document.createElement("canvas");
    c.width = 1200;
    c.height = 15;
    const ctx = c.getContext("2d"),
      q = m.program;
    for (const s of q.scenes) {
      if (s.empty) continue;
      ctx.fillStyle = colors[s.effect % colors.length];
      ctx.fillRect(
        (s.start / q.frames) * 1200,
        0,
        Math.max(1, ((s.end - s.start) / q.frames) * 1200 - 2),
        15,
      );
    }
    ctx.fillStyle = "#fff";
    for (const l of q.clips)
      if (!l.auto && matches(m, l.target) && !l.except?.includes(m.name))
        ctx.fillRect(
          (l.start / q.frames) * 1200,
          10,
          ((l.end - l.start) / q.frames) * 1200,
          5,
        );
    strip.append(c);
    row.append(label, strip);
    root.append(row);
    bindPropStrip(strip, m);
    row.title =
      m.name +
      " · " +
      q.scenes.length +
      " scenes · Right-click for mute, solo and lock";
    if (session.selected === m) current = row;
  }
  root.scrollTop = top;
  if (current && session.selected !== previousSelection)
    root.scrollTop =
      current.offsetTop - (root.clientHeight - current.offsetHeight) / 2;
  previousSelection = session.selected;
}

export {
  compileShows,
  propRows,
  selectProp,
  clearSelection,
  beginView,
  markView,
  setupSelection,
  same,
  restorePropSettings,
};
