import { session as s } from "./session.js";
import { $, stop, draw } from "./app.js";
import { download } from "./projects.js";

export function setupCinema() {
  const dlg = $("cinema"),
    go = $("record"),
    exit = $("exitMovie"),
    msg = $("movieStatus"),
    type = $("movieType");
  let cancel = false,
    url;
  function clear() {
    if (url) URL.revokeObjectURL(url);
    url = null;
    $("movieResult").removeAttribute("src");
    $("movieResult").hidden = $("downloadMovie").hidden = true;
  }
  $("movieBtn").onclick = () => {
    stop();
    clear();
    type.replaceChildren();
    for (const [ext, codec] of [
      ["MP4", "video/mp4;codecs=avc1.42E01F"],
      ["MP4", "video/mp4"],
      ["WebM", "video/webm;codecs=vp9"],
      ["WebM", "video/webm"],
    ]) {
      const candidate =
        codec.includes(";") && !s.silent
          ? codec + (ext === "MP4" ? ",mp4a.40.2" : ",opus")
          : codec;
      if (
        !Array.from(type.options).some((o) => o.text === ext) &&
        window.MediaRecorder?.isTypeSupported(candidate)
      )
        type.add(new Option(ext, candidate));
    }
    go.disabled = !type.length || !$("blankHint").hidden;
    msg.textContent = !type.length
      ? "Video recording unavailable. Try current Edge or Chrome."
      : go.disabled
        ? "Add an effect first."
        : "Records the full display in real time. Keep this tab visible. " +
          (s.stage.pts.length > 150000 ? "A yard this large may record less smoothly. " : "") +
          (s.silent ? "Silent animation." : "Includes synchronized audio.");
    dlg.showModal();
  };
  exit.onclick = () => {
    if (s.video) cancel = true;
    else dlg.close();
  };
  dlg.oncancel = (e) => {
    if (s.video) {
      e.preventDefault();
      cancel = true;
    }
  };
  dlg.onclose = clear;
  go.onclick = async () => {
    clear();
    stop();
    cancel = false;
    go.disabled = type.disabled = true;
    exit.textContent = "Cancel recording";
    const saved = { cursor: s.cursor, solo: s.soloMode },
      out = document.createElement("canvas"),
      view = $("preview");
    out.width = 1280;
    out.height = 720;
    const ctx = out.getContext("2d"),
      parts = [];
    let stream, ac, source, recorder;
    s.video = s.rendering = true;
    s.soloMode = false;
    const frame = (t) => {
      s.cursor = t;
      draw();
      ctx.fillStyle = "#080b14";
      ctx.fillRect(0, 0, 1280, 720);
      const scale = Math.min(1280 / view.width, 720 / view.height),
        w = view.width * scale,
        h = view.height * scale;
      ctx.drawImage(view, (1280 - w) / 2, (720 - h) / 2, w, h);
    };
    try {
      frame(0);
      stream = out.captureStream(30);
      if (!s.silent) {
        ac = new AudioContext();
        await ac.resume();
        source = ac.createBufferSource();
        source.buffer = s.track;
        const dest = ac.createMediaStreamDestination();
        source.connect(dest);
        stream.addTrack(dest.stream.getAudioTracks()[0]);
      }
      recorder = new MediaRecorder(stream, {
        mimeType: type.value,
        videoBitsPerSecond: 5500000,
      });
      let failure;
      const done = new Promise((resolve) => {
        recorder.onstop = resolve;
        recorder.onerror = (e) => {
          failure = e.error || Error("Recording failed.");
          resolve();
        };
      });
      recorder.ondataavailable = (e) => {
        if (e.data.size) parts.push(e.data);
      };
      recorder.start(1000);
      const start = ac ? ac.currentTime : performance.now() / 1000;
      source?.start();
      const duration = s.track.duration;
      while (!cancel && !failure) {
        if (document.hidden)
          throw Error(
            "Recording interrupted. Keep this tab visible and retry.",
          );
        const t = (ac ? ac.currentTime : performance.now() / 1000) - start;
        if (t >= duration) break;
        frame(t);
        msg.textContent =
          "Recording · " +
          Math.floor((100 * t) / duration) +
          "% · " +
          Math.ceil(duration - t) +
          " s remaining";
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      if (recorder.state !== "inactive") recorder.stop();
      await done;
      if (cancel) {
        msg.textContent = "Recording canceled.";
        return;
      }
      if (failure) throw failure;
      const blob = new Blob(parts, { type: recorder.mimeType });
      if (!blob.size) throw Error("No video data. Try another format.");
      url = URL.createObjectURL(blob);
      const ext = blob.type.includes("mp4") ? "mp4" : "webm";
      $("movieResult").src = url;
      $("movieResult").hidden = $("downloadMovie").hidden = false;
      $("downloadMovie").onclick = () =>
        download(blob, "LumaConductor-preview." + ext);
      msg.textContent =
        "Preview ready · " +
        ext.toUpperCase() +
        " · " +
        (blob.size / 1e6).toFixed(1) +
        " MB";
    } catch (e) {
      msg.textContent = e.message + " Try another format or browser.";
    } finally {
      if (recorder?.state === "recording") recorder.stop();
      stream?.getTracks().forEach((t) => t.stop());
      ac?.close();
      s.video = s.rendering = false;
      s.cursor = saved.cursor;
      s.soloMode = saved.solo;
      draw();
      go.disabled = type.disabled = false;
      exit.textContent = "Close";
    }
  };
}
