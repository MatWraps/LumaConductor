import { profileLabel } from "./profiles.js";
import { validateParams } from "./spatial.js";
import { validateFade } from "./fades.js";
import { bounds, fx, presets, palettes } from "./engine.js";
import { session } from "./session.js";
import { archiveSession } from "./recovery.js";
import { restoreDesign, roles, blends } from "./studio.js";
import { resetGeneration } from "./conductor.js";
import { stop, $, info, sync, update, post, optionSelect } from "./app.js";
import { validMix, matches } from "./motion.js";
import { resetHistory, remember, timeOf } from "./timeline.js";

function descriptor(m) {
  const [x, w] = bounds(m.points, "x"),
    [y, h] = bounds(m.points, "y");
  return { type: m.type, nodes: m.points.length, x: x + w / 2, y: y + h / 2 };
}
function groupSummary(models) {
  const totals = new Map();
  for (const m of models)
    if (m.enabled !== false) totals.set(m.role, (totals.get(m.role) || 0) + 1);
  return [...totals].map(([role, n]) => role + " × " + n).join(" · ");
}
function scaledPositions(models) {
  const coords = models.filter(
    (m) => Number.isFinite(m.x) && Number.isFinite(m.y),
  );
  if (!coords.length) return new Map();
  const [x, w] = bounds(coords, "x"),
    [y, h] = bounds(coords, "y");
  return new Map(coords.map((m) => [m.name, [(m.x - x) / w, (m.y - y) / h]]));
}
function matchModels(source, dest) {
  const src = scaledPositions(source),
    dst = scaledPositions(dest),
    assigned = new Map(),
    used = new Set();
  const clean = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");
  const tokens = (s) =>
    s
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter(Boolean);
  const edges = [];
  for (const m of dest)
    for (const s of source) {
      const exact = m.name === s.name,
        similar = clean(m.name) && clean(m.name) === clean(s.name);
      const group = (r) => (r.startsWith("Tree") ? "Trees" : r);
      if (!exact && (!s.enabled || group(m.role) !== group(s.role))) continue;
      const a = src.get(s.name),
        b = dst.get(m.name);
      const distance = a && b ? Math.hypot(a[0] - b[0], a[1] - b[1]) : 0;
      const count =
        s.nodes > 0
          ? Math.min(s.nodes, m.nodes) / Math.max(s.nodes, m.nodes)
          : 0;
      const common = tokens(m.name).filter((t) =>
        tokens(s.name).includes(t),
      ).length;
      const weight =
        (exact ? 1000 : similar ? 100 : 0) +
        (m.role === s.role ? 20 : 0) +
        (m.type === s.type ? 4 : 0) +
        5 * count +
        Math.min(5, common) * 2 -
        6 * distance;
      edges.push({ m, s, weight });
    }
  edges.sort((a, b) => b.weight - a.weight);
  for (const selected of [true, false])
    for (const repeat of [false, true])
      for (const { m, s } of edges) {
        if ((m.enabled !== false) !== selected) continue;
        if (!assigned.has(m.name) && (repeat || !used.has(s.name))) {
          assigned.set(m.name, s.name);
          used.add(s.name);
        }
      }
  return assigned;
}
function remapDesign(d, dest, assign) {
  const bySource = new Map(d.models.map((s) => [s.name, s])),
    targets = new Map();
  // Layers go to selected props. An unselected prop gets them only when no selected prop does.
  for (const selected of [true, false])
    for (const m of dest) {
      const name = assign.get(m.name);
      if ((m.enabled !== false) !== selected || !bySource.has(name)) continue;
      if (!targets.has(name)) targets.set(name, []);
      if (selected || !targets.get(name).length) targets.get(name).push(m.name);
    }
  const models = dest.map((m) => {
    const s = bySource.get(assign.get(m.name));
    return {
      name: m.name,
      role: m.role,
      enabled: m.enabled,
      settings: s?.settings || {},
    };
  });
  const clips = [];
  for (const c of d.clips || []) {
    const except = (c.except || []).flatMap((name) => targets.get(name) || []);
    const names = c.target.startsWith("@")
      ? (targets.get(c.target.slice(1)) || []).map((n) => "@" + n)
      : [c.target];
    for (const target of names) {
      if (clips.length >= 1500)
        throw Error("Too many mapped layers. Reduce repeated assignments.");
      clips.push({ ...c, target, except });
    }
  }
  return { ...d, models, clips };
}
function loadMapped(d) {
  const src = d.models;
  const dest = session.layout.models.map((m) => ({
    name: m.name,
    role: m.role,
    enabled: m.enabled,
    ...descriptor(m),
  }));
  if (
    !Array.isArray(src) ||
    !src.length ||
    (src.length === dest.length &&
      dest.every((m) =>
        src.some((s) => s.name === m.name && (!s.type || s.type === m.type)),
      ))
  ) {
    archiveSession();
    restoreDesign(d);
    resetGeneration();
    return;
  }
  if (
    src.some((s) => typeof s?.name !== "string" || !roles.includes(s.role)) ||
    src.length * dest.length > 250000
  )
    throw Error("Invalid or oversized model list.");
  stop();
  const assign = matchModels(src, dest),
    list = $("mapList");
  list.replaceChildren();
  $("mapInfo").textContent =
    "Matching by name, role, position and pixel count. Your current wiring and roles stay in place. Reuse a source on several props or keep only group effects.";
  const report = () => {
    const missed = src.filter(
      (s) => s.enabled && ![...assign.values()].includes(s.name),
    );
    $("mapNote").textContent =
      assign.size +
      " of " +
      dest.length +
      " assigned. " +
      (missed.length
        ? "Unused sources (individual edits skipped) · " +
          missed.map((s) => s.name).join(", ")
        : "All enabled sources used.");
  };
  for (const m of dest) {
    const row = document.createElement("label"),
      menu = document.createElement("select");
    menu.add(new Option("Group effects only", ""));
    src.forEach((s) => menu.add(new Option(s.name + " · " + s.role, s.name)));
    menu.value = assign.get(m.name) || "";
    menu.onchange = () => {
      if (menu.value) assign.set(m.name, menu.value);
      else assign.delete(m.name);
      report();
    };
    row.append(m.name + " · " + m.role + (m.enabled ? "" : " (off)"), menu);
    list.append(row);
  }
  report();
  $("cancelMap").onclick = () => $("mapping").close();
  $("applyMap").onclick = () => {
    try {
      archiveSession();
      restoreDesign(remapDesign(d, dest, assign));
      resetGeneration();
      $("mapping").close();
      info(
        "Mapped " + assign.size + " props. Check role assignments in Models.",
      );
    } catch (e) {
      $("mapNote").textContent = e.message;
    }
  };
  $("mapping").showModal();
}

// Files are declarative data. Only the fields below travel between displays.
const shelf = [];
function validatedPreset(raw) {
  if (
    raw?.format !== "LumaConductor/1" ||
    typeof raw.name !== "string" ||
    !raw.name.trim() ||
    raw.name.length > 54
  )
    throw Error("Choose a LumaConductor style or section JSON file.");
  const { name, kind, format } = raw;
  const validFx = (i) => Number.isInteger(i) && !!fx[i];
  const checkColors = (x) => {
    if (
      !Array.isArray(x) ||
      x.length !== 5 ||
      !x.every((v) => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v))
    )
      throw Error("Invalid colors.");
    return [...x];
  };
  if (kind === "Style") {
    if (
      raw.palette?.startsWith?.("My · ") &&
      !Object.hasOwn(palettes, raw.palette)
    )
      raw = { ...raw, palette: "Aurora" };
    const {
      style,
      colors,
      palette,
      effects,
      bars,
      intensity,
      dynamics,
      cycle,
      fade,
    } = raw;
    if (
      typeof style !== "string" ||
      !Object.hasOwn(presets, style) ||
      typeof palette !== "string" ||
      !Object.hasOwn(palettes, palette) ||
      !Array.isArray(effects) ||
      !effects.length ||
      effects.length > fx.length ||
      !effects.every(validFx) ||
      ![1, 2, 4, 8].includes(bars) ||
      !Number.isFinite(intensity) ||
      intensity < 5 ||
      intensity > 100 ||
      !Number.isFinite(dynamics) ||
      dynamics < 0 ||
      dynamics > 100
    )
      throw Error("Invalid style.");
    const tones = {};
    for (const [i, v] of Object.entries(raw.tones || {})) {
      if (!validFx(+i) || String(+i) !== i)
        throw Error("Invalid effect palette.");
      tones[i] = checkColors(v);
    }
    if (raw.hitMix != null && !validMix(raw.hitMix))
      throw Error("Invalid style hit mix.");
    return {
      name,
      kind,
      format,
      hitMix: raw.hitMix || [0, 0, 0],
      style,
      palette,
      colors: checkColors(colors),
      effects: [...effects],
      bars,
      intensity,
      dynamics,
      cycle: !!cycle,
      fade: !!fade,
      tones,
    };
  }
  if (
    !["Section", "Effect"].includes(kind) ||
    !Array.isArray(raw.layers) ||
    !raw.layers.length ||
    raw.layers.length > 500
  )
    throw Error("A section needs 1–500 effects.");
  const layers = raw.layers.map(
    ({
      start,
      end,
      effect,
      opacity,
      speed,
      target,
      blend,
      custom,
      hitMix,
      params,
      reverse,
      fades,
    }) => {
      validateParams(params);
      validateFade(fades);
      if (hitMix != null && !validMix(hitMix))
        throw Error("Invalid layer mix.");
      if (
        !Number.isFinite(start) ||
        !Number.isFinite(end) ||
        start < 0 ||
        end > 1 ||
        end <= start ||
        !validFx(effect) ||
        !Number.isFinite(opacity) ||
        opacity <= 0 ||
        opacity > 100 ||
        !Number.isFinite(speed) ||
        speed < 0.1 ||
        speed > 4 ||
        !roles.includes(target) ||
        !blends.includes(blend)
      )
        throw Error("Invalid section effect.");
      return {
        start,
        end,
        effect,
        opacity,
        speed,
        target,
        blend,
        hitMix,
        params,
        reverse,
        fades,
        custom: checkColors(custom),
      };
    },
  );
  return { name, kind, format, layers };
}
function capturePreset(kind, name, q) {
  const header = { kind, name, format: "LumaConductor/1" };
  if (kind === "Style")
    return validatedPreset({
      ...session.cfg,
      ...header,
      dynamics: session.cfg.dynamics ?? 0,
    });
  const layers = [],
    duration = q.end - q.start;
  for (const c of kind === "Effect"
    ? [session.chosen.c]
    : [...session.show.scenes, ...session.show.clips]) {
    if (c.empty || c.end <= q.start || c.start >= q.end) continue;
    if (
      session.selected &&
      c.target &&
      (!matches(session.selected, c.target) ||
        c.except?.includes(session.selected.name))
    )
      continue;
    let target = session.selected ? "All" : c.target || "All";
    if (target.startsWith("@"))
      target = session.active.find(
        (m) => m.name === target.slice(1),
      )?.role;
    if (!target) continue;
    const custom = c.colors.map(
      (rgb) => "#" + rgb.map((k) => k.toString(16).padStart(2, "0")).join(""),
    );
    layers.push({
      target,
      start: Math.max(0, (c.start - q.start) / duration),
      end: Math.min(1, (c.end - q.start) / duration),
      custom,
      fades: c.fades,
      params: c.params,
      reverse: c.reverse,
      hitMix: c.hitMix,
      effect: c.effect,
      opacity: c.opacity ?? 100,
      speed: c.speed || 1,
      blend: c.blend || "Replace",
    });
  }
  return validatedPreset({ ...header, layers });
}
function usePreset(p, q) {
  if (p.kind === "Style") {
    const { name, kind, format, ...settings } = structuredClone(p);
    resetHistory();
    Object.assign(session.cfg, settings, { arrangement: null, edits: {} });
    $("scope").selectedIndex = 0;
    sync();
    if (!session.selected) {
      delete session.master.sectionPlan;
      $("myRotation").checked = true;
    }
    return (
      "Applied " +
      name +
      " to " +
      (session.selected?.name || "the show") +
      ". Existing overlays kept."
    );
  }
  const at = (x) => q.start + Math.round(x * (q.end - q.start));
  const clips = p.layers
    .map((l) => ({ ...structuredClone(l), start: at(l.start), end: at(l.end) }))
    .filter(
      (c) =>
        c.end > c.start &&
        (session.selected || session.active.some((m) => matches(m, c.target))),
    );
  if (!clips.length)
    throw Error("No matching roles. Select a destination prop and try again.");
  const top = Math.max(0, ...session.cfg.clips.map((c) => c.lane));
  if (
    session.cfg.clips.length + clips.length > 1500 ||
    top + clips.length > 1500
  )
    throw Error("Too many layers for this design.");
  remember();
  let lane = 0,
    lastEnd = -1;
  for (const c of clips) {
    if (lastEnd > c.start) lane++;
    lastEnd = c.end;
    c.lane = top + 1 + lane;
    if (session.selected) c.target = "@" + session.selected.name;
    session.cfg.clips.push(c);
  }
  session.cursor = q.start / 40;
  update();
  return (
    "Added " +
    clips.length +
    " layers · " +
    (p.layers.length - clips.length) +
    " unmatched or too short. Undo to remove."
  );
}
function setupLibrary() {
  const current = () => shelf[$("shelf").selectedIndex];
  const section = () => session.show.sections[$("segment").selectedIndex];
  const status = (msg) => ($("libStatus").textContent = msg);
  function describe() {
    const p = current();
    for (const id of ["usePreset", "sharePreset", "forgetPreset"])
      $(id).disabled = !p;
    $("usePreset").textContent =
      p && p.kind !== "Style" ? "Fit to section" : "Apply style";
    status(
      !p
        ? "Save or import a preset to start your collection."
        : (p.kind === "Style"
            ? p.effects.length + " rotation effects · " + p.palette
            : p.layers.length + " layers · fit to the chosen section") +
            " · " +
            (session.selected?.name || "Whole show") +
            ".",
    );
  }
  let revision = null;
  async function persist(items) {
    if (revision === null) throw Error("Reopen the library before saving.");
    const res = await post("library", JSON.stringify({ revision, items }));
    revision = res.revision;
  }
  function locking(busy) {
    for (const id of [
      "saveStyle",
      "savePattern",
      "readPreset",
      "forgetPreset",
      "saveEffect",
      "libClose",
    ])
      $(id).disabled = busy;
    if (!busy) {
      $("saveEffect").disabled =
        !session.chosen || !!session.chosen.music || !!session.chosen.c.empty;
      $("forgetPreset").disabled = !current();
    }
  }
  async function save(p) {
    locking(true);
    try {
      await persist([...shelf, p]);
      add(p);
    } finally {
      locking(false);
    }
  }
  function add(p) {
    shelf.push(p);
    $("shelf").add(new Option(p.kind + " · " + p.name));
    $("shelf").selectedIndex = shelf.length - 1;
    describe();
  }
  $("libraryBtn").onclick = async () => {
    $("saveEffect").disabled =
      !session.chosen || !!session.chosen.music || !!session.chosen.c.empty;
    revision = null;
    locking(true);
    shelf.length = 0;
    $("shelf").replaceChildren();
    stop();
    const counts = {};
    optionSelect(
      "segment",
      session.show.sections.map(
        (q) =>
          q.label +
          " " +
          (counts[q.label] = (counts[q.label] || 0) + 1) +
          " · " +
          timeOf(q.start) +
          " – " +
          timeOf(q.end),
      ),
    );
    $("segment").selectedIndex = Math.max(
      0,
      session.show.sections.findIndex(
        (q) => q.end > Math.floor(session.cursor * 40),
      ),
    );
    $("presetName").value = "";
    describe();
    $("library").showModal();
    try {
      const data = await post("library", "{}");
      const items = data.items.map(validatedPreset);
      revision = data.revision;
      items.forEach(add);
    } catch (e) {
      status("Could not load library. " + e.message);
    } finally {
      locking(false);
    }
  };
  $("libClose").onclick = () => $("library").close();
  $("shelf").onchange = describe;
  $("forgetPreset").onclick = async () => {
    if (
      !confirm(
        "Remove this preset from the local library? Downloaded files stay in place.",
      )
    )
      return;
    const i = $("shelf").selectedIndex;
    locking(true);
    try {
      await persist(shelf.filter((p, j) => i !== j));
    } catch (e) {
      status(e.message);
      return;
    } finally {
      locking(false);
    }
    shelf.splice(i, 1);
    $("shelf").remove(i);
    describe();
  };
  $("sharePreset").onclick = () => {
    const p = current(),
      a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob([JSON.stringify(p, null, 2)], { type: "application/json" }),
    );
    a.download = "Luma-" + p.name.replace(/[^a-z0-9 _-]/gi, "_") + ".json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };
  for (const [id, kind] of [
    ["saveStyle", "Style"],
    ["savePattern", "Section"],
    ["saveEffect", "Effect"],
  ])
    $(id).onclick = async () => {
      try {
        await save(
          capturePreset(
            kind,
            $("presetName").value.trim() ||
              profileLabel(session.cfg.style) + " " + kind + " " + (shelf.length + 1),
            kind === "Effect" ? session.chosen.c : section(),
          ),
        );
      } catch (e) {
        status(e.message);
      }
    };
  $("pack").onclick = () => {
    if (!shelf.length) return status("Save a preset first.");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob([JSON.stringify({ format: "LumaPack/1", items: shelf })], {
        type: "application/json",
      }),
    );
    a.download = "LumaConductor-pack.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };
  $("readPreset").onclick = () => $("presetFile").click();
  $("presetFile").onchange = async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    try {
      if (file.size > 12000000) throw Error("Preset pack exceeds 12 MB.");
      const raw = JSON.parse(await file.text());
      if (raw.format === "LumaPack/1") {
        const rows = raw.items.map(validatedPreset);
        locking(true);
        try {
          await persist([...shelf, ...rows]);
          rows.forEach(add);
          status("Imported " + rows.length + " presets.");
        } finally {
          locking(false);
        }
      } else await save(validatedPreset(raw));
    } catch (e) {
      status(e.message);
    }
  };
  $("usePreset").onclick = () => {
    try {
      info(usePreset(current(), section()));
      $("library").close();
    } catch (e) {
      status(e.message);
    }
  };
}

export {
  groupSummary,
  loadMapped,
  setupLibrary,
  descriptor,
  matchModels,
  remapDesign,
  validatedPreset,
};
