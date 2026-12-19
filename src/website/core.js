"use strict";

// Shared pieces of every view: the data, the one hero selection, constants and small helpers.
// Views register themselves on HR.views; app.js owns the tabs, the details panel and the URL.

window.HR = {
  ROLE_ORDER: ["Tank", "Bruiser", "Healer", "Support", "Ranged Assassin", "Melee Assassin"],
  GROUP_COLORS: {
    Role: "#d97706",
    Attack: "#0d9488",
    Difficulty: "#8b5cf6",
    Franchise: "#3b82f6",
    Rating: "#db2777",
    Resource: "#64748b",
    "Crowd control": "#dc2626",
    Strength: "#16a34a",
    Map: "#ca8a04",
    Style: "#a855f7",
    "Talent keyword": "#0891b2",
  },
  PLAYSTYLES: {
    AllyHealer: "Heals allies",
    BodyBlocker: "Body-blocks",
    ChanneledAutoAttacker: "Channels basic attacks",
    Escaper: "Escapes",
    Ganker: "Ganks",
    Helper: "Helps allies",
    InstantTraveler: "Travels instantly",
    MercKiller: "Takes mercenary camps",
    Overconfident: "Plays aggressively",
    Roamer: "Roams",
    SelfHealer: "Heals itself",
    SoloLaner: "Solo lanes",
    Suicidal: "Plays recklessly",
    TowerDisabler: "Disables structures",
    TowerPusher: "Pushes structures",
    WaveClearer: "Clears waves",
    EnergyImportant: "Watches its resource",
  },
  // Groups the details list, in the order they read best.
  GROUP_ORDER: ["Role", "Attack", "Difficulty", "Franchise", "Resource", "Rating", "Crowd control", "Strength", "Map", "Style", "Talent keyword"],

  data: null,
  heroes: new Map(), // "hero:<id>" -> hero
  heroList: [], // heroes by role, then name
  categories: new Map(), // category id -> category
  groups: [],
  selected: null, // "hero:<id>" or a category id
  views: {}, // name -> { mount(root, params), params(), apply(params), onSelect(key) }

  el: (id) => document.getElementById(id),
  esc: (s) =>
    String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]),
  slug: (role) => String(role).toLowerCase().replace(/[^a-z]+/g, "-"),
  norm: (s) =>
    String(s ?? "")
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim(),

  // Set by app.js.
  select: () => {},
};

HR.prepare = function (data) {
  HR.data = data;
  for (const h of data.heroes) {
    h.key = `hero:${h.id}`;
    h.linkSet = new Set(h.links);
    HR.heroes.set(h.key, h);
  }
  for (const c of data.categories) HR.categories.set(c.id, c);
  HR.groups = [...new Set(data.categories.map((c) => c.group))];
  const rank = (r) => {
    const i = HR.ROLE_ORDER.indexOf(r);
    return i < 0 ? HR.ROLE_ORDER.length : i;
  };
  HR.heroList = [...data.heroes].sort((a, b) => rank(a.role) - rank(b.role) || a.name.localeCompare(b.name));
};

// A hero button used by the Heroes and Browse views: name, role dot, and a short line of facts.
HR.heroCard = function (h) {
  return `<li><button type="button" class="card role-${HR.slug(h.role)}" data-key="${HR.esc(h.key)}" aria-pressed="${HR.selected === h.key}"><span class="cname">${HR.esc(h.name)}</span><span class="cmeta">${HR.esc(h.attack)} · ${HR.esc(h.difficulty)}</span></button></li>`;
};

// Heroes grouped by role as headed lists of cards.
HR.heroGroups = function (heroes) {
  const by = d3.group(heroes, (h) => h.role);
  const roles = [...HR.ROLE_ORDER.filter((r) => by.has(r)), ...[...by.keys()].filter((r) => !HR.ROLE_ORDER.includes(r))];
  return roles
    .map(
      (r) =>
        `<section class="role-group role-${HR.slug(r)}"><h3><span class="rdot"></span>${HR.esc(r)} <span class="count">${by.get(r).length}</span></h3><ul class="cards">${by
          .get(r)
          .map(HR.heroCard)
          .join("")}</ul></section>`,
    )
    .join("");
};

// Marks the cards inside a root that match the selection.
HR.markCards = function (root) {
  for (const b of root.querySelectorAll(".card")) b.setAttribute("aria-pressed", String(b.dataset.key === HR.selected));
};

// Runs fn once the element has a width (a hidden tab has none) and again when it changes.
HR.onWidth = function (node, fn) {
  let last = 0;
  let timer = 0;
  const ro = new ResizeObserver(() => {
    const w = Math.round(node.clientWidth);
    if (!w || w === last) return;
    const first = !last;
    last = w;
    clearTimeout(timer);
    if (first) fn(w);
    else timer = setTimeout(() => fn(w), 120);
  });
  ro.observe(node);
};

// One tooltip element shared by the Matrix and Ratings views.
HR.tooltip = function (host) {
  const tip = document.createElement("div");
  tip.className = "tip";
  tip.hidden = true;
  tip.setAttribute("role", "presentation");
  host.appendChild(tip);
  return {
    show(html, x, y) {
      tip.innerHTML = html;
      tip.hidden = false;
      const hr = host.getBoundingClientRect();
      const w = tip.offsetWidth;
      const h = tip.offsetHeight;
      let left = x - hr.left + 14;
      let top = y - hr.top + 14;
      if (left + w > hr.width - 4) left = Math.max(4, x - hr.left - w - 14);
      if (top + h > hr.height - 4) top = Math.max(4, y - hr.top - h - 14);
      tip.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
    },
    hide() {
      tip.hidden = true;
    },
  };
};
