"use strict";

// Browse tab: dropdowns for the single-valued groups and toggle chips for the rest. All filters
// are AND-ed. Every option shows how many heroes it would leave given the other filters, and an
// option that would leave none is disabled. Options are updated in place, never rebuilt.

(function () {
  const { esc, GROUP_COLORS } = HR;
  const SELECTS = ["Role", "Attack", "Difficulty", "Franchise", "Resource"];
  const TOGGLES = ["Crowd control", "Strength", "Map", "Style", "Rating"];

  let root, listEl, countEl;
  const chosen = new Map(); // group -> category id, for the dropdowns
  const toggled = new Set(); // category ids, for the chips
  const options = []; // { id, group, node, name }

  const catsOf = (group) => HR.data.categories.filter((c) => c.group === group);
  const activeIds = (skipGroup) => [...[...chosen].filter(([g, id]) => id && g !== skipGroup).map(([, id]) => id), ...toggled];
  const count = (ids) => HR.heroList.reduce((n, h) => n + (ids.every((id) => h.linkSet.has(id)) ? 1 : 0), 0);

  function mount(node, params) {
    root = node;
    const selects = SELECTS.map(
      (g) =>
        `<label class="sel"><span>${esc(g)}</span><select data-group="${esc(g)}"><option value="">Any</option>${catsOf(g)
          .map((c) => `<option value="${esc(c.id)}" data-name="${esc(c.name)}">${esc(c.name)}</option>`)
          .join("")}</select></label>`,
    ).join("");
    const toggles = TOGGLES.map(
      (g) =>
        `<div class="tgroup" role="group" aria-label="${esc(g)}"><span class="tlabel">${esc(g)}</span>${catsOf(g)
          .map(
            (c) =>
              `<button type="button" class="chip toggle" aria-pressed="false" data-id="${esc(c.id)}" data-name="${esc(c.name)}" style="--c:${GROUP_COLORS[g]}"><span class="dot"></span><span class="t">${esc(c.name)}</span></button>`,
          )
          .join("")}</div>`,
    ).join("");
    root.innerHTML = `
      <div class="filters">
        <div class="selects">${selects}</div>
        <div class="toggles">${toggles}</div>
        <div class="filter-bar"><p id="browse-count" class="count-line" role="status"></p><button type="button" class="more clear" id="browse-clear">Clear all</button></div>
      </div>
      <div id="browse-list" class="role-groups"></div>`;
    listEl = root.querySelector("#browse-list");
    countEl = root.querySelector("#browse-count");

    for (const opt of root.querySelectorAll("option[value]:not([value=''])")) {
      options.push({ id: opt.value, group: opt.parentNode.dataset.group, node: opt, name: opt.dataset.name });
    }
    for (const chip of root.querySelectorAll(".chip.toggle")) {
      options.push({ id: chip.dataset.id, group: HR.categories.get(chip.dataset.id).group, node: chip, name: chip.dataset.name, chip: true });
    }

    root.querySelector(".selects").addEventListener("change", (e) => {
      const sel = e.target.closest("select");
      if (sel) {
        chosen.set(sel.dataset.group, sel.value);
        update();
      }
    });
    root.querySelector(".toggles").addEventListener("click", (e) => {
      const chip = e.target.closest(".chip.toggle");
      if (!chip || chip.disabled) return;
      toggled.has(chip.dataset.id) ? toggled.delete(chip.dataset.id) : toggled.add(chip.dataset.id);
      update();
    });
    root.querySelector("#browse-clear").addEventListener("click", () => {
      chosen.clear();
      toggled.clear();
      for (const s of root.querySelectorAll("select")) s.value = "";
      update();
    });
    listEl.addEventListener("click", (e) => {
      const card = e.target.closest(".card");
      if (card) HR.select(card.dataset.key === HR.selected ? null : card.dataset.key);
    });
    apply(params);
  }

  function apply(params) {
    chosen.clear();
    toggled.clear();
    for (const id of params.getAll("f")) {
      const c = HR.categories.get(id);
      if (!c) continue;
      if (SELECTS.includes(c.group)) chosen.set(c.group, id);
      else if (TOGGLES.includes(c.group)) toggled.add(id);
    }
    for (const s of root.querySelectorAll("select")) s.value = chosen.get(s.dataset.group) ?? "";
    update(false);
  }

  function update(sync = true) {
    // Counts: what picking this option would leave, given every other filter. A dropdown's own
    // selection is swapped for the option; a chip is added to the others.
    for (const o of options) {
      const n = count([...activeIds(o.chip ? null : o.group).filter((id) => id !== o.id), o.id]);
      const on = o.chip ? toggled.has(o.id) : chosen.get(o.group) === o.id;
      const dead = n === 0 && !on;
      if (o.chip) {
        o.node.querySelector(".t").textContent = `${o.name} · ${n}`;
        o.node.setAttribute("aria-pressed", String(on));
        o.node.disabled = dead;
      } else {
        o.node.textContent = `${o.name} (${n})`;
        o.node.disabled = dead;
      }
    }
    const ids = activeIds(null);
    const heroes = HR.heroList.filter((h) => ids.every((id) => h.linkSet.has(id)));
    const names = ids.map((id) => HR.categories.get(id).name);
    countEl.textContent = ids.length
      ? `${heroes.length} of ${HR.heroList.length} heroes: ${names.join(" + ")}`
      : `All ${HR.heroList.length} heroes. Pick filters to narrow them.`;
    root.querySelector("#browse-clear").hidden = !ids.length;
    listEl.innerHTML = heroes.length ? HR.heroGroups(heroes) : `<p class="none">No hero matches all of those.</p>`;
    if (sync) HR.syncUrl();
  }

  HR.views.browse = {
    mount,
    apply,
    params: () => ({ f: activeIds(null) }),
    onSelect: () => root && HR.markCards(root),
  };
})();
