import { categories, profileLabel } from "./profiles.js";
import { paletteMenu } from "./picker.js";
import { motionSpeed } from "./studio.js";
import { controls, defaults } from "./fades.js";
import {
  demoLayout,
  presets,
  palettes,
  prepare,
  fract,
  sin,
  TAU,
  hash,
  clamp,
  analyze,
  bounds,
  fx,
  parseLayout,
  limitLights,
  MAX_LIGHTS,
} from "./engine.js";
import {
  compileShows,
  propRows,
  selectProp,
  clearSelection,
  beginView,
  markView,
  setupSelection,
} from "./selection.js";
import {
  checkSession,
  archiveSession,
  recordManualSave,
  setupRecovery,
} from "./recovery.js";
import { validMix, matches, listen, paint } from "./motion.js";
import { resetHistory, lanes, slots, remember, editBase } from "./timeline.js";
import { colorsUI, modeNote, saveDesign, setupStudio } from "./studio.js";
import { tempoUI, resetTaps, setupTempo } from "./tempo.js";
import {
  projectLayout,
  sendProject,
  useLayout,
  resetGeneration,
} from "./conductor.js";
import { session } from "./session.js";
import { groupSummary, loadMapped, setupLibrary } from "./library.js";

const $ = (id) => document.getElementById(id);

let audio,
  source,
  origin = 0;
const clock = (t) =>
  Math.floor(t / 60) + ":" + String(Math.floor(t % 60)).padStart(2, "0");
function info(message) {
  $("info").textContent = message;
}
function button(text, click) {
  const b = document.createElement("button");
  b.textContent = text;
  b.onclick = click;
  return b;
}
function optionSelect(id, values) {
  $(id).replaceChildren(...values.map((value) => new Option(value, value)));
}
const hitMixers = {};
function makeHitMixer(id, scope, clip = false) {
  const root = $(id);
  const head = document.createElement("div"),
    title = document.createElement("small");
  head.className = "row";
  title.textContent = "MUSIC HITS";
  head.append(title);
  const inherit = document.createElement("input");
  if (clip) {
    const label = document.createElement("label");
    inherit.type = "checkbox";
    label.append(inherit, "Override mix");
    head.append(label);
  }
  const body = document.createElement("div"),
    controls = document.createElement("div");
  controls.className = "hitButtons";
  root.append(head, body);
  const inputs = [],
    meters = [],
    outputs = [];
  const read = () =>
    clip && !inherit.checked ? null : inputs.map((x) => +x.value);
  function refresh() {
    body.hidden = clip && !inherit.checked;
    inputs.forEach((x, i) => (outputs[i].value = x.value + "%"));
  }
  function change() {
    refresh();
    if (id === "liveHits") {
      session.cfg.hitMix = read();
      compileShows();

      draw();
      checkSession();
      showCheck();
    }
  }
  function set(mix) {
    inherit.checked = validMix(mix);
    const values = mix || (clip ? session.cfg?.hitMix : null) || [0, 0, 0];
    inputs.forEach((x, i) => (x.value = values[i]));
    refresh();
  }
  inherit.onchange = change;
  ["Bass", "Mid", "Treble"].forEach((band, i) => {
    const row = document.createElement("label"),
      slider = document.createElement("input");
    const meter = document.createElement("i"),
      out = document.createElement("output");
    row.className = "hitRow";
    row.title = [
      "Kick and low bass",
      "Snare body, vocals and guitars",
      "Snare crack, claps and cymbals",
    ][i];
    slider.type = "range";
    slider.id = id + band;
    slider.min = 0;
    slider.max = 100;
    slider.step = 1;
    slider.setAttribute("aria-label", scope + " " + band);
    out.htmlFor.add(slider.id);
    slider.oninput = change;
    row.append(band, slider, out);
    if (id === "liveHits") row.append(meter);
    inputs.push(slider);
    meters.push(meter);
    outputs.push(out);
    body.append(row);
  });
  for (const [label, values] of [
    ["Kick", [75, 0, 0]],
    ["Snare", [0, 65, 45]],
    ["Off", [0, 0, 0]],
  ]) {
    controls.append(
      button(label, () => {
        set(values);
        change();
      }),
    );
  }
  if (clip) body.append(controls);
  else head.append(controls);
  hitMixers[id] = { read, set, meters };
  set(null);
}
function setupHits() {
  makeHitMixer("liveHits", "Preview and export");
  makeHitMixer("autoHits", "Auto Generate");
  makeHitMixer("sceneHits", "Scene", true);
  makeHitMixer("layerHits", "Layer", true);
}

function style(name) {
  resetHistory();
  $("scope").selectedIndex = 0;
  const [palette, intensity, bars, effects] = presets[name];
  session.cfg = {
    relay: session.cfg?.relay,
    musicSections: session.cfg?.musicSections,
    masterFade: session.cfg?.masterFade,
    manual: session.cfg?.manual ?? true,
    style: name,
    hitMix: session.cfg?.hitMix ?? [0, 0, 0],
    dynamics: session.cfg?.dynamics ?? 85,
    palette,
    colors: [...palettes[palette]],
    intensity,
    bars,
    effects: [...effects],
    clips: session.cfg?.clips || [],
    auto: session.cfg?.auto ?? false,
    tones: {},
    cycle: false,
    fade: true,
  };
  sync();
}
function sync() {
  hitMixers.liveHits.set(session.cfg.hitMix);
  if (session.cfg.manual) {
    $("applyMode").selectedIndex = 1;
    $("only").hidden = $("all").hidden = true;
  }
  $("auto").checked = !!session.cfg.auto;
  $("auto").disabled = !!session.cfg.manual;
  colorsUI();

  $("cycle").checked = session.cfg.cycle;
  $("fade").checked = session.cfg.fade;
  $("intensity").value = session.cfg.intensity;
  $("dynamics").value = session.cfg.dynamics ?? 0;
  update();
}
function update() {
  $("simpleStyle").value=session.cfg.style;
  for (const [id, selected] of [
    ["styles", (i) => $("styles").children[i].dataset.profile === session.cfg.style],
    ["bars", (i) => 2 ** i === session.cfg.bars],
    ["effects", (i) => session.cfg.effects.includes(i)],
  ])
    Array.from($(id).children).forEach((b, i) =>
      b.tagName!=="SMALL" && b.setAttribute("aria-pressed", selected(i)),
    );
  $("level").value = session.cfg.intensity + "%";
  $("responseLevel").value = (session.cfg.dynamics ?? 0) + "%";
  session.cfg.bpm = Math.max(30, Math.min(400, +$("bpm").value || 120));
  session.cfg.offset = Math.max(0, Math.min(2000, +$("offset").value || 0));
  $("bpm").value = session.cfg.bpm;
  $("offset").value = session.cfg.offset;
  tempoUI();
  compileShows();
  const fade = session.show.masterFade;
  $("showFades").textContent =
    (session.selected ? "Prop" : "Show") +
    " fades · " +
    fade.rise / 40 +
    " s in / " +
    fade.fall / 40 +
    " s out";
  const blank = !session.active.some(
    (m) =>
      m.program.scenes.some((s) => !s.empty) ||
      m.program.clips.some(
        (c) => matches(m, c.target) && !c.except?.includes(m.name),
      ),
  );
  $("blankHint").hidden = !blank;
  $("export").disabled = $("send").disabled = blank;
  propRows();
  delete $("effects").dataset.now;
  lanes();
  draw();
  checkSession();
  showCheck();
}
function mapLayout() {
  session.active = session.layout.models.filter((m) => m.enabled);
  session.stage = prepare(session.active);
  session.active.forEach((m, i) => {
    m.rank = i;
    m.count = session.active.length;
  });
  projectLayout();
  const selection = session.selected?.name;
  optionSelect("focusProp", [
    "Whole display",
    ...session.active.map((m) => m.name),
  ]);
  if (session.active.some((m) => m.name === selection))
    $("focusProp").value = selection;
  for (const m of session.active)
    m.rgb = new Uint8ClampedArray(m.points.length * 3);
  $("models").textContent =
    session.active.length +
    " models" +
    (session.layout.skipped.length
      ? " · " + session.layout.skipped.length + " skipped"
      : "") +
    "  ›";
  $("nodes").textContent = session.stage.pts.length.toLocaleString() + " nodes";
  showSkipped();
}
// Say plainly which props will stay dark, instead of only counting them.
function showSkipped() {
  const names = session.layout.skipped, total = names.length + session.layout.models.length;
  $("skipNotice").hidden = !names.length || session.layout.skipSeen;
  if (!names.length) return;
  const short = names.slice(0, 4).join(", ");
  $("skipText").textContent =
    names.length + " of " + total + (names.length === 1 ? " props was" : " props were") +
    " not imported and will stay dark in this show: " +
    short + (names.length > 4 ? " and " + (names.length - 4) + " more" : "") + ".";
}
function manage() {
  $("groups").textContent = groupSummary(session.layout.models);
  $("modelList").replaceChildren();
  for (const m of session.layout.models) {
    const row = document.createElement("div"),
      label = document.createElement("label"),
      check = document.createElement("input"),
      select = document.createElement("select");
    check.type = "checkbox";
    check.checked = m.enabled;
    check.onchange = () => {
      if (!check.checked && session.active.length === 1) {
        check.checked = true;
        return;
      }
      m.enabled = check.checked;
      if (check.checked && limitLights(session.layout.models).length) {
        // Adding this prop went over the limit: put every other prop back and leave this one off.
        for (const x of session.active) x.enabled = true;
        m.enabled = check.checked = false;
        $("groups").textContent =
          m.name + " does not fit: the limit is " + MAX_LIGHTS.toLocaleString("en-US") +
          " lights. Turn another prop off first.";
        return;
      }
      if (session.layout.over)
        session.layout.over = session.layout.over.filter((name) => name !== m.name);
      mapLayout();
      selectProp(
        session.active.includes(session.selected) ? session.selected : null,
      );
      $("groups").textContent = groupSummary(session.layout.models);
      skips();
    };
    label.append(
      check,
      m.name + " · " + m.points.length +
        (m.group && m.group !== session.layout.group ? " · " + m.group : ""),
    );
    for (const r of [
      "Outline",
      "Tree 180",
      "Tree 360",
      "Matrix",
      "Snowflake",
      "Coro",
    ])
      select.add(new Option(r, r));
    select.value = m.role;
    select.onchange = () => {
      m.role = select.value;
      $("groups").textContent = groupSummary(session.layout.models);
      update();
    };
    row.className = "row";
    row.append(label, select);
    $("modelList").append(row);
  }
  skips();
  $("manage").showModal();
}
function skips() {
  $("skips").textContent = [
    session.layout.over?.length
      ? "Off, over the light limit\n" + session.layout.over.join("\n")
      : "",
    session.layout.skipped.length
      ? "Skipped\n" + session.layout.skipped.join("\n")
      : "",
  ].filter(Boolean).join("\n\n");
}

// A small original synth loop, generated entirely in memory.
function synth() {
  const rate = 24000,
    d = 48,
    data = new Float32Array(rate * d);
  for (let i = 0; i < data.length; i++) {
    const t = i / rate,
      b = t * 2,
      root = [110, 82.407, 130.813, 98][Math.floor(b / 8) % 4];
    const f = root * [2, 3, 4, 5, 6, 4, 3, 4][Math.floor(b * 2) % 8],
      a = fract(b * 2) / 4,
      k = fract(b) / 2;
    const lead = sin(TAU * f * a) * Math.exp(-12 * a) * 0.16;
    const kick =
      sin(TAU * (48 * k + 2.8 * (1 - Math.exp(-35 * k)))) *
      Math.exp(-12 * k) *
      0.37;
    const hat = (hash(i) - 0.5) * Math.exp(-55 * a) * 0.24;
    // Two quieter passages and a pickup before each bass return.
    const gap = (t >= 8 && t < 16) || (t >= 24 && t < 32);
    const pickup = gap ? clamp(((t % 16) - 12) / 4) : 0;
    const pad =
      0.21 * sin(TAU * root * k) * Math.min(1, k * 60, (0.5 - k) * 60);
    const rhythm =
      kick +
      0.17 * sin(TAU * root * k) * Math.exp(-5 * k) +
      (t >= 16 ? pad : 0);
    const roll =
      (hash(i + 11) - 0.5) *
      Math.exp(-46 * (t % (pickup > 0.75 ? 0.0625 : 0.125)));
    const mix = gap
      ? lead * (0.45 + 0.55 * pickup) + hat * pickup + 0.24 * pickup * roll
      : lead + hat + rhythm;
    data[i] = mix * Math.min(1, d - t);
  }
  const b = new AudioBuffer({
    length: data.length,
    sampleRate: rate,
    numberOfChannels: 1,
  });
  b.copyToChannel(data, 0);
  return b;
}
function playPosition() {
  const x =
    (session.silent ? performance.now() / 1000 : audio.currentTime) - origin;
  const a = session.range;
  return a && x >= a[1] ? a[0] + ((x - a[0]) % (a[1] - a[0])) : x;
}
function stop() {
  if (session.playing) {
    session.cursor = Math.min(session.track.duration, playPosition());
    if (!session.silent) {
      source.onended = null;
      source.stop();
      source.disconnect();
    }
    session.playing = false;
  }
  $("play").textContent = "▶";
}
function play() {
  if (session.playing) {
    stop();
    return;
  }
  if (
    session.range &&
    (session.cursor < session.range[0] || session.cursor >= session.range[1])
  )
    session.cursor = session.range[0];
  if (session.silent) {
    if (session.cursor >= session.track.duration) session.cursor = 0;
    origin = performance.now() / 1000 - session.cursor;
    session.playing = true;
    $("play").textContent = "Ⅱ";
    animate();
    return;
  }
  audio ??= new AudioContext();
  audio.resume();
  if (session.cursor >= session.track.duration) session.cursor = 0;
  source = audio.createBufferSource();
  source.buffer = session.track;
  if (session.range) {
    source.loop = true;
    [source.loopStart, source.loopEnd] = session.range;
  }
  source.connect(audio.destination);
  origin = audio.currentTime - session.cursor;
  source.start(0, session.cursor);
  session.playing = true;
  $("play").textContent = "Ⅱ";
  source.onended = () => {
    session.playing = false;
    session.cursor = 0;
    $("play").textContent = "▶";
    draw();
  };
  animate();
}
function seek(t) {
  const resume = session.playing;
  stop();
  session.cursor = Math.max(0, Math.min(session.track.duration, t));
  draw();
  if (resume) play();
}
function clearArrangement() {
  for (const m of session.layout.models) {
    m.settings = {};
    m.protected = false;
  }
  clearSelection();
  session.master = {
    ...session.master,
    auto: false,
    manual: true,
    clips: [],
    edits: {},
    arrangement: null,
    omit: [],
    check: undefined,
    finished: undefined,
  };
  delete session.master.sectionPlan;
  delete session.master.stageSections;
  delete session.master.stage;
  session.cfg = session.master;
  resetHistory();
}
import {soundMarkers} from "./acoustics.js";
import { deepTrackChanged, drawDeep, deepTimingTracks } from "./deep.js";
import {resolvePulse} from "./stage.js";
function setTrack(buffer, file) {
  if (buffer.duration > 1800 || buffer.duration < 0.5)
    throw Error("Use a song between half a second and 30 minutes.");
  stop();
  resetTaps();
  session.cursor = 0;
  session.range = null;
  $("rangeBtn").textContent = "Loop range";
  session.track = buffer;
  if (session.master) delete session.master.musicSections;
  if (session.cfg) delete session.cfg.musicSections;
  resetHistory();
  session.song = file;
  session.silent = !!buffer.silent;
  $("trackKind").textContent = session.silent
    ? "NO AUDIO · LOAD SONG"
    : "AUDIO";
  $("loopLabel").hidden = !session.silent;
  $("audioDynamics").hidden = session.silent;
  $("fill").textContent = session.silent ? "Full animation" : "Full song";
  document.querySelector('label[for="styleGrid"]').textContent = session.silent
    ? "Split animation by"
    : "Split song by";
  $("newAnimation").textContent = session.silent
    ? "New animation"
    : "＋ Animation";
  $("wave").setAttribute(
    "aria-label",
    session.silent ? "Seek animation" : "Seek through the song",
  );
  if (session.silent) {
    session.analysis = {
      silent: true,
      env: new Float32Array(buffer.duration * 100).fill(0.72),
    };
  } else {
    session.analysis = analyze(buffer);
    listen(buffer, session.analysis);
    resolvePulse(session.analysis);
  }

  $("bpm").value = file ? session.analysis.bpm : 120;
  $("offset").value = file ? session.analysis.offset : 0;
  $("songName").textContent = session.silent
    ? "Animation · " + clock(buffer.duration)
    : file
      ? file.name
      : "Neon Drift · Demo";
  $("duration").textContent = "/ " + clock(session.track.duration);
  deepTrackChanged(session.silent ? null : file);
  $("ruler").replaceChildren(
    ...Array.from({ length: 7 }, (_, i) => {
      const el = document.createElement("span");
      el.textContent = clock((session.track.duration * i) / 6);
      return el;
    }),
  );
}
let animation = 0;
function animate() {
  cancelAnimationFrame(animation);
  if (!session.playing) return;
  session.cursor = Math.min(session.track.duration, playPosition());
  if (session.silent && session.cursor >= session.track.duration) {
    if ($("loopPreview").checked) {
      origin +=
        Math.floor(
          (performance.now() / 1000 - origin) / session.track.duration,
        ) * session.track.duration;
      session.cursor = performance.now() / 1000 - origin;
    } else {
      stop();
      draw();
      return;
    }
  }
  draw();
  animation = requestAnimationFrame(animate);
}
function canvas(id) {
  const c = $(id),
    w = c.clientWidth,
    h = c.clientHeight,
    r = Math.min(
      2,
      devicePixelRatio,
      id === "wave" ? 16000 / Math.max(1, w) : 2,
    );
  if (c.width !== Math.round(w * r) || c.height !== Math.round(h * r)) {
    c.width = Math.round(w * r);
    c.height = Math.round(h * r);
  }
  const ctx = c.getContext("2d");
  ctx.setTransform(r, 0, 0, r, 0, 0);
  ctx.clearRect(0, 0, w, h);
  return [ctx, w, h];
}
const glow = document.createElement("canvas");
// Very large yards write their lights straight into one picture, which is far quicker than
// drawing hundreds of thousands of rectangles.
const DENSE = 60000,
  dots = document.createElement("canvas");
let dotImage = null,
  dotPixels = null;
function clearDots(width, height) {
  if (!dotImage || dots.width !== width || dots.height !== height) {
    dots.width = width;
    dots.height = height;
    dotImage = dots.getContext("2d").createImageData(width, height);
    dotPixels = new Uint32Array(dotImage.data.buffer);
  } else dotPixels.fill(0);
}
function dot(x, y, size, r, g, b) {
  const { width, height } = dots,
    left = Math.max(0, Math.round(x - size / 2)),
    top = Math.max(0, Math.round(y - size / 2)),
    right = Math.min(width, Math.round(x - size / 2) + size),
    bottom = Math.min(height, Math.round(y - size / 2) + size),
    color = (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
  for (let row = top; row < bottom; row++)
    for (let at = row * width + left; at < row * width + right; at++)
      dotPixels[at] = color;
}
// Scale all three channels together to preserve the hue of dim LEDs.
// The preview uses its own lookup table and never writes back to pixel buffers.
const previewScale = new Float64Array(256);
function setPreviewLift() {
  const amount = +$("previewLift").value;
  $("liftValue").value = amount + "%";
  for (let peak = 0; peak < 256; peak++) {
    const shadow = Math.max(0, 1 - peak / 160);
    previewScale[peak] = 1 + (amount / 100) * 3 * shadow * shadow;
  }
}
export function previewColor(r, g, b) {
  const scale = previewScale[Math.max(r, g, b)];
  return (
    "rgb(" +
    Math.round(r * scale) +
    "," +
    Math.round(g * scale) +
    "," +
    Math.round(b * scale) +
    ")"
  );
}
function draw() {
  if (!session.show) return;
  const frame = Math.min(
      session.show.frames - 1,
      Math.floor(session.cursor * 40),
    ),
    s = session.show.scenes.find((q) => q.end > frame);
  if (
    $("applyMode").selectedIndex === 1 &&
    $("effects").dataset.now !== String(s.empty ? -1 : s.effect)
  ) {
    $("effects").dataset.now = String(s.empty ? -1 : s.effect);
    Array.from($("effects").children).forEach((b, i) =>
      b.setAttribute("aria-pressed", !s.empty && i === s.effect),
    );
  }
  $("time").textContent = clock(session.cursor);
  hitMixers.liveHits.meters.forEach(
    (m, i) =>
      (m.style.transform =
        "scaleX(" + (session.analysis.hits?.[i][frame] || 0) + ")"),
  );
  $("sceneName").textContent = s.empty
    ? "Empty base · " + clock(s.start / 40)
    : String(session.show.scenes.indexOf(s) + 1).padStart(2, "0") +
      "   /   " +
      s.label +
      "   ·   " +
      s.palette +
      (s.edited ? "  ✦" : "");
  const [ctx, w, h] = canvas(session.mirror ? "aiCanvas" : "preview");
  if (!w || !h) return;
  const solo = session.soloMode ? session.selected : null;
  const unwrap = solo?.role === "Tree 360";
  const [x0, sw] = solo
    ? bounds(solo.points, unwrap ? "az" : "x")
    : [0, session.stage.w];
  const [y0, sh] = solo ? bounds(solo.points, "y") : [0, session.stage.h];
  const fixed = !solo && !session.fit && session.layout.view;
  const scale = fixed
    ? Math.min(w / fixed.width, h / fixed.height)
    : Math.min((w * 0.93) / sw, (h * 0.91) / sh);
  const dw = fixed ? fixed.width * scale : unwrap ? w * 0.83 : sw * scale,
    dh = fixed ? fixed.height * scale : unwrap ? h * 0.88 : sh * scale;
  const lights = (solo ? solo.points : session.stage.pts).length,
    dense = lights > DENSE,
    ratio = ctx.canvas.width / w;
  const size = solo
    ? Math.max(2, Math.min(8, Math.sqrt((dw * dh) / solo.points.length) * 0.5))
    : fixed
      ? Math.max(1.05, Math.min(2, scale * 2))
      : Math.min(4, Math.max(1.45, w / 430));
  const dotSize = Math.max(1, Math.round(size * ratio));
  if (dense) clearDots(ctx.canvas.width, ctx.canvas.height);
  $("nodes").textContent =
    (unwrap ? "Unwrapped · " : "") +
    lights.toLocaleString() +
    " nodes";
  if (session.demo && ($("blankHint").hidden || session.audition))
    for (let i = 0; i < 155; i++) {
      ctx.fillStyle = "rgba(184,191,255," + (0.09 + 0.27 * hash(i + 22)) + ")";
      ctx.fillRect(hash(i) * w, hash(i + 199) * h, 1.1, 1.1);
    }
  if (glow.width !== w || glow.height !== h) {
    glow.width = w;
    glow.height = h;
  }
  const g = glow.getContext("2d");
  g.clearRect(0, 0, w, h);
  ctx.globalCompositeOperation =
    session.demo && ($("blankHint").hidden || session.audition) ? "lighter" : "source-over";
  const blankPreview = !session.audition && !$("blankHint").hidden;
  const anySolo = session.active.some((m) => m.listen);
  for (const m of solo ? [solo] : session.active) {
    paint(m, frame, session.audition?.get(m) ?? m.program, m.rgb);
    if (!session.video && (m.mute || (anySolo && !m.listen))) m.rgb.fill(0);
    for (let i = 0; i < m.points.length; i++) {
      const p = m.points[i],
        x =
          (w - dw) / 2 +
          (fixed
            ? p.camX / fixed.width
            : solo
              ? ((unwrap ? p.az : p.x) - x0) / sw
              : p.X) *
            dw,
        y =
          (h + dh) / 2 -
          (fixed ? p.camY / fixed.height : solo ? (p.y - y0) / sh : p.Y) * dh,
        j = i * 3;
      p.px = x;
      p.py = y;
      if (dense) {
        if (blankPreview) dot(x * ratio, y * ratio, dotSize, 52, 64, 82);
        else {
          const r = m.rgb[j], green = m.rgb[j + 1], b = m.rgb[j + 2],
            lift = previewScale[Math.max(r, green, b)];
          dot(
            x * ratio,
            y * ratio,
            dotSize,
            Math.min(255, Math.round(r * lift)),
            Math.min(255, Math.round(green * lift)),
            Math.min(255, Math.round(b * lift)),
          );
        }
        continue;
      }
      const color = blankPreview
        ? "#344052"
        : previewColor(m.rgb[j], m.rgb[j + 1], m.rgb[j + 2]);
      ctx.fillStyle = color;
      g.fillStyle = color;
      ctx.fillRect(x - size / 2, y - size / 2, size, size);
      g.fillRect(x - size, y - size, size * 2, size * 2);
    }
  }
  if (dense) {
    dots.getContext("2d").putImageData(dotImage, 0, 0);
    ctx.drawImage(dots, 0, 0, w, h);
    // Four half-steps give the glow lights of double size, like the smaller yards.
    for (const dx of [-size / 2, size / 2])
      for (const dy of [-size / 2, size / 2]) g.drawImage(dots, dx, dy, w, h);
  }
  ctx.save();
  ctx.globalAlpha = blankPreview ? 0 : session.demo ? 0.72 : 0.43;
  ctx.filter = "blur(5px)";
  ctx.drawImage(glow, 0, 0);
  ctx.restore();
  ctx.globalCompositeOperation = "source-over";
  beginView(w, h, scale, dw, dh, solo);
  if (!session.video) markView(ctx);
  session.mirror?.(ctx.canvas);
  $("propRows").style.setProperty(
    "--time",
    (100 * session.cursor) / session.track.duration + "%",
  );
  const [c, W, H] = canvas("wave");
  if (session.range) {
    c.fillStyle = "#48f2bd35";
    c.fillRect(
      (W * session.range[0]) / session.track.duration,
      0,
      (W * (session.range[1] - session.range[0])) / session.track.duration,
      H,
    );
  }
  for (const scene of session.show.scenes) {
    const x = (W * scene.start) / session.show.frames,
      len = (W * (scene.end - scene.start)) / session.show.frames;
    if (scene.empty) continue;
    const color = ["#ac94ff", "#63edcf", "#68bafa", "#eb92f7"][
      scene.effect % 4
    ];
    c.fillStyle = color + "23";
    c.fillRect(x, 0, len - 1, H - 7);
    c.fillStyle = color;
    c.fillRect(x, 0, len - 1, 2);
    if (scene.edited) {
      c.fillStyle = "#fff";
      c.fillRect(x, 0, Math.min(12, len), 3);
      c.fillStyle = color;
    }
    c.font = "11px Segoe UI,sans-serif";
    if (len > c.measureText(scene.label).width + 10)
      c.fillText(scene.label, x + 5, 16);
  }
  const pos = (W * session.cursor) / session.track.duration;
  $("needle").style.left =
    (100 * session.cursor) / session.track.duration + "%";
  const sc = $("scroll");
  if (
    session.playing &&
    $("follow").checked &&
    (pos - sc.scrollLeft > sc.clientWidth || pos < sc.scrollLeft)
  )
    sc.scrollLeft = pos - 12;
  if (session.silent) {
    for (const beat of session.show.beats) {
      const x = (W * beat.start) / session.show.frames;
      const bar = beat.label === "1";
      c.fillStyle = x < pos ? "#78f5cf" : bar ? "#8288b0" : "#41465d";
      c.fillRect(x, bar ? 18 : H * 0.62, bar ? 2 : 1, bar ? H - 18 : H * 0.38);
    }
  } else
    for (let x = 1; x < W; x += 3) {
      const i = Math.floor((x / W) * session.analysis.env.length);
      const amp = 2 + session.analysis.env[i] * Math.max(1, (H - 27) / 2);
      c.fillStyle = x < pos ? "#78f5cf" : "#9498c1";
      c.fillRect(x, (H + 13) / 2 - amp, 1.9, amp * 2);
    }
  c.fillStyle = "#fff";
  c.fillRect(pos, 0, 1.6, H - 6);
  c.fillRect(pos - 3, 0, 7, 5);
  drawDeep();
}
async function post(url, body, id = "") {
  const res = await fetch("/" + url, {
    method: "POST",
    headers: { "X-Luma": "1", "X-Project": id },
    body,
  });
  const result = await res.json();
  if (!res.ok) {
    noteError(url.split("?")[0], result.error || "failed");
    throw Object.assign(Error(result.error || "Export failed."), { refused: true });
  }
  return result;
}
import { preflight } from "./projects.js";
import { noteError } from "./report.js";
import { showCheck } from "./check-ui.js";
function openExport(send = false) {
  session.pendingSend = null;
  session.sendMode = send;
  $("exportTitle").textContent = send
    ? session.priorPreview
      ? "Update in xLights"
      : "Send to xLights"
    : "Export sequence";
  $("create").disabled = false;
  $("create").textContent = send ? "Render and open" : "Create sequence";
  $("playOption").hidden = !send;
  $("autoplay").checked = false;
  $("autoplay").disabled = !!session.connection?.output;
  stop();
  const media = session.song || session.silent;
  const ready = !session.demo && media;
  // The Windows-only FSEQ option is removed on macOS and Linux.
  const fseqOption = $("mode").querySelector("[value=fseq]");
  if (fseqOption) fseqOption.disabled = send;
  if (send && $("mode").value === "fseq") $("mode").value = "exact";
  $("destination").options[1].disabled = !session.connection;
  $("destination").value = session.connection ? "show" : "home";
  $("destination").onchange = () => {
    $("locationHint").textContent =
      $("destination").value === "show"
        ? session.connection.folder +
          " / LumaConductor Exports · Paths relative to this show folder."
        : "Your exports folder (change it in Settings) · Absolute file paths.";
  };
  $("destination").onchange();
  $("modes").hidden = !ready;
  modeNote();
  $("create").hidden = $("title").hidden = !ready;
  $("progress").hidden = true;
  $("title").value = session.silent
    ? "Animation - LumaConductor"
    : session.song
      ? session.song.name
          .replace(/\.[^.]+$/, "")
          .replace(/[^\p{L}\p{N} _-]/gu, "")
          .slice(0, 48) + " - LumaConductor"
      : "";
  $("summary").textContent = ready
    ? session.active.length +
      " models · " +
      session.masterShow.scenes.length +
      " scenes · " +
      Math.ceil(
        (session.stage.pts.length * session.show.frames * 3) / 1e6 +
          (session.song?.size || 0) / 1e6,
      ) +
      " MB in exact mode\n" +
      (session.silent
        ? "xLights animation · No audio file."
        : "Includes a copy of the song and your active design.")
    : "Choose " +
      (session.demo ? "your xlights_rgbeffects.xml layout" : "") +
      (session.demo && !media ? " and " : "") +
      (!media ? "an audio file or create an animation" : "") +
      " before exporting. Demo assets are for preview only.";
  if (!ready) $("message").textContent = "";
  if (send) {
    if (session.latestTitle) $("title").value = session.latestTitle;
    $("message").textContent =
      (session.priorPreview
        ? "A fresh revision will open. xLights may ask you to save the previous preview."
        : "Opens a separate xLights window. Existing sessions stay open.") +
      (session.connection.output
        ? " Playback is manual while light output is active."
        : "");
  }
  const report = preflight();
  if (ready)
    $("summary").textContent +=
      "\n" +
      [
        ...report.errors,
        ...report.warnings,
        ...(report.errors.length ? [] : ["Layout and timing checked."]),
      ].join(" ");
  $("render").showModal();
}
let uploadId = null;
function abandonUpload() {
  if (!uploadId) return;
  const id = uploadId;
  uploadId = null;
  fetch("/abandon", {
    method: "POST",
    headers: { "X-Luma": "1", "X-Project": id },
    keepalive: true,
  }).catch(() => {});
}
window.addEventListener("pagehide", abandonUpload);
async function create() {
  const check = preflight();
  if (check.errors.length) {
    $("message").textContent = check.errors.join(" ");
    return;
  }
  if (session.rendering) return;
  session.rendering = true;
  $("destination").disabled = true;
  $("mode").disabled = $("title").disabled = $("autoplay").disabled = true;
  $("create").disabled = $("close").disabled = true;
  const progress = $("progress");
  progress.hidden = false;
  progress.value = 0;
  try {
    if (session.pendingSend) {
      await sendProject(session.pendingSend.id, session.pendingSend.path);
      return;
    }
    $("message").textContent = session.silent
      ? "Preparing animation…"
      : "Preparing audio…";
    const native = $("mode").value === "native",
      fseq = $("mode").value === "fseq";
    if (fseq && !session.connection?.installed)
      throw Error(
        session.connection
          ? "xLights was not found. Open Settings, go to xLights, click Browse and choose xLights.exe."
          : "Connect a saved show using Layout > Choose show or Import last xLights show. XML-only import does not provide controller channels.",
      );
    const named = ({ layers, ...s }) => ({
      ...s,
      effectName: fx[s.effect],
      sweepCycles:
        s.effect >= 50 && s.effect <= 57
          ? ((s.end - s.start) * (s.speed || 1)) / (2 * session.show.step)
          : undefined,
    });
    const flatten = (q) => q.scenes.map(named);
    const inShow = $("destination").value === "show";
    if (inShow && !session.connection)
      throw Error("Link your saved xLights layout first.");
    const spec = {
      native,
      split: $("mode").value === "split",
      inShow,
      handoff: session.sendMode || fseq,
      link: session.sendMode || fseq || inShow ? session.connection.link : null,
      masterFade: session.masterShow.masterFade,
      sections: session.masterShow.sections,
      soundCues: soundMarkers(session.master,session.masterShow.frames),
      timingTracks: deepTimingTracks(session.show.frames),
      layers: session.masterShow.clips.map(named),
      title: $("title").value,
      models: session.active.map((m) => ({
        name: m.name,
        role: m.role,
        deep: !!m.deep,
        count: m.points.length,
        program:
          native && m.program !== session.masterShow
            ? {
                masterFade: m.program.masterFade,
                scenes: flatten(m.program),
                layers: m.program.clips
                  .filter((l) => matches(m, l.target))
                  .map(named),
                intensity: m.program.cfg.intensity,
              }
            : null,
      })),
      scenes: flatten(session.masterShow),
      beats: session.show.beats,
      frames: session.show.frames,
      animation: !!session.silent,
      ext: session.song?.name.split(".").pop(),
      design: saveDesign(),
    };
    const { id } = await post("begin", JSON.stringify(spec));
    uploadId = id;
    if (!session.silent) await post("audio", session.song, id);
    const block = Math.max(
      1,
      // At least 16 frames at a time, so very large yards do not need thousands of requests.
      Math.max(16, Math.floor(4000000 / (session.stage.pts.length * 3))),
    );
    if (!native)
      for (const scene of session.masterShow.scenes) {
        for (let start = scene.start; start < scene.end; start += block) {
          const end = Math.min(scene.end, start + block);
          const bytes = new Uint8ClampedArray(
            (end - start) * session.stage.pts.length * 3,
          );
          let at = 0;
          for (const m of session.active)
            for (let f = start; f < end; f++) {
              paint(m, f, m.program, bytes, at);
              at += m.points.length * 3;
            }
          await post("rgb", bytes, id);
          progress.value = end / session.show.frames;
          $("message").textContent =
            scene.label + " · " + Math.round(100 * progress.value) + "%";
        }
      }
    const result = await post("finish", "", id);
    uploadId = null;
    progress.value = 1;
    if (fseq) {
      $("message").textContent = "Rendering FSEQ in the background…";
      try {
        result.path = (
          await post("deliver", JSON.stringify({ renderOnly: true }), id)
        ).path;
      } catch (e) {
        throw Error(e.message + "\nXSQ saved at " + result.path);
      }
    }
    if (session.sendMode) {
      session.latestTitle = spec.title;
      await sendProject(id, result.path);
      return;
    }
    $("message").textContent = "Sequence ready\n" + result.path;
    $("modes").hidden = true;
    $("create").hidden = true;
    info("Exported " + spec.title + (fseq ? ".fseq" : ".xsq"));
  } catch (e) {
    $("message").textContent =
      e.message +
      (session.pendingSend ? "\nXSQ saved at " + session.pendingSend.path : "");
    if (session.pendingSend) $("create").textContent = "Retry handoff";
  } finally {
    abandonUpload();
    session.rendering = false;
    $("destination").disabled = false;
    $("mode").disabled = $("title").disabled = false;
    $("autoplay").disabled = !!session.connection?.output;
    $("create").disabled = $("close").disabled = false;
  }
}
function loadFile(buttonId, inputId, load) {
  $(buttonId).onclick = () => $(inputId).click();
  $(inputId).onchange = async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    const loadingSong=inputId==="music";
    if(loadingSong)$("compose").disabled=true;
    try {
      await load(file);
    } catch (err) {
      info(err.message);
    } finally {
      if(loadingSong)$("compose").disabled=false;
    }
  };
}

export function restoreAnimation(design) {
  if (design.animation !== true) return;
  if (
    !Number.isInteger(design.duration) ||
    design.duration < 1 ||
    design.duration > 1800
  )
    throw Error("Invalid animation duration.");
  if (!session.silent || session.track.duration !== design.duration) {
    setTrack({ silent: true, duration: design.duration }, null);
    session.zoom = 1;
    $("scroll").scrollLeft = 0;
    session.priorPreview = null;
    session.latestTitle = "";
    $("send").textContent = "Send to xLights ↗";
  }
}
export function startApp() {
  $("newAnimation").onclick = () => {
    stop();
    $("animError").textContent = "";
    $("animationDialog").showModal();
  };
  $("animCancel").onclick = () => $("animationDialog").close();
  $("animCreate").onclick = () => {
    const duration = $("animLength").valueAsNumber,
      bpm = $("animTempo").valueAsNumber;
    if (
      !Number.isInteger(duration) ||
      duration < 1 ||
      duration > 1800 ||
      !(bpm >= 30 && bpm <= 400)
    ) {
      $("animError").textContent = "Enter 1–1800 whole seconds and 30–400 BPM.";
      return;
    }
    archiveSession();
    clearArrangement();
    resetGeneration();
    setTrack({ silent: true, duration }, null);
    session.zoom = 1;
    $("scroll").scrollLeft = 0;
    $("follow").checked = true;
    $("bpm").value = bpm;
    session.priorPreview = null;
    session.latestTitle = "";
    $("send").textContent = "Send to xLights ↗";
    $("animationDialog").close();
    selectProp(null);
    info(
      "Animation · Add effects or use Auto Generate. Music effects require a recording.",
    );
  };
  session.layout = demoLayout();
  setPreviewLift();
  $("previewLift").oninput = () => {
    setPreviewLift();
    if (!session.playing) draw();
  };
  $("skipReview").onclick = manage;
  $("skipHide").onclick = () => {
    session.layout.skipSeen = true;
    $("skipNotice").hidden = true;
  };
  loadFile("layout", "xml", async (file) => {
    if (file.size > 32000000) throw Error("Layout must be smaller than 32 MB.");
    const xml = await file.text();
    useLayout({ ...parseLayout(xml), xml }, null, file.name);
    draw();
  });
  loadFile("song", "music", async (file) => {
    if (
      file.size > 150 * 1024 ** 2 ||
      !/\.(mp3|wav|ogg|flac|m4a)$/i.test(file.name)
    )
      throw Error("Choose a supported audio file up to 150 MB.");
    info("Finding tempo and waveform…");
    audio ??= new AudioContext();
    const decoded = await audio.decodeAudioData(await file.arrayBuffer());
    if (decoded.duration > 1800 || decoded.duration < 0.5)
      throw Error("Use a recording between half a second and 30 minutes.");
    archiveSession();
    clearArrangement();
    session.zoom = 1;
    $("scroll").scrollLeft = 0;
    $("follow").checked = true;
    setTrack(decoded, file);
    resetGeneration();
    session.priorPreview = null;
    session.latestTitle = "";
    $("send").textContent = "Send to xLights ↗";
    selectProp(null);
    info("Estimated tempo · Adjust BPM and first beat offset if needed.");
  });
  loadFile("loadDesign", "design", async (file) => {
    if (file.size > 5000000) throw Error("Design file too large.");
    const d = JSON.parse(await file.text());
    validateDesign(d);
    if (
      !d.animation &&
      d.mediaName &&
      d.mediaName !== (session.song?.name || "Neon Drift · Demo")
    )
      throw Error("Load the matching recording first: " + d.mediaName);
    loadMapped(d);
  });
  $("saveDesign").onclick = () => {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(
      new Blob([JSON.stringify(saveDesign(), null, 2)], {
        type: "application/json",
      }),
    );
    link.download = "LumaConductor-" + profileLabel(session.cfg.style) + ".json";
    link.click();
    recordManualSave();
    setTimeout(() => URL.revokeObjectURL(link.href), 5000);
  };
  $("focusProp").onchange = () =>
    selectProp(session.active[$("focusProp").selectedIndex - 1]);
  $("models").onclick = manage;
  $("done").onclick = () => $("manage").close();
  optionSelect("editFx", fx);
  paletteMenu("editPalette");

  $("showFades").onclick = () => {
    stop();
    $("fadeHeading").textContent = session.selected
      ? session.selected.name + " fades"
      : "Whole show fades";
    controls(
      "masterFades",
      session.cfg.masterFade ?? defaults,
      session.show.frames,
    );
    $("fadeDialog").showModal();
  };
  $("cancelFades").onclick = () => $("fadeDialog").close();
  $("applyFades").onclick = () => {
    remember();
    session.cfg.masterFade = $("masterFades").readFade();
    $("fadeDialog").close();
    update();
  };
  $("edit").onclick = () => {
    stop();
    session.editing = session.show.scenes.findIndex(
      (s) => s.end > Math.min(session.cursor * 40, session.show.frames - 1),
    );
    const s = session.show.scenes[session.editing];
    $("editTitle").textContent =
      "Scene " +
      (session.editing + 1) +
      " · " +
      clock(s.start / 40) +
      " – " +
      clock(s.end / 40);
    $("deleteBase").disabled = !!s.empty;
    $("editFx").value = fx[s.effect];
    $("editPalette").value = palettes[s.palette]
      ? s.palette
      : session.cfg.palette;
    motionSpeed("sceneSpeed", s.speed, "editFx", () => s.end - s.start);
    hitMixers.sceneHits.set(s.hitMix);
    const prev = session.show.scenes[session.editing - 1];
    controls("sceneFades", s.fades, s.end - s.start, prev && !prev.empty);
    inspector("sceneParams", "editFx", s);
    describeScope("baseImpact",{base:true,c:s,i:session.editing});
    $("editor").showModal();
  };
  $("cancelEdit").onclick = () => $("editor").close();
  $("applyEdit").onclick = () => {
    const old = slots()[session.editing].edit;
    const s = session.show.scenes[session.editing],
      palette = $("editPalette").value;
    const samePalette =
      palette === (palettes[s.palette] ? s.palette : session.cfg.palette);
    const edit = {
      ...old,
      ...$("sceneParams").read(),
      effect: fx.indexOf($("editFx").value),
      palette,
      speed: +$("sceneSpeed").value,
      hitMix: hitMixers.sceneHits.read(),
      fades: $("sceneFades").readFade(),
    };
    if (!s.fades && !edit.fades.rise && !edit.fades.fall) delete edit.fades;
    if (!samePalette) {
      delete edit.custom;
      edit.inherit = false;
    } else if (!old) edit.inherit = true;
    remember();
    editBase(session.editing, edit);
    $("editor").close();
    update();
  };
  $("clearEdit").onclick = () => {
    remember();
    editBase(session.editing, null);
    $("editor").close();
    update();
  };
  $("render").oncancel = (e) => {
    if (session.rendering) e.preventDefault();
  };
  $("export").onclick = () => openExport(false);
  $("close").onclick = () => $("render").close();
  $("render").oncancel = (e) => {
    if (session.rendering) e.preventDefault();
  };
  $("create").onclick = create;
  $("play").onclick = play;
  $("start").onclick = () => seek(0);
  document.addEventListener("keydown", (e) => {
    if (
      e.code !== "Space" ||
      e.defaultPrevented ||
      e.isComposing ||
      e.altKey ||
      e.ctrlKey ||
      e.metaKey ||
      e.shiftKey
    )
      return;
    if (
      !session.track ||
      session.rendering ||
      document.querySelector("dialog[open]") ||
      e.target.isContentEditable ||
      e.target.closest("input,textarea,select")
    )
      return;
    e.preventDefault();
    if (!e.repeat) play();
  });
  $("wave").onpointerdown = (e) => {
    $("wave").setPointerCapture(e.pointerId);
    seek((e.offsetX / $("wave").clientWidth) * session.track.duration);
  };
  $("wave").onpointermove = (e) => {
    if (e.buttons === 1 && $("wave").hasPointerCapture(e.pointerId))
      seek((e.offsetX / $("wave").clientWidth) * session.track.duration);
  };
  $("wave").onkeydown = (e) => {
    if (e.key === "ArrowLeft" || e.key === "ArrowRight")
      seek(session.cursor + (e.key === "ArrowLeft" ? -1 : 1));
  };
  $("reset").onclick = () => {
    if (!session.selected) return style("Christmas Eve");
    session.selected.settings = {};
    selectProp(session.selected, session.soloMode);
  };
  $("applyMode").onchange = () => {
    $("all").hidden = $("only").hidden = $("applyMode").selectedIndex === 1;
    update();
  };
  $("all").onclick = () => {
    session.cfg.effects = fx.map((_, i) => i);
    update();
  };
  $("simpleStyle").onchange=()=>style($("simpleStyle").value);
  for(const [category,keys] of Object.entries(categories)){
    const group=document.createElement("optgroup");
    group.label=category;
    for(const key of keys)group.append(new Option(profileLabel(key),key));
    $("simpleStyle").append(group);
    const heading=document.createElement("small");
    heading.textContent=category;
    $("styles").append(heading);
    for(const key of keys){
      const option=button(profileLabel(key),()=>style(key));
      option.dataset.profile=key;
      $("styles").append(option);
    }
  }
  $("bars").append(
    ...[1, 2, 4, 8].map((n) =>
      button(n + (n === 1 ? " bar" : " bars"), () => {
        remember();
        session.cfg.bars = n;
        session.cfg.arrangement = null;
        update();
      }),
    ),
  );
  $("effects").append(
    ...fx.map((n, i) =>
      button(n, () => {
        if ($("applyMode").selectedIndex === 1) {
          const scene =
            session.show.lookup[
              Math.min(session.show.frames - 1, Math.floor(session.cursor * 40))
            ];
          remember();
          editBase(scene, {
            speed: session.show.scenes[scene].speed,
            fades: session.show.scenes[scene].fades,
            effect: i,
            palette: session.cfg.palette,
            inherit: true,
          });
          update();
          return;
        }
        if (session.cfg.effects.includes(i)) {
          if (session.cfg.effects.length === 1)
            return info("Keep at least one effect selected.");
          session.cfg.effects = session.cfg.effects.filter((v) => v !== i);
        } else session.cfg.effects.push(i);
        update();
      }),
    ),
  );
  paletteMenu("palette");
  setupTempo();
  setupHits();
  setupStudio();
  setupSelection();
  setupLibrary();
  $("dynamics").oninput = () => {
    session.cfg.dynamics = +$("dynamics").value;
    update();
  };
  $("intensity").oninput = () => {
    session.cfg.intensity = +$("intensity").value;
    update();
  };
  for (const k of ["cycle", "fade"])
    $(k).onchange = () => {
      session.cfg[k] = $(k).checked;
      update();
    };
  $("bpm").onchange = $("offset").onchange = update;
  mapLayout();
  setTrack(synth(), null);
  session.cursor = 0;
  style("Christmas Eve");
  setupRecovery();
  const sizeObserver = new ResizeObserver(draw);
  sizeObserver.observe($("preview"));
  sizeObserver.observe($("wave"));
}
export {
  setTrack,
  synth,
  play,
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
  sync,
  update,
  button,
  seek,
};
import { register, inspector } from "./workbench.js";
export function validateDesign(d) {
  register(d.personal);
  if (
    d.relay &&
    (!Array.isArray(d.relay) || !d.relay.every((n) => typeof n === "string"))
  )
    throw Error("Invalid relay order.");
  if (
    d.edits &&
    (typeof d.edits !== "object" ||
      !Object.values(d.edits).every(
        (e) =>
          e &&
          Number.isInteger(e.effect) &&
          fx[e.effect] &&
          typeof e.palette === "string" &&
          Object.hasOwn(palettes, e.palette),
      ))
  )
    throw Error("Invalid scene edits.");
  if (
    !Object.hasOwn(presets, d.style) ||
    !Object.hasOwn(palettes, d.palette) ||
    ![1, 2, 4, 8].includes(d.bars) ||
    !Array.isArray(d.colors) ||
    d.colors.length !== 5 ||
    !d.colors.every((c) => /^#[a-f0-9]{6}$/i.test(c)) ||
    !Array.isArray(d.effects) ||
    !d.effects.length ||
    d.effects.length > fx.length ||
    !d.effects.every((i) => Number.isInteger(i) && fx[i]) ||
    typeof d.palette !== "string" ||
    typeof d.style !== "string" ||
    typeof d.intensity !== "number" ||
    !(d.intensity >= 5 && d.intensity <= 100)
  )
    throw Error("Invalid LumaConductor design.");
}

import {describeScope} from "./arrange.js";
