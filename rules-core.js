// Show Rules: user preferences that shape any show (generated or hand-made) around
// the music. Compiled into per-frame curves the renderer multiplies in, so they
// affect the preview, Exact/FSEQ exports and (as averages) Editable exports alike.

export const ROLE_CHOICES = ["Trees", "Tree 360", "Tree 180", "Matrix", "Props", "Snowflake", "Coro", "Outline"];

const base = {
  featured: [], others: 100, quiet: 100, white: "any", whiteEase: 1, clearOut: 0,
  clearBeats: 2, settle: 100, silence: false, ending: "keep", endFade: 3, blocked: [],
};

// Starting points only. Users copy and edit them; nothing here is anyone's personal taste.
export const PRESETS = {
  Off: null,
  Balanced: { ...base, name: "Balanced", quiet: 85, clearOut: 35, settle: 85, silence: true,
    ending: "dark", endFade: 3 },
  Headliner: { ...base, name: "Headliner", featured: ["Trees", "Matrix"], others: 70, quiet: 70,
    white: "peaks", whiteEase: 1.5, clearOut: 85, clearBeats: 4, settle: 60, silence: true,
    ending: "dark", endFade: 4 },
  Ambient: { ...base, name: "Ambient", quiet: 75, white: "never", whiteEase: 2, clearOut: 20,
    settle: 90, ending: "dark", endFade: 8 },
};

export const DESCRIPTIONS = {
  Off: "No rules. Shows play exactly as designed.",
  Balanced: "Gentle contrast: dims quiet parts, a short clear-out before drops, blackouts in silences, ends dark.",
  Headliner: "Trees and matrices lead. Everything else sits lower, white saved for peaks, big clear-outs before drops.",
  Ambient: "Soft and steady: no white, long fades, quiet parts stay low, a slow fade to dark at the end.",
};

export const ruleState = { active: null, name: "Off" };

export function withDefaults(rule) {
  return rule ? { ...base, ...rule } : null;
}

export function featuredMatch(m, list) {
  return list.some((t) =>
    t === "@" + m.name || t === m.role ||
    (t === "Trees" && m.role?.startsWith("Tree")) ||
    (t === "Props" && ["Snowflake", "Coro"].includes(m.role)));
}

const ease = (t) => t * t * (3 - 2 * t);

function silentSpans(analysis, n) {
  if (analysis?.deep?.silences)
    return analysis.deep.silences.map(([a, b]) => [Math.round(a * 40), Math.round(b * 40)]);
  const rms = analysis?.rms;
  if (!rms) return [];
  let peak = 0;
  for (const v of rms) peak = Math.max(peak, v);
  const out = [];
  for (let f = 0; f < Math.min(n, rms.length);) {
    if (rms[f] > peak * 0.012) { f++; continue; }
    const a = f;
    while (f < rms.length && rms[f] <= peak * 0.012) f++;
    if (f - a >= 24) out.push([a, f]);
  }
  return out;
}

// Slew-limit a 0..1 curve so it can only change by 1/frames per frame, both ways.
function slew(x, frames) {
  if (frames <= 1) return x;
  const step = 1 / frames, out = Float32Array.from(x);
  for (let i = 1; i < out.length; i++) out[i] = Math.min(out[i], out[i - 1] + step);
  for (let i = out.length - 2; i >= 0; i--) out[i] = Math.min(out[i], out[i + 1] + step);
  return out;
}

export function compileRules(rule, show, analysis) {
  rule = withDefaults(rule);
  if (!rule || !show?.frames) return null;
  const n = show.frames, beat = Math.max(4, show.step || 20);
  const gain = new Float32Array(n).fill(1);
  const sections = show.sections || [];
  const set = (f, v) => { if (f >= 0 && f < n) gain[f] *= v; };

  // Quiet sections sit lower, easing over half a beat at each edge.
  if (rule.quiet < 100)
    for (const q of sections) {
      if (!["Intro", "Break"].includes(q.label)) continue;
      const edge = Math.max(1, Math.round(beat / 2)), low = rule.quiet / 100;
      for (let f = q.start; f < q.end; f++) {
        const t = Math.min(1, (f - q.start) / edge, (q.end - 1 - f) / edge);
        set(f, 1 - (1 - low) * ease(Math.max(0, t)));
      }
    }

  // Big moments: a Drop, or a Chorus right after a Build.
  const impacts = sections.filter((q, i) => q.start > 0 &&
    (q.label === "Drop" || (q.label === "Chorus" && sections[i - 1]?.label === "Build")));
  for (const q of impacts) {
    const f0 = q.start;
    if (rule.clearOut > 0) {
      // Dim toward the impact; the drop frame itself is back at full, so the change
      // has already happened when the hit lands.
      const len = Math.max(2, Math.round(rule.clearBeats * beat)), low = 1 - rule.clearOut / 100;
      for (let f = Math.max(0, f0 - len); f < f0; f++) set(f, 1 - (1 - low) * ease((f - (f0 - len) + 1) / len));
    }
    if (rule.settle < 100) {
      const hold = Math.round(beat), fall = Math.round(2 * beat), level = rule.settle / 100;
      for (let f = f0 + hold; f < q.end; f++) set(f, 1 - (1 - level) * ease(Math.min(1, (f - f0 - hold) / fall)));
    }
  }

  // Silences go dark, with short 0.15 s edges.
  if (rule.silence)
    for (const [a, b] of silentSpans(analysis, n))
      for (let f = Math.max(0, a); f < Math.min(n, b); f++)
        set(f, 1 - ease(Math.max(0, Math.min(1, (f - a) / 6, (b - 1 - f) / 6))));

  // End dark: fade over the last seconds of the music, fully off on the last frame.
  if (rule.ending === "dark") {
    let end = n;
    const tail = silentSpans(analysis, n).find(([, b]) => b >= n - 2);
    if (tail && tail[0] > n * 0.5) end = tail[0];
    const len = Math.max(1, Math.round(rule.endFade * 40));
    for (let f = Math.max(0, end - len); f < n; f++)
      set(f, f >= end - 1 ? 0 : 1 - ease((f - (end - len)) / len));
  }

  // White allowed: 1 = keep white light, 0 = turn it into the scene color.
  let white = null;
  if (rule.white !== "any") {
    white = new Float32Array(n);
    if (rule.white === "peaks")
      for (const q of sections)
        if (q.label === "Drop" || q.label === "Chorus") white.fill(1, q.start, q.end);
    white = slew(white, Math.round(rule.whiteEase * 40));
  }

  const featured = rule.featured || [];
  const others = rule.others / 100;
  const weights = new WeakMap();
  return {
    rule,
    gain,
    white,
    blocked: new Set(rule.blocked || []),
    weight(m) {
      if (!featured.length || others >= 1) return 1;
      let w = weights.get(m);
      if (w === undefined) weights.set(m, (w = featuredMatch(m, featured) ? 1 : others));
      return w;
    },
  };
}

// Replace blocked effects in a freshly generated plan, keeping its own rotation order.
export function applyBlocked(plan, blocked) {
  if (!blocked?.size) return plan;
  const pool = (plan.effects || []).filter((e) => !blocked.has(e));
  if (!pool.length) throw Error("All effects in this rotation are blocked. Choose another style or change Show Rules.");
  if (plan.effects) plan.effects = pool;
  let turn = 0;
  const swap = () => pool[turn++ % pool.length];
  const walk = (node, depth) => {
    if (!node || typeof node !== "object" || depth > 6) return;
    for (const [k, v] of Object.entries(node)) {
      if (k === "effect" && Number.isInteger(v) && blocked.has(v)) node[k] = swap();
      else if (k !== "models" && typeof v === "object") walk(v, depth + 1);
    }
  };
  walk(plan, 0);
  return plan;
}
