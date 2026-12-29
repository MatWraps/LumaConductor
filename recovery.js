import { validateDesign, $, post, info, stop } from "./app.js";
import { session } from "./session.js";
import { PROP_TYPES } from "./props.js";
import { saveDesign, restoreDesign } from "./studio.js";
import { same } from "./selection.js";
import { validateTrack } from "./timeline.js";
import { resetGeneration } from "./conductor.js";
// The latest edit of each take lives in master until the next version switch.
const recovery = {
  enabled: false,
  dirty: false,
  seq: 0,
  manual: [],
  queue: Promise.resolve(),
};
function recoveryStatus(text, warn = false) {
  $("saveState").textContent = text;
  $("saveState").classList.toggle("warning", warn);
}
function newSession() {
  recovery.key = crypto.randomUUID().replaceAll("-", "");
  recovery.last = null;
  recovery.manual = [];
  recovery.dirty = false;
}
function sessionData() {
  const takes = session.versions.length ? session.versions.slice() : [null],
    index = session.versions.length ? session.currentTake : 0;
  takes[index] = saveDesign();
  return {
    audio: session.silent
      ? "Animation · " + session.track.duration + " s"
      : session.song?.name || "Neon Drift · Demo",
    size: session.song?.size || 0,
    layout: session.demo ? "Demo neighborhood" : $("layoutName").textContent,
    frames: session.show.frames,
    takes,
    active: index,
  };
}
function hasUnsaved(data) {
  return data.takes.some((d, i) => JSON.stringify(d) !== recovery.manual[i]);
}
function checkpoint() {
  if (!recovery.enabled) return;
  clearTimeout(recovery.timer);
  const data = sessionData();
  const payload = JSON.stringify(data);
  if (
    !recovery.last &&
    data.takes.length === 1 &&
    data.takes[0].manual &&
    !data.takes[0].musicSections &&
    $("blankHint").hidden === false
  ) {
    recovery.last = payload;
    recovery.manual = [JSON.stringify(data.takes[0])];
    recoveryStatus("Empty timeline");
    return;
  }
  if (recovery.last === payload) return;
  recovery.last = payload;
  recovery.dirty = hasUnsaved(data);
  const key = recovery.key,
    seq = ++recovery.seq;
  recovery.pending = true;
  recoveryStatus("Saving locally…");
  recovery.queue = recovery.queue.then(async () => {
    try {
      await post(
        "recovery",
        '{"action":"write","key":"' + key + '","session":' + payload + "}",
      );
      if (seq === recovery.seq) {
        recovery.pending = false;
        recovery.failed = false;
        recoveryStatus(
          "Autosaved · " +
            data.takes.length +
            (data.takes.length === 1 ? " version" : " versions"),
        );
      }
    } catch (e) {
      recovery.failed = true;
      if (seq === recovery.seq) {
        recovery.last = null;
        recovery.pending = false;
        recoveryStatus("Autosave failed · Save design", true);
        info(e.message);
      }
    }
  });
}
function checkSession() {
  if (!recovery.enabled) return;
  clearTimeout(recovery.timer);
  recovery.timer = setTimeout(checkpoint, 450);
}
export { sessionData };
export function checkpointSaved() {
  recovery.manual = sessionData().takes.map((t) => JSON.stringify(t));
  recovery.dirty = false;
  checkpoint();
}
function recordManualSave() {
  const data = sessionData();
  recovery.manual[data.active] = JSON.stringify(data.takes[data.active]);
  recovery.dirty = hasUnsaved(data);
  checkpoint();
}
function archiveSession() {
  if (!recovery.enabled) return;
  checkpoint();
  newSession();
}
function sameInputs(data) {
  if (
    !data ||
    (!data.takes?.[0]?.animation &&
      (data.audio !== (session.song?.name || "Neon Drift · Demo") ||
        data.size !== (session.song?.size || 0) ||
        data.frames !== session.show.frames))
  )
    return false;
  const keys = (ms) =>
    ms
      .map((m) => JSON.stringify([m.name, m.type, m.nodes ?? m.points?.length]))
      .sort();
  // Older autosaves do not list props that earlier versions could not import.
  const saved = keys(data.takes[0].models), current = keys(session.layout.models);
  const added = new Set(keys(session.layout.models.filter((m) => PROP_TYPES.includes(m.type))));
  return same(saved, current.filter((k) => saved.includes(k) || !added.has(k)));
}
function setupRecovery() {
  newSession();
  recovery.enabled = true;
  const init = sessionData();
  recovery.last = JSON.stringify(init);
  recovery.manual = [JSON.stringify(init.takes[0])];
  window.addEventListener("beforeunload", (e) => {
    checkpoint();
    if (
      recovery.dirty ||
      recovery.pending ||
      recovery.failed ||
      session.rendering
    ) {
      e.preventDefault();
      e.returnValue = true;
    }
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) checkpoint();
  });
  $("saveState").title =
    "Recovery copies are local. Save design downloads the current version. Your browser may warn if any version has not been downloaded.";
  $("recover").onclick = async () => {
    stop();
    const list = $("snapshots"),
      note = $("recoveryNote"),
      dialog = $("recoveryDialog");
    list.replaceChildren();
    $("resume").disabled = true;
    note.textContent = "Checking local autosaves…";
    dialog.showModal();
    try {
      await recovery.queue;
      const all = await post("recovery", JSON.stringify({ action: "list" }));
      for (const m of all) {
        list.add(
          new Option(
            (m.history ? "Restore point · " : "") +
              new Date(m.modified * 1000).toLocaleString() +
              " · " +
              m.audio +
              " · " +
              m.count +
              " take" +
              (m.count === 1 ? "" : "s"),
            m.key,
          ),
        );
      }
      list.onchange = () => {
        const m = all[list.selectedIndex];
        note.textContent = m
          ? "Layout · " + m.layout + " | Track · " + m.audio
          : "No recovery copies yet.";
        $("resume").disabled = !m;
      };
      list.onchange();
      $("resume").onclick = async () => {
        $("resume").disabled = true;
        try {
          const data = await post(
            "recovery",
            JSON.stringify({ action: "read", key: list.value }),
          );
          if (!sameInputs(data))
            throw Error(
              "Load the matching layout and any required music, then reopen Recover. " +
                data.layout +
                " · " +
                data.audio,
            );
          for (const d of data.takes) {
            validateDesign(d);
            validateTrack(d);
          }
          archiveSession();
          resetGeneration();
          session.versions = data.takes.length === 3 ? data.takes : [];
          session.currentTake = data.active;
          restoreDesign(structuredClone(data.takes[session.currentTake]));
          $("takes").hidden = !session.versions.length;
          $("takes").selectedIndex = session.currentTake;
          dialog.close();
          checkpoint();
          info(
            "Restored " +
              data.takes.length +
              " version(s). Use Save design to download each take you want to keep.",
          );
        } catch (e) {
          note.textContent = e.message;
        } finally {
          $("resume").disabled = false;
        }
      };
    } catch (e) {
      note.textContent = e.message;
    }
  };
  $("recoveryClose").onclick = () => $("recoveryDialog").close();
}

export { checkSession, archiveSession, recordManualSave, setupRecovery };
