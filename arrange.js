import { session as s } from "./session.js";
import { $, button, info, stop, play, draw, update, post } from "./app.js";
import { palettes } from "./engine.js";
import { matches } from "./motion.js";
import { prefs } from "./workbench.js";
import {
  slots,
  remember,
  storeLayer,
  removeLayer,
  timeOf,
} from "./timeline.js";

let clipboard = [],
  items = [],
  selection = [],
  request = null;
export function resetChoices() {
  items = [];
  selection = [];
}
export function single(item) {
  selection = item ? [item] : [];
}
export function registerItem(item) {
  items.push(item);
  if (item.c.locked) {
    item.el.classList.add("protected");
    item.el.title += " · Protected during generation";
  }
}
export function multiple(item, event) {
  if (!(event.ctrlKey || event.metaKey || event.shiftKey)) return false;
  const prev = selection.at(-1);
  if (event.shiftKey && prev && !prev.music) {
    const a = items.indexOf(prev),
      b = items.indexOf(item);
    selection = items
      .slice(Math.min(a, b), Math.max(a, b) + 1)
      .filter((x) => x.el.parentNode === item.el.parentNode);
  } else if (selection.includes(item))
    selection = selection.filter((x) => x !== item);
  else selection = [...selection.filter((x) => !x.music), item];
  s.chosen = selection.at(-1);
  for (const b of $("lanes").querySelectorAll(".picked"))
    b.classList.remove("picked");
  selection.forEach((x) => x.el.classList.add("picked"));
  $("clipNote").textContent =
    selection.length + " selected · Ctrl+C / X / V · Right-click for actions";
  $("deleteClip").disabled = !selection.length;
  $("editClip").disabled = !selection.length;
  return true;
}
function colored(c) {
  return c.colors.map(
    (row) =>
      "#" +
      row.map((v) => Math.round(v).toString(16).padStart(2, "0")).join(""),
  );
}
function material(c, cfg) {
  return {
    effect: c.effect,
    trimBefore: c.trimBefore,
    trimAfter: c.trimAfter,
    palette: Object.hasOwn(palettes, c.palette) ? c.palette : cfg.palette,
    custom: colored(c),
    speed: c.speed ?? 1,
    params: c.params,
    reverse: c.reverse,
    fades: c.fades,
    hitMix: c.hitMix,
    locked: c.locked,
  };
}
function asLayer(c, cfg) {
  return {
    ...material(c, cfg),
    start: c.start,
    end: c.end,
    target: c.target || "All",
    blend: c.blend || "Replace",
    opacity: c.opacity ?? 100,
    lane: c.lane || 1,
    elapsed: c.elapsed,
    except: c.except,
  };
}
function chosen() {
  return selection.filter((x) => !x.music && !x.c.empty);
}
function copy(cut = false) {
  const group = chosen();
  if (!group.length) return info("Select a base effect or layer first.");
  clipboard = structuredClone(group.map((x) => asLayer(x.c, s.cfg))).sort(
    (a, b) => a.start - b.start,
  );
  if (cut) erase();
  info(
    (cut ? "Cut " : "Copied ") +
      clipboard.length +
      " · Select a destination prop and paste at the playhead.",
  );
}
export function erase() {
  const group = chosen();
  if (!group.length) return;
  remember();
  const base = slots();
  for (const x of group.sort((a, b) => (b.c.id ?? -1) - (a.c.id ?? -1))) {
    if (x.base) {
      base[x.i].empty = true;
      base[x.i].edit = null;
    } else removeLayer(x.c);
  }
  if (group.some((x) => x.base))
    s.cfg.arrangement = base.map(({ start, ...v }) => v);
  update();
}
function paste() {
  if (!clipboard.length) return info("Copy an effect first.");
  const offset =
    (selection.length
      ? Math.min(...selection.map((x) => x.c.start))
      : Math.floor(s.cursor * 40)) - clipboard[0].start;
  const rows = structuredClone(clipboard)
    .map((c) => ({
      ...c,
      start: c.start + offset,
      end: Math.min(s.show.frames, c.end + offset),
      locked: false,
    }))
    .filter((c) => c.start < c.end);
  if (!rows.length || rows.length + s.cfg.clips.length > 1500)
    return info("No room to paste these layers.");
  remember();
  for (const c of rows) {
    if (!s.selected && !s.active.some((m) => matches(m, c.target)))
      c.target = "All";
    storeLayer(null, c);
  }
  update();
  info("Pasted " + rows.length + " layers. Undo removes the paste.");
}
function protect() {
  const group = chosen(),
    lock = !group.every((x) => x.c.locked),
    list = slots();
  if (!group.length) return;
  remember();
  for (const x of group) {
    if (x.base) list[x.i].edit = { ...material(x.c, s.cfg), locked: lock };
    else if (x.c.auto)
      storeLayer(x.c, { ...asLayer(x.c, s.cfg), locked: lock });
    else s.cfg.clips[x.c.id].locked = lock;
  }
  if (group.some((x) => x.base))
    s.cfg.arrangement = list.map(({ start, ...q }) => q);
  update();
  info(
    lock
      ? "Protected from Auto Generate. You can still edit manually."
      : "Generation lock removed.",
  );
}
function span() {
  if (!selection.length)
    return (
      s.show.sections.find((q) => q.end > s.cursor * 40) ||
      s.show.sections.at(-1)
    );
  return {
    start: Math.min(...selection.map((x) => x.c.start)),
    end: Math.max(...selection.map((x) => x.c.end)),
  };
}
function loop() {
  stop();
  if (s.range) {
    s.range = null;
    $("rangeBtn").textContent = "Loop range";
    draw();
    return;
  }
  const q = span();
  s.range = [q.start / 40, q.end / 40];
  s.cursor = s.range[0];
  $("rangeBtn").textContent = "End loop";
  play();
}
function menu(anchor, entries) {
  const dialog = $("actionsMenu");
  dialog.replaceChildren(
    ...entries.map(([name, fn]) =>
      button(name, () => {
        dialog.close();
        fn();
      }),
    ),
  );
  s.contextOpen = true;
  dialog.onclose = () => {
    s.contextOpen = false;
  };
  dialog.showModal();
  const r = anchor.getBoundingClientRect();
  dialog.style.left =
    Math.max(4, Math.min(r.left, innerWidth - dialog.offsetWidth - 8)) + "px";
  dialog.style.top =
    Math.max(4, Math.min(r.bottom, innerHeight - dialog.offsetHeight - 8)) +
    "px";
  dialog.onclick = (e) => {
    if (e.target === dialog) dialog.close();
  };
}
export function actions(anchor, item) {
  if (item && !selection.includes(item)) {
    single(item);
    s.chosen = item;
    for (const b of $("lanes").querySelectorAll(".picked"))
      b.classList.remove("picked");
    item.el.classList.add("picked");
    $("editClip").disabled = false;
  }
  const group = chosen(),
    q = span();
  menu(anchor, [
    ...(selection.length ? [["Edit", () => $("editClip").click()]] : []),
    ...(group.length
      ? [
          [
            group.every((x) => x.c.locked)
              ? "Unlock generation"
              : "Lock for generation",
            protect,
          ],
          ["Copy   Ctrl+C", () => copy()],
          ["Cut   Ctrl+X", () => copy(true)],
          ["Delete", erase],
        ]
      : []),
    ["Paste as layers   Ctrl+V", paste],
    [s.range ? "End loop" : "Loop selection", loop],
    [
      "Regenerate " + timeOf(q.start) + " – " + timeOf(q.end),
      () => {
        request = q;
        $("compose").click();
        request = null;
      },
    ],
    ["Fit entire timeline", () => $("zoom").click()],
  ]);
}
export function trackMenu(row, m) {
  const toggle = (k) => {
    m[k] = !m[k];
    update();
  };
  row.oncontextmenu = (e) => {
    e.preventDefault();
    menu(row, [
      ["Edit " + m.name, () => row.click()],
      [
        m.protected ? "Unlock generation" : "Lock for generation",
        () => toggle("protected"),
      ],
      [m.mute ? "Unmute preview" : "Mute preview", () => toggle("mute")],
      [m.listen ? "End solo" : "Solo preview", () => toggle("listen")],
      [
        "Reset monitor",
        () => {
          for (const x of s.active) x.mute = x.listen = false;
          update();
        },
      ],
    ]);
  };
}
export function setupArrange() {
  $("rangeBtn").onclick = loop;
  $("actions").onclick = () => actions($("actions"));
  document.addEventListener(
    "keydown",
    (e) => {
      if (
        s.rendering ||
        document.querySelector("dialog[open]") ||
        e.target.closest("textarea,input,select") ||
        window.getSelection()?.toString()
      )
        return;
      if (
        (e.metaKey || e.ctrlKey) &&
        ["c", "x", "v"].includes(e.key.toLowerCase())
      ) {
        e.preventDefault();
        if (e.key.toLowerCase() === "v") paste();
        else copy(e.key.toLowerCase() === "x");
      } else if (
        selection.length > 1 &&
        ["Delete", "Backspace"].includes(e.key)
      ) {
        e.preventDefault();
        e.stopImmediatePropagation();
        erase();
      }
    },
    true,
  );
}
let range = null,
  stars = [],
  favIds = [],
  seed = 0;
export function prepareRange() {
  range = request;
  $("genRegion").textContent = range
    ? "Only " +
      timeOf(range.start) +
      " – " +
      timeOf(range.end) +
      " · whole display"
    : "Whole timeline · generation locks stay in place";
  $("genRegion").classList.toggle("partial", !!range);
}
export async function readGeneration() {
  seed++;
  favIds = $("favEffects").checked ? prefs.effects.slice() : [];
  stars = $("favColors").checked
    ? (await post("favorites", "{}")).filter((n) => Object.hasOwn(palettes, n))
    : [];
  if ($("favColors").checked && !stars.length)
    throw Error("Star a palette in Browse first.");
  if ($("favEffects").checked && !favIds.length)
    throw Error("Star an effect on the Effects tab first.");
}
function tune(plan, take) {
  const variety = +$("variety").value,
    mem = new Map(),
    motifs = new Map(),
    used = [];
  const cues = s.masterShow.sections;
  let prev = 0;
  for (const [i, row] of plan.arrangement.entries()) {
    const q = cues.find((c) => prev < c.end) || cues.at(-1),
      e = row.edit;
    const tag = q.label + "|" + row.look;
    const occurrence = mem.get(q) || 0;
    mem.set(q, occurrence + 1);
    const pool = favIds.length
      ? favIds
      : [
          ...new Set([
            e.effect,
            ...plan.effects,
            ...(variety > 75 ? [84, 85, 86, 87, 88, 89, 90, 91] : []),
          ]),
        ];
    const theme = $("themes").checked && q.label !== "Unmarked";
    const key = tag + "|" + occurrence;
    const gap = Math.ceil((variety * pool.length) / 110);
    let options = pool.filter((id) => !gap || !used.slice(-gap).includes(id));
    if (!options.length) options = pool;
    let id = options[(seed + take + i) % options.length];
    if (!favIds.length && !range && options.includes(e.effect) && variety <= 75)
      id = e.effect;
    if (theme && motifs.has(key)) {
      id = motifs.get(key);
      e.reverse = true;
    } else if (!variety && used.length) id = used.at(-1);
    if (theme) motifs.set(key, id);
    e.effect = id;
    used.push(id);
    if (stars.length) {
      e.palette = stars[(cues.indexOf(q) + take) % stars.length];
      e.inherit = false;
    }
    prev = row.end;
  }
  if ($("anticipate").checked) {
    for (const [i, c] of cues.entries()) {
      if (!i || !["Build", "Drop"].includes(c.label)) continue;
      const hits = s.analysis.hits;
      let from = Math.max(
        cues[i - 1].start,
        c.start - Math.round(8 * s.masterShow.step),
      );
      if (hits) {
        let best = 0,
          first = from;
        const stop = Math.min(
          c.start - Math.round(2 * s.masterShow.step),
          from + Math.round(3 * s.masterShow.step),
        );
        for (let f = from; f < stop; f++) {
          const strength =
            (hits[1][f] + hits[2][f] * 0.7 + hits[0][f] * 0.35) *
            (1 - (0.45 * (f - from)) / Math.max(1, stop - from));
          if (strength > best) {
            first = f;
            best = strength;
          }
        }
        if (best > 0.38) from = first;
      }

      if (c.start - from < 4) continue;
      const base = plan.arrangement.find((r) => r.end > from);
      plan.clips.push({
        start: from,
        end: c.start,
        effect: 55,
        speed: 1.5,
        opacity: 76,
        blend: "Screen",
        target: "All",
        pick: base.edit.palette,
        lane: 9,
        fades: {
          rise: Math.min(400, c.start - from - 1),
          fall: 0,
          curve: "smooth",
        },
        params: {
          "Light level": [
            [0, 0.1],
            [1, 1.35],
          ],
        },
      });
    }
  }
  for (const [i, c] of plan.clips.entries()) {
    if (favIds.length) c.effect = favIds[(seed + i + take) % favIds.length];
    if (stars.length)
      c.pick = plan.arrangement.find((r) => r.end > c.start).edit.palette;
  }
  if (s.silent && !favIds.length) {
    const swap = (id) => (id >= 58 && id <= 65 ? 84 + id - 58 : id);
    for (const row of plan.arrangement) row.edit.effect = swap(row.edit.effect);
    for (const c of plan.clips) c.effect = swap(c.effect);
  }
  if (stars.length) {
    plan.palette = stars[0];
    plan.colors = palettes[stars[0]].slice();
    plan.tones = {};
  }
  if (favIds.length) plan.effects = favIds.slice();
  plan.relay = s.master.relay;
}
export function splitLocked(plan, old, models, region = range) {
  const clips = old.clips.filter((c) => c.locked);
  const guards = old.scenes.filter((c) => c.locked);
  const protectedNames = models.filter((m) => m.protected).map((m) => m.name);
  const scope = region || { start: 0, end: old.frames };
  const preserve =
    region || guards.length || clips.length || protectedNames.length;
  if (!preserve) return plan;
  const outside = (c) => c.end <= scope.start || c.start >= scope.end;
  const cuts = new Set([0, old.frames, scope.start, scope.end]);
  for (const c of old.scenes)
    if (c.locked || c.start < scope.start || c.end > scope.end) {
      if (c.locked || c.start <= scope.start || c.start >= scope.end)
        cuts.add(c.start);
      if (c.locked || c.end <= scope.start || c.end >= scope.end)
        cuts.add(c.end);
    }
  for (const row of plan.arrangement)
    if (
      row.end > scope.start &&
      row.end < scope.end &&
      !guards.some((c) => c.start < row.end && row.end < c.end)
    )
      cuts.add(row.end);
  for (const g of guards)
    for (const t of cuts) if (t > g.start && t < g.end) cuts.delete(t);
  const times = [...cuts].sort((a, b) => a - b),
    next = [];
  for (let i = 1; i < times.length; i++) {
    const start = times[i - 1],
      end = times[i],
      prev = old.scenes[old.lookup[start]];
    if (outside({ start, end }) || prev.locked)
      next.push({
        source: prev.source,
        end,
        empty: prev.empty,
        edit: prev.empty
          ? null
          : {
              ...material(prev, old.cfg),
              trimBefore: (prev.trimBefore || 0) + start - prev.start,
              trimAfter: (prev.trimAfter || 0) + prev.end - end,
            },
      });
    else {
      const row = plan.arrangement.find((q) => q.end > start);
      next.push({ ...row, end, edit: { ...row.edit, inherit: false } });
    }
  }
  const layers = [];
  function slice(c, a, b) {
    const start = Math.max(c.start, a),
      end = Math.min(c.end, b);
    if (start < end)
      layers.push({
        ...c,
        start,
        end,
        trimBefore: (c.trimBefore || 0) + start - c.start,
        trimAfter: (c.trimAfter || 0) + c.end - end,
      });
  }
  for (const c of plan.clips) {
    const skip = [
      ...protectedNames,
      ...clips
        .filter(
          (l) =>
            l.start < c.end &&
            l.end > c.start &&
            l.target === c.target &&
            l.lane === c.lane,
        )
        .flatMap((l) =>
          s.active.filter((m) => matches(m, l.target)).map((m) => m.name),
        ),
    ];
    if (!s.active.some((m) => matches(m, c.target) && !skip.includes(m.name)))
      continue;
    slice({ ...c, except: skip }, scope.start, scope.end);
  }
  for (const c of old.clips) {
    const layer = asLayer(c, old.cfg);
    layer.except = [...(c.except || []), ...protectedNames];
    if (c.locked) layers.push(layer);
    else {
      slice(layer, 0, scope.start);
      slice(layer, scope.end, old.frames);
    }
  }
  for (const name of protectedNames) {
    const m = s.active.find((m) => m.name === name);
    if (!m) continue;
    const q = m.program,
      model = models.find((row) => row.name === name);
    const cfg = q.cfg;
    model.settings = {
      ...model.settings,
      style: cfg.style,
      palette: cfg.palette,
      colors: cfg.colors,
      masterFade: cfg.masterFade,
      intensity: cfg.intensity,
      fade: cfg.fade,
      dynamics: cfg.dynamics,
      hitMix: cfg.hitMix,
      auto: false,
      arrangement: q.scenes.map((c) => ({
        source: c.source,
        end: c.end,
        empty: c.empty,
        edit: c.empty ? null : material(c, q.cfg),
      })),
    };
    for (const c of q.clips)
      if (matches(m, c.target) && !c.except?.includes(name))
        layers.push({
          ...asLayer(c, q.cfg),
          target: "@" + name,
          except: undefined,
        });
  }
  const ends = [];
  for (const c of layers.sort((a, b) => a.lane - b.lane || a.start - b.start)) {
    let j = c.lane;
    while (ends[j] > c.start) j++;
    ends[j] = c.end;
    c.lane = j;
  }
  const merged = { ...plan, clips: layers, arrangement: next };
  if (region)
    for (const k of ["intensity", "fade", "dynamics", "hitMix", "masterFade"])
      merged[k] = old.cfg[k];
  return merged;
}
export function refine(plan, take, models) {
  tune(plan, take);
  for (const entry of models) {
    const m = s.layout.models.find((m) => m.name === entry.name);
    if (
      range ||
      m.protected ||
      (m.program?.scenes.some((c) => c.locked) && m.settings?.arrangement)
    )
      entry.settings = structuredClone(m.settings || {});
    else entry.settings = {};
  }
  return splitLocked(plan, s.masterShow, models);
}
