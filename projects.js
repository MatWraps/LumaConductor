import { showCheck } from "./check-ui.js";
import { session as s } from "./session.js";
import {
  post,
  info,
  $,
  stop,
  button,
  setTrack,
  synth,
  validateDesign,
  draw,
} from "./app.js";
import { parseLayout, demoLayout } from "./engine.js";
import { restoreDesign, saveDesign } from "./studio.js";
import { useLayout } from "./conductor.js";
import { sessionData, checkpointSaved } from "./recovery.js";
import { validateTrack } from "./timeline.js";
export function download(blob, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
const note = (text) => ($("projectNote").textContent = text);
function make() {
  const name = $("projectName").value.trim();
  if (!name) throw Error("Name the project first.");
  if (!s.demo && !s.layout.xml)
    throw Error("Refresh the layout before saving a portable project.");
  const canvas = document.createElement("canvas");
  canvas.width = 192;
  canvas.height = 100;
  canvas.getContext("2d").drawImage($("preview"), 0, 0, 192, 100);
  const data = new Blob([
    JSON.stringify({
      session: sessionData(),
      demo: s.demo,
      xml: s.layout.xml,
      song: s.song?.name,
    }),
  ]);
  const header = {
    name,
    format: "Luma/2",
    thumb: canvas.toDataURL("image/jpeg", 0.75),
    length: data.size,
    duration: s.track.duration,
  };
  const blob = new Blob([JSON.stringify(header) + "\n", data, s.song || ""]);
  if (blob.size > 210 * 1024 ** 2)
    throw Error("Portable project exceeds 210 MB. Use Save design instead.");
  return { blob, name };
}
async function unpack(blob) {
  if (blob.size > 210 * 1024 ** 2) throw Error("Project exceeds 210 MB.");
  const bytes = new Uint8Array(await blob.slice(0, 100000).arrayBuffer()),
    nl = bytes.indexOf(10);
  if (nl < 0) throw Error("Invalid project header.");
  const meta = JSON.parse(new TextDecoder().decode(bytes.slice(0, nl))),
    end = nl + 1 + meta.length;
  if (
    meta.format !== "Luma/2" ||
    !Number.isInteger(meta.length) ||
    meta.length < 1 ||
    end > blob.size
  )
    throw Error("This is not a complete LumaConductor project.");
  const {
    session: data,
    xml,
    demo,
    song,
  } = JSON.parse(await blob.slice(nl + 1, end).text());
  if (
    !data ||
    !Array.isArray(data.takes) ||
    ![1, 3].includes(data.takes.length) ||
    !Number.isInteger(data.active) ||
    !data.takes[data.active]
  )
    throw Error("Missing project versions.");
  const design = data.takes[data.active];
  for (const d of data.takes) {
    validateDesign(d);
    validateTrack(d);
    if (d.duration !== design.duration || !!d.animation !== !!design.animation)
      throw Error("Mismatched media.");
  }
  if (!demo && (typeof xml !== "string" || xml.length > 32000000))
    throw Error("Missing or oversized layout.");
  const layout = demo ? demoLayout() : { ...parseLayout(xml), xml };
  if (
    !Array.isArray(design.models) ||
    !design.models.every((m) =>
      m && (m.enabled === false || layout.models.some(
        (n) => n.name === m.name && n.points.length === m.nodes,
      )),
    )
  )
    throw Error("The layout does not match this design.");
  if (!demo && (!xml || !layout.models.length)) throw Error("Missing layout.");
  let file = null,
    buffer;
  if (design.animation) buffer = { silent: true, duration: design.duration };
  else if (song) {
    if (
      !/\.(mp3|wav|ogg|flac|m4a)$/i.test(song) ||
      blob.size - end !== data.size
    )
      throw Error("Missing or incomplete audio.");
    file = new File([blob.slice(end)], song);
    buffer = await new OfflineAudioContext(2, 1, 44100).decodeAudioData(
      await file.arrayBuffer(),
    );
  } else if (data.size === 0 && data.audio === "Neon Drift · Demo")
    buffer = synth();
  else throw Error("Recording missing.");
  if (
    !Number.isFinite(design.duration) ||
    design.duration < 0.5 ||
    design.duration > 1800 ||
    Math.abs(buffer.duration - design.duration) > 0.1
  )
    throw Error("Audio duration mismatch.");
  const old = {
    layout: s.layout,
    connection: s.connection,
    demo: s.demo,
    track: s.track,
    song: s.song,
    name: $("layoutName").textContent,
    design: structuredClone(saveDesign()),
    versions: s.versions,
    index: s.currentTake,
  };
  function load(next, link, label, isDemo, track, song, d, versions, index) {
    useLayout(next, link, label);
    s.demo = isDemo;
    if (isDemo)
      $("linkStatus").textContent = "Demo · Import your xLights layout below";
    setTrack(track, song);
    restoreDesign(structuredClone(d));
    s.versions = versions;
    s.currentTake = index;
    $("takes").hidden = versions.length !== 3;
    $("takes").selectedIndex = index;
    showCheck();
    draw();
  }
  try {
    load(
      layout,
      null,
      data.layout,
      demo,
      buffer,
      file,
      design,
      data.takes.length === 3 ? data.takes : [],
      data.active,
    );
  } catch (e) {
    load(
      old.layout,
      old.connection,
      old.name,
      old.demo,
      old.track,
      old.song,
      old.design,
      old.versions,
      old.index,
    );
    throw e;
  }
  $("projectName").value = meta.name;
  $("projects").close();
  info(
    "Opened " +
      meta.name +
      (demo
        ? " · Demo layout"
        : " · Offline layout. Link the matching show to render FSEQ."),
  );
  checkpointSaved();
}
export function preflight() {
  const errors = [],
    warnings = [],
    names = new Set();
  if (!s.song && !s.silent)
    errors.push("Load your own recording or start an animation.");
  if (s.demo) errors.push("Import your xLights layout.");
  if (!s.active.length) errors.push("Enable a model.");
  if (!s.silent && s.song && s.song.size === 0) errors.push("Audio is empty.");
  for (const m of s.active) {
    if (names.has(m.name) || !m.points.length)
      errors.push("Duplicate or empty model: " + m.name);
    names.add(m.name);
    if (m.program.scenes.at(-1)?.end !== s.show.frames)
      errors.push("Timing mismatch: " + m.name);
  }
  const unmatched = new Set(
    s.master.clips
      .filter(
        (c) =>
          !s.active.some(
            (m) => c.target === "@" + m.name && !c.except?.includes(m.name),
          ) && c.target?.startsWith("@"),
      )
      .map((c) => c.target.slice(1)),
  );
  if (unmatched.size)
    warnings.push("Missing targets: " + [...unmatched].join(", "));
  if (s.active.some((m) => m.mute || m.listen))
    warnings.push("Preview mute and solo are ignored during export.");
  if (!s.connection && !s.demo)
    warnings.push("Offline layout. Link a saved show for FSEQ.");
  return { errors, warnings };
}
export function setupProjects() {
  const dialog = $("projects");
  async function perform(fn) {
    if (dialog.dataset.busy) return;
    dialog.dataset.busy = "1";
    try {
      await fn();
    } catch (e) {
      note(e.message);
    } finally {
      delete dialog.dataset.busy;
    }
  }
  async function list() {
    const rows = await post("projects/list", "");
    $("projectBtn").title = rows.length
      ? "Recent · " + rows[0].name
      : "Projects";
    $("projectBtn").textContent = rows.length
      ? "Projects (" + rows.length + ")"
      : "Projects";
    $("recentProjects").replaceChildren(
      ...rows.map((r) => {
        const b = button("", () =>
          perform(async () => {
            note("Reading project…");
            const response = await fetch("/projects/open", {
              method: "POST",
              headers: { "X-Luma": "1" },
              body: r.key,
            });
            if (!response.ok) throw Error("Could not open this snapshot.");
            await unpack(await response.blob());
          }),
        );
        const img = document.createElement("img");
        if (
          typeof r.thumb === "string" &&
          r.thumb.startsWith("data:image/jpeg;base64,")
        )
          img.src = r.thumb;
        const label = document.createElement("strong"),
          time = document.createElement("small");
        label.textContent = r.name;
        time.textContent = new Date(r.stamp * 1000).toLocaleString();
        b.append(img, label, time);
        return b;
      }),
    );
    if (!rows.length)
      $("recentProjects").textContent =
        "Save a snapshot to start your project shelf.";
  }
  $("projectBtn").onclick = () => {
    stop();
    dialog.showModal();
    note(
      "Portable files contain the layout XML and any recording. Share only with permission.",
    );
    perform(list);
  };
  $("projectClose").onclick = () => dialog.close();
  $("projectSave").onclick = () =>
    perform(async () => {
      const { blob, name } = make();
      await post("projects/save", blob);
      checkpointSaved();
      await list();
      note("Saved " + name + " · Earlier snapshots stay available.");
    });
  $("projectDownload").onclick = () =>
    perform(async () => {
      const { blob, name } = make();
      download(blob, name.replace(/[^\w -]/g, "_") + ".luma");
      note("Portable download requested. Check your browser downloads.");
    });
  $("projectOpen").onclick = () => $("projectFile").click();
  $("projectFile").onchange = () => {
    const file = $("projectFile").files[0];
    $("projectFile").value = "";
    if (file) perform(() => unpack(file));
  };
  $("historyBtn").onclick = () => {
    dialog.close();
    $("recover").click();
  };
  list().catch((e) => info(e.message));
}
