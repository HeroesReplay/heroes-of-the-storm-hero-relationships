"use strict";

// Boots the page: loads the data, owns the tabs, the one hero selection with its details panel, and the URL.
//
// URL: the tab, the selection and the active view's own state live in the hash, for example
//   #tab=heroes&hero=Xalatath      #tab=browse&f=Role/Tank&f=Crowd control/Stun
//   #tab=matrix&cols=Crowd control/Stun&sort=name        #tab=ratings&hide=Healer
// The quick pick keeps its query in ?q=. An older link such as #hero:Xalatath or #Crowd control/Stun
// opens the Relationships tab with that name selected.

(function () {
  const { el, esc, GROUP_COLORS, PLAYSTYLES, ROLE_ORDER, GROUP_ORDER } = HR;
  const TABS = ["pick", "heroes", "browse", "matrix", "ratings", "relationships"];
  const DEFAULT_TAB = "pick";

  const panel = el("panel");
  let active = null;
  const mounted = new Set();
  let initial = new URLSearchParams();

  init().catch((e) => {
    console.error(e);
    el("tab-pick").insertAdjacentHTML("afterbegin", `<p class="loading">Could not load the data: ${esc(e.message)}</p>`);
  });

  async function init() {
    const response = await fetch("./data.json");
    if (!response.ok) throw new Error(`data.json: ${response.status}`);
    HR.prepare(await response.json());
    el("version").textContent = ` · build ${HR.data.gameVersion}`;

    HR.select = select;
    HR.showTab = showTab;
    HR.syncUrl = syncUrl;
    HR.onQuery = () => HR.views.relationships.onQuery?.();

    // The quick pick is the default tab and its words mark the ring, so it always starts.
    HR.views.pick.mount(el("tab-pick"), initial);
    mounted.add("pick");

    wireTabs();
    el("close").addEventListener("click", () => select(null));
    el("details").addEventListener("click", (e) => {
      const target = e.target.closest("[data-key]");
      if (target) select(target.dataset.key);
    });
    document.addEventListener("keydown", onGlobalKey);
    addEventListener("hashchange", () => applyHash());

    applyHash();
    // A phone's keyboard would cover the page, so only a pointer device starts in the box.
    if (active === "pick" && matchMedia("(hover: hover) and (pointer: fine)").matches) HR.views.pick.focus();
  }

  // ---- URL -------------------------------------------------------------------------------------

  function readHash() {
    let raw = location.hash.slice(1);
    try {
      raw = decodeURIComponent(raw);
    } catch {
      // A malformed escape: read it as it is.
    }
    if (raw && !raw.includes("=")) {
      // An older link: a bare hero or category key.
      const p = new URLSearchParams();
      if (HR.heroes.has(raw)) {
        p.set("tab", "relationships");
        p.set("hero", HR.heroes.get(raw).id);
      } else if (HR.categories.has(raw)) {
        p.set("tab", "relationships");
        p.set("cat", raw);
      }
      return p;
    }
    return new URLSearchParams(location.hash.slice(1));
  }

  function applyHash() {
    const p = readHash();
    initial = p;
    const tab = TABS.includes(p.get("tab")) ? p.get("tab") : DEFAULT_TAB;
    const hero = p.get("hero");
    const cat = p.get("cat");
    const key = hero && HR.heroes.has(`hero:${hero}`) ? `hero:${hero}` : cat && HR.categories.has(cat) ? cat : null;
    // Show the view with the new state, then the selection, so views mount with both in place.
    HR.selected = key;
    showTab(tab, { params: p, sync: false });
    renderPanel();
    notifySelect();
    syncUrl();
  }

  function syncUrl() {
    const p = new URLSearchParams();
    if (active !== DEFAULT_TAB) p.set("tab", active);
    if (HR.selected) {
      if (HR.heroes.has(HR.selected)) p.set("hero", HR.heroes.get(HR.selected).id);
      else p.set("cat", HR.selected);
    }
    const own = HR.views[active].params?.() ?? {};
    for (const [k, v] of Object.entries(own)) {
      if (Array.isArray(v)) v.forEach((x) => p.append(k, x));
      else if (v) p.set(k, v);
    }
    const hash = p.toString();
    const url = location.pathname + location.search + (hash ? `#${hash}` : "");
    if (url !== location.pathname + location.search + location.hash) history.replaceState(null, "", url);
  }

  // ---- Tabs ------------------------------------------------------------------------------------

  function wireTabs() {
    const list = el("tabs");
    list.addEventListener("click", (e) => {
      const b = e.target.closest("[data-tab]");
      if (b) showTab(b.dataset.tab);
    });
    list.addEventListener("keydown", (e) => {
      const i = TABS.indexOf(document.activeElement?.dataset?.tab);
      if (i < 0) return;
      let n = i;
      if (e.key === "ArrowRight") n = (i + 1) % TABS.length;
      else if (e.key === "ArrowLeft") n = (i + TABS.length - 1) % TABS.length;
      else if (e.key === "Home") n = 0;
      else if (e.key === "End") n = TABS.length - 1;
      else return;
      e.preventDefault();
      showTab(TABS[n], { focus: true });
    });
  }

  function showTab(id, { focus = false, params = null, sync = true } = {}) {
    if (!TABS.includes(id)) return;
    for (const t of TABS) {
      const on = t === id;
      const btn = el(`tabbtn-${t}`);
      btn.setAttribute("aria-selected", String(on));
      btn.tabIndex = on ? 0 : -1;
      el(`tab-${t}`).hidden = !on;
    }
    active = id;
    if (!mounted.has(id)) {
      mounted.add(id);
      HR.views[id].mount(el(`tab-${id}`), params ?? new URLSearchParams());
    } else if (params) {
      HR.views[id].apply(params);
    }
    HR.views[id].onShow?.();
    HR.views[id].onSelect(HR.selected);
    const btn = el(`tabbtn-${id}`);
    // On a narrow screen the tab row scrolls sideways; keep the open tab in it (never scrolls the page).
    const row = el("tabs");
    if (row.scrollWidth > row.clientWidth) row.scrollLeft = btn.offsetLeft - (row.clientWidth - btn.offsetWidth) / 2;
    if (focus) btn.focus();
    if (sync) syncUrl();
  }

  function onGlobalKey(e) {
    if (e.key === "Escape") {
      if (active === "pick" && HR.views.pick.hasText()) HR.views.pick.clear();
      else if (HR.selected) select(null);
    } else if (e.key === "/" && !e.ctrlKey && !e.metaKey && !e.altKey && !e.target.closest("input, textarea, select, [contenteditable]")) {
      e.preventDefault();
      if (active !== "pick") showTab("pick");
      HR.views.pick.focus(true);
    }
  }

  // ---- Selection and details -------------------------------------------------------------------

  function select(key) {
    HR.selected = key;
    renderPanel();
    notifySelect();
    syncUrl();
  }

  function notifySelect() {
    for (const name of mounted) HR.views[name].onSelect(HR.selected);
  }

  function renderPanel() {
    const key = HR.selected;
    if (!key) {
      panel.hidden = true;
      return;
    }
    el("details").innerHTML = HR.heroes.has(key) ? heroDetails(HR.heroes.get(key)) : categoryDetails(HR.categories.get(key));
    panel.hidden = false;
    panel.scrollTop = 0;
  }

  function chipFor(key) {
    if (HR.heroes.has(key)) return `<button type="button" class="chip link" data-key="${esc(key)}">${esc(HR.heroes.get(key).name)}</button>`;
    const c = HR.categories.get(key);
    return `<button type="button" class="chip link" data-key="${esc(key)}" style="--c:${GROUP_COLORS[c.group]}"><span class="dot"></span>${esc(c.name)}</button>`;
  }

  function heroDetails(h) {
    const ratings = ["damage", "survivability", "utility", "complexity"]
      .map(
        (r) =>
          `<span>${r[0].toUpperCase() + r.slice(1)}</span><div class="bar" role="img" aria-label="${h.ratings[r]} of 10"><span style="width:${h.ratings[r] * 10}%"></span></div><span>${h.ratings[r]}</span>`,
      )
      .join("");

    // Everything the hero matches, group by group.
    const byGroup = d3.group(h.links.map((k) => HR.categories.get(k)).filter(Boolean), (c) => c.group);
    const links = GROUP_ORDER.filter((g) => byGroup.has(g))
      .map((g) => `<h3>${esc(g)}</h3><div class="chips">${byGroup.get(g).map((c) => chipFor(c.id)).join("")}</div>`)
      .join("");
    const matches = `<div class="matches">${links}</div>`;

    const evidence = Object.entries(h.evidence ?? {})
      .map(
        ([k, talents]) =>
          `<li><strong>${esc(HR.categories.get(k)?.name ?? k)}</strong>: ${talents.map((t) => `${esc(t.name)} <span class="note">(level ${t.level})</span>`).join(", ")}</li>`,
      )
      .join("");

    const playstyles = h.playstyles.filter((p) => PLAYSTYLES[p]).map((p) => `<span class="chip">${esc(PLAYSTYLES[p])}</span>`).join("");

    return `
      <p class="kicker">${esc(h.role)} · ${esc(h.franchise)}</p>
      <h2>${esc(h.name)}</h2>
      ${h.title ? `<p class="title">${esc(h.title)}</p>` : ""}
      ${h.description ? `<p>${esc(h.description)}</p>` : ""}
      <dl class="facts">
        ${h.health > 1 ? `<dt>Base health</dt><dd>${h.health.toLocaleString("en-US")}</dd>` : ""}
        ${h.releaseDate ? `<dt>Released</dt><dd>${esc(h.releaseDate)}</dd>` : ""}
      </dl>
      <h2 class="section">Matches</h2>
      <p class="note">${h.links.length} categories from game data. Select one to see every hero in it.</p>
      ${matches}
      <h3>Ratings</h3>
      <div class="bars">${ratings}</div>
      ${evidence ? `<h3>Talents behind the keywords</h3><ul class="evidence">${evidence}</ul>` : ""}
      <h3>Search tags</h3>
      <p class="note">Words the in-game hero search matches.</p>
      <div class="chips">${h.searchTags.map((t) => `<span class="chip">${esc(t)}</span>`).join("") || '<span class="note">None</span>'}</div>
      ${playstyles ? `<h3>Game AI hints</h3><p class="note">How the game's AI is told to play this hero.</p><div class="chips">${playstyles}</div>` : ""}
      <h3>Most alike</h3>
      <p class="note">Heroes sharing the most links.</p>
      <div class="chips">${alike(h).map((o) => chipFor(o.key)).join("")}</div>`;
  }

  function alike(hero) {
    const mine = hero.linkSet;
    return HR.data.heroes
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
    const heroes = c.heroes.map((id) => HR.heroes.get(`hero:${id}`));
    const byRole = d3.group(heroes, (h) => h.role);
    const roles = ROLE_ORDER.filter((r) => byRole.has(r));
    const isTalent = c.group === "Talent keyword";
    const list = roles
      .map((r) => {
        const hs = byRole.get(r).sort((a, b) => d3.ascending(a.name, b.name));
        if (!isTalent) return `<h3>${esc(r)}</h3><div class="chips">${hs.map((h) => chipFor(h.key)).join("")}</div>`;
        return `<h3>${esc(r)}</h3><ul class="evidence">${hs
          .map(
            (h) =>
              `<li>${chipFor(h.key)} ${(h.evidence?.[c.id] ?? []).map((t) => `${esc(t.name)} <span class="note">(${t.level})</span>`).join(", ")}</li>`,
          )
          .join("")}</ul>`;
      })
      .join("");
    return `
      <p class="kicker">${esc(c.group)}</p>
      <h2>${esc(c.name)}</h2>
      <p>${esc(c.source)}</p>
      <p class="note">${c.heroes.length} of ${HR.data.heroes.length} heroes.</p>
      ${list}`;
  }
})();
