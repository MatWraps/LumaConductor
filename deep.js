// Deep analysis in the editor: run it, show progress, apply the result to the
// session, draw the analysis rows under the waveform and add xLights timing tracks.
import { session as s } from "./session.js";
import { $, info, update, draw, seek, clock, post } from "./app.js";
import { refineAnalysis, validDeep, deepHits, gridFrom, summary, deepTracks, TRACKS } from "./deep-core.js";

const LANES = [
  ["sections", "Sections", true],
  ["beats", "Beats and bars", true],
  ["builds", "Builds and drops", true],
  ["kick", "Kick", true],
  ["snare", "Snare and clap", true],
  ["hats", "Hi-hats", false],
  ["bass", "Bass notes", false],
  ["melody", "Melody", false],
  ["vocals", "Vocals and lyrics", true],
  ["key", "Key", false],
  ["motifs", "Motifs", false],
];
const SECTION_COLORS = {
  Intro: "#6f7bd8", Verse: "#5aa7d6", "Pre-chorus": "#e0b04a", Build: "#f08a3c",
  Chorus: "#e5577a", Drop: "#ff3d6e", Breakdown: "#5ec7a5", Bridge: "#9b7be0",
  Instrumental: "#4fb3c8", Outro: "#7a7f9e", Silence: "#2a2d3c",
};
const LANE_H = 13;
let lanesOn = new Set(LANES.filter((l) => l[2]).map((l) => l[0]));
let poll = 0, track = null, digest = "", drawnKey = "", settings = null;

const store = (key, value) => { try { localStorage.setItem("luma.deep." + key, value); } catch {} };
const read = (key) => { try { return localStorage.getItem("luma.deep." + key); } catch { return null; } };

async function call(url, body = {}) {
  return post(url, JSON.stringify(body));
}

async function hashFile(file) {
  const bytes = await file.arrayBuffer();
  const sum = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(sum)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function setStatus(text, busy = false) {
  $("deepStatus").textContent = text;
  $("deepProgress").hidden = !busy;
}

function showSummary(d) {
  const box = $("deepSummary");
  if (!d) { box.hidden = true; box.replaceChildren(); return; }
  const m = summary(d);
  const rows = [
    ["Tempo", m.tempo + " · " + m.meter],
    ...(d.review ? [
      ["Timing", d.review.support ? "Steady pulse detected · following live beat times" : "Following performed beats"],
      ...(d.review.originalMeter!==d.meter ? [["Meter corrected",d.review.originalMeter+"/4 → "+d.meter+"/4"]] : []),
      ["Drums", d.review.filtered + " weak detections removed"],
      ...d.review.changes.map(([a,b])=>["Drop adjusted", a.toFixed(3)+" → "+b.toFixed(3)+" s"]),
    ] : []),
    ["Key", m.key + (m.keyChanges ? " · " + m.keyChanges + " key change" + (m.keyChanges > 1 ? "s" : "") : "")],
    ["Sections", m.sections + " · " + m.parts],
    ["Builds / drops", m.builds + " / " + m.drops],
    ["Lyrics", m.words ? m.words + " words with timing" : "None found"],
    ["Motifs", m.motifs ? m.motifs + " repeating riffs" : "None found"],
    ["Method", m.stems + " · " + m.beats + (m.seconds ? " · " + Math.round(m.seconds) + " s" : "")],
  ];
  box.replaceChildren(...rows.flatMap(([k, v]) => {
    const dt = document.createElement("dt"), dd = document.createElement("dd");
    dt.textContent = k; dd.textContent = v;
    return [dt, dd];
  }));
  box.hidden = false;
}

export function applyDeep(d, { quiet = false } = {}) {
  const a = s.analysis;
  if (!a || s.silent || !validDeep(d)) return false;
  if (Math.abs(d.duration - s.track.duration) > 1.5) {
    if (!quiet) info("This analysis belongs to a different recording. Analyze this song again.");
    return false;
  }
  const frames = Math.ceil(s.track.duration * 40);
  d = refineAnalysis(d);
  delete s.master.stageSections;
  a.deep = d;
  a.hits = deepHits(d, frames);
  a.key = null; // rebuild music sections from the analysis on the next update
  const grid = gridFrom(d);
  a.bpm = grid.bpm; a.offset = grid.offset;
  $("bpm").value = grid.bpm;
  $("offset").value = grid.offset;
  update();
  drawnKey = "";
  $("deepLanes").hidden = false;
  showSummary(d);
  $("composer").dispatchEvent(new Event("analysisApplied"));
  $("deepRun").textContent = "Analyze again";
  setStatus("Deep analysis in use. Music sections, hits and the beat grid now come from it.");
  if (!quiet) info("Deep analysis applied · " + summary(d).sections + " sections · " + grid.bpm + " BPM");
  requestAnimationFrame(draw);
  return true;
}

// Called by setTrack whenever a new recording is loaded.
export function deepTrackChanged(file) {
  track = s.track; digest = "";
  clearInterval(poll);
  $("deepCancel").hidden = true;
  $("deepLanes").hidden = true;
  showSummary(null);
  $("deepRun").textContent = "Analyze song";
  $("deepRun").disabled = !file || s.silent;
  if (!file || s.silent) {
    setStatus(s.silent ? "Animations have no audio to analyze." : "Load your own song to analyze it.");
    return;
  }
  setStatus("Checking for a saved analysis…");
  const mine = s.track;
  hashFile(file).then(async (h) => {
    if (s.track !== mine) return;
    digest = h;
    const found = await call("deep/cached", { hash: h }).catch(() => null);
    if (s.track !== mine) return;
    if (validDeep(found) && (settings?.analysis?.autoApply ?? true)) {
      applyDeep(found, { quiet: true });
      info("Saved deep analysis loaded for this song.");
    } else {
      await refreshPack();
    }
  }).catch(() => setStatus("Could not read this file for analysis."));
}

async function refreshPack() {
  const st = await call("pack/status").catch(() => null);
  if (!st) return setStatus("Deep analysis needs the local LumaConductor server.");
  if (st.job?.running) return watch();
  if (st.install.running) {
    setStatus("Installing the Analysis Pack · " + st.install.message, true);
    $("deepProgress").value = st.install.progress;
    clearTimeout(poll);
    poll = setTimeout(refreshPack, 1500);
    return;
  }
  if (!s.analysis?.deep)
    setStatus(st.ready
      ? "Ready. Analyze finds sections, beats, every drum hit, notes, key, lyrics and motifs."
      : "Install the free Analysis Pack to enable deep analysis (one-time download, " + st.download + ").");
  $("deepRun").textContent = s.analysis?.deep ? "Analyze again" : st.ready ? "Analyze song" : "Install Analysis Pack…";
  $("deepRun").dataset.mode = st.ready ? "run" : "install";
  return st;
}

async function run() {
  if ($("deepRun").dataset.mode === "install") return openPack();
  if (!s.song || s.silent) return;
  if ((s.master?.musicSections || s.cfg?.musicSections) &&
      !confirm("Replace your edited music sections with the new analysis?")) return;
  const res = await fetch("/deep/start", {
    method: "POST",
    headers: { "X-Luma": "1", "X-Name": encodeURIComponent(s.song.name).slice(0, 200) },
    body: s.song,
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) return setStatus(body.error || "Analysis could not start.");
  watch();
}

function watch() {
  clearTimeout(poll);
  $("deepRun").disabled = true;
  $("deepCancel").hidden = false;
  const mine = s.track;
  const tick = async () => {
    const st = await call("deep/status").catch(() => null);
    if (s.track !== mine) return;
    if (!st) { poll = setTimeout(tick, 2000); return; }
    if (st.running) {
      $("deepProgress").value = st.progress || 0;
      const secs = st.started ? Math.round(Date.now() / 1000 - st.started) : 0;
      setStatus(st.message + " · " + clock(secs), true);
      poll = setTimeout(tick, 1000);
      return;
    }
    $("deepRun").disabled = false;
    $("deepCancel").hidden = true;
    if (st.error) return setStatus(st.error);
    if(!digest || st.hash!==digest)return refreshPack();
    const result = await call("deep/cached", { hash: st.hash }).catch(() => null);
    if(s.track!==mine || st.hash!==digest)return;
    if (!applyDeep(result)) setStatus("The analysis finished but could not be read. Try again.");
    if (st.notes?.length) $("deepStatus").title = st.notes.join("\n");
  };
  tick();
}

// --------------------------------------------------------------------------- timeline rows

function laneItems(id, d) {
  switch (id) {
    case "sections": return d.sections.map((x) => ({ a: x.start, b: x.end, label: x.label + " " + x.group,
      color: SECTION_COLORS[x.label] || "#777", tip: `${x.label} ${x.group} · ${clock(x.start)}–${clock(x.end)} · ${x.bars} bars · confidence ${Math.round(x.confidence * 100)}%` }));
    case "beats": {
      const downs = new Set(d.downbeats.map((t) => Math.round(t * 100)));
      return d.beats.map((t) => ({ a: t, tick: downs.has(Math.round(t * 100)) ? 1 : 0.45, color: downs.has(Math.round(t * 100)) ? "#d7dcff" : "#646a8c" }));
    }
    case "builds": return [
      ...(d.builds || []).map((x) => ({ a: x.start, b: x.end, label: "Build" + (x.riser ? " · riser" : "") + (x.roll ? " · roll" : ""),
        color: "#f08a3c", ramp: true, tip: `Build ${clock(x.start)}–${clock(x.end)}${x.drop != null ? " → drop at " + clock(x.drop) : ""}` })),
      ...(d.drops || []).map((t) => ({ a: t, tick: 1, color: "#ff3d6e", wide: 3, tip: "Drop at " + clock(t) })),
    ];
    case "kick": case "snare": case "hats":
      return (d.events?.[id] || []).map(([t, v]) => ({ a: t, tick: 0.35 + 0.65 * v,
        color: { kick: "#ff7a59", snare: "#ffd166", hats: "#9be7ff" }[id] }));
    case "bass": return (d.notes?.bass || []).map((x) => ({ a: x.start, b: x.end, pitch: x.midi, lo: 28, hi: 60, color: "#7cf5b4", tip: "Bass " + x.name }));
    case "melody": return (d.notes?.melody || []).map((x) => ({ a: x.start, b: x.end, pitch: x.midi, lo: 48, hi: 86, color: "#c39bff", tip: "Melody " + x.name }));
    case "vocals": return [
      ...(d.vocals || []).map(([a, b]) => ({ a, b, color: "#ff9fd4", fill: 0.22 })),
      ...(d.lyrics?.words || []).map((w) => ({ a: w.start, b: w.end, label: w.word, color: "#ffc6e6", tip: `"${w.word}" at ${clock(w.start)}` })),
    ];
    case "key": return (d.key?.spans || []).map((x) => ({ a: x.start, b: x.end, label: x.name, color: "#8fa2ff" }));
    case "motifs": return (d.motifs || []).flatMap((m, i) => m.occurrences.map(([a, b]) => ({ a, b, label: m.name,
      color: ["#ffb86b", "#6bd6ff", "#c6ff6b", "#ff6bd6", "#b88cff", "#6bffc0", "#ffd86b", "#ff8c8c"][i % 8], tip: `${m.name} · ${m.occurrences.length} times` })));
  }
  return [];
}

export function drawDeep() {
  const c = $("deepLanes"), d = s.analysis?.deep;
  if (!c || c.hidden || !d) return;
  const lanes = LANES.filter((l) => lanesOn.has(l[0]));
  c.style.height = Math.max(LANE_H, lanes.length * LANE_H) + "px";
  const w = c.clientWidth, h = lanes.length * LANE_H;
  const key = [w, h, [...lanesOn].join(), d.duration, d.seconds, s.zoom].join("|");
  if (key === drawnKey || !w) return;
  drawnKey = key;
  const r = Math.min(2, devicePixelRatio, 16000 / Math.max(1, w));
  c.width = Math.round(w * r); c.height = Math.round(h * r);
  const g = c.getContext("2d");
  g.setTransform(r, 0, 0, r, 0, 0);
  g.clearRect(0, 0, w, h);
  const X = (t) => (w * t) / s.track.duration;
  g.font = "9px Segoe UI,sans-serif";
  g.textBaseline = "middle";
  lanes.forEach(([id, name], row) => {
    const y = row * LANE_H;
    g.fillStyle = row % 2 ? "#ffffff07" : "#ffffff03";
    g.fillRect(0, y, w, LANE_H);
    for (const it of laneItems(id, d)) {
      const x = X(it.a);
      g.fillStyle = it.color;
      if (it.tick !== undefined) {
        const th = (LANE_H - 2) * it.tick;
        g.fillRect(x, y + LANE_H - 1 - th, it.wide || 1, th);
      } else if (it.pitch !== undefined) {
        const p = Math.max(0, Math.min(1, (it.pitch - it.lo) / (it.hi - it.lo)));
        g.fillRect(x, y + 1 + (1 - p) * (LANE_H - 4), Math.max(1, X(it.b) - x), 2);
      } else {
        const len = Math.max(1, X(it.b) - x);
        g.globalAlpha = it.fill ?? (it.ramp ? 1 : 0.55);
        if (it.ramp) {
          const grad = g.createLinearGradient(x, 0, x + len, 0);
          grad.addColorStop(0, it.color + "22"); grad.addColorStop(1, it.color);
          g.fillStyle = grad;
        }
        g.fillRect(x, y + 1, len - 1, LANE_H - 2);
        g.globalAlpha = 1;
        if (it.label && len > g.measureText(it.label).width + 6) {
          g.fillStyle = "#0d0f17";
          g.fillText(it.label, x + 3, y + LANE_H / 2 + 0.5);
        }
      }
    }
    // Lane names for rows without their own labels, placed in empty space only.
    if (!["sections", "builds", "key", "motifs"].includes(id)) {
      g.fillStyle = "#ffffff4d";
      const busy = laneItems(id, d).map((it) => [X(it.a) - 2, X(it.b ?? it.a) + 2]);
      const width = g.measureText(name).width + 8;
      for (let x = 4; x < w; x += 900)
        if (!busy.some(([a, b]) => b > x && a < x + width)) g.fillText(name, x, y + LANE_H / 2 + 0.5);
    }
  });
}

function hover(e) {
  const d = s.analysis?.deep, c = $("deepLanes");
  if (!d) return;
  const lanes = LANES.filter((l) => lanesOn.has(l[0]));
  const lane = lanes[Math.floor(e.offsetY / LANE_H)];
  if (!lane) return;
  const t = (e.offsetX / c.clientWidth) * s.track.duration;
  const slack = (6 / c.clientWidth) * s.track.duration;
  const hit = laneItems(lane[0], d).filter((it) => it.tip && (it.b !== undefined
    ? it.a - slack <= t && t <= it.b + slack : Math.abs(it.a - t) <= slack)).at(-1);
  c.title = lane[1] + (hit ? " · " + hit.tip : " · " + clock(t));
}

function laneToggles() {
  const box = $("deepLaneToggles");
  box.replaceChildren(...LANES.map(([id, name]) => {
    const label = document.createElement("label"), input = document.createElement("input");
    input.type = "checkbox"; input.checked = lanesOn.has(id);
    input.onchange = () => {
      input.checked ? lanesOn.add(id) : lanesOn.delete(id);
      store("lanes", [...lanesOn].join(","));
      drawnKey = ""; drawDeep();
    };
    label.append(input, " " + name);
    return label;
  }));
}

function exportToggles() {
  const saved = read("tracks");
  const on = new Set(saved ? saved.split(",") : TRACKS.map((t) => t[0]));
  $("deepTrackList").replaceChildren(...TRACKS.map(([id, name, hint]) => {
    const label = document.createElement("label"), input = document.createElement("input");
    input.type = "checkbox"; input.checked = on.has(id); input.dataset.track = id;
    input.onchange = () => store("tracks", [...$("deepTrackList").querySelectorAll("input:checked")].map((i) => i.dataset.track).join(","));
    label.title = hint;
    label.append(input, " " + name.replace("Deep ", ""));
    return label;
  }));
}

// Timing tracks for the exporter, or undefined when not wanted.
export function deepTimingTracks(frames) {
  const d = s.analysis?.deep;
  if (!d || s.silent || !$("deepExport").checked) return undefined;
  const ids = [...$("deepTrackList").querySelectorAll("input:checked")].map((i) => i.dataset.track);
  return deepTracks(d, frames, ids);
}

// --------------------------------------------------------------------------- pack dialog

async function openPack() {
  const st = await refreshPack();
  if (!st) return;
  settings = await call("settings").catch(() => settings);
  $("packFolder").textContent = st.folder;
  $("packGpu").textContent = st.gpu?.startsWith("nvidia")
    ? "NVIDIA graphics card found (" + st.gpu.slice(7) + "). Analysis will use it and run much faster."
    : st.gpu === "apple" ? "Apple silicon found. Analysis runs on the processor and graphics."
    : "No NVIDIA graphics card found. Analysis runs on the processor and takes a few minutes per song.";
  $("packSize").textContent = st.download;
  $("packState").textContent = st.ready
    ? "Installed" + (st.variant ? " · " + { cuda: "NVIDIA GPU", cpu: "processor", mps: "Apple" }[st.variant] : "")
    : st.install.error ? "Install failed: " + st.install.error : "Not installed";
  const comps = st.components || {};
  $("packParts").textContent = st.ready ? [
    comps.demucs ? "✓ Instrument separation" : "✗ Instrument separation (basic fallback)",
    comps.beat_this ? "✓ AI beat tracking" : "✗ AI beat tracking (classic fallback)",
    comps.faster_whisper ? "✓ Lyrics" : "✗ Lyrics",
  ].join(" · ") : "";
  $("packInstall").textContent = st.ready ? "Reinstall" : "Install";
  $("packInstall").disabled = $("packCpu").disabled = st.install.running;
  $("packRemove").hidden = !st.ready;
  $("lyricModel").value = settings?.analysis?.lyrics || "small.en";
  $("deepDevice").value = settings?.analysis?.device || "auto";
  $("keepStems").checked = !!settings?.analysis?.keepStems;
  $("autoApply").checked = settings?.analysis?.autoApply ?? true;
  if (!$("packDialog").open) $("packDialog").showModal();
}

async function savePackOptions() {
  settings = await call("settings", { analysis: {
    lyrics: $("lyricModel").value, device: $("deepDevice").value,
    keepStems: $("keepStems").checked, autoApply: $("autoApply").checked,
  } }).catch((e) => { info(e.message); return settings; });
}

async function install(cpu) {
  await savePackOptions();
  try {
    await call("pack/install", { cpu });
  } catch (e) {
    $("packState").textContent = e.message;
    return;
  }
  $("packDialog").close();
  refreshPack();
}

export function setupDeep() {
  const saved = read("lanes");
  if (saved !== null) lanesOn = new Set(saved.split(",").filter(Boolean));
  laneToggles();
  exportToggles();
  $("deepExport").checked = read("export") !== "false";
  $("deepExport").onchange = () => store("export", String($("deepExport").checked));
  $("deepRun").onclick = run;
  $("deepCancel").onclick = () => call("deep/cancel").catch(() => {});
  $("deepSetup").onclick = openPack;
  $("packClose").onclick = async () => { await savePackOptions(); $("packDialog").close(); };
  $("packInstall").onclick = () => install(false);
  $("packCpu").onclick = () => install(true);
  $("packRemove").onclick = async () => {
    if (!confirm("Remove the Analysis Pack? Saved analyses stay. You can install it again later.")) return;
    await call("pack/remove").catch((e) => info(e.message));
    openPack();
  };
  $("packLocations").onclick = () => { $("packDialog").close(); $("openSettings").click(); };
  const c = $("deepLanes");
  c.onpointermove = hover;
  c.onpointerdown = (e) => seek((e.offsetX / c.clientWidth) * s.track.duration);
  new ResizeObserver(() => { drawnKey = ""; drawDeep(); }).observe(c);
  call("settings").then((v) => (settings = v)).catch(() => {});
  if (track !== s.track) deepTrackChanged(s.song);
}
