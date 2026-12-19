"use strict";

// Hierarchical edge bundling of heroes and the categories game data links them to.
// Rendering keeps the DOM small: every link is drawn once into a single <path>, and only the
// links of the hovered or selected name are drawn again on top, so hover touches ~30 nodes
// instead of restyling and re-ordering a thousand.

const SIZE = 1000;
const LABEL_SPACE = 150;
const INNER = SIZE / 2 - LABEL_SPACE;
const ROLE_ORDER = ["Tank", "Bruiser", "Healer", "Support", "Ranged Assassin", "Melee Assassin"];
const GROUP_COLORS = {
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
};
const HERO_COLOR = "#9a6b3f";
const PLAYSTYLES = {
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
};

const el = (id) => document.getElementById(id);
const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const state = {
  data: null,
  heroes: new Map(),
  categories: new Map(),
  groups: [],
  visible: new Set(),
  leaves: new Map(), // key -> leaf of the current layout
  selected: null,
  lit: [],
};

const chart = el("chart");
const panel = el("panel");

init().catch((e) => {
  chart.innerHTML = `<p class="loading">Could not load the data: ${esc(e.message)}</p>`;
});

async function init() {
  const response = await fetch("./data.json");
  if (!response.ok) throw new Error(`data.json: ${response.status}`);
  const data = await response.json();
  state.data = data;
  for (const h of data.heroes) state.heroes.set(`hero:${h.id}`, h);
  for (const c of data.categories) state.categories.set(c.id, c);
  state.groups = [...new Set(data.categories.map((c) => c.group))];
  state.visible = new Set(state.groups);
  el("version").textContent = ` (build ${data.gameVersion})`;

  renderGroupChips();
  renderSearchOptions();
  render();

  el("search").addEventListener("change", onSearch);
  el("search").addEventListener("keydown", (e) => e.key === "Enter" && onSearch());
  el("close").addEventListener("click", () => select(null));
  document.addEventListener("keydown", (e) => e.key === "Escape" && select(null));
  el("details").addEventListener("click", (e) => {
    const target = e.target.closest("[data-key]");
    if (target) select(target.dataset.key, true);
  });

  const fromHash = decodeURIComponent(location.hash.slice(1));
  if (fromHash && (state.heroes.has(fromHash) || state.categories.has(fromHash))) select(fromHash, true);
}

function renderGroupChips() {
  const box = el("groups");
  box.innerHTML = state.groups
    .map(
      (g) =>
        `<button type="button" class="chip" aria-pressed="true" data-group="${esc(g)}" style="--c:${GROUP_COLORS[g] ?? "#888"}"><span class="dot"></span>${esc(g)}</button>`,
    )
    .join("");
  box.addEventListener("click", (e) => {
    const chip = e.target.closest("[data-group]");
    if (!chip) return;
    const g = chip.dataset.group;
    state.visible.has(g) ? state.visible.delete(g) : state.visible.add(g);
    chip.setAttribute("aria-pressed", state.visible.has(g));
    render();
  });
}

function renderSearchOptions() {
  const options = [
    ...state.data.heroes.map((h) => h.name),
    ...state.data.categories.map((c) => `${c.group}: ${c.name}`),
  ];
  el("names").innerHTML = options.map((o) => `<option value="${esc(o)}"></option>`).join("");
}

function onSearch() {
  const q = el("search").value.trim().toLowerCase();
  if (!q) return;
  const all = [
    ...[...state.heroes].map(([k, h]) => [k, h.name.toLowerCase()]),
    ...[...state.categories].map(([k, c]) => [k, `${c.group}: ${c.name}`.toLowerCase()]),
    ...[...state.categories].map(([k, c]) => [k, c.name.toLowerCase()]),
  ];
  const hit = all.find(([, n]) => n === q) ?? all.find(([, n]) => n.startsWith(q)) ?? all.find(([, n]) => n.includes(q));
  if (hit) select(hit[0], true);
}

function hierarchy() {
  const byRole = d3.group(state.data.heroes, (h) => h.role);
  const roles = [...ROLE_ORDER.filter((r) => byRole.has(r)), ...[...byRole.keys()].filter((r) => !ROLE_ORDER.includes(r))];
  return {
    name: "",
    children: [
      ...roles.map((r) => ({
        name: r,
        group: "Heroes",
        children: byRole
          .get(r)
          .map((h) => ({ name: h.name, key: `hero:${h.id}`, kind: "hero" }))
          .sort((a, b) => d3.ascending(a.name, b.name)),
      })),
      ...state.groups
        .filter((g) => state.visible.has(g))
        .map((g) => ({
          name: g,
          group: g,
          children: state.data.categories.filter((c) => c.group === g).map((c) => ({ name: c.name, key: c.id, kind: "cat", group: g })),
        })),
    ],
  };
}

function render() {
  const root = d3.cluster().size([2 * Math.PI, INNER])(d3.hierarchy(hierarchy()));
  const leaves = root.leaves();
  state.leaves = new Map(leaves.map((d) => [d.data.key, d]));

  const line = d3
    .lineRadial()
    .curve(d3.curveBundle.beta(0.85))
    .radius((d) => d.y)
    .angle((d) => d.x);

  for (const leaf of leaves) leaf.edges = [];
  const all = [];
  for (const leaf of leaves) {
    if (leaf.data.kind !== "hero") continue;
    for (const key of state.heroes.get(leaf.data.key).links) {
      const target = state.leaves.get(key);
      if (!target) continue;
      const d = line(leaf.path(target));
      all.push(d);
      leaf.edges.push({ d, other: target, dir: "out" });
      target.edges.push({ d, other: leaf, dir: "in" });
    }
  }

  chart.removeAttribute("aria-busy");
  chart.innerHTML = "";
  const svg = d3
    .select(chart)
    .append("svg")
    .attr("viewBox", [-SIZE / 2, -SIZE / 2, SIZE, SIZE])
    .attr("role", "img")
    .attr("aria-label", "Heroes linked to categories");
  svg.append("rect").attr("x", -SIZE / 2).attr("y", -SIZE / 2).attr("width", SIZE).attr("height", SIZE).attr("fill", "transparent");

  // Group arcs just inside the labels.
  const arc = d3.arc().innerRadius(INNER - 2).outerRadius(INNER + 2);
  const step = (2 * Math.PI) / leaves.length;
  svg
    .append("g")
    .selectAll("path")
    .data(root.children)
    .join("path")
    .attr("class", "arc")
    .style("--c", (d) => GROUP_COLORS[d.data.group] ?? HERO_COLOR)
    .attr("d", (d) => {
      const xs = d.leaves().map((l) => l.x);
      return arc({ startAngle: d3.min(xs) - step * 0.4, endAngle: d3.max(xs) + step * 0.4 });
    })
    .append("title")
    .text((d) => (d.data.group === "Heroes" ? `${d.data.name} heroes` : d.data.name));

  svg.append("path").attr("class", "links-base").attr("d", all.join(""));
  state.hot = svg.append("g").attr("class", "links-hot");

  svg
    .append("g")
    .attr("font-size", 11)
    .selectAll("text")
    .data(leaves)
    .join("text")
    .attr("class", (d) => `leaf ${d.data.kind}`)
    .style("--c", (d) => GROUP_COLORS[d.data.group] ?? null)
    .attr("transform", (d) => `rotate(${(d.x * 180) / Math.PI - 90}) translate(${d.y + 6},0)${d.x >= Math.PI ? " rotate(180)" : ""}`)
    .attr("dy", "0.31em")
    .attr("text-anchor", (d) => (d.x < Math.PI ? "start" : "end"))
    .attr("tabindex", 0)
    .attr("role", "button")
    .attr("aria-label", (d) => `${d.data.name}, ${d.edges.length} links`)
    .text((d) => d.data.name)
    .each(function (d) {
      d.text = this;
    })
    .on("pointerenter", (e, d) => state.selected || highlight(d))
    .on("pointerleave", () => state.selected || highlight(null))
    .on("focus", (e, d) => state.selected || highlight(d))
    .on("click", (e, d) => {
      e.stopPropagation();
      select(state.selected === d.data.key ? null : d.data.key);
    })
    .on("keydown", (e, d) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        select(d.data.key);
      }
    })
    .append("title")
    .text((d) => `${d.data.name}: ${d.edges.length} links`);

  svg.on("click", () => select(null));

  // Keep the selection through a re-layout when it is still drawn.
  if (state.selected && state.leaves.has(state.selected)) highlight(state.leaves.get(state.selected));
  else if (state.selected) select(null);
}

function highlight(leaf) {
  for (const node of state.lit) node.classList.remove("on", "hit");
  state.lit = [];
  chart.classList.toggle("active", !!leaf);
  state.hot
    .selectAll("path")
    .data(leaf ? leaf.edges : [])
    .join("path")
    .attr("class", (e) => e.dir)
    .attr("d", (e) => e.d);
  if (!leaf) return;
  leaf.text.classList.add("on");
  state.lit.push(leaf.text);
  for (const e of leaf.edges) {
    e.other.text.classList.add("hit");
    state.lit.push(e.other.text);
  }
}

function select(key, reveal = false) {
  if (key && reveal && state.categories.has(key)) {
    const group = state.categories.get(key).group;
    if (!state.visible.has(group)) {
      state.visible.add(group);
      document.querySelector(`[data-group="${CSS.escape(group)}"]`)?.setAttribute("aria-pressed", "true");
      state.selected = key;
      render();
    }
  }
  state.selected = key;
  highlight(key ? state.leaves.get(key) : null);
  history.replaceState(null, "", key ? `#${encodeURIComponent(key)}` : location.pathname + location.search);
  if (!key) {
    panel.hidden = true;
    return;
  }
  el("details").innerHTML = state.heroes.has(key) ? heroDetails(state.heroes.get(key)) : categoryDetails(state.categories.get(key));
  panel.hidden = false;
  panel.scrollTop = 0;
}

function chipFor(key) {
  if (state.heroes.has(key)) return `<button type="button" class="chip link" data-key="${esc(key)}">${esc(state.heroes.get(key).name)}</button>`;
  const c = state.categories.get(key);
  return `<button type="button" class="chip link" data-key="${esc(key)}" style="--c:${GROUP_COLORS[c.group]}"><span class="dot"></span>${esc(c.name)}</button>`;
}

function heroDetails(h) {
  const ratings = ["damage", "survivability", "utility", "complexity"]
    .map(
      (r) =>
        `<span>${r[0].toUpperCase() + r.slice(1)}</span><div class="bar" role="img" aria-label="${h.ratings[r]} of 10"><span style="width:${h.ratings[r] * 10}%"></span></div><span>${h.ratings[r]}</span>`,
    )
    .join("");

  const byGroup = d3.group(h.links.map((k) => state.categories.get(k)).filter(Boolean), (c) => c.group);
  const links = [...byGroup]
    .filter(([g]) => !["Role", "Attack", "Difficulty", "Franchise", "Resource"].includes(g))
    .map(([g, cs]) => `<h3>${esc(g)}</h3><div class="chips">${cs.map((c) => chipFor(c.id)).join("")}</div>`)
    .join("");

  const evidence = Object.entries(h.evidence ?? {})
    .map(
      ([k, talents]) =>
        `<li><strong>${esc(state.categories.get(k)?.name ?? k)}</strong>: ${talents.map((t) => `${esc(t.name)} <span class="note">(level ${t.level})</span>`).join(", ")}</li>`,
    )
    .join("");

  const playstyles = h.playstyles.filter((p) => PLAYSTYLES[p]).map((p) => `<span class="chip">${esc(PLAYSTYLES[p])}</span>`).join("");

  return `
    <p class="kicker">${esc(h.role)} · ${esc(h.franchise)}</p>
    <h2>${esc(h.name)}</h2>
    ${h.title ? `<p class="title">${esc(h.title)}</p>` : ""}
    ${h.description ? `<p>${esc(h.description)}</p>` : ""}
    <dl class="facts">
      <dt>Role</dt><dd>${chipFor(`Role/${h.role}`)}</dd>
      <dt>Attack</dt><dd>${esc(h.attack)}</dd>
      <dt>Difficulty</dt><dd>${esc(h.difficulty)}</dd>
      <dt>Resource</dt><dd>${esc(h.energy === "None" ? "None" : h.energy)}</dd>
      ${h.releaseDate ? `<dt>Released</dt><dd>${esc(h.releaseDate)}</dd>` : ""}
    </dl>
    <h3>Ratings</h3>
    <div class="bars">${ratings}</div>
    ${links}
    ${evidence ? `<h3>Talents behind the keywords</h3><ul class="evidence">${evidence}</ul>` : ""}
    <h3>Search tags</h3>
    <p class="note">Words the in-game hero search matches.</p>
    <div class="chips">${h.searchTags.map((t) => `<span class="chip">${esc(t)}</span>`).join("") || '<span class="note">None</span>'}</div>
    ${playstyles ? `<h3>Game AI hints</h3><p class="note">How the game's AI is told to play this hero.</p><div class="chips">${playstyles}</div>` : ""}
    <h3>Most alike</h3>
    <p class="note">Heroes sharing the most links.</p>
    <div class="chips">${alike(h).map((o) => chipFor(`hero:${o.id}`)).join("")}</div>`;
}

function alike(hero) {
  const mine = new Set(hero.links);
  return state.data.heroes
    .filter((o) => o !== hero)
    .map((o) => {
      const shared = o.links.filter((l) => mine.has(l)).length;
      return { o, score: shared / (mine.size + o.links.length - shared) };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 6)
    .map((x) => x.o);
}

function categoryDetails(c) {
  const heroes = c.heroes.map((id) => state.heroes.get(`hero:${id}`));
  const byRole = d3.group(heroes, (h) => h.role);
  const roles = ROLE_ORDER.filter((r) => byRole.has(r));
  const isTalent = c.group === "Talent keyword";
  const list = roles
    .map((r) => {
      const hs = byRole.get(r).sort((a, b) => d3.ascending(a.name, b.name));
      if (!isTalent) return `<h3>${esc(r)}</h3><div class="chips">${hs.map((h) => chipFor(`hero:${h.id}`)).join("")}</div>`;
      return `<h3>${esc(r)}</h3><ul class="evidence">${hs
        .map(
          (h) =>
            `<li>${chipFor(`hero:${h.id}`)} ${(h.evidence?.[c.id] ?? []).map((t) => `${esc(t.name)} <span class="note">(${t.level})</span>`).join(", ")}</li>`,
        )
        .join("")}</ul>`;
    })
    .join("");
  return `
    <p class="kicker">${esc(c.group)}</p>
    <h2>${esc(c.name)}</h2>
    <p>${esc(c.source)}</p>
    <p class="note">${c.heroes.length} of ${state.data.heroes.length} heroes.</p>
    ${list}`;
}
