import { palettes, groups } from "./colors.js";
import { designer } from "./workbench.js";
import { post } from "./app.js";
const favoritesTab = "★ Favorites";
let preferFavorites = false;
const $ = (id) => document.getElementById(id);
const families = [
  ...new Set(Object.keys(groups).map((group) => group.split("|")[0])),
];
function chips(el, colors) {
  el.replaceChildren(
    ...colors.map((hex) => {
      const chip = document.createElement("i");
      chip.style.backgroundColor = hex;
      return chip;
    }),
  );
}
function browse(current, apply, reset) {
  const dialog = $("paletteBrowser"),
    search = $("paletteQuery"),
    categories = $("paletteFamilies"),
    list = $("paletteChoices");
  const error = $("favoriteError");
  error.textContent = "";
  let family = "All",
    saved = new Set(),
    ready = false;
  const stars = new Map();
  function refreshStars() {
    for (const [name, star] of stars) {
      const active = saved.has(name);
      star.textContent = active ? "★" : "☆";
      star.title =
        (active ? "Remove from favorites" : "Add to favorites") + " · " + name;
      star.setAttribute("aria-label", star.title);
      star.setAttribute("aria-pressed", String(active));
      star.disabled = !ready;
    }
  }
  async function updateFavorites(change = {}) {
    const tab = categories.querySelector("[data-favorites]");
    const initial = !change.name;
    error.textContent = "";
    ready = false;
    refreshStars();
    try {
      const items = await post("favorites", JSON.stringify(change));
      if (!dialog.open || !categories.contains(tab)) return;
      saved = new Set(items.filter((name) => Object.hasOwn(palettes, name)));
      ready = true;
      tab.disabled = false;
      tab.textContent = favoritesTab + " (" + saved.size + ")";
      if (
        initial &&
        preferFavorites &&
        saved.size &&
        !search.value &&
        family === "All"
      )
        filter(favoritesTab);
      else if (family === favoritesTab) {
        const top = list.scrollTop,
          index = [...stars.keys()].indexOf(change.name);
        display();
        list.scrollTop = top;
        if (index >= 0)
          ([...stars.values()][Math.min(index, stars.size - 1)] || tab).focus({
            preventScroll: true,
          });
      }
    } catch {
      if (!categories.contains(tab)) return;
      ready = !initial;
      error.textContent = initial
        ? "Could not load favorites. Reopen Browse to retry."
        : "Could not save this favorite. Please try again.";
    }
    refreshStars();
  }
  function display() {
    stars.clear();
    list.replaceChildren();
    const tokens = search.value.trim().toLowerCase().split(/\s+/);
    let count = 0;
    for (const [key, names] of Object.entries(groups)) {
      const [category, group] = key.split("|");
      if (family !== "All" && family !== favoritesTab && family !== category)
        continue;
      const matches = names.filter(
        (name) =>
          (family !== favoritesTab || saved.has(name)) &&
          tokens.every((token) =>
            (key + " " + name).toLowerCase().includes(token),
          ),
      );
      if (!matches.length) continue;
      const section = document.createElement("section"),
        heading = document.createElement("h3");
      heading.textContent = category + "  /  " + group;
      section.append(heading);
      const grid = document.createElement("div");
      grid.className = "paletteCards";
      for (const name of matches) {
        const card = document.createElement("button"),
          bar = document.createElement("span");
        bar.className = "paletteStrip";
        chips(bar, palettes[name]);
        card.append(bar, document.createTextNode(name));
        card.setAttribute("aria-pressed", String(name === current));
        card.onclick = () => {
          dialog.close();
          apply(name);
        };
        const tile = document.createElement("div"),
          star = document.createElement("button");
        tile.className = "paletteTile";
        star.type = "button";
        star.className = "favoriteStar";
        star.onclick = () =>
          updateFavorites({ name, starred: !saved.has(name) });
        stars.set(name, star);
        tile.append(card, star);
        grid.append(tile);
        count++;
      }
      section.append(grid);
      list.append(section);
    }
    $("paletteTotal").textContent =
      count + (count === 1 ? " palette" : " palettes");
    refreshStars();
    if (!count)
      list.textContent =
        family === favoritesTab && !saved.size
          ? "Choose All and click the ☆ beside a palette to save it here."
          : "No palettes found. Try another name or choose All.";
    list.scrollTop = 0;
  }
  function filter(value) {
    family = value;
    for (const btn of categories.children)
      btn.setAttribute("aria-pressed", String(btn.value === family));
    display();
  }
  search.value = "";
  search.oninput = display;
  categories.replaceChildren(
    ...["All", favoritesTab, ...families, "Personal"].map((name) => {
      const btn = document.createElement("button");
      btn.textContent = name;
      btn.value = name;
      if (name === favoritesTab) {
        btn.dataset.favorites = "";
        btn.disabled = true;
      }
      btn.onclick = () => {
        preferFavorites = name === favoritesTab;
        filter(name);
      };
      return btn;
    }),
  );
  $("paletteCancel").onclick = () => dialog.close();
  const clear = $("paletteDefault");
  clear.hidden = !reset;
  clear.textContent = reset || "";
  clear.onclick = () => {
    dialog.close();
    apply("");
  };
  filter("All");
  $("mixBtn").onclick = () =>
    designer(palettes[current] || palettes.Aurora, (name) => {
      dialog.close();
      apply(name);
    });
  dialog.showModal();
  search.focus();
  updateFavorites();
}
function paletteMenu(id, inherit = false) {
  const el = $(id);
  el.replaceChildren();
  if (inherit) el.add(new Option("Inherit", "Inherit"));
  for (const [category, names] of Object.entries(groups)) {
    const group = document.createElement("optgroup");
    group.label = category.replace("|", " / ");
    for (const name of names) group.append(new Option(name, name));
    el.append(group);
  }
  if (inherit) {
    const custom = new Option("Custom", "Custom");
    custom.disabled = true;
    el.add(custom);
  }
  const wrap = document.createElement("span");
  wrap.className = "paletteMenu";
  const btn = document.createElement("button");
  btn.type = "button";
  btn.textContent = "Browse";
  btn.setAttribute(
    "aria-label",
    "Browse " +
      {
        palette: "show and effect",
        layerPalette: "layer",
        editPalette: "scene",
      }[id] +
      " palettes",
  );
  el.before(wrap);
  wrap.append(el, btn);
  btn.onclick = () =>
    browse(el.value, (name) => {
      el.value = name;
      el.dispatchEvent(new Event("change", { bubbles: true }));
    });
}
export { paletteMenu, browse, chips };
