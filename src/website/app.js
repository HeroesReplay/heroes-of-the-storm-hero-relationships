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
  litQ: [], // labels the quick pick query marks
};

// Quick pick state: the index, the latest result, and how many heroes each tier shows.
const pick = { index: null, result: null, timer: 0, limit: { all: 24, some: 12 }, text: "" };
const EXAMPLES = ["tank stun", "soak", "healer", "cc root", "high health"];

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
  render();
  initQuickPick();

  el("close").addEventListener("click", () => select(null));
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

// ---- Quick pick -----------------------------------------------------------------------------
// Typing filters live: the words are read by quickpick.js, the results list sits under the input, and
// the graph only toggles classes on its existing labels and redraws one small group of links, so the
// layout is never rebuilt.

function initQuickPick() {
  const input = el("search");
  pick.index = QuickPick.createIndex(state.data);

  input.addEventListener("input", () => {
    clearTimeout(pick.timer);
    pick.timer = setTimeout(() => {
      pick.timer = 0;
      runQuery(input.value);
    }, 70);
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") {
      // Flush the pending query first, so focus never lands on a result the render then replaces.
      if (pick.timer) {
        clearTimeout(pick.timer);
        pick.timer = 0;
        if (input.value.trim() !== pick.text) runQuery(input.value);
      }
      const first = el("results").querySelector(".res");
      if (first) {
        e.preventDefault();
        first.focus();
      }
    } else if (e.key === "Enter") {
      clearTimeout(pick.timer);
      pick.timer = 0;
      runQuery(input.value);
      const top = pick.result?.all[0] ?? pick.result?.some[0];
      if (top) select(top.key, true);
    }
  });

  const results = el("results");
  results.addEventListener("click", (e) => {
    const more = e.target.closest("[data-more]");
    if (more) {
      // Expanding keeps the scroll position and moves focus to the first newly shown hero.
      const key = more.dataset.more;
      const shown = pick.limit[key];
      const top = results.scrollTop;
      pick.limit[key] = Infinity;
      renderPick(true);
      results.scrollTop = top;
      const added = [...results.querySelectorAll(`[data-tier="${key}"] .res`)][shown];
      if (added) added.focus({ preventScroll: true });
      return;
    }
    const res = e.target.closest(".res");
    if (res) select(res.dataset.key, true);
  });
  results.addEventListener("keydown", (e) => {
    const items = [...results.querySelectorAll(".res")];
    const i = items.indexOf(document.activeElement);
    if (i < 0 || !["ArrowDown", "ArrowUp", "ArrowRight", "ArrowLeft"].includes(e.key)) return;
    e.preventDefault();
    const next = e.key === "ArrowDown" || e.key === "ArrowRight" ? i + 1 : i - 1;
    if (next < 0) input.focus();
    else items[Math.min(next, items.length - 1)].focus();
  });
  // Pointing at a result previews its links on the graph.
  results.addEventListener("mouseover", (e) => {
    const res = e.target.closest(".res");
    if (res && !state.selected) highlight(state.leaves.get(res.dataset.key));
  });
  results.addEventListener("mouseout", (e) => {
    if (e.target.closest(".res") && !state.selected) highlight(null);
  });

  el("readings").addEventListener("click", (e) => {
    const example = e.target.closest("[data-q]");
    if (example) {
      input.value = example.dataset.q;
      runQuery(input.value);
      input.focus();
      return;
    }
    const target = e.target.closest("[data-key]");
    if (target) select(target.dataset.key, true);
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (input.value) {
        input.value = "";
        runQuery("");
        input.focus();
      } else {
        select(null);
      }
    } else if (e.key === "/" && !e.ctrlKey && !e.metaKey && !e.altKey && !e.target.closest("input, textarea, select, [contenteditable]")) {
      e.preventDefault();
      input.focus();
      input.select();
    }
  });

  const q = new URLSearchParams(location.search).get("q");
  if (q) input.value = q;
  runQuery(input.value, false);
  // A phone's keyboard would cover the page, so only a pointer device starts in the box.
  if (matchMedia("(hover: hover) and (pointer: fine)").matches) input.focus();
}

function runQuery(text, syncUrl = true) {
  const query = text.trim();
  if (query !== pick.text) pick.limit = { all: 24, some: 12 };
  pick.text = query;
  pick.result = query ? pick.index.search(query) : null;
  renderPick();
  paintFilter();
  if (syncUrl) {
    const url = new URL(location.href);
    if (query) url.searchParams.set("q", query);
    else url.searchParams.delete("q");
    history.replaceState(null, "", url);
  }
}

function pickChip(c) {
  const dot = c.group ? `<span class="dot" style="--c:${GROUP_COLORS[c.group] ?? "#888"}"></span>` : "";
  return `<span class="mini">${dot}${esc(c.label)}</span>`;
}

function renderPick(keepScroll = false) {
  const r = pick.result;
  const readings = el("readings");
  const results = el("results");
  const status = el("pick-status");

  if (!r) {
    readings.innerHTML = `<span class="try">Try</span>${EXAMPLES.map((q) => `<button type="button" class="chip" data-q="${esc(q)}">${esc(q)}</button>`).join("")}`;
    results.innerHTML = "";
    status.textContent = "";
    return;
  }

  readings.innerHTML = r.units
    .map((u) => {
      if (!u.readings.length) {
        const note = u.short ? "keep typing (one letter is too short to match)" : r.resolved ? "matched nothing, so it is ignored" : "matched nothing";
        return `<span class="reading miss">“${esc(u.text)}” ${note}</span>`;
      }
      const shown = u.readings.slice(0, 4).map((x) =>
        x.key
          ? `<button type="button" class="chip link" data-key="${esc(x.key)}"${x.group ? ` style="--c:${GROUP_COLORS[x.group] ?? "#888"}"` : ""}>${x.group ? '<span class="dot"></span>' : ""}${esc(x.label)}</button>`
          : `<span class="mini">${esc(x.label)}</span>`,
      );
      const more = u.readings.length > 4 ? `<span>+${u.readings.length - 4} more</span>` : "";
      return `<span class="reading"><b>${esc(u.text)}</b> →${shown.join("")}${more}</span>`;
    })
    .join("");

  if (!r.resolved) {
    results.innerHTML = `<p class="none">No hero matches. Try a role (tank, healer), a crowd control (stun, root, slow), or soak, mobile, high health.</p>`;
    status.textContent = "No hero matches.";
    return;
  }

  const section = (key, title, list) => {
    if (!list.length) return "";
    const shown = list.slice(0, pick.limit[key]);
    const more = list.length > shown.length ? `<button type="button" class="more" data-more="${key}">Show all ${list.length}</button>` : "";
    return `<h3 class="tier">${title} (${list.length})</h3><ul data-tier="${key}">${shown.map(resultItem).join("")}</ul>${more}`;
  };
  const one = r.resolved === 1;
  const allTitle = one ? `Matches “${esc(r.units.find((u) => u.readings.length).text)}”` : `Matches all ${r.resolved} words`;
  const none = !r.all.length ? `<p class="none">No hero matches all ${r.resolved} words. These match some:</p>` : "";
  results.innerHTML = section("all", allTitle, r.all) + none + section("some", "Matches some", r.some);
  if (!keepScroll) results.scrollTop = 0;
  status.textContent = `${r.all.length} heroes match${one ? "" : " all words"}${r.some.length ? `, ${r.some.length} match some` : ""}.`;
}

function resultItem(x) {
  // The role is already in the head of the card.
  const cats = x.cats.filter((c) => c.id !== `Role/${x.role}`);
  const chips = [...cats.slice(0, 4).map(pickChip), ...x.tags.slice(0, 1).map((t) => pickChip({ label: t }))];
  const hidden = cats.length - 4;
  if (hidden > 0) chips.push(`<span class="mini">+${hidden}</span>`);
  const count = x.count < x.total ? `<span class="rcount">${x.count} of ${x.total}</span>` : "";
  return `<li><button type="button" class="res" data-key="${esc(x.key)}"><span class="head"><span class="rname">${esc(x.name)}</span>${count || `<span class="rrole">${esc(x.role)}</span>`}</span>${count ? `<span class="rrole">${esc(x.role)}</span>` : ""}${chips.length ? `<span class="minis">${chips.join("")}</span>` : ""}</button></li>`;
}

// Marks the matching names on the graph and draws the links between matching heroes and the
// categories that matched. Only classes and one group of paths change; the layout stays.
function paintFilter() {
  for (const node of state.litQ) node.classList.remove("match");
  state.litQ = [];
  const r = pick.result;
  const on = !!r && r.heroIds.size > 0;
  chart.classList.toggle("filtering", on);
  if (on) {
    const keys = [...[...r.heroIds].map((id) => `hero:${id}`), ...r.catIds];
    for (const key of keys) {
      const leaf = state.leaves.get(key);
      if (!leaf) continue;
      leaf.text.classList.add("match");
      state.litQ.push(leaf.text);
    }
  }
  drawFilterLinks();
}

function drawFilterLinks() {
  // A hovered or selected name owns the links.
  if (!state.hot || state.selected || chart.classList.contains("active")) return;
  const paths = [];
  const r = pick.result;
  if (r) {
    for (const id of r.heroIds) {
      const leaf = state.leaves.get(`hero:${id}`);
      for (const e of leaf?.edges ?? []) if (r.catIds.has(e.other.data.key)) paths.push(e.d);
    }
  }
  state.hot
    .selectAll("path")
    .data(paths)
    .join("path")
    .attr("class", "out")
    .attr("d", (d) => d);
  chart.classList.toggle("linked", paths.length > 0);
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
  paintFilter();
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
  chart.classList.remove("linked");
  if (!leaf) {
    drawFilterLinks();
    return;
  }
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
      ${h.health > 1 ? `<dt>Base health</dt><dd>${h.health.toLocaleString("en-US")}</dd>` : ""}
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
