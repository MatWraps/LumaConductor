import { correctedMusic } from "./sections.js";
import { deepMusic, performedClock, gridFrom } from "./deep-core.js";
import { compileRules, ruleState } from "./rules-core.js";
import { level, prepareFades } from "./fades.js";
import { isReveal } from "./signature.js";
import { TAU, sin, clamp, abs, palettes, fx, renderLayer } from "./engine.js";

// A logarithmic filter bank sampled at 40 Hz. The same bins drive music cues and pixels.
// Separate stereo band power before combining channels. Phase-opposed audio
// still registers, and the display spectrum's release tail can't mask a hit.
function detectHits(buffer, frames) {
  const rate = buffer.sampleRate;
  const bands = Array.from({ length: 3 }, () => new Float32Array(frames));
  function filter(hz, high) {
    const w = (TAU * hz) / rate,
      cos = Math.cos(w),
      a = sin(w) / Math.SQRT2;
    const b = (1 + (high ? cos : -cos)) / (2 * (1 + a)),
      b1 = (high ? -2 : 2) * b;
    const a1 = (-2 * cos) / (1 + a),
      a2 = (1 - a) / (1 + a);
    let z1 = 0,
      z2 = 0;
    return (x) => {
      const y = b * x + z1;
      z1 = b1 * x - a1 * y + z2;
      z2 = b * x - a2 * y;
      return y;
    };
  }
  const channels = Math.min(2, buffer.numberOfChannels);
  for (let ch = 0; ch < channels; ch++) {
    const input = buffer.getChannelData(ch);
    const low = filter(180, false),
      high = filter(2500, true);
    const midLow = filter(180, true),
      midHigh = filter(2500, false);
    let j = 0;
    for (let f = 0; f < frames; f++) {
      const end = Math.min(input.length, Math.floor(((f + 1) * rate) / 40));
      const n = Math.max(1, end - j) * channels;
      let bass = 0,
        mid = 0,
        treble = 0;
      for (; j < end; j++) {
        const x = input[j],
          l = low(x),
          m = midHigh(midLow(x)),
          h = high(x);
        bass += l * l;
        mid += m * m;
        treble += h * h;
      }
      bands[0][f] += bass / n;
      bands[1][f] += mid / n;
      bands[2][f] += treble / n;
    }
  }
  const total = Float32Array.from(bands[0], (x, i) =>
    Math.sqrt(x + bands[1][i] + bands[2][i]),
  );
  const ref = total.slice().sort()[Math.floor(frames * 0.98)];
  return bands.map((power, k) => {
    const level = power.map(Math.sqrt);
    const sorted = level.slice().sort();
    const peak = Math.max(
      0.001,
      ref * 0.065,
      sorted[frames - 1] * 0.35,
      sorted[Math.floor(frames * 0.975)],
    );
    const hits = new Float32Array(frames);
    let recent = 0,
      tail = 0;
    for (let i = 0; i < frames; i++) {
      const x = level[i];
      // Reject leakage, steady notes and small fluctuations in the noise floor.
      const prominence = clamp((x / (total[i] + 0.00001) - 0.115) * 5);
      const rise = Math.max(0, x - 1.1 * recent - 0.035 * peak);
      const attack = clamp((1.6 * rise) / peak) * prominence;
      tail = Math.max(attack, tail * [0.76, 0.67, 0.57][k]);
      hits[i] = tail < 0.01 ? 0 : tail;
      recent = Math.max(x, recent * 0.8);
    }
    return hits;
  });
}
function validMix(mix) {
  return (
    Array.isArray(mix) &&
    mix.length === 3 &&
    mix.every((x) => Number.isFinite(x) && x >= 0 && x <= 100)
  );
}
function hitBoost(hits, mix, f) {
  if (!hits || !mix) return 1;
  const amount =
    hits[0][f] * mix[0] + hits[1][f] * mix[1] + hits[2][f] * mix[2];
  return 1 + Math.min(1, amount / 100) * 0.9;
}

function listen(buffer, analysis) {
  analysis.hits = detectHits(buffer, Math.ceil(buffer.duration * 40));
  analysis.heard = analysis.hits[0]; // Deep Analysis replaces hits and can miss kicks under a loud bass line
  const input = buffer.getChannelData(0),
    rate = buffer.sampleRate;
  const bins = 16,
    frames = Math.ceil(buffer.duration * 40);
  const spectrum = new Float32Array(frames * bins),
    maxima = new Float32Array(bins);
  const n = 512,
    stride = Math.max(1, Math.floor(rate / 12000));
  const win = Float32Array.from(
    { length: n },
    (_, i) => 0.5 - 0.5 * Math.cos((TAU * i) / n),
  );
  const coeff = Array.from(
    { length: bins },
    (_, k) =>
      2 *
      Math.cos(
        (TAU * Math.min((rate / stride) * 0.46, 48 * 1.39 ** k) * stride) /
          rate,
      ),
  );
  for (let f = 0; f < frames; f++) {
    const start = Math.round((f * rate) / 40) - (n * stride) / 2;
    for (let k = 0; k < bins; k++) {
      let a = 0,
        b = 0;
      for (let j = 0; j < n; j++) {
        const v = (input[start + j * stride] || 0) * win[j] + coeff[k] * a - b;
        b = a;
        a = v;
      }
      const v = Math.sqrt(Math.max(0, a * a + b * b - coeff[k] * a * b));
      spectrum[f * bins + k] = v;
      maxima[k] = Math.max(maxima[k], v);
    }
  }
  for (let f = 0; f < frames; f++)
    for (let k = 0; k < bins; k++) {
      const i = f * bins + k;
      spectrum[i] = Math.max(
        Math.sqrt(spectrum[i] / (maxima[k] || 1)),
        f ? spectrum[i - bins] * 0.84 : 0,
      );
    }
  const peaks = new Float32Array(spectrum.length),
    levels = new Float32Array(frames),
    bass = levels.slice();
  const stereo = new Float32Array(frames * 2),
    waveform = new Float32Array(frames * 64);
  const right = buffer.getChannelData(buffer.numberOfChannels > 1 ? 1 : 0);
  const rms = levels.slice(),
    treble = levels.slice();
  let max = 0.001;
  for (let f = 0; f < frames; f++) {
    for (let i = 0; i < bins; i++) {
      const j = f * bins + i;
      peaks[j] = Math.max(spectrum[j], (peaks[j - bins] || 0) - 0.014);
      if (i < 4) bass[f] += spectrum[j] * 0.25;
      if (i >= 11) treble[f] += spectrum[j] * 0.2;
    }
    const start = Math.floor((f * rate) / 40),
      end = Math.min(input.length, Math.floor(((f + 1) * rate) / 40));
    let l = 0,
      r = 0;
    for (let j = start; j < end; j++) {
      l += input[j] ** 2;
      r += right[j] ** 2;
    }
    const n = Math.max(1, end - start);
    rms[f] = Math.sqrt((l + r) / (2 * n));
    stereo[f * 2] = Math.sqrt(l / n);
    stereo[f * 2 + 1] = Math.sqrt(r / n);
    max = Math.max(max, stereo[f * 2], stereo[f * 2 + 1]);
    for (let j = 0; j < 64; j++)
      waveform[f * 64 + j] = input[start + Math.floor((j * n) / 64)] || 0;
  }
  for (let f = 0; f < frames; f++) {
    for (let c = 0; c < 2; c++) {
      const i = f * 2 + c;
      stereo[i] = Math.max(
        Math.sqrt(stereo[i] / max),
        (stereo[i - 2] || 0) * 0.92,
      );
    }
    levels[f] = (stereo[f * 2] + stereo[f * 2 + 1]) * 0.5;
  }
  Object.assign(analysis, {
    rms,
    treble,
    spectrum,
    peaks,
    levels,
    bass,
    stereo,
    waveform,
  });
}
// Compare both sides of each potential transition, independently of the beat grid.
// Prefix sums let us measure a short attack and several seconds of context per frame.
function musicalMap(show, a) {
  const { frames: n, step } = show;
  const rms = a.rms,
    bass = a.bass,
    top = a.treble;
  function quantile(values, p) {
    const x = Float32Array.from(values).sort();
    return x[Math.floor((x.length - 1) * p)] || 0;
  }
  const levelRef = Math.max(
    0.0001,
    quantile(rms, 0.95),
    0.3 * rms.reduce((v, x) => Math.max(v, x), 0),
  );
  function series(values, ref) {
    const sum = new Float64Array(n + 1);
    for (let i = 0; i < n; i++)
      sum[i + 1] = sum[i] + (values[i] || 0) / Math.max(0.0001, ref);
    return (i, l, h) => {
      const x = Math.max(0, Math.min(n, i + l)),
        y = Math.max(0, Math.min(n, i + h));
      return (sum[y] - sum[x]) / Math.max(1, y - x);
    };
  }
  const vol = series(rms, levelRef),
    low = series(bass, quantile(bass, 0.95)),
    air = series(top, quantile(top, 0.95));
  const energy = (i, l, h) =>
    0.5 * vol(i, l, h) + 0.4 * low(i, l, h) + 0.1 * air(i, l, h);
  const contour = new Float32Array(n),
    intensity = new Float32Array(n),
    attack = new Float32Array(n);
  const candidates = [],
    falls = [];
  const span = Math.max(16, Math.min(96, Math.floor(n / 7))),
    long = Math.min((span * 2.5) | 0, Math.floor(n / 3));
  for (let i = 0; i < n; i++) {
    contour[i] = energy(i, -22, 23);
    if (i < span || i + span >= n) continue;
    const before = energy(i, -span, 0),
      after = energy(i, 0, span);
    const shift = after - before,
      context = energy(i, 0, long) - energy(i, -long, 0);
    const hit = energy(i, 0, 6) - energy(i, -8, 0);
    const rise = low(i, 0, span) - low(i, -span, 0);
    const strength = 0.7 * shift + 0.3 * context + 0.23 * hit;
    if (
      strength > 0.235 &&
      after > 0.705 &&
      shift > 0.145 &&
      (context > 0.145 || shift > 0.32) &&
      hit > 0.07 &&
      (rise > 0.155 || shift > 0.43) &&
      vol(i, 0, span) > 0.6 &&
      vol(i, 0, 6) > 0.48
    )
      candidates.push({ i, strength });
    if (
      strength < -0.21 &&
      shift < -0.15 &&
      before > 0.54 &&
      after < 0.66 &&
      hit < -0.04
    )
      falls.push({ i, strength: -strength });
  }
  function separated(list, spacing) {
    const picks = [];
    for (const { i } of list.sort((a, b) => b.strength - a.strength)) {
      if (picks.every((t) => abs(t - i) > spacing)) picks.push(i);
    }
    return picks.sort((x, y) => x - y);
  }
  const drops = separated(candidates, Math.max(160, Math.min(320, step * 12)));
  // Bass bins have a release tail. Snap a clear cutoff to the raw volume edge.
  const breaks = separated(falls, Math.max(100, step * 5)).map((f) => {
    let best = f,
      score = 0.18;
    for (let i = Math.max(1, f - 10); i <= Math.min(n - 1, f + 3); i++) {
      const loss = vol(i, -5, 0) - vol(i, 0, 5) - 0.008 * abs(i - f);
      if (loss > score) {
        score = loss;
        best = i;
      }
    }
    return best;
  });
  const high = Math.max(0.32, quantile(contour, 0.87));
  const floor = Math.min(high * 0.66, quantile(contour, 0.14));
  const phases = new Array(n);
  let state = "Intro",
    held = 0,
    proposal = "";
  for (let i = 0; i < n; i++) {
    const slow = clamp((contour[i] - floor) / (high - floor));
    const fast = clamp(vol(i, -3, 3) / 0.82);
    const gate = clamp((vol(i, -2, 2) - 0.003) / 0.11);
    intensity[i] = gate * (0.14 + 0.63 * slow + 0.29 * fast);
    const next =
      contour[i] < high * 0.48
        ? "Break"
        : slow > 0.72 && air(i, -24, 24) > 0.53
          ? "Chorus"
          : "Verse";
    if (next !== proposal) {
      proposal = next;
      held = 0;
    }
    if (++held === Math.round(Math.min(70, step * 2.2)) && state !== proposal) {
      state = proposal;
      phases.fill(state, i - held + 1, i);
    }
    phases[i] = state;
  }
  const raw = intensity.slice();
  function mark(l, h, type) {
    phases.fill(type, Math.max(0, Math.round(l)), Math.min(n, Math.round(h)));
  }
  for (const f of breaks) {
    let end = f + span;
    while (end < n && contour[end] < high * 0.65) end++;
    mark(f, end, "Break");
    for (let j = f; j < Math.min(end, n); j++)
      intensity[j] *= 0.52 + 0.48 * clamp((j - f) / span);
  }
  for (let i = 0; i < n; i++) {
    if (
      phases[i] === "Break" &&
      contour[i] > 0.32 &&
      energy(i, 0, long) - energy(i, -long, 0) > 0.115
    )
      phases[i] = "Build";
  }
  // Slow crescendos can build even when there is no abrupt bass hit.
  for (
    let f = Math.round(4 * step);
    f + 4 * step < n;
    f += Math.round(4 * step)
  ) {
    const bar = Math.round(4 * step);
    if (
      energy(f, 0, bar) - energy(f, -bar, 0) > 0.13 &&
      contour[f] > 0.28 &&
      energy(f, 0, bar) > 0.5 &&
      !breaks.some((t) => abs(t - f) < bar)
    )
      mark(f - bar / 2, f + bar / 2, "Build");
  }
  for (const f of drops) {
    const build = Math.min(f, Math.round(Math.min(280, 8 * step)));
    const hitLength = Math.round(Math.min(96, 4 * step));
    const start = f - build;
    // Keep the first half of an actual breakdown sparse until the final pickup.
    const pickup =
      contour[Math.max(0, f - Math.round(2 * step))] < high * 0.58
        ? Math.round(build * 0.54)
        : build;
    mark(f - pickup, f, "Build");
    mark(f, f + hitLength, "Drop");
    for (let i = start; i < f; i++) {
      const t = (i - start) / build;
      const lift = 0.48 + 0.48 * t;
      intensity[i] = Math.max(
        intensity[i],
        lift * clamp(vol(i, -3, 3) / 0.38) * 0.7,
      );
      if (f - i <= Math.min(7, Math.round(step * 0.38))) intensity[i] *= 0.32;
    }
    for (let j = 0; j < hitLength && f + j < n; j++) {
      attack[f + j] = Math.exp(-j / (0.52 * step));
      intensity[f + j] = Math.min(
        1.45,
        intensity[f + j] + 0.49 * attack[f + j],
      );
    }
  }
  // Keep labels readable without moving the start of an impact or breakdown.
  const cues = [];
  for (let i = 0; i < n;) {
    let end = i + 1;
    while (end < n && phases[end] === phases[i]) end++;
    let label = phases[i];
    if (
      cues.length &&
      end - i < Math.min(25, step) &&
      label !== "Drop" &&
      label !== "Break" &&
      cues.at(-1).label !== "Drop"
    )
      label = cues.at(-1).label;
    if (label === cues.at(-1)?.label) cues.at(-1).end = end;
    else cues.push({ start: i, end, label });
    i = end;
  }
  for (const q of cues)
    if (q.label === "Break") {
      for (let i = q.start; i < q.end; i++)
        intensity[i] = Math.min(intensity[i], 0.36);
    }
  return { cues, intensity, attack, raw };
}

function parseColors(colors) {
  return colors.map((hex) =>
    [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16)),
  );
}
function resolveColors(cfg, layer) {
  return (
    layer.custom ||
    palettes[layer.pick] ||
    cfg.tones?.[layer.effect] ||
    cfg.colors
  );
}
function score(show, analysis) {
  const { cfg, frames } = show;
  for (const key of [
    "spectrum",
    "peaks",
    "levels",
    "bass",
    "stereo",
    "waveform",
  ])
    show[key] = analysis[key];
  const key = [show.frames, show.step, show.offset].join("/");
  if (analysis.key !== key) {
    analysis.key = key;
    analysis.map = analysis.deep
      ? deepMusic(show, analysis.deep)
      : analysis.rms
      ? musicalMap(show, analysis)
      : {
          cues: [
            {
              start: 0,
              end: frames,
              label: analysis.silent ? "Unmarked" : "Verse",
            },
          ],
        };
  }
  let music = analysis.map;
  if (analysis.deep?.beats?.length && analysis.deep.downbeats) {
    const grid=gridFrom(analysis.deep);
    // Editing BPM or the offset explicitly switches back to the user's grid.
    if (Math.abs(cfg.bpm-grid.bpm)<.001 && cfg.offset===grid.offset) {
      music.clock ??= performedClock(analysis.deep,frames);
      if(music.clock){
        show.beats=music.clock.beats;
        show.phase=music.clock.phase;
      }
    }
  }
  const sectionInput=cfg.musicSections??(music.manual?undefined:cfg.stageSections);
  if (sectionInput?.at(-1)?.end === frames) {
    const cacheKey = JSON.stringify(sectionInput);
    if (music.customKey !== cacheKey) {
      music.custom = correctedMusic(
        music,
        sectionInput,
        frames,
        show.step,
      );
      music.customKey = cacheKey;
    }
    music = music.custom;
  }
  show.sections = music.cues;
  show.drive = music.intensity;
  // Only new ballad takes opt in. Keep silence, hits, user fades and the intensity control.
  if(cfg.stage&&music.intensity&&!cfg.directed?.sustained){
    show.drive=Float32Array.from(music.intensity,v=>v>0&&v<1?Math.pow(v,.57):v);
  }
  if(cfg.directed?.sustained && music.intensity){
    const raw=music.raw || music.intensity;
    show.drive=Float32Array.from(music.intensity,(v,i)=>{
      const live=Math.max(v,raw[i]||0);
      return live>0&&live<1 ? Math.pow(live,.46) : live;
    });
  }
  if(cfg.directed?.still&&show.drive){
    // Follow sustained volume rather than individual drum transients.
    const sum=new Float64Array(frames+1);
    for(let f=0;f<frames;f++)sum[f+1]=sum[f]+show.drive[f];
    show.drive=Float32Array.from(show.drive,(v,f)=>{
      const a=Math.max(0,f-28),b=Math.min(frames,f+29);
      return v===0?0:Math.min(1,.4+.6*(sum[b]-sum[a])/(b-a));
    });
  }
  show.attack = music.attack;
  show.response = analysis.silent ? 0 : clamp((cfg.dynamics ?? 0) / 100);
  show.hits = analysis.hits;
  show.heard = analysis.heardFixed || analysis.heard;
  // Show Rules shape brightness and white light around the song's sections.
  show.rules = analysis.silent ? null : compileRules(ruleState.active, show, analysis);
  const gainSum = new Float64Array(frames + 1);
  // Native xLights effects use the mean. Exact rendering evaluates each frame.
  const frameGain = (mix, f) =>
    (1 + show.response * ((show.drive?.[f] ?? 1) - 1)) *
    hitBoost(show.hits, mix, f) * (show.rules?.gain[f] ?? 1);
  for (let f = 0; f < frames; f++)
    gainSum[f + 1] = gainSum[f] + frameGain(cfg.hitMix, f);
  function average(s) {
    let sum = gainSum[s.end] - gainSum[s.start];
    if (s.hitMix) {
      sum = 0;
      for (let f = s.start; f < s.end; f++) sum += frameGain(s.hitMix, f);
    }
    return sum / Math.max(1, s.end - s.start);
  }
  show.clips = [];
  if (cfg.auto)
    for (const cue of show.sections) {
      if (cfg.omit?.includes(cue.start)) continue;
      const add = (effect, opacity, target = "All", speed = 1) =>
        show.clips.push({
          ...cue,
          effect,
          opacity,
          target,
          speed,
          blend: "Screen",
          auto: true,
          lane: 0,
        });
      if (cue.label === "Drop") add(10, 100, "All", 1.5);
      if (cue.label === "Build") add(28, 72, "All", 1.5);
      if (cue.label === "Chorus") add(16, 88, "Trees");
      if (cue.label === "Break") add(1, 45);
    }
  for (const [id, c] of (cfg.clips || []).entries()) {
    if (c.start < frames && !c.muted)
      show.clips.push({ ...c, id, end: Math.min(c.end, frames) });
  }
  show.clips.sort((a, b) => a.lane - b.lane || a.start - b.start);
  for (const c of show.clips) {
    c.colors = parseColors(resolveColors(cfg, c));
    c.label = fx[c.effect];
    c.musicGain = average(c);
  }
  show.lookup = new Uint16Array(frames);
  show.scenes.forEach((s, i) => {
    const e = cfg.arrangement?.[i] ? cfg.arrangement[i].edit : cfg.edits?.[i];
    if (e?.custom) s.colors = parseColors(e.custom);
    else if ((!e || e.inherit) && cfg.tones?.[s.effect]) {
      s.colors = parseColors(cfg.tones[s.effect]);
      s.palette = "Effect colors";
    } else if (e?.palette && !e.inherit && palettes[e.palette])
      s.colors = parseColors(palettes[e.palette]);
    s.trimBefore = e?.trimBefore;
    s.trimAfter = e?.trimAfter;
    s.params = e?.params;
    s.reverse = e?.reverse;
    s.locked = e?.locked;
    s.fades = e?.fades;
    s.hitMix = e?.hitMix;
    s.speed = e?.speed || 1;
    s.musicGain = average(s);
    s.layers = show.clips.filter((c) => c.start < s.end && c.end > s.start);
    // A shape reveal is a mask for the completed composite, including prop layers.
    if(s.layers.some(c=>isReveal(c.effect))){
      // The long rising fill continues above the short transition mask.
      // A blackout on a higher lane still covers all of it.
      const reveals=Math.max(...s.layers.filter(c=>isReveal(c.effect)).map(c=>c.lane));
      const order=c=>c.effect===127&&c.lane>reveals?3:c.effect===52&&c.params?.["Rising fill"]?.[0]?.[1]===1?2:Number(isReveal(c.effect));
      s.layers.sort((a,b)=>order(a)-order(b));
    }
    show.lookup.fill(i, s.start, s.end);
  });
  prepareFades(show);
  return show;
}
function matches(m, target) {
  return (
    target === "All" ||
    target === "@" + m.name ||
    target === m.role ||
    (target === "Trees" && m.role.startsWith("Tree")) ||
    (target === "Props" && ["Snowflake", "Coro"].includes(m.role))
  );
}
function paint(m, frame, show, rgb, pos = 0) {
  const index =
    show.lookup?.[frame] ?? show.scenes.findIndex((s) => s.end > frame);
  const base = show.scenes[index];
  if (base.empty) rgb.fill(0, pos, pos + 3 * m.points.length);
  else if (base.crossIn && frame - base.start < base.fades.rise) {
    const mix = level(base.fades, frame - base.start, Infinity);
    renderLayer(m, frame, show, rgb, pos, show.scenes[index - 1], index - 1);
    renderLayer(m, frame, show, rgb, pos, base, index, false, mix);
  } else renderLayer(m, frame, show, rgb, pos, base, index);
  for (const c of base.layers || [])
    if (
      frame >= c.start &&
      frame < c.end &&
      matches(m, c.target) &&
      !c.except?.includes(m.name)
    ) {
      renderLayer(m, frame, show, rgb, pos, c, index, true);
    }
  // Master fade is the last operation, including over Add and Replace layers.
  const gain = level(show.masterFade, frame, show.frames - 1 - frame);
  if (gain < 1)
    for (let i = pos; i < pos + 3 * m.points.length; i++) rgb[i] *= gain;
}

export {
  validMix,
  matches,
  listen,
  paint,
  hitBoost,
  score,
  musicalMap,
  detectHits,
};
