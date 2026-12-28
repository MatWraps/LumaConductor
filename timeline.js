import { profileLabel } from "./profiles.js";
import {
  focusEffects, registerOverview,
  registerItem,
  resetChoices,
  single,
  multiple,
  actions,
  erase,
} from "./arrange.js";
import { validateParams } from "./spatial.js";
import { types, validateSections, resize, removeSection } from "./sections.js";
import { validateFade, drawFade } from "./fades.js";
import { clock, update, stop, $, draw, info, button, seek } from "./app.js";
import { validMix, matches } from "./motion.js";
import { fx, palettes, clamp, abs, presets } from "./engine.js";
import { session } from "./session.js";
import { freeLane, layerEditor, snap, zoomWidth } from "./studio.js";
import { selectProp } from "./selection.js";

let redoStack = [],
  libraryEffect = null;
const timeOf = (f) =>
  clock(f / 40) + "." + String((f % 40) * 25).padStart(3, "0");
function validateTrack(d) {
  validateSections(d.stageSections,d.duration ? Math.ceil(d.duration*40) : undefined);
  validateSections(
    d.musicSections,
    d.duration ? Math.ceil(d.duration * 40) : undefined,
  );
  validateFade(d.masterFade);
  for (const item of [
    ...Object.values(d.edits || {}),
    ...(d.clips || []),
    ...(d.arrangement || []).map((x) => x.edit),
  ]) {
    for (const n of [item?.trimBefore, item?.trimAfter])
      if (n != null && (!Number.isInteger(n) || n < 0 || n > 72000))
        throw Error("Invalid clip trim.");
    validateParams(item?.params);
    validateFade(item?.fades);
    if (
      item?.speed != null &&
      (!Number.isFinite(item.speed) || item.speed < 0.1 || item.speed > 4)
    )
      throw Error("Invalid motion speed.");
  }
  if (d.hitMix != null && !validMix(d.hitMix))
    throw Error("Invalid music hit mix.");
  for (const e of Object.values(d.edits || {}))
    if (e?.hitMix != null && !validMix(e.hitMix))
      throw Error("Invalid scene mix.");
  if (
    d.omit != null &&
    (!Array.isArray(d.omit) || !d.omit.every(Number.isInteger))
  )
    throw Error("Invalid music accent edits.");
  if (d.arrangement == null) return;
  let last = 0;
  if (!Array.isArray(d.arrangement) || d.arrangement.length > 72000)
    throw Error("Invalid timeline.");
  for (const s of d.arrangement) {
    const e = s?.edit;
    if (e?.hitMix != null && !validMix(e.hitMix))
      throw Error("Invalid scene mix.");
    if (
      !s ||
      !Number.isInteger(s.end) ||
      s.end <= last ||
      s.end > 72000 ||
      !Number.isInteger(s.source) ||
      s.source < 0 ||
      (e &&
        (!Number.isInteger(e.effect) ||
          !fx[e.effect] ||
          typeof e.palette !== "string" ||
          !Object.hasOwn(palettes, e.palette)))
    )
      throw Error("Invalid timeline clip.");
    last = s.end;
  }
}
function resetHistory() {
  session.historyStack = [];
  redoStack = [];
  session.chosen = null;
}
function snapshot(names=[]) {
  const { arrangement, edits, clips, omit, bars, masterFade, musicSections } =
    session.cfg;
  return structuredClone({
    arrangement,
    edits,
    clips,
    omit,
    bars,
    masterFade,
    musicSections,
    propStates:names.map(name=>[name,session.active.find(m=>m.name===name)?.settings||{}]),
  });
}
function remember(names=[]) {
  session.historyStack.push(snapshot(Array.isArray(names)?names:[]));
  if (session.historyStack.length > 40) session.historyStack.shift();
  redoStack = [];
  session.chosen = null;
}
export function stepHistory(back) {
  const from = back ? session.historyStack : redoStack;
  if (!from.length) return;
  const {propStates=[],...cfg}=from.pop();
  (back ? redoStack : session.historyStack).push(snapshot(propStates.map(([name])=>name)));
  for(const [name,settings] of propStates){
    const m=session.active.find(m=>m.name===name);
    if(m)m.settings=settings;
  }
  Object.assign(session.cfg,cfg);
  setSections(session.cfg.musicSections);
  session.chosen = null;
  update();
}
// Slots always partition the full song. An empty slot still has a duration
// so overlays and export timing keep working without regenerating a base effect.
function slots() {
  return session.show.scenes.map((s, i) => ({
    start: s.start,
    end: s.end,
    empty: s.empty,
    source: s.source,
    look: session.cfg.arrangement?.[i]?.look,
    edit: session.cfg.arrangement?.[i]
      ? session.cfg.arrangement[i].edit
      : session.cfg.edits?.[i],
  }));
}
function saveSlots(list) {
  session.cfg.arrangement = list
    .filter((s) => s.end > s.start)
    .map(({ start, ...s }) => s);
}
function editBase(i, edit) {
  if (session.cfg.arrangement) {
    const list = slots();
    list[i].empty = !!session.cfg.manual && !edit;
    list[i].edit = edit;
    saveSlots(list);
  } else {
    session.cfg.edits ??= {};
    if (edit) session.cfg.edits[i] = edit;
    else delete session.cfg.edits[i];
  }
}
function deleteBase(i) {
  const list = slots();
  list[i].empty = true;
  list[i].edit = null;
  saveSlots(list);
}
function relocate(i, j) {
  if (i === j) return;
  const list = slots(),
    a = list[i],
    b = list[j];
  for (const k of ["source", "edit", "empty"]) [a[k], b[k]] = [b[k], a[k]];
  saveSlots(list);
}
// A shortened clip can slide continuously through adjoining free space.
function slideBase(i, start) {
  const list = slots(),
    clip = list[i],
    duration = clip.end - clip.start;
  let a = i,
    b = i;
  while (list[a - 1]?.empty) a--;
  while (list[b + 1]?.empty) b++;
  const lo = list[a].start,
    hi = list[b].end;
  const gap = { empty: true, source: clip.source, edit: null };
  list.splice(
    a,
    b - a + 1,
    { ...gap, start: lo, end: start },
    { ...clip, start, end: start + duration },
    { ...gap, start: start + duration, end: hi },
  );
  saveSlots(list);
}
function trimBase(i, edge, f) {
  const list = slots(),
    a = list[i],
    left = edge === "left";
  const next = list[i + (left ? -1 : 1)];
  const gap = { empty: true, source: a.source, edit: null };
  if (left) {
    const x = Math.min(
      a.end - 1,
      Math.max(next?.empty ? next.start : a.start, f),
    );
    if (next?.empty) next.end = x;
    else if (x > a.start) list.splice(i, 0, { ...gap, start: a.start, end: x });
    a.start = x;
  } else {
    const x = Math.max(
      a.start + 1,
      Math.min(next?.empty ? next.end : a.end, f),
    );
    if (next?.empty) next.start = x;
    else if (x < a.end) list.splice(i + 1, 0, { ...gap, start: x, end: a.end });
    a.end = x;
  }
  saveSlots(list);
}
function layerSpec(c) {
  const {
    start,
    end,
    lane,
    target,
    speed,
    blend,
    effect,
    opacity,
    pick,
    custom,
    except,
    hitMix,
    fades,
    elapsed,
    params,
    reverse,
    locked,
    trimBefore,
    trimAfter,
  } = c;
  return {
    start,
    end,
    lane,
    target,
    speed,
    blend,
    effect,
    opacity,
    pick,
    custom,
    except,
    hitMix,
    fades,
    elapsed,
    params,
    reverse,
    locked,
    trimBefore,
    trimAfter,
  };
}
function removeLayer(c) {
  if (c.auto) {
    session.cfg.omit = [...new Set([...(session.cfg.omit || []), c.start])];
    return;
  }
  const old = session.cfg.clips[c.id];
  if (session.selected && old.target !== "@" + session.selected.name) {
    old.except = [...new Set([...(old.except || []), session.selected.name])];
  } else session.cfg.clips.splice(c.id, 1);
}
function storeLayer(old, c) {
  if (old) {
    if (!session.selected && old.except && old.target === c.target)
      c.except = old.except.slice();
    removeLayer(old);
  }
  if (session.selected) {
    c.target = "@" + session.selected.name;
    delete c.except;
  }
  const lane = c.lane || old?.lane;
  c.lane =
    lane > 0 &&
    !session.cfg.clips.some(
      (x) => x.lane === lane && x.start < c.end && x.end > c.start,
    )
      ? lane
      : freeLane(c);
  session.cfg.clips.push(c);
}
function reposition(f) {
  stop();
  session.cursor = Math.max(0, Math.min(f, session.show.frames - 1)) / 40;
  update();
}
function setSections(rows) {
  for (const config of [session.master, session.cfg, ...session.versions]) {
    if (config) config.musicSections = rows;
  }
}
function applySections(rows, message) {
  validateSections(rows, session.show.frames);
  stop();
  remember();
  setSections(rows);
  update();
  info(
    message +
      " · All versions · Auto Generate to rebuild clips. Undo reverses this edit.",
  );
}
function deleteMusic(i, previous = false) {
  const rows = structuredClone(session.show.sections);
  const name = rows[i].label;
  removeSection(rows, i, previous);
  applySections(rows, name + " removed");
}
function editMusic(i) {
  stop();
  const list = session.show.sections,
    q = list[i],
    dialog = $("musicEditor");
  const a = $("musicStart"),
    b = $("musicEnd"),
    type = $("musicType"),
    note = $("musicError");
  type.replaceChildren(...types.map((t) => new Option(t, t)));
  type.value = q.label;
  a.value = q.start / 40;
  b.value = q.end / 40;
  a.disabled = !i;
  b.disabled = i === list.length - 1;
  $("musicPrev").hidden = !i;
  $("musicDelete").textContent =
    list.length === 1
      ? "Clear label"
      : i === list.length - 1
        ? "Delete"
        : "Merge into next";
  $("musicPrev").hidden = !i || i === list.length - 1;
  $("musicReset").disabled = !session.master.musicSections;
  $("musicSplit").disabled = q.end - q.start < 2;
  note.textContent = "";
  $("musicCancel").onclick = () => dialog.close();
  $("musicDelete").onclick = () => {
    dialog.close();
    deleteMusic(i);
  };
  $("musicPrev").onclick = () => {
    dialog.close();
    deleteMusic(i, true);
  };
  $("musicReset").onclick = () => {
    dialog.close();
    applySections(null, "Detected sections restored");
  };
  function save(split) {
    try {
      const rows = structuredClone(list);
      const start = Math.round(a.valueAsNumber * 40),
        end = Math.round(b.valueAsNumber * 40);
      resize(rows, i, start, end);
      rows[i].label = type.value;
      if (split) {
        if (end - start < 2)
          throw Error("Choose a section at least 0.05 s long.");
        const at = Math.floor((start + end) / 2);
        rows[i].end = at;
        rows.splice(i + 1, 0, { start: at, end, label: type.value });
      }
      applySections(
        rows,
        split ? "Section split in half" : "Music section updated",
      );
      dialog.close();
    } catch (err) {
      note.textContent = err.message;
    }
  }
  $("musicSplit").onclick = () => save(true);
  $("musicApply").onclick = () => save(false);
  dialog.showModal();
}
function bindSection(b, q, i, name) {
  const rows = session.show.sections,
    row = b.parentNode,
    item = { music: true, i, c: q, el: b };
  b.title =
    name +
    " · " +
    timeOf(q.start) +
    " – " +
    timeOf(q.end) +
    " · Drag edges or double-click to edit";
  b.onfocus = () => {
    if (!session.contextOpen) choose(item);
  };
  b.ondblclick = () => editMusic(i);
  b.oncontextmenu = (e) => {
    e.preventDefault();
    actions(b, item);
  };
  b.onkeydown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      editMusic(i);
    }
  };
  function boundary(e) {
    const rect = b.getBoundingClientRect(),
      x = e.clientX - rect.left;
    const zone = Math.min(9, rect.width * 0.3);
    return i && x < zone
      ? i
      : i + 1 < rows.length && x > rect.width - zone
        ? i + 1
        : 0;
  }
  b.onmousemove = (e) => {
    if (!e.buttons) b.style.cursor = boundary(e) ? "ew-resize" : "pointer";
  };
  b.onpointerdown = (e) => {
    if (e.button !== 0) return;
    choose(item);
    const j = boundary(e);
    if (!j) return;
    const left = rows[j - 1],
      right = rows[j],
      scroll = $("scroll"),
      initial = scroll.scrollLeft;
    const old = right.start,
      x = e.clientX;
    let moved = false,
      cut = old;
    b.setPointerCapture(e.pointerId);
    b.onpointermove = (ev) => {
      if (!moved && Math.abs(ev.clientX - x) < 3) return;
      if (!moved) stop();
      moved = true;
      const rect = scroll.getBoundingClientRect();
      if (ev.clientX < rect.left + 15) scroll.scrollLeft -= 10;
      if (ev.clientX > rect.right - 15) scroll.scrollLeft += 10;
      const raw =
        old +
        ((ev.clientX - x + scroll.scrollLeft - initial) * session.show.frames) /
          row.clientWidth;
      cut = Math.min(
        right.end - 1,
        Math.max(left.start + 1, ev.shiftKey ? Math.round(raw) : snap(raw)),
      );
      const pct = (n) => (100 * n) / session.show.frames + "%";
      row.children[j - 1].style.width = pct(cut - left.start);
      row.children[j].style.left = pct(cut);
      row.children[j].style.width = pct(right.end - cut);
      $("clipNote").textContent =
        left.label +
        "  →  " +
        right.label +
        "  ·  " +
        timeOf(cut) +
        "  ·  Hold Shift for fine timing";
    };
    b.onpointercancel = () => lanes();
    b.onpointerup = () => {
      b.onpointermove = null;
      if (!moved) return;
      if (cut === old) {
        lanes();
        return;
      }
      const changed = structuredClone(rows);
      resize(changed, j, cut, right.end);
      applySections(changed, "Boundary moved to " + timeOf(cut));
    };
  };
  b.onclick = () => {
    choose(item);
    seek(q.start / 40);
  };
}

function choose(item) {
  single(item);
  session.chosen = item;
  for (const b of $("lanes").querySelectorAll(".picked"))
    b.classList.remove("picked");
  item?.el?.classList.add("picked");
  $("deleteClip").disabled = !item || item.c.empty;
  $("editClip").disabled = !item;
  $("clipNote").textContent = item
    ? item.c.label +
      "   ·   " +
      timeOf(item.c.start) +
      " – " +
      timeOf(item.c.end) +
      (item.music
        ? " · Drag edges to resize · Double-click to edit · Delete to merge"
        : item.c.empty
          ? "   ·   Drop an effect here"
          : "   ·   Drag top corners to fade · Side edges trim · Center moves")
    : "Ctrl / Shift to select · Right-click for actions · Ctrl + wheel to zoom · Shift + wheel to pan";
}
function selectItem(item) {
  stop();
  session.cursor = (item.c.start + item.c.end) / 80;
  choose(item);
  draw();
}
function openItem(item) {
  if (!item) return;
  if (item.music) return editMusic(item.i);
  selectItem(item);
  if (item.base) $("edit").click();
  else layerEditor(item.c.id, item.c);
}
function removeItem(item) {
  if (!item || item.c.empty) return;
  if (item.music) return deleteMusic(item.i);
  remember();
  if (item.base) deleteBase(item.i);
  else removeLayer(item.c);
  reposition(item.c.start);
  info(
    "Removed " +
      item.c.label +
      ". Other layers keep playing. Undo restores the clip.",
  );
}
function replaceItem(item, effect) {
  remember();
  if (item.base)
    editBase(item.i, {
      speed: item.c.speed,
      fades: item.c.fades,
      effect,
      palette: session.cfg.palette,
      inherit: true,
    });
  else storeLayer(item.c, { ...layerSpec(item.c), effect });
  reposition((item.c.start + item.c.end) / 2);
}
function indexAt(el, x, program = session.show) {
  const r = el.getBoundingClientRect();
  const f = Math.min(
    program.frames - 1,
    Math.floor(clamp((x - r.left) / r.width) * program.frames),
  );
  return program.lookup[f];
}
function dropHere(el, fn) {
  el.ondragover = (e) => {
    if (libraryEffect === null) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = "copy";
    el.classList.add("over");
  };
  el.ondragleave = () => el.classList.remove("over");
  el.ondrop = (e) => {
    if (libraryEffect === null) return;
    e.preventDefault();
    e.stopPropagation();
    el.classList.remove("over");
    const effect = libraryEffect;
    libraryEffect = null;
    fn(effect, e.clientX);
  };
}
function bindPropStrip(el, m) {
  dropHere(el, (effect, x) => {
    const i = indexAt(el, x, m.program);
    if (session.selected !== m) selectProp(m);
    replaceItem({ base: true, i, c: session.show.scenes[i] }, effect);
  });
  el.onpointerdown = (e) => {
    if (e.button !== 0) return;
    const x = e.clientX,
      i = indexAt(el, x, m.program);
    el.setPointerCapture(e.pointerId);
    el.onpointermove = (ev) => {
      if (abs(ev.clientX - x) > 4) el.classList.add("moving");
    };
    el.onpointerup = (ev) => {
      el.onpointermove = null;
      el.classList.remove("moving");
      const j = indexAt(el, ev.clientX, m.program);
      if (abs(ev.clientX - x) < 4 || i === j || m.program.scenes[i].empty)
        return;
      el.onclick = (ev) => {
        ev.stopPropagation();
        el.onclick = null;
      };
      if (session.selected !== m) selectProp(m);
      remember();
      relocate(i, j);
      reposition(session.show.scenes[j].start);
    };
  };
}
function attachFades(b, item) {
  const c = item.c;
  if (c.empty) return;
  drawFade(b, c, c.fades);
  for (const key of ["rise", "fall"]) {
    const h = document.createElement("span");
    h.className = "fadeHandle " + key;
    h.title =
      "Drag inward to fade " +
      (key === "rise" ? "in" : "out") +
      " · Double-click clip for seconds";
    b.append(h);
    h.onpointerdown = (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      stop();
      choose(item);
      const sign = key === "rise" ? 1 : -1;
      const width = b.getBoundingClientRect().width;
      const f = { rise: 0, fall: 0, curve: "linear", ...c.fades },
        start = f[key];
      const span = c.end - c.start - 1,
        other = key === "rise" ? f.fall : f.rise;
      h.setPointerCapture(e.pointerId);
      h.onpointermove = (ev) => {
        const delta = sign * (ev.clientX - e.clientX);
        f[key] = Math.max(
          0,
          Math.min(
            400,
            span - other,
            start + Math.round((span * delta) / width),
          ),
        );
        drawFade(b, c, f);
        $("clipNote").textContent =
          c.label +
          " · Fade in " +
          f.rise / 40 +
          " s · Fade out " +
          f.fall / 40 +
          " s";
      };
      h.onpointercancel = () => lanes();
      h.onpointerup = () => {
        h.onpointermove = null;
        if (f[key] === start) return;
        if (!f.rise) f.cross = false;
        remember();
        if (item.base) {
          const edit = slots()[item.i].edit ?? {
            effect: c.effect,
            palette: Object.hasOwn(palettes, c.palette)
              ? c.palette
              : session.cfg.palette,
            inherit: true,
          };
          editBase(item.i, { ...edit, fades: f });
        } else storeLayer(c, { ...layerSpec(c), fades: f });
        update();
      };
    };
  }
}
function bindItem(b, item) {
  attachFades(b, item);
  item.el = b;
  registerItem(item);
  b.classList.add("clip");
  b.ondblclick = () => openItem(item);
  b.onkeydown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      openItem(item);
    }
  };
  b.onfocus = () => {
    if (!session.contextOpen) choose(item);
  };
  b.oncontextmenu = (e) => {
    e.preventDefault();
    actions(b, item);
  };
  dropHere(b, (effect) => replaceItem(item, effect));
  b.onmousemove = (e) => {
    if (e.buttons || item.c.empty) return;
    const zone = Math.min(7, b.offsetWidth * 0.22);
    b.style.cursor =
      e.offsetX < zone || e.offsetX > b.offsetWidth - zone
        ? "ew-resize"
        : "grab";
  };
  b.onpointerdown = (e) => {
    if (e.button === 2) {
      e.preventDefault();
      return;
    }
    if (e.button !== 0) return;
    e.preventDefault();
    stop();
    if (multiple(item, e)) return;
    choose(item);
    b.focus({ preventScroll: true });
    const c = item.c,
      row = b.parentNode,
      x = e.clientX,
      w = b.offsetWidth;
    const edge = Math.min(7, w * 0.22);
    const mode = c.empty
      ? "move"
      : e.offsetX < edge
        ? "left"
        : e.offsetX > w - edge
          ? "right"
          : "move";
    let start = c.start,
      end = c.end,
      moved = false,
      dest = item.i,
      slide = false;
    const scroll = $("scroll"),
      initial = scroll.scrollLeft;
    b.setPointerCapture(e.pointerId);
    b.onpointermove = (ev) => {
      if (c.empty || (!moved && abs(ev.clientX - x) < 4)) return;
      moved = true;
      const rect = scroll.getBoundingClientRect();
      if (ev.clientX < rect.left + 18) scroll.scrollLeft -= 12;
      if (ev.clientX > rect.right - 18) scroll.scrollLeft += 12;
      const delta =
        ((ev.clientX - x + scroll.scrollLeft - initial) / row.clientWidth) *
        session.show.frames;
      if (item.base && mode === "move") {
        dest = indexAt(row, ev.clientX);
        let lo = item.i,
          hi = item.i;
        while (session.show.scenes[lo - 1]?.empty) lo--;
        while (session.show.scenes[hi + 1]?.empty) hi++;
        slide = lo !== hi && dest >= lo && dest <= hi;
        if (slide) {
          start = Math.max(
            session.show.scenes[lo].start,
            Math.min(
              session.show.scenes[hi].end - (c.end - c.start),
              snap(c.start + delta),
            ),
          );
          end = start + c.end - c.start;
        } else {
          start = session.show.scenes[dest].start;
          end = session.show.scenes[dest].end;
        }
        for (const n of row.children)
          n.classList.toggle(
            "over",
            !slide && n === row.children[dest] && dest !== item.i,
          );
      } else if (mode === "left") {
        const neighbor = item.base && session.show.scenes[item.i - 1];
        const min = item.base
          ? neighbor?.empty
            ? neighbor.start
            : c.start
          : 0;
        start = Math.max(min, Math.min(c.end - 1, snap(c.start + delta)));
      } else if (mode === "right") {
        const neighbor = item.base && session.show.scenes[item.i + 1];
        const max = item.base
          ? neighbor?.empty
            ? neighbor.end
            : c.end
          : session.show.frames;
        end = Math.min(max, Math.max(c.start + 1, snap(c.end + delta)));
      } else {
        start = Math.max(
          0,
          Math.min(
            session.show.frames - (c.end - c.start),
            snap(c.start + delta),
          ),
        );
        end = start + c.end - c.start;
      }
      b.classList.add("moving");
      b.style.left = (100 * start) / session.show.frames + "%";
      b.style.width = (100 * (end - start)) / session.show.frames + "%";
      $("clipNote").textContent =
        (item.base && mode === "move" && !slide ? "Swap slots · " : "") +
        timeOf(start) +
        " – " +
        timeOf(end);
    };
    b.onpointercancel = () => lanes();
    b.onpointerup = () => {
      b.onpointermove = null;
      if (!moved) {
        selectItem(item);
        return;
      }
      if (c.start === start && c.end === end) {
        lanes();
        return;
      }
      remember();
      if (!item.base) storeLayer(c, { ...layerSpec(c), start, end });
      else if (slide) slideBase(item.i, start);
      else if (mode === "move") relocate(item.i, dest);
      else trimBase(item.i, mode, mode === "left" ? start : end);
      reposition((start + end) / 2);
    };
  };
}
import {soundMarkers} from "./acoustics.js";
function lanes() {
  resetChoices();
  choose(null);
  $("undo").disabled = !session.historyStack.length;
  $("redo").disabled = !redoStack.length;
  zoomWidth();
  const root = $("lanes"),
    prev = $("scroll").scrollTop;
  root.replaceChildren();
  function row() {
    const r = document.createElement("div");
    r.className = "lane";
    root.append(r);
    return r;
  }
  const music = row(),
    tracks = new Map();
  function block(parent, c, label) {
    const b = button(label, () => {});
    b.title = label + " · " + timeOf(c.start) + " – " + timeOf(c.end);
    b.setAttribute("aria-label", b.title);
    b.style.left = (100 * c.start) / session.show.frames + "%";
    b.style.width = (100 * (c.end - c.start)) / session.show.frames + "%";
    parent.append(b);
    return b;
  }
  const soundTrack=$("soundTrack");
  const marks=soundMarkers(session.master,session.show.frames);
  soundTrack.replaceChildren();
  soundTrack.hidden=!marks.length;
  if(marks.length){
    const label=document.createElement("span");
    label.textContent="Sound cues";
    soundTrack.append(label);
    const tracks=[];
    for(const mark of marks){
      let slot=tracks.find(t=>t.end<=mark.start);
      if(!slot){
        const line=document.createElement("div");line.className="lane";
        soundTrack.append(line);slot={line};tracks.push(slot);
      }
      const b=block(slot.line,mark,mark.label);
      b.className="sound"+mark.label;
      b.onclick=()=>{seek(mark.start/40);info(b.title+" · Review sound cues in Auto Generate")};
      slot.end=mark.end;
    }
  }
  const numbers = {};
  for (const [i, s] of session.show.sections.entries()) {
    const n = (numbers[s.label] = (numbers[s.label] || 0) + 1);
    const name = s.label + " " + n;
    const b = block(music, s, name);
    b.className = "cue " + s.label;
    bindSection(b, s, i, name);
  }
  const base = row();
  base.classList.add("baseTrack");
  dropHere($("wave"), (effect, x) => {
    const i = indexAt($("wave"), x);
    replaceItem({ base: true, i, c: session.show.scenes[i] }, effect);
  });
  for (const [i, s] of session.show.scenes.entries()) {
    const b = block(base, s, s.empty ? "+ Drop here" : s.label);
    b.className = s.empty ? "gap" : "base";
    const look = session.show.cfg.arrangement?.[i]?.look;
    if (typeof look === "string" && Object.hasOwn(presets, look)) {
      b.title += " · " + profileLabel(look);
      b.setAttribute("aria-label", b.title);
    }
    bindItem(b, { base: true, c: s, i });
  }
  function newLayer(effect, x, lane, el) {
    const i = indexAt(el, x),
      s = session.show.scenes[i];
    const target = session.selected
      ? "@" + session.selected.name
      : effect >= 74 &&
          effect < 84 &&
          session.active.some((m) => m.role.startsWith("Tree"))
        ? "Trees"
        : "All";
    const next = session.cfg.clips
      .filter((c) => c.lane === lane && c.start >= s.start)
      .map((c) => c.start);
    const start = Math.max(
      s.start,
      ...session.cfg.clips
        .filter(
          (c) =>
            c.lane === lane &&
            c.end <= s.end &&
            c.end <=
              ((x - el.getBoundingClientRect().left) / el.clientWidth) *
                session.show.frames,
        )
        .map((c) => c.end),
    );
    const end = Math.min(s.end, ...next.filter((f) => f > start));
    if (start >= end) return;
    remember();
    storeLayer(null, {
      effect,
      start,
      end,
      target,
      opacity: (effect >= 74 && effect < 84) || (effect>=121&&effect<=126) ? 100 : 85,
      speed: 1,
      blend: effect >= 74 && effect < 84 ? "Replace" : "Screen",
      lane,
    });
    reposition((start + end) / 2);
  }
  for (const c of session.show.clips) {
    if (
      session.selected &&
      (!matches(session.selected, c.target) ||
        c.except?.includes(session.selected.name))
    )
      continue;
    if (!tracks.has(c.lane)) {
      const el = row();
      tracks.set(c.lane, el);
      dropHere(el, (effect, x) => newLayer(effect, x, c.lane, el));
      el.onclick = (e) => {
        if (e.target === el) {
          choose(null);
          seek(
            ((e.clientX - el.getBoundingClientRect().left) / el.clientWidth) *
              session.track.duration,
          );
        }
      };
    }
    const b = block(
      tracks.get(c.lane),
      c,
      c.label + " · " + c.target.replace(/^@/, ""),
    );
    b.className = c.auto ? "music" : "editable";
    bindItem(b, { base: false, c });
  }
  const empty = button("＋ Drop an effect here to add a layer", () =>
    layerEditor(),
  );
  empty.className = "empty";
  root.append(empty);
  dropHere(empty, (effect, x) =>
    newLayer(effect, x, Math.max(0, ...tracks.keys()) + 1, empty),
  );
  $("jumpProp").hidden=!document.body.classList.contains("seeAll");
  if(!$("jumpProp").hidden)propOverview(root,block);
  $("scroll").scrollTop = prev;
}

function propOverview(root,block){
  const jump=$("jumpProp");
  jump.replaceChildren(new Option("Jump to…",""),new Option("Main effects","main"),
    ...session.active.map((m,i)=>new Option(m.name,String(i))));
  jump.onchange=()=>{
    const sc=$("scroll");
    if(jump.value==="main")sc.scrollTop=0;
    else if(jump.value!==""){
      const stack=root.querySelectorAll(".propStack")[Number(jump.value)];
      sc.scrollTop+=stack.getBoundingClientRect().top-$("songTrack").getBoundingClientRect().bottom;
    }
    jump.value="";
  };
  for(const m of session.active){
    const stack=document.createElement("div");
    stack.className="propStack";
    stack.classList.toggle("activeProp",m===session.selected);
    const clips=m.program.clips.filter(c=>matches(m,c.target)&&!c.except?.includes(m.name));
    const title=button(m.name+(clips.length?"   ·   "+clips.length+" overlay"+(clips.length===1?"":"s"):"   ·   Base"),()=>{
      selectProp(m===session.selected?null:m);$("scroll").scrollTop=0;
    });
    title.className="propLabel";
    stack.append(title);
    const tracks=new Map();
    let filled=false;
    function chip(key,x){
      if(!tracks.has(key)){
        const lane=document.createElement("div");
        lane.className="lane";
        tracks.set(key,lane);stack.append(lane);
      }
      const c=x.c,b=block(tracks.get(key),c,c.label);
      b.className=x.base?"base":"editable";
      b.title=m.name+" · "+b.title+(x.base?" · Base":" · "+c.target.replace(/^@/,""));
      b.setAttribute("aria-label",b.title);
      if(c.colors)b.style.borderLeft="3px solid rgb("+c.colors[0].join(",")+")";
      b.onclick=()=>focusEffects(m,[x]);
      filled=true;registerOverview(m,x,b);
    }
    m.program.scenes.forEach((c,i)=>{if(!c.empty)chip(-1,{base:true,c,i})});
    for(const c of clips)chip(c.lane,{base:false,c});
    if(!filled)title.textContent=m.name+" · Empty";
    root.append(stack);
  }
}
function setupTimeline() {
  document.addEventListener(
    "pointerdown",
    (e) => {
      if (
        session.chosen &&
        !e.target.closest(
          ".clip,.cue,#focusTools,#editClip,#deleteClip,#libraryBtn,dialog,#actions,#rangeBtn",
        )
      )
        choose(null);
    },
    true,
  );
  $("editClip").onclick = () => openItem(session.chosen);
  $("deleteClip").onclick = () =>
    session.chosen?.music ? removeItem(session.chosen) : erase();
  $("deleteBase").onclick = () => {
    $("editor").close();
    removeItem({
      base: true,
      c: session.show.scenes[session.editing],
      i: session.editing,
    });
  };
  $("undo").onclick = () => stepHistory(true);
  $("redo").onclick = () => stepHistory(false);
  document.addEventListener("keydown", (e) => {
    if (
      session.rendering ||
      document.querySelector("dialog[open]") ||
      e.target.matches("input,select,textarea")
    )
      return;
    if (session.chosen && (e.key === "Delete" || e.key === "Backspace")) {
      e.preventDefault();
      removeItem(session.chosen);
    }
    if ((e.ctrlKey || e.metaKey) && ["z", "y"].includes(e.key.toLowerCase())) {
      e.preventDefault();
      stepHistory(e.key.toLowerCase() === "z" && !e.shiftKey);
    }
  });
  Array.from($("effects").children).forEach((b, i) => {
    b.draggable = true;
    b.title = "Drag " + fx[i] + " to a timeline slot or layer";
    b.ondragstart = (e) => {
      libraryEffect = i;
      e.dataTransfer.effectAllowed = "copy";
      e.dataTransfer.setData("text/plain", fx[i]);
      document.body.classList.add("placing");
    };
  });
  document.addEventListener("dragend", () => {
    libraryEffect = null;
    document.body.classList.remove("placing");
    document
      .querySelectorAll(".over")
      .forEach((b) => b.classList.remove("over"));
  });
  setupDivider();
}
function setupDivider() {
  const bar = $("divider"),
    ws = document.querySelector(".workspace"),
    stage = document.querySelector(".stage"),
    deck = document.querySelector(".deck");
  function resize(value) {
    const sum = stage.offsetHeight + deck.offsetHeight;
    const min = window.innerWidth <= 700 ? 385 : 320;
    const h = Math.max(min, Math.min(sum - 145, value));
    ws.style.setProperty("--available", Math.max(min,sum-145)+"px");
    ws.style.setProperty("--deck", h + "px");
    bar.setAttribute("aria-valuenow", Math.round(h));
    bar.setAttribute("aria-valuemax", sum - 145);
    try {
      localStorage.setItem("lumaDeck", String(h));
    } catch {}
  }
  bar.onpointerdown = (e) => {
    if (e.button !== 0) return;
    const y = e.clientY,
      height = parseFloat(ws.style.getPropertyValue("--deck"))||deck.offsetHeight;
    bar.setPointerCapture(e.pointerId);
    bar.classList.add("resizing");
    bar.onpointermove = (ev) => resize(height + y - ev.clientY);
    bar.onpointercancel = bar.onpointerup = () => {
      bar.onpointermove = null;
      bar.classList.remove("resizing");
    };
  };
  bar.setAttribute("aria-valuemin", "320");
  bar.ondblclick = () => resize(350);
  bar.onkeydown = (e) => {
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      resize(deck.offsetHeight + (e.key === "ArrowUp" ? 32 : -32));
    }
    if (e.key === "Home") resize(350);
  };
  try {
    resize(Number(localStorage.getItem("lumaDeck")) || 350);
  } catch {
    resize(350);
  }
}

export {
  resetHistory,
  lanes,
  slots,
  remember,
  editBase,
  timeOf,
  validateTrack,
  bindPropStrip,
  storeLayer,
  removeLayer,
  setupTimeline,
};
