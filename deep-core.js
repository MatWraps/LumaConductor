// Converts a LumaAnalysis/1 result (deep_analyze.py) into the structures the editor
// already uses: music sections, the intensity curve, hit meters, the beat grid,
// lyric words and xLights timing tracks. No DOM access, so it is easy to test.
import { correctedMusic, types } from "./sections.js";

const FPS = 40;
const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));

export const aiDrums = (d) => d.methods?.drums === "adtof";

export function validDeep(d) {
  return !!(d && d.format === "LumaAnalysis/1" && Number.isFinite(d.duration) &&
    Array.isArray(d.sections) && d.sections.length && d.curves?.energy?.mix?.length);
}

// uint8 curve (0-255 at 40 fps) to Float32Array of exactly n frames.
export function curve(values, n) {
  const out = new Float32Array(n);
  if (!values?.length) return out;
  for (let i = 0; i < n; i++) out[i] = (values[Math.min(values.length - 1, i)] || 0) / 255;
  return out;
}

function boxAverage(x, half) {
  const n = x.length, sum = new Float64Array(n + 1), out = new Float32Array(n);
  for (let i = 0; i < n; i++) sum[i + 1] = sum[i] + x[i];
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - half), b = Math.min(n, i + half + 1);
    out[i] = (sum[b] - sum[a]) / Math.max(1, b - a);
  }
  return out;
}

function quantile(x, p) {
  const s = Float32Array.from(x).sort();
  return s[Math.floor((s.length - 1) * p)] || 0;
}

const frame = (t, n) => Math.max(0, Math.min(n, Math.round(t * FPS)));

// Sections in frames, continuous from 0 to n, using the editor's section types.
export function deepCues(d, n) {
  const cues = [];
  for (const s of d.sections) {
    const label = types.includes(s.app) ? s.app : "Verse";
    const start = cues.length ? cues.at(-1).end : 0;
    const end = Math.min(n, Math.max(start + 1, frame(s.end, n)));
    if (end <= start) continue;
    cues.push({ start, end, label });
  }
  if (!cues.length) return [{ start: 0, end: n, label: "Unmarked" }];
  cues.at(-1).end = n;
  return cues.filter((q) => q.end > q.start);
}

// Same shape as musicalMap() in motion.js: {cues, intensity, attack, raw}.
export function deepMusic(show, d) {
  const n = show.frames;
  const mix = curve(d.curves.energy.mix, n);
  const slow = boxAverage(mix, 22), fast = boxAverage(mix, 3);
  const high = Math.max(0.2, quantile(slow, 0.9)), floor = Math.min(high * 0.6, quantile(slow, 0.12));
  const raw = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const gate = clamp((fast[i] - 0.004) / 0.06);
    raw[i] = gate * (0.14 + 0.63 * clamp((slow[i] - floor) / (high - floor)) +
      0.29 * clamp(fast[i] / Math.max(0.3, high)));
  }
  const cues = deepCues(d, n);
  const shaped = correctedMusic({ raw, cues: [] }, cues, n, show.step);
  return { cues, intensity: shaped.intensity, attack: shaped.attack, raw, deep: true, manual: !!d.fixedSections };
}

// Hit meters: kick, snare/clap and hi-hats from the separated drums.
export function deepHits(d, n) {
  const h = d.curves.hits || [];
  return [0, 1, 2].map((i) => curve(h[i], n));
}

// One instrument as a 40 fps accent curve, for effects that follow a single player.
export function deepAccents(d, channel, n) {
  const hits = channel === "bass" ? d.events?.bass || []
    : channel === "melody" ? (d.notes?.melody || []).map((x) => [x.start, Math.min(1, .4 + x.end - x.start)])
    : (d.vocals || []).map(([a, b]) => [a, Math.min(1, (b - a) / 1.1)]);
  const out = new Float32Array(n);
  for (const [t, v] of hits) {
    const f = Math.round(t * FPS);
    if (f >= 0 && f < n) out[f] = Math.max(out[f], v);
  }
  return out;
}

// Beat grid for the editor's constant-tempo controls.
export function gridFrom(d) {
  const bpm = clamp(d.tempo?.bpm || 120, 30, 400);
  const beat = 60000 / bpm, bar = beat * (d.meter || 4);
  const first = (d.review?.origin ?? d.downbeats?.[0] ?? d.beats?.[0] ?? 0) * 1000;
  let offset = ((first % bar) + bar) % bar;
  if (offset > 2000) offset %= beat;
  return { bpm, offset: Math.round(Math.min(2000, offset)) };
}

// Words for Director's lyric cues: [{word, time}].
export function deepWords(d) {
  return (d.lyrics?.words || []).map((w) => ({
    word: String(w.word).toLowerCase().replace(/[^a-z']/g, ""),
    time: w.start,
  })).filter((w) => w.word);
}

export function summary(d) {
  const counts = {};
  for (const s of d.sections) counts[s.label] = (counts[s.label] || 0) + 1;
  return {
    tempo: (d.tempo?.bpm ? Math.round(d.tempo.bpm * 10) / 10 : "?") + " BPM" +
      (d.tempo?.steady === false ? " (varies)" : ""),
    meter: (d.meter || 4) + "/4",
    key: d.key?.global?.name || "Unknown",
    keyChanges: d.key?.changes?.length || 0,
    sections: d.sections.length,
    parts: Object.entries(counts).map(([k, v]) => v + " " + k.toLowerCase()).join(", "),
    builds: d.builds?.length || 0,
    drops: d.drops?.length || 0,
    words: d.lyrics?.words?.length || 0,
    motifs: d.motifs?.length || 0,
    kicks: d.events?.kick?.length || 0,
    stems: d.methods?.stems?.startsWith("demucs") ? "AI instrument separation" : "Basic separation",
    beats: d.methods?.beats === "beat-this" ? "AI beat tracking" : "Classic beat tracking",
    drums: aiDrums(d) ? "AI drum detection" : "Basic drum detection",
    seconds: d.seconds,
  };
}

// --------------------------------------------------------------------------- timing tracks

export const TRACKS = [
  ["sections", "Deep Sections", "Song sections with repeat letters (Chorus B)"],
  ["beats", "Deep Beats", "Every beat, numbered within the bar"],
  ["bars", "Deep Bars", "Bar numbers"],
  ["builds", "Deep Builds and Drops", "Builds, risers, snare rolls and drop impacts"],
  ["kick", "Deep Kick", "Kick drum hits"],
  ["snare", "Deep Snare", "Snare and clap hits"],
  ["hats", "Deep Hi-hats", "Hi-hat and cymbal hits"],
  ["cymbals", "Deep Cymbals", "Crash and ride cymbal hits only"],
  ["toms", "Deep Toms", "Tom hits. Less reliable than the other drums, so check by ear"],
  ["bass", "Deep Bass Hits", "Bass note attacks"],
  ["bassNotes", "Deep Bass Notes", "Bass line notes by name"],
  ["melody", "Deep Melody", "Lead melody notes by name"],
  ["vocals", "Deep Vocals", "When the singer is singing"],
  ["lyrics", "Deep Lyrics", "Lyric phrases and words, ready for xLights faces"],
  ["key", "Deep Key", "Key and key changes"],
  ["motifs", "Deep Motifs", "Repeating riffs and hooks"],
  ["silence", "Deep Silence", "Silent gaps"],
];

function hitMarks(events, n) {
  const marks = [];
  for (const [t] of events || []) {
    const start = frame(t, n);
    if (marks.length && start <= marks.at(-1).start) continue;
    if (marks.length) marks.at(-1).end = Math.min(marks.at(-1).end, start);
    marks.push({ label: "", start, end: Math.min(n, start + 4) });
  }
  return marks.filter((m) => m.end > m.start);
}

function spans(items, n, label) {
  return items.map((x) => ({ label: label(x), start: frame(x.start ?? x[0], n), end: frame(x.end ?? x[1], n) }))
    .filter((m) => m.end > m.start);
}

// Greedy split so overlapping marks go to separate layers (xLights needs one mark at a time).
function layered(marks, max = 4) {
  const layers = [];
  for (const m of marks.sort((a, b) => a.start - b.start)) {
    let layer = layers.find((l) => l.at(-1).end <= m.start);
    if (!layer && layers.length < max) layers.push((layer = []));
    if (layer) layer.push(m);
  }
  return layers.length ? layers : [[]];
}

export function deepTracks(d, n, enabled = TRACKS.map((t) => t[0])) {
  const want = new Set(enabled), out = [];
  const add = (id, layers) => {
    const name = TRACKS.find((t) => t[0] === id)[1];
    if (want.has(id) && layers.some((l) => l.length)) out.push({ name, layers });
  };
  add("sections", [spans(d.sections, n, (s) => s.label + " " + s.group)]);
  const meter = d.meter || 4, downs = d.downbeats || [];
  const beats = d.beats || [];
  let bar = 0;
  add("beats", [beats.slice(0, -1).map((t, i) => {
    while (bar + 1 < downs.length && downs[bar + 1] <= t + 0.03) bar++;
    const inBar = downs.length && t + 0.03 >= downs[0]
      ? beats.filter((b) => b >= downs[bar] - 0.03 && b <= t + 0.03).length
      : 0;
    return { label: inBar ? String(((inBar - 1) % meter) + 1) : "", start: frame(t, n), end: frame(beats[i + 1], n) };
  }).filter((m) => m.end > m.start)]);
  add("bars", [(d.bars || []).slice(0, -1).map((t, i) => ({
    label: String(i + 1), start: frame(t, n), end: frame(d.bars[i + 1], n) })).filter((m) => m.end > m.start)]);
  const builds = spans(d.builds || [], n, (b) => "Build" + (b.riser ? " riser" : "") + (b.roll ? " roll" : ""));
  const drops = (d.drops || []).map((t) => ({ label: "Drop", start: frame(t, n), end: Math.min(n, frame(t, n) + 20) }));
  add("builds", layered([...builds, ...drops], 2));
  add("kick", [hitMarks(d.events?.kick, n)]);
  add("snare", [hitMarks(d.events?.snare, n)]);
  add("hats", [hitMarks(d.events?.hats, n)]);
  add("cymbals", [hitMarks(d.events?.cymbals, n)]);
  add("toms", [hitMarks(d.events?.toms, n)]);
  add("bass", [hitMarks(d.events?.bass, n)]);
  add("bassNotes", [spans(d.notes?.bass || [], n, (x) => x.name)]);
  add("melody", [spans(d.notes?.melody || [], n, (x) => x.name)]);
  add("vocals", [spans(d.vocals || [], n, () => "Vocal")]);
  add("lyrics", [spans(d.lyrics?.lines || [], n, (x) => x.text.slice(0, 80)),
    spans(d.lyrics?.words || [], n, (x) => x.word.slice(0, 80))]);
  add("key", [spans(d.key?.spans || [], n, (x) => x.name)]);
  add("motifs", layered((d.motifs || []).flatMap((m) =>
    m.occurrences.map(([a, b]) => ({ label: m.name, start: frame(a, n), end: frame(b, n) })))
    .filter((m) => m.end > m.start)));
  add("silence", [spans(d.silences || [], n, () => "Silence")]);
  // The exporter rejects overlapping marks inside one layer; trim any that touch.
  for (const t of out)
    for (const layer of t.layers)
      for (let i = 1; i < layer.length; i++)
        if (layer[i].start < layer[i - 1].end) layer[i - 1].end = layer[i].start;
  for (const t of out) t.layers = t.layers.map((l) => l.filter((m) => m.end > m.start));
  return out;
}

// Reconcile estimates when loading either a fresh or a cached analysis.
// Work on a copy so a project can always be compared to the original pass.
const median = xs => xs.slice().sort((a,b)=>a-b)[Math.floor(xs.length/2)];
const mod = (x,n) => ((x%n)+n)%n;

function nearest(xs,t) {
  let l=0,h=xs.length;
  while(l<h){
    const m=(l+h)>>1;
    if(xs[m]<t)l=m+1;else h=m;
  }
  return l && (l===xs.length || t-xs[l-1]<xs[l]-t) ? xs[l-1] : xs[l];
}

// Long windows suppress 10–20 ms timestamp jitter. Only lock to a constant
// pulse when individual detections agree across most of the recording.
function pulseModel(beats,downs,estimate) {
  const intervals=beats.slice(16).map((t,i)=>(t-beats[i])/16);
  const typical=median(intervals);
  if(!typical || typical<.15 || typical>2)return null;
  const candidates=intervals.filter(x=>Math.abs(x-typical)<typical*.009);
  if(candidates.length<intervals.length*.42)return null;
  const center=candidates.reduce((s,v)=>s+v,0)/candidates.length;
  let best=null;
  const mid=Math.round(60/center*100);
  for(let i=mid-65;i<=mid+65;i++){
    const period=6000/i;
    let x=0,y=0;
    for(const t of beats){
      const angle=2*Math.PI*t/period;
      x+=Math.cos(angle);
      y+=Math.sin(angle);
    }
    const score=Math.hypot(x,y)/beats.length;
    if(!best||score>best.score)best={score,period,bpm:i/100,
      phase:mod(Math.atan2(y,x)/(2*Math.PI),1)*period};
  }
  if(best.score<.59)return null;
  const {period,phase}=best;
  // Prefer the most common bar length when extra downbeats bias the median.
  const counts=Array(9).fill(0);
  downs.slice(1).forEach((t,i)=>{
    const k=Math.round((t-downs[i])/period);
    if(k>=2&&k<=8)counts[k]++;
  });
  let meter=estimate;
  const winner=counts.indexOf(Math.max(...counts));
  if(counts[winner]>=6 && counts[winner]>1.4*(counts[meter]||0))meter=winner;
  const votes=Array(meter).fill(0);
  for(const t of downs){
    const pos=(t-phase)/period;
    if(Math.abs(pos-Math.round(pos))<.16)votes[mod(Math.round(pos),meter)]++;
  }
  if(Math.max(...votes)<Math.max(4,downs.length*.32))return null;
  return {...best,meter,origin:phase+votes.indexOf(Math.max(...votes))*period};
}

function barTimes(beats,downs,meter,model) {
  const out=[];
  // In expressive passages use the performed beats, never extrapolate through rests.
  const first=downs[0]??beats[0];
  let next=beats.indexOf(nearest(beats,first));
  for(let i=0;i<beats.length;i++){
    const t=beats[i];
    if(model){
      const p=model.period, k=Math.round((t-model.origin)/p);
      const exact=model.origin+k*p;
      if(mod(k,meter)===0 && Math.abs(t-exact)<p*.17 &&
         (out.length===0||t-out.at(-1)>p*(meter-.65))){
        out.push(t);next=i+meter;continue;
      }
      if(Math.abs(t-exact)<p*.17)continue;
    }
    if(i>=next && (!out.length||t-out.at(-1)>(model?.period||.1)*(meter-.65))){
      out.push(t);next=i+meter;
    }
  }
  return out;
}

function drumSupport(d,t) {
  const drums=d.curves.energy.drums;
  if(!drums?.length || !d.methods?.stems?.startsWith("demucs"))return 1;
  const f=Math.round(t*40);
  let peak=0;
  for(let i=Math.max(f-1,0);i<=f+3;i++)peak=Math.max(peak,drums[i]||0);
  return clamp((peak-3)/20);
}

// A low synth hit before the kick is a pickup. Look for the beginning of
// a sustained train of kicks and prefer a matching first beat of a bar.
function impact(t,kicks,downs,p) {
  const near=kicks.filter(([x])=>Math.abs(x-t)<p*5);
  const power=x=>near.reduce((v,[a,s])=>Math.abs(a-x)<.105*p?Math.max(v,s):v,0);
  let best=null;
  for(const [x,s] of near){
    if(Math.abs(x-t)>p*1.55||s<.46)continue;
    const run=[1,2,3].map(i=>power(x+i*p));
    if(run.filter(v=>v>.38).length<2)continue;
    const bar=nearest(downs,x);
    const aligned=Math.abs(bar-x)<p*.11;
    const score=s+run.reduce((a,b)=>a+b,0)/3-power(x-p)*.85+
      (aligned?.55:0)-.25*Math.abs(x-t)/p;
    if(!best||score>best.score)best={score,time:Math.abs(t-x)<.01?x:aligned&&Math.abs(x-bar)<=.021?bar:x};
  }
  return best?.time??t;
}

export function refineAnalysis(raw){
  if(!validDeep(raw)||raw.review||!raw.beats?.length||!raw.tempo)return raw;
  const d=structuredClone(raw), beats=d.beats, downs=d.downbeats||[];
  const model=pulseModel(beats,downs,d.meter||4);
  const review=d.review={originalBpm:d.tempo.bpm,originalMeter:d.meter,changes:[],filtered:0};
  if(model){
    d.tempo.bpm=model.bpm;d.meter=model.meter;
    review.origin=model.origin;review.support=Math.round(100*model.score);
  }
  const p=60/(d.tempo.bpm||120);
  const beatIndex=new Map(beats.map((t,i)=>[t,i]));
  const gaps=downs.slice(1).map((t,i)=>beatIndex.get(t)-beatIndex.get(downs[i]));
  const regular=gaps.filter(n=>n===d.meter).length;
  if(beats.length>=12 && downs.length>=3 && (model||regular<gaps.length*.72)){
    const bars=barTimes(beats,downs,d.meter||4,model);
    if(bars.length>=2){
      d.downbeats=bars;
      d.bars=[0,...bars.filter(t=>t>.15&&t<d.duration-.15),d.duration];
    }
  }
  // The drum model already judged every hit. This check is only for the frequency bands.
  if(!aiDrums(d))for(const key of ["kick","snare","hats"]){
    const old=d.events?.[key];
    if(!old)continue;
    d.events[key]=old.filter(([t,s])=>s*drumSupport(d,t)>=.105);
    review.filtered+=old.length-d.events[key].length;
  }
  if(!aiDrums(d))for(const h of d.curves.hits||[]){
    for(let i=0;i<h.length;i++)h[i]=Math.round(h[i]*drumSupport(d,i/40));
  }
  const sections=[];
  for(const s of d.sections){
    const prev=sections.at(-1);
    if(prev && s.label==="Drop" && prev.label==="Drop"){
      prev.end=s.end;prev.bars+=s.bars;continue;
    }
    if(prev && s.label==="Drop"){
      const time=impact(s.start,d.events?.kick||[],d.downbeats||[],p);
      if(time>prev.start+.2 && time<s.end-.2 && time!==s.start){
        review.changes.push([s.start,time]);
        for(const b of d.builds||[])if(Math.abs(b.end-s.start)<p*.75){
          b.end=time;b.drop=time;
        }
        prev.end=s.start=time;
      }
    }
    sections.push(s);
  }
  // Keep Beat, Bar, Pulse and Drop tracks on one frame for tiny detector
  // differences. Never pull an isolated offbeat accent onto the grid.
  for(const section of sections){
    if(section.label!=="Drop")continue;
    const t=section.start;
    const beat=nearest(beats,t);
    if(Math.abs(beat-t)>.03)continue;
    for(const times of [d.beats,d.downbeats,d.bars]){
      const i=times?.indexOf(beat)??-1;
      if(i>=0 && t>(times[i-1]??-1) && t<(times[i+1]??Infinity))times[i]=t;
    }
  }
  d.sections=sections;
  d.drops=sections.filter(s=>s.label==="Drop").map(s=>s.start);
  return d;
}


// Interpolate between performed beats once per song. All models share the clock.
export function performedClock(d,frames) {
  const starts=[...new Set(d.beats.map(t=>Math.round(t*40)).filter(f=>f>=0&&f<frames))];
  if(starts.length<2)return null;
  const bars=new Set(d.downbeats.map(t=>Math.round(t*40)));
  const first=Math.max(0,starts.findIndex(f=>bars.has(f)));
  const phase=new Float64Array(frames),beats=[];
  let count=-first;
  for(let i=0;i<starts.length;i++){
    const start=starts[i],end=starts[i+1]??frames;
    if(bars.has(start))count=0;
    beats.push({start,end,label:String(1+mod(count++,d.meter||4))});
    const width=starts[i+1]!==undefined ? end-start : starts[i]-starts[i-1];
    for(let f=i?start:0;f<end;f++)phase[f]=i-first+(f-start)/width;
  }
  return {phase,beats};
}
