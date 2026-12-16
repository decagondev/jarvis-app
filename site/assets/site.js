import { search } from "./search.js";

// Theme: an explicit choice is saved; with none, the page follows the OS (the tokens handle that).
const THEME_KEY = "jarvis-site-theme";
const root = document.documentElement;
const toggle = document.getElementById("theme-toggle");
const osDark = window.matchMedia("(prefers-color-scheme: dark)");
const effectiveTheme = () => root.dataset.theme || (osDark.matches ? "dark" : "light");

function paintToggle() {
  toggle.setAttribute("aria-pressed", String(effectiveTheme() === "dark"));
}
toggle.addEventListener("click", () => {
  const next = effectiveTheme() === "dark" ? "light" : "dark";
  root.dataset.theme = next;
  try {
    localStorage.setItem(THEME_KEY, next);
  } catch {}
  paintToggle();
});
osDark.addEventListener("change", paintToggle);
paintToggle();

// Search
const dialog = document.getElementById("search-dialog");
const input = document.getElementById("search-input");
const results = document.getElementById("search-results");
const status = document.getElementById("search-status");
const opener = document.getElementById("search-open");
let index = null;

async function load() {
  if (index) return index;
  status.textContent = "Loading…";
  try {
    index = await (await fetch("/search-index.json")).json();
  } catch {
    index = [];
    status.textContent = "Search is unavailable right now.";
  }
  return index;
}

function render() {
  const q = input.value;
  const hits = index ? search(index, q) : [];
  results.replaceChildren();
  if (!q.trim()) status.textContent = "Type to search every page.";
  else status.textContent = hits.length ? `${hits.length} result${hits.length === 1 ? "" : "s"}` : "No results.";
  for (const h of hits) {
    const li = document.createElement("li");
    const a = document.createElement("a");
    a.href = h.entry.url;
    const t = document.createElement("strong");
    t.textContent = h.entry.title;
    const s = document.createElement("span");
    s.textContent = h.snippet;
    a.append(t, s);
    li.append(a);
    results.append(li);
  }
}

async function open() {
  if (!dialog.open) dialog.showModal();
  await load();
  if (!dialog.open) return; // closed again while the index was loading
  input.focus();
  input.select();
  render();
}

const links = () => [...results.querySelectorAll("a")];
opener.addEventListener("click", open);
input.addEventListener("input", render);
input.addEventListener("keydown", (e) => {
  // A search field swallows Escape to clear itself; here Escape should close the dialog.
  if (e.key === "Escape") {
    e.preventDefault();
    dialog.close();
  } else if (e.key === "ArrowDown" && links().length) {
    e.preventDefault();
    links()[0].focus();
  }
});
results.addEventListener("keydown", (e) => {
  const all = links();
  const i = all.indexOf(document.activeElement);
  if (e.key === "ArrowDown") {
    e.preventDefault();
    all[Math.min(i + 1, all.length - 1)].focus();
  } else if (e.key === "ArrowUp") {
    e.preventDefault();
    (i <= 0 ? input : all[i - 1]).focus();
  }
});
dialog.addEventListener("click", (e) => {
  if (e.target === dialog) dialog.close();
});
document.addEventListener("keydown", (e) => {
  const typing = /^(input|textarea|select)$/i.test(document.activeElement?.tagName ?? "");
  const slash = e.key === "/" && !typing && !e.ctrlKey && !e.metaKey;
  const ctrlK = (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k";
  if (slash || ctrlK) {
    e.preventDefault();
    open();
  }
});

if (document.querySelector("[data-filter-root]")) import("./filters.js").then((m) => m.initFilters());
