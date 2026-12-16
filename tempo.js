import { $, update, info } from "./app.js";
import { session } from "./session.js";
let taps = [];
function resetTaps() {
  taps = [];
}
function tappedTempo(times) {
  const gaps = times
    .slice(1)
    .map((t, i) => t - times[i])
    .sort((a, b) => a - b);
  const median = gaps[Math.floor(gaps.length / 2)];
  const consistent = gaps.filter((g) => Math.abs(g - median) <= median * 0.22);
  return (
    Math.round(
      (120000 * consistent.length) / consistent.reduce((a, b) => a + b, 0),
    ) / 2
  );
}
function tempoUI() {
  const bpm = +$("bpm").value;
  $("halfTempo").disabled = !!session.selected || bpm < 60;
  $("doubleTempo").disabled = !!session.selected || bpm > 200;
  $("tapTempo").disabled = !!session.selected;
}
function setupTempo() {
  const set = (bpm) => {
    $("bpm").value = bpm;
    update();
    info(
      "Tempo " +
        bpm +
        " BPM · Check the grid. Generated clips retain their times until you generate again.",
    );
  };
  $("halfTempo").onclick = () => {
    resetTaps();
    set(session.cfg.bpm / 2);
  };
  $("doubleTempo").onclick = () => {
    resetTaps();
    set(session.cfg.bpm * 2);
  };
  $("tapTempo").onclick = () => {
    const now = performance.now(),
      gap = now - taps.at(-1);
    if (gap < 130) return;
    if (gap > 2100) resetTaps();
    taps.push(now);
    taps = taps.slice(-9);
    if (taps.length < 4) {
      info("Tap on the beat · " + taps.length + " of 4");
      return;
    }
    set(Math.min(400, Math.max(30, tappedTempo(taps))));
  };
}

export { tempoUI, resetTaps, setupTempo };
