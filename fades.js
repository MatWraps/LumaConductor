// All durations are stored in 25 ms frames. The last sample belongs to the clip.
const defaults = { rise: 0, fall: 24, curve: "linear" };
const curves = ["linear", "smooth", "exponential"];
function validateFade(f) {
  if (f == null) return;
  if (
    !curves.includes(f.curve) ||
    ![f.rise, f.fall].every((n) => Number.isInteger(n) && n >= 0 && n <= 400) ||
    (f.cross != null && typeof f.cross !== "boolean")
  )
    throw Error("Invalid fade duration or curve.");
}
function fitFade(f, frames) {
  const span = Math.max(0, frames - 1);
  const scale = Math.min(1, span / Math.max(1, f.rise + f.fall));
  const rise = Math.round(f.rise * scale),
    fall = Math.min(span - rise, Math.round(f.fall * scale));
  return { ...f, rise, fall, cross: !!f.cross && rise > 0 };
}
function ramp(x, curve) {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  if (curve === "smooth") return x * x * (3 - 2 * x);
  if (curve === "exponential") return Math.expm1(4 * x) / Math.expm1(4);
  return x;
}
function level(f, age, left) {
  if (!f) return 1;
  if (f.rise && age < f.rise) return ramp(age / f.rise, f.curve);
  if (f.fall && left < f.fall) return ramp(left / f.fall, f.curve);
  return 1;
}
function prepareFades(show) {
  for (const clip of [...show.scenes, ...show.clips]) {
    if (clip.fades) clip.fades = fitFade(clip.fades, clip.end - clip.start);
  }
  show.scenes.forEach((s, i) => {
    const prev = show.scenes[i - 1];
    if (!s.empty && s.fades?.cross && prev && !prev.empty) {
      s.crossIn = true;
      prev.crossOut = s.fades.rise;
    }
  });
}
// Controls are built once per dialog. Editors write changes only on Apply.
function controls(id, initial, frames, allowCross = false) {
  const root = document.getElementById(id);
  const value = fitFade(initial ?? { ...defaults, fall: 0 }, frames);
  const max = Math.min(400, Math.max(0, frames - 1));
  root.innerHTML =
    '<div class="fadeTitle"><strong>Fades</strong><select aria-label="Fade curve"><option value="linear">Linear</option><option value="smooth">Smooth</option><option value="exponential">Exponential</option></select></div><div class="fadeSliders"></div>';
  const select = root.querySelector("select");
  select.value = value.curve;
  const inputs = {},
    outputs = {};
  for (const [key, label] of [
    ["rise", "Fade in"],
    ["fall", "Fade out"],
  ]) {
    const row = document.createElement("label");
    row.innerHTML =
      label +
      ' <output></output><input type="range" min="0" step="0.025" aria-label="' +
      label +
      ' seconds">';
    const el = (inputs[key] = row.querySelector("input"));
    el.max = max / 40;
    el.value = value[key] / 40;
    outputs[key] = row.querySelector("output");
    root.querySelector(".fadeSliders").append(row);
  }
  let toggle;
  if (allowCross) {
    const row = document.createElement("label");
    row.className = "crossOption";
    row.innerHTML = '<input type="checkbox"> Crossfade from previous scene';
    root.append(row);
    toggle = row.firstChild;
    toggle.checked = value.cross;
    toggle.onchange = () => {
      if (toggle.checked && +inputs.rise.value === 0) {
        inputs.rise.value = Math.min(1, max / 40);
        refresh("rise");
      }
    };
  }
  function refresh(changed) {
    const other = changed === "rise" ? "fall" : "rise";
    if (changed && +inputs.rise.value + +inputs.fall.value > max / 40)
      inputs[other].value = Math.max(0, max / 40 - inputs[changed].value);
    for (const key of ["rise", "fall"])
      outputs[key].textContent = inputs[key].value + " s";
    if (toggle && !+inputs.rise.value) toggle.checked = false;
  }
  for (const key of ["rise", "fall"]) inputs[key].oninput = () => refresh(key);
  refresh();
  root.readFade = () => ({
    rise: Math.round(inputs.rise.value * 40),
    fall: Math.round(inputs.fall.value * 40),
    curve: select.value,
    cross: !!toggle?.checked,
  });
}
function drawFade(b, c, f) {
  const duration = Math.max(1, c.end - c.start - 1);
  const a = f?.rise || 0,
    z = f?.fall || 0;
  let svg = b.querySelector("svg");
  if (!a && !z) {
    svg?.remove();
    return;
  }
  if (!svg) {
    svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 100 24");
    svg.setAttribute("preserveAspectRatio", "none");
    svg.setAttribute("aria-hidden", "true");
    b.append(svg);
  }
  const points = [];
  for (let i = 0; i <= 16; i++)
    points.push([
      (100 * a * i) / 16 / duration,
      23 - 22 * ramp(i / 16, f.curve),
    ]);
  for (let i = 16; i >= 0; i--)
    points.push([
      100 - (100 * z * i) / 16 / duration,
      23 - 22 * ramp(i / 16, f.curve),
    ]);
  svg.innerHTML =
    '<polyline vector-effect="non-scaling-stroke" points="' +
    points.join(" ") +
    '"/>';
  svg.classList.toggle("crossLine", !!f.cross);
}
export {
  ramp,
  defaults,
  validateFade,
  fitFade,
  level,
  prepareFades,
  controls,
  drawFade,
};
