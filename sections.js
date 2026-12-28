// Music sections partition the song. Only neighboring sections move when an edge changes.
const types = [
  "Intro",
  "Verse",
  "Build",
  "Drop",
  "Chorus",
  "Break",
  "Unmarked",
  "Crest",
];
function validateSections(rows, frames) {
  if (rows == null) return;
  if (!Array.isArray(rows) || !rows.length || rows.length > 72000)
    throw Error("Invalid music sections.");
  let next = 0;
  for (const q of rows) {
    if (
      !q ||
      !types.includes(q.label) ||
      q.start !== next ||
      !Number.isInteger(q.end) ||
      q.end <= next ||
      q.end > 72000
    )
      throw Error("Invalid music section timing.");
    next = q.end;
  }
  if (frames != null && next !== frames)
    throw Error("Music sections do not match this recording.");
}
function resize(rows, i, start, end) {
  const q = rows[i],
    before = rows[i - 1],
    after = rows[i + 1];
  if (
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    end <= start ||
    (before ? start <= before.start : start !== q.start) ||
    (after ? end >= after.end : end !== q.end)
  )
    throw Error(
      "Keep at least 0.025 s in each section. Delete a neighbor to extend farther.",
    );
  if (before) before.end = start;
  if (after) after.start = end;
  q.start = start;
  q.end = end;
}
function removeSection(rows, i, previous = false) {
  if (rows.length === 1) {
    rows[0].label = "Unmarked";
    return;
  }
  const [gone] = rows.splice(i, 1);
  if (i && (!rows[i] || previous)) rows[i - 1].end = gone.end;
  else rows[i].start = gone.start;
}
// Start from measured volume so removing a false drop removes its synthetic hit too.
function correctedMusic(map, rows, frames, step) {
  const intensity = map.raw?.slice() ?? new Float32Array(frames);
  const attack = new Float32Array(frames);
  const originals = new Map(map.cues.map((c) => [c.start, c]));
  for (const q of rows) {
    const original = originals.get(q.start);
    if (
      original?.end === q.end &&
      original.label === q.label &&
      map.intensity &&
      map.attack
    ) {
      intensity.set(map.intensity.subarray(q.start, q.end), q.start);
      attack.set(map.attack.subarray(q.start, q.end), q.start);
      continue;
    }
    const n = q.end - q.start;
    for (let f = q.start; f < q.end; f++) {
      const age = f - q.start;
      if (q.label === "Break") intensity[f] = Math.min(0.36, intensity[f]);
      if (q.label === "Build") intensity[f] *= 0.72 + (0.48 * age) / n;
      if (q.label === "Drop") {
        attack[f] = Math.exp(-age / (0.52 * step));
        intensity[f] = Math.min(1.45, intensity[f] + 0.49 * attack[f]);
      }
    }
  }
  return { cues: rows, intensity, attack };
}
export { types, validateSections, resize, removeSection, correctedMusic };
