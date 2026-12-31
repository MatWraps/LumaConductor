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
  overview=[];
  items = [];
  selection = [];
}
export function single(item) {
  selection = item ? [item] : [];
  summary();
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
  summary();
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
            "Change palette", paletteForSelection,
          ],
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
  seed = 0, nextSeed=0;
export const generationStart=()=>range?range.start/40:null;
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
export async function readGeneration(preview=false) {
  nextSeed=seed+1;
  if(!preview)seed=nextSeed;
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
    const theme = !plan.directed && !plan.follow && $("themes").checked && q.label !== "Unmarked";
    const key = tag + "|" + occurrence;
    const gap = Math.ceil((variety * pool.length) / 110);
    let options = pool.filter((id) => !gap || !used.slice(-gap).includes(id));
    if (!options.length) options = pool;
    let id = options[(nextSeed + take + i) % options.length];
    if (!favIds.length && !range && options.includes(e.effect) && variety <= 75)
      id = e.effect;
    if (theme && motifs.has(key)) {
      id = motifs.get(key);
      e.reverse = true;
    } else if (!variety && used.length) id = used.at(-1);
    if (theme) motifs.set(key, id);
    if ((!plan.directed && !plan.follow) || favIds.length) e.effect = id;
    used.push(id);
    if (stars.length) {
      e.palette = stars[(cues.indexOf(q) + take) % stars.length];
      e.inherit = false;
    }
    prev = row.end;
  }
  if (!plan.directed && !plan.follow && $("anticipate").checked) {
    for (const [i, c] of cues.entries()) {
      if (!i || !["Build", "Drop"].includes(c.label)) continue;
      if(s.analysis.deep?.silences?.some(([a,b])=>a*40<c.start && b*40>=c.start-8*s.masterShow.step))continue;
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
    if (favIds.length) c.effect = favIds[(nextSeed + i + take) % favIds.length];
    if (stars.length)
      c.pick = plan.arrangement.find((r) => r.end > (c.lane===15||c.lane===16?c.end:c.start))?.edit.palette || plan.palette;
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
      const i = plan.arrangement.findIndex((q) => q.end > start), row = plan.arrangement[i];
      // A scene cut by the region or a lock keeps its own clock, so brightness still lands on the right beat.
      const before = start - (plan.arrangement[i - 1]?.end ?? 0), after = row.end - end;
      next.push({ ...row, end, edit: { ...row.edit, inherit: false,
        ...(before > 0 || after > 0 ? { trimBefore: (row.edit?.trimBefore || 0) + Math.max(0, before), trimAfter: (row.edit?.trimAfter || 0) + Math.max(0, after) } : {}) } });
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
    if (!s.active.some((m) => matches(m, c.target) && !skip.includes(m.name) && !c.except?.includes(m.name)))
      continue;
    slice({ ...c, except: [...new Set([...(c.except || []), ...skip])] }, scope.start, scope.end);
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
import {applyBlocked} from "./rules-core.js";
export function refine(plan, take, models, blocked, finishing) {
  tune(plan, take);
  for(const clip of plan.clips){
    if(clip.effect>=50&&clip.effect<=57)
      clip.params={...clip.params,"Single pass":[[0,1]]};
  }
  applyBlocked(plan,blocked);
  finishing?.(plan);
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

import { browse } from "./picker.js";
import { selectProp } from "./selection.js";
import { editBase } from "./timeline.js";

// A local edit splits a shared overlay. Base edits follow the arrangement
// (or the edits map when the master still uses a rotating pattern).
function affected(x){
  if(x.base){
    const key=s.master.arrangement?"arrangement":"edits";
    return s.active.filter(m=>!m.settings?.arrangement && !m.settings?.[key]);
  }
  return s.active.filter(m=>matches(m,x.c.target)&&!x.c.except?.includes(m.name)&&
    (!x.c.auto || m.program.clips.some(c=>c.auto&&c.start===x.c.start&&c.effect===x.c.effect)));
}
function canShare(x){
  if(!s.selected)return true;
  if(!x.base)return !x.c.auto || s.masterShow.clips.some(c=>c.auto&&c.start===x.c.start);
  const other=s.masterShow.scenes[x.i];
  return affected(x).includes(s.selected)&&other&&other.start===x.c.start&&other.end===x.c.end&&other.effect===x.c.effect;
}
function targets(group){
  const set=new Set();
  for(const x of group){
    if(s.selected&&!canShare(x))set.add(s.selected);
    else for(const m of affected(x))set.add(m);
  }
  return [...set];
}
function label(list){
  return list.length===1?list[0].name:list.length+" props";
}
function scopeText(group){
  const list=targets(group);
  return s.selected?"Editing only "+s.selected.name+(list.length>1?" · Shared by "+list.length+" props. Other props keep their version.":""):
    "Changes "+label(list)+(list.length>1?" · "+list.map(m=>m.name).join(", "):"");
}
export function describeScope(id,x){
  const el=$(id);
  el.textContent=scopeText([x]);
  el.classList.toggle("shared",targets([x]).length>1);
}
function summary(){
  const group=chosen(),list=targets(group),b=$("impact");
  $("showMaster").hidden=!s.selected;
  $("paintPick").disabled=!group.length;
  $("paintPick").textContent=group.length>1?"Palette · "+group.length:"Palette";
  b.disabled=!group.length;
  b.textContent=!group.length?(s.selected?.name||"Choose an effect"):
    s.selected?"Only "+s.selected.name+(list.length>1?" · Shared by "+list.length:""):"Changes "+label(list);
  b.title=group.length?scopeText(group)+" · View props":"";
  b.classList.toggle("shared",list.length>1);
}
function mark(group){
  selection=group;
  s.chosen=group.at(-1)||null;
  for(const b of $("lanes").querySelectorAll(".picked"))b.classList.remove("picked");
  for(const item of group)item.el.classList.add("picked");
  $("deleteClip").disabled=$("editClip").disabled=!group.length;
  $("clipNote").textContent=group.length?group.length+" selected · Palette changes whole effects · Edit opens the last one":"Drag across the effects you want to recolor.";
  summary();
}
function paletteForSelection(rows=null){
  const group=Array.isArray(rows)?rows:chosen();
  const scoped=!!group[0]?.m;
  const explain=list=>scoped?"Only highlighted props · "+[...new Set(list.map(x=>x.m.name))].join(", "):scopeText(list);
  if(!group.length)return;
  const hint=$("paintSummary");
  stop();
  hint.hidden=false;
  const title=document.createElement("div");
  title.textContent=explain(group);
  const select=document.createElement("select");
  select.setAttribute("aria-label","Apply palette to");
  select.add(new Option("All "+group.length+" highlighted effects","all"));
  group.forEach((x,i)=>select.add(new Option((x.m?x.m.name+" · ":"")+x.c.label+" · "+timeOf(x.c.start)+" · "+(x.base?"Base":x.c.target),"item"+i)));
  select.hidden=group.length===1;
  select.disabled=select.hidden;
  const picked=()=>select.selectedIndex? [group[select.selectedIndex-1]]:group;
  select.onchange=()=>title.textContent=explain(picked());
  hint.replaceChildren(title,select);
  $("paletteBrowser").addEventListener("close",()=>{hint.hidden=true},{once:true});
  browse(group[0].c.pick||group[0].c.palette||s.cfg.palette,name=>{
    const list=picked();
    if(!Object.hasOwn(palettes,name)||!list.every(x=>(scoped?overview:items).includes(x)))return;
    if(scoped)return paintRows(list,name);
    const split=x=>s.selected&&x.c.target!=="@"+s.selected.name;
    if(s.cfg.clips.length+list.filter(x=>!x.base&&(x.c.auto||split(x))).length>1500)
      return info("Too many layers. Select fewer effects.");
    remember();
    for(const x of list){
      if(x.base){
        const old=s.cfg.arrangement?.[x.i]?.edit??s.cfg.edits?.[x.i];
        editBase(x.i,{...old,effect:x.c.effect,palette:name,inherit:false,custom:undefined});
      }else if(x.c.auto||split(x)){
        const c=asLayer(x.c,s.cfg);
        delete c.palette;
        storeLayer(x.c,{...c,custom:undefined,pick:name});
      }else{
        const c=s.cfg.clips[x.c.id];
        delete c.custom;
        c.pick=name;
      }
    }
    const where=s.selected?.name||label(targets(list));
    update();
    info(name+" · "+list.length+" effect"+(list.length===1?"":"s")+" · "+where+" · Undo to restore.");
  });
}
function equivalent(x){
  return items.find(y=>x.base?y.base&&x.i===y.i:!y.base&&(x.c.auto?y.c.auto&&x.c.start===y.c.start:y.c.id===x.c.id));
}
export function focusEffects(m,group){
  stop();
  if(m!==s.selected)selectProp(m);
  const layer=group.map(equivalent).filter(Boolean);
  mark(layer);
  if(layer.length){
    const x=layer[0];
    s.cursor=(x.c.start+x.c.end)/80;
    draw();
    const sc=$("scroll");
    sc.scrollTop+=x.el.getBoundingClientRect().top-$("songTrack").getBoundingClientRect().bottom-6;
  }
}
export function setupPicking(){
  $("paintPick").onclick=paletteForSelection;
  $("impact").onclick=()=>{
    const group=chosen(),list=targets(group);
    $("impactText").textContent=s.selected?"Your edits apply only to "+s.selected.name+".":"Your edits apply to the listed props. Choose one to edit it separately.";
    $("affectedNames").replaceChildren(...list.map(m=>{
      const relevant=group.filter(x=>targets([x]).includes(m));
      return button(m.name+" · "+relevant.length,()=>{$("impactDialog").close();focusEffects(m,relevant)});
    }));
    $("sharedEdit").hidden=!s.selected||list.length<2||!group.every(canShare);
    $("sharedEdit").onclick=()=>{$("impactDialog").close();focusEffects(null,group)};
    $("impactDialog").showModal();
  };
  $("closeImpact").onclick=()=>$("impactDialog").close();
  const high=$("highlight"),root=$("lanes");
  document.addEventListener("keydown",e=>{
    if(e.key==="Escape"&&root.classList.contains("highlighting")&&!document.querySelector("dialog[open]")){
      root.onpointercancel?.();enable(false);
    }
  });
  function enable(on){
    high.setAttribute("aria-pressed",String(on));
    root.classList.toggle("highlighting",on);
    if(on)$("clipNote").textContent="Drag across effects or prop rows. Touching any part selects that whole effect.";
  }
  high.onclick=()=>enable(!root.classList.contains("highlighting"));
  root.addEventListener("pointerdown",e=>{
    if(!root.classList.contains("highlighting")||e.button!==0||!e.target.closest(".lane")||e.target.closest(".cue"))return;
    e.preventDefault();e.stopPropagation();stop();
    const box=document.createElement("div");
    box.id="marquee";
    root.append(box);
    root.setPointerCapture(e.pointerId);
    const start=root.getBoundingClientRect(),x=e.clientX-start.left,y=e.clientY-start.top;

    const scoped=!!e.target.closest(".propStack");
    if(scoped)mark([]);
    const candidates=(scoped?overview:items).filter(a=>!a.c.empty&&!a.music).map(a=>{
      const r=a.el.getBoundingClientRect();
      return [a,r.left-start.left,r.right-start.left,r.top-start.top,r.bottom-start.top];
    });
    const previous=!scoped&&(e.ctrlKey||e.metaKey)?chosen():[];
    let rowHits=[];
    function move(ev){
      const rect=root.getBoundingClientRect(),u=ev.clientX-rect.left,v=ev.clientY-rect.top;
      const l=Math.min(x,u),r=Math.max(x,u),t=Math.min(y,v),b=Math.max(y,v);
      Object.assign(box.style,{left:l+"px",top:t+"px",width:r-l+"px",height:b-t+"px"});
      const hits=candidates.filter(([,a,z,c,d])=>z>l&&a<r&&d>t&&c<b).map(([a])=>a);
      if(scoped){
        for(const x of rowHits)x.el.classList.remove("picked");
        rowHits=hits;
        for(const x of hits)x.el.classList.add("picked");
        $("clipNote").textContent=hits.length+" selected · Release to choose a palette for these props.";
      }else mark([...new Set([...previous,...hits])]);
    }
    let ticking=0,last=e;
    const sc=$("scroll");
    function scrollEdge(){
      const r=sc.getBoundingClientRect(),y=$("songTrack").getBoundingClientRect().bottom;
      const dx=last.clientX>r.right-14?10:last.clientX<r.left+14?-10:0;
      const dy=last.clientY>r.bottom-14?7:last.clientY<y+10?-7:0;
      const top=sc.scrollTop,left=sc.scrollLeft;
      if(dx||dy){
        sc.scrollBy(dx,dy);
        if(top!==sc.scrollTop||left!==sc.scrollLeft)move(last);
      }
      ticking=requestAnimationFrame(scrollEdge);
    }
    function finish(){cancelAnimationFrame(ticking);box.remove();root.onpointermove=root.onpointerup=root.onpointercancel=null;enable(false)}
    root.onpointermove=ev=>{
      last=ev;move(ev);
      if(!ticking)ticking=requestAnimationFrame(scrollEdge);
    };
    root.onpointerup=ev=>{
      move(ev);finish();
      if(scoped&&rowHits.length){
        $("paletteBrowser").addEventListener("close",()=>{for(const x of rowHits)x.el.classList.remove("picked")},{once:true});
        paletteForSelection(rowHits);
      }
    };
    root.onpointercancel=()=>{finish();mark(previous)};
  },true);
}

let overview=[];
export function registerOverview(m,x,b){
  overview.push({...x,m,el:b});
}
// Apply a rectangle of model-specific overrides without changing the
// master scene or the appearance of any unselected row.
function paintRows(list,name){
  const models=[...new Set(list.map(x=>x.m))];
  const added=list.filter(x=>!x.base&&(x.c.auto||x.c.target!=="@"+x.m.name));
  if(s.cfg.clips.length+added.length>1500)return info("Too many layers. Highlight fewer props.");
  remember(models.filter(m=>m!==s.selected).map(m=>m.name));
  for(const x of list){
    const m=x.m, cfg=m===s.selected?s.cfg:(m.settings??={});
    if(x.base){
      const key=m.program.cfg.arrangement?"arrangement":"edits";
      cfg[key]??=structuredClone(m.program.cfg[key]||{});
      const old=key==="arrangement"?cfg[key][x.i].edit:cfg[key][x.i];
      const edit={...old,effect:x.c.effect,palette:name,inherit:false,custom:undefined};
      if(key==="arrangement")cfg[key][x.i].edit=edit;
      else cfg[key][x.i]=edit;
      continue;
    }
    const target="@"+m.name;
    const original=s.cfg.clips[x.c.id];
    if(!x.c.auto&&original.target===target){
      delete original.custom;
      original.pick=name;
      continue;
    }
    if(x.c.auto)cfg.omit=[...new Set([...(m.program.cfg.omit||[]),...(cfg.omit||[]),x.c.start])];
    else original.except=[...new Set([...(original.except||[]),m.name])];
    const clip={...(x.c.auto?asLayer(x.c,s.cfg):original),target,pick:name,custom:undefined};
    delete clip.except;
    delete clip.palette;
    let lane=Math.max(1,clip.lane||1);
    while(s.cfg.clips.some(c=>c.lane===lane&&c.start<clip.end&&c.end>clip.start))lane++;
    clip.lane=lane;
    s.cfg.clips.push(clip);
  }
  update();
  info(name+" · "+list.length+" effects on "+label(models)+" · Undo restores the entire highlight.");
}
