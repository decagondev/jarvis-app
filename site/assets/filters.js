// Progressive enhancement for the register tables: each filter form is hidden until this runs, so
// without JavaScript every row is simply visible. A row shows when, for every group in its form, the
// row's value (data-<name>) is checked. `visible` and `applyFilters` are exported for tests.

export function selection(form) {
  const selected = {};
  for (const box of form.querySelectorAll("input[type=checkbox]")) {
    selected[box.name] ??= new Set();
    if (box.checked) selected[box.name].add(box.value);
  }
  return selected;
}

export function visible(row, selected) {
  return Object.entries(selected).every(([name, values]) => values.has(row.dataset[name]));
}

export function applyFilters(form, table) {
  const selected = selection(form);
  const rows = [...table.querySelectorAll("tbody tr")];
  let shown = 0;
  for (const row of rows) {
    const show = visible(row, selected);
    row.hidden = !show;
    if (show) shown++;
  }
  const out = form.querySelector("[data-filter-count]");
  if (out) out.textContent = `Showing ${shown} of ${rows.length}`;
  return shown;
}

export function initFilters(root = document) {
  const pairs = [...root.querySelectorAll("[data-filter-root]")]
    .map((form) => [form, root.getElementById(form.dataset.filterFor)])
    .filter(([, table]) => table);
  for (const [form, table] of pairs) {
    form.hidden = false;
    form.addEventListener("change", () => applyFilters(form, table));
    applyFilters(form, table);
  }
  // A deep link to a hidden row (/bugs/#bug-007) clears that table's filters so the row is shown.
  const reveal = () => {
    const row = location.hash && root.getElementById(decodeURIComponent(location.hash.slice(1)));
    if (!row?.hidden) return;
    for (const [form, table] of pairs) {
      if (!table.contains(row)) continue;
      for (const box of form.querySelectorAll("input")) box.checked = true;
      applyFilters(form, table);
    }
    row.scrollIntoView?.();
  };
  window.addEventListener("hashchange", reveal);
  reveal();
}
