import { session as s } from "./session.js";
import { $, post, info, update, button } from "./app.js";
import { fx, renderLayer, prepare } from "./engine.js";
import { groups, palettes } from "./colors.js";
import { fields, value } from "./spatial.js";
export const prefs = { colors: {}, effects: [], recent: [] };
const localGroup = "Personal|My palettes";
export function register(colors) {
  if (!colors) return;
  for (const [n, c] of Object.entries(colors)) {
    if (
      !n.startsWith("My · ") ||
      n.length > 65 ||
      !Array.isArray(c) ||
      c.length !== 5 ||
      !c.every((v) => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v))
    )
      throw Error("Invalid personal palette.");
    if (Object.hasOwn(palettes, n)) continue;
    palettes[n] = c.slice();
    (groups[localGroup] ??= []).push(n);
    for (const id of ["palette", "editPalette", "layerPalette"]) {
      const el = $(id);
      if (!el?.options.length) continue;
      let g = el.querySelector("[data-personal]");
      if (!g) {
        g = document.createElement("optgroup");
        g.label = "My palettes";
        g.dataset.personal = "";
        el.prepend(g);
      }
      if (!Array.from(el.options).some((o) => o.value === n))
        g.append(new Option(n, n));
    }
  }
}
let queue = Promise.resolve();
export function preference(req = {}) {
  queue = queue
    .catch(() => {})
    .then(async () => {
      const data = await post("options", JSON.stringify(req));
      Object.assign(prefs, data);
      register(data.colors);
    });
  return queue;
}
export function recent(id) {
  if (prefs.recent[0] !== id)
    preference({ action: "recent", id }).catch((e) => info(e.message));
}
const hex = (c) =>
  "#" +
  c
    .map((v) =>
      Math.max(0, Math.min(255, Math.round(v)))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("");
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
export function designer(colors, apply) {
  const dialog = $("mixerDialog"),
    strip = $("mixStrip");
  let base = colors.map(rgb),
    drag = 0;
  $("mixName").value = "";
  $("mixNote").textContent = "";
  const current = () =>
    base.map((c) => {
      const m = 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
      return hex(
        c.map(
          (v) =>
            ((m + ((v - m) * $("saturation").value) / 100) *
              $("brightness").value) /
            100,
        ),
      );
    });
  function render(reset = true) {
    if (reset) $("saturation").value = $("brightness").value = 100;
    strip.replaceChildren(
      ...current().map((h, i) => {
        const wrap = document.createElement("div"),
          input = document.createElement("input");
        input.type = "color";
        input.value = h;
        input.setAttribute("aria-label", "Color " + (i + 1));
        input.onchange = () => {
          base = current().map(rgb);
          base[i] = rgb(input.value);
          render();
        };
        wrap.draggable = true;
        wrap.ondragstart = (e) => {
          drag = i;
          e.dataTransfer.setData("text/plain", h);
        };
        wrap.ondragover = (e) => e.preventDefault();
        wrap.ondrop = (e) => {
          e.preventDefault();
          base.splice(i, 0, base.splice(drag, 1)[0]);
          render(false);
        };
        wrap.append(input, document.createTextNode("⠿ " + h));
        return wrap;
      }),
    );
  }
  for (const id of ["saturation", "brightness"])
    $(id).oninput = () => render(false);
  $("variation").onclick = () => {
    base = current().map((h) =>
      rgb(h).map((v) => v * (0.75 + 0.5 * Math.random()) + Math.random() * 35),
    );
    render();
  };
  $("complement").onclick = () => {
    const a = rgb(current()[0]),
      b = a.map((v) => 255 - v);
    base = [
      a,
      a.map((v) => v * 0.62),
      b,
      b.map((v) => v * 0.62),
      [255, 255, 255],
    ];
    render();
  };
  $("photoBtn").onclick = () => $("photo").click();
  $("photo").onchange = async () => {
    const f = $("photo").files[0];
    if (!f) return;
    try {
      const image = await createImageBitmap(f, {
        resizeWidth: 100,
        resizeHeight: 100,
      });
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 100;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(image, 0, 0);
      image.close();
      const bytes = ctx.getImageData(0, 0, 100, 100).data,
        bins = new Map();
      for (let i = 0; i < bytes.length; i += 4) {
        if (bytes[i + 3] < 128) continue;
        const c = Array.from(bytes.slice(i, i + 3)),
          key = c.map((v) => v >> 5).join();
        const bin = bins.get(key) || [0, 0, 0, 0];
        c.forEach((v, j) => (bin[j] += v));
        bin[3]++;
        bins.set(key, bin);
      }
      const list = [];
      for (const b of [...bins.values()].sort((x, y) => y[3] - x[3])) {
        const c = b.slice(0, 3).map((v) => v / b[3]);
        if (list.every((a) => Math.hypot(...a.map((v, j) => v - c[j])) > 55))
          list.push(c);
        if (list.length === 5) break;
      }
      if (!list.length) throw Error("Empty image");
      base = base.map((_, i) => list[i % list.length]);
      render();
    } catch {
      $("mixNote").textContent = "Choose a PNG, JPEG or WebP image.";
    } finally {
      $("photo").value = "";
    }
  };
  $("saveMix").onclick = async () => {
    const n = $("mixName").value.trim();
    if (!n)
      return ($("mixNote").textContent = "Give this palette a name first.");
    const name = "My · " + n;
    if (Object.hasOwn(palettes, name))
      return ($("mixNote").textContent =
        "Choose a new name for this variation.");
    $("saveMix").disabled = true;
    try {
      await preference({ action: "palette", name, colors: current() });
      if (dialog.open) {
        dialog.close();
        apply(name);
      }
    } catch (e) {
      $("mixNote").textContent = e.message;
    } finally {
      $("saveMix").disabled = false;
    }
  };
  $("cancelMix").onclick = () => dialog.close();
  render();
  dialog.showModal();
}
export function inspector(id, select, clip) {
  const host = $(id),
    input = $(select);
  let params, reverse;
  function load() {
    const effect = input.selectedIndex,
      same = clip?.effect === effect;
    params = structuredClone(same ? clip?.params || {} : {});
    reverse = document.createElement("input");
    reverse.type = "checkbox";
    reverse.checked = !!(same && clip?.reverse);
    host.innerHTML =
      "<summary>Motion & keyframes</summary><p>Move the time slider, then change a control to add a keyframe. With one point the value stays constant.</p>";
    const time = document.createElement("input"),
      out = document.createElement("b"),
      dir = document.createElement("label");
    dir.append(reverse, " Reverse motion");
    time.type = "range";
    time.value = 0;
    time.setAttribute("aria-label", "Keyframe position");
    if (effect < 58 || effect > 65) host.append(dir);
    host.append(out, time);
    const controls = [];
    for (const [name, min, max, step, def] of fields(effect)) {
      const label = document.createElement("label"),
        range = document.createElement("input"),
        text = document.createElement("span"),
        keys = document.createElement("div");
      Object.assign(range, { type: "range", min, max, step });
      range.setAttribute("aria-label", name);
      const clear = button("Reset", () => {
        delete params[name];
        refresh();
      });
      clear.type = "button";
      label.append(text, clear);
      host.append(label, range, keys);
      keys.className = "points";
      function refresh() {
        const t = +time.value / 100;
        range.value = value(params[name], t, def);
        text.textContent = name + " · " + range.value;
        keys.replaceChildren(
          ...(params[name] || []).map(([x, y], i) => {
            const b = button(Math.round(x * 100) + "% · " + y, () => {
              time.value = Math.round(x * 100);
              time.oninput();
            });
            b.type = "button";
            b.title = "Click to visit. Right-click to remove.";
            b.oncontextmenu = (e) => {
              e.preventDefault();
              params[name].splice(i, 1);
              if (!params[name].length) delete params[name];
              refresh();
            };
            return b;
          }),
        );
      }
      range.oninput = () => {
        const x = +time.value / 100;
        params[name] = [
          ...(params[name] || []).filter((q) => q[0] !== x),
          [x, +range.value],
        ].sort((a, b) => a[0] - b[0]);
        refresh();
      };
      controls.push(refresh);
    }
    time.oninput = () => {
      out.textContent = "Position · " + time.value + "%";
      controls.forEach((f) => f());
    };
    time.oninput();
  }
  if (host.resetInput) input.removeEventListener("change", host.resetInput);
  input.addEventListener("change", load);
  host.resetInput = load;
  host.read = () => ({
    params: Object.keys(params).length ? params : undefined,
    reverse: reverse.checked,
  });
  load();
}
export function setupBench() {
  const tiles = Array.from($("effects").children);
  const drawStars = () =>
    tiles.forEach((b, i) => {
      const el = b.querySelector("i");
      el.textContent = prefs.effects.includes(i) ? "★" : "☆";
      el.title =
        (prefs.effects.includes(i) ? "Unfavorite " : "Favorite ") + fx[i];
      el.setAttribute("aria-label", el.title);
    });
  const visible = new Set(),
    watch = new IntersectionObserver((list) => {
      for (const entry of list)
        if (entry.isIntersecting) visible.add(entry.target);
        else visible.delete(entry.target);
    });
  const points = Array.from({ length: 28 * 10 }, (_, i) => {
    const x = i % 28,
      y = Math.floor(i / 28),
      u = (x / 27) * 2 - 1,
      v = y / 9;
    return {
      x,
      y,
      u,
      v,
      dist: Math.hypot(u, v * 2 - 1),
      theta: Math.atan2(v * 2 - 1, u) / 6.283,
      seed: (i * 0.618) % 1,
      az: x / 27,
      line: i / 280,
    };
  });
  const model = { role: "Matrix", points, rank: 0, count: 2 };
  prepare([model]);
  const buffer = new Uint8ClampedArray(points.length * 3);
  const mock = {
    step: 20,
    offset: 0,
    frames: 320,
    cfg: { intensity: 92 },
    env: new Float32Array(810).fill(0.8),
    spectrum: Float32Array.from(
      { length: 5120 },
      (_, i) =>
        0.5 + 0.4 * Math.sin(Math.floor(i / 16) * 0.15 + (i % 16) * 0.8),
    ),
  };
  tiles.forEach((b, i) => {
    const cv = document.createElement("canvas");
    cv.width = 112;
    cv.height = 40;
    cv.dataset.fx = i;
    watch.observe(cv);
    const star = document.createElement("i");
    star.tabIndex = 0;
    star.setAttribute("role", "button");
    star.onclick = async (e) => {
      e.stopPropagation();
      try {
        await preference({
          action: "effects",
          id: i,
          active: !prefs.effects.includes(i),
        });
        drawStars();
        if ($("starFx").getAttribute("aria-pressed") === "true")
          show("effects");
      } catch (err) {
        info(err.message);
      }
    };
    star.onkeydown = (e) => {
      if (["Enter", " "].includes(e.key)) {
        e.stopPropagation();
        e.preventDefault();
        star.click();
      }
    };
    b.prepend(cv);
    b.append(star);
    b.addEventListener("click", () => recent(i));
    b.addEventListener("dragstart", () => recent(i));
  });
  function show(key) {
    $("findFx").value = "";
    const ids = prefs[key];
    for (const el of $("banks").children)
      el.setAttribute("aria-pressed", "false");
    for (const [id, k] of [
      ["starFx", "effects"],
      ["recentFx", "recent"],
    ])
      $(id).setAttribute("aria-pressed", String(key === k));
    tiles.forEach((b, i) => {
      b.hidden = !ids.includes(i);
      b.style.order = ids.indexOf(i);
    });
    $("only").disabled = true;
    $("emptyFx").hidden = !!ids.length;
    $("emptyFx").textContent =
      key === "effects"
        ? "Click ☆ on an effect to save it here."
        : "Use an effect to see it here.";
  }
  $("starFx").onclick = () => show("effects");
  $("recentFx").onclick = () => show("recent");
  const clear = () => {
    tiles.forEach((b) => (b.style.order = ""));
    $("starFx").removeAttribute("aria-pressed");
    $("recentFx").removeAttribute("aria-pressed");
    $("emptyFx").textContent = "No matching effects.";
  };
  $("banks").addEventListener("click", clear);
  $("findFx").addEventListener("input", clear);
  drawStars();
  setInterval(() => {
    if (document.hidden || s.rendering || !visible.size || !s.cfg) return;
    const colors = s.cfg.colors.map(rgb);
    const f = Math.floor(performance.now() / 25) % 320;
    for (const cv of visible) {
      const ctx = cv.getContext("2d");
      renderLayer(
        model,
        f,
        mock,
        buffer,
        0,
        { effect: +cv.dataset.fx, colors, start: 0, end: 320 },
        0,
      );
      ctx.fillStyle = "#070a13";
      ctx.fillRect(0, 0, 112, 40);
      for (let i = 0; i < points.length; i++) {
        ctx.fillStyle =
          "rgb(" +
          buffer[i * 3] +
          "," +
          buffer[i * 3 + 1] +
          "," +
          buffer[i * 3 + 2] +
          ")";
        ctx.fillRect((i % 28) * 4, 36 - Math.floor(i / 28) * 4, 3.4, 3.4);
      }
    }
  }, 110);
  $("relayBtn").onclick = () => {
    const names = s.active.map((m) => m.name),
      order = [
        ...new Set([
          ...(s.master.relay || []).filter((n) => names.includes(n)),
          ...names,
        ]),
      ];
    const show = () =>
      $("relayRows").replaceChildren(
        ...order.map((n, i) => {
          const row = document.createElement("div");
          row.className = "row";
          const swap = (j) => {
            if (j >= 0 && j < order.length) {
              [order[i], order[j]] = [order[j], order[i]];
              show();
            }
          };
          row.append(
            button("↑", () => swap(i - 1)),
            button("↓", () => swap(i + 1)),
            document.createTextNode(i + 1 + ". " + n),
          );
          return row;
        }),
      );
    $("cancelRelay").onclick = () => $("relayDialog").close();
    $("applyRelay").onclick = () => {
      s.master.relay = order;
      s.cfg.relay = order;
      $("relayDialog").close();
      update();
    };
    show();
    $("relayDialog").showModal();
  };
}
