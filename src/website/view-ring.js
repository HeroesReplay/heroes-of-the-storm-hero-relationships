"use strict";

// Relationships tab: hierarchical edge bundling of heroes and the categories game data links them to.
// Rendering keeps the DOM small: every link is drawn once into a single <path>, and only the
// links of the hovered or selected name are drawn again on top, so hover touches ~30 nodes
// instead of restyling and re-ordering a thousand.

(function () {
  const { esc, GROUP_COLORS, ROLE_ORDER } = HR;
  const SIZE = 1000;
  const LABEL_SPACE = 150;
  const INNER = SIZE / 2 - LABEL_SPACE;
  const HERO_COLOR = "#9a6b3f";

  let root, chart;
  let visible = new Set();
  let leaves = new Map(); // key -> leaf of the current layout
  let hot = null;
  let lit = [];
  let litQ = []; // labels the quick pick query marks
  let drawn = false;

  function mount(node) {
    root = node;
    visible = new Set(HR.groups);
    root.innerHTML = `
      <div class="toolbar ring-bar">
        <p class="note">Hover a name to see its links, click it for details. Group chips hide or show a ring of categories.</p>
        <div id="groups" class="groups" role="group" aria-label="Show category groups">${HR.groups
          .map(
            (g) =>
              `<button type="button" class="chip" aria-pressed="true" data-group="${esc(g)}" style="--c:${GROUP_COLORS[g] ?? "#888"}"><span class="dot"></span>${esc(g)}</button>`,
          )
          .join("")}</div>
      </div>
      <div id="chart" class="chart" aria-busy="true"><p class="loading">Loading…</p></div>`;
    chart = root.querySelector("#chart");
    root.querySelector("#groups").addEventListener("click", (e) => {
      const chip = e.target.closest("[data-group]");
      if (!chip) return;
      const g = chip.dataset.group;
      visible.has(g) ? visible.delete(g) : visible.add(g);
      chip.setAttribute("aria-pressed", visible.has(g));
      render();
    });
    render();
  }

  function hierarchy() {
    const byRole = d3.group(HR.data.heroes, (h) => h.role);
    const roles = [...ROLE_ORDER.filter((r) => byRole.has(r)), ...[...byRole.keys()].filter((r) => !ROLE_ORDER.includes(r))];
    return {
      name: "",
      children: [
        ...roles.map((r) => ({
          name: r,
          group: "Heroes",
          children: byRole
            .get(r)
            .map((h) => ({ name: h.name, key: h.key, kind: "hero" }))
            .sort((a, b) => d3.ascending(a.name, b.name)),
        })),
        ...HR.groups
          .filter((g) => visible.has(g))
          .map((g) => ({
            name: g,
            group: g,
            children: HR.data.categories.filter((c) => c.group === g).map((c) => ({ name: c.name, key: c.id, kind: "cat", group: g })),
          })),
      ],
    };
  }

  function render() {
    const tree = d3.cluster().size([2 * Math.PI, INNER])(d3.hierarchy(hierarchy()));
    const all = tree.leaves();
    leaves = new Map(all.map((d) => [d.data.key, d]));

    const line = d3
      .lineRadial()
      .curve(d3.curveBundle.beta(0.85))
      .radius((d) => d.y)
      .angle((d) => d.x);

    for (const leaf of all) leaf.edges = [];
    const paths = [];
    for (const leaf of all) {
      if (leaf.data.kind !== "hero") continue;
      for (const key of HR.heroes.get(leaf.data.key).links) {
        const target = leaves.get(key);
        if (!target) continue;
        const d = line(leaf.path(target));
        paths.push(d);
        leaf.edges.push({ d, other: target, dir: "out" });
        target.edges.push({ d, other: leaf, dir: "in" });
      }
    }

    chart.removeAttribute("aria-busy");
    chart.innerHTML = "";
    lit = [];
    litQ = [];
    const svg = d3
      .select(chart)
      .append("svg")
      .attr("viewBox", [-SIZE / 2, -SIZE / 2, SIZE, SIZE])
      .attr("role", "img")
      .attr("aria-label", "Heroes linked to categories");
    svg.append("rect").attr("x", -SIZE / 2).attr("y", -SIZE / 2).attr("width", SIZE).attr("height", SIZE).attr("fill", "transparent");

    // Group arcs just inside the labels.
    const arc = d3.arc().innerRadius(INNER - 2).outerRadius(INNER + 2);
    const step = (2 * Math.PI) / all.length;
    svg
      .append("g")
      .selectAll("path")
      .data(tree.children)
      .join("path")
      .attr("class", "arc")
      .style("--c", (d) => GROUP_COLORS[d.data.group] ?? HERO_COLOR)
      .attr("d", (d) => {
        const xs = d.leaves().map((l) => l.x);
        return arc({ startAngle: d3.min(xs) - step * 0.4, endAngle: d3.max(xs) + step * 0.4 });
      })
      .append("title")
      .text((d) => (d.data.group === "Heroes" ? `${d.data.name} heroes` : d.data.name));

    svg.append("path").attr("class", "links-base").attr("d", paths.join(""));
    hot = svg.append("g").attr("class", "links-hot");

    svg
      .append("g")
      .attr("font-size", 11)
      .selectAll("text")
      .data(all)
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
      .on("pointerenter", (e, d) => HR.selected || highlight(d))
      .on("pointerleave", () => HR.selected || highlight(null))
      .on("focus", (e, d) => HR.selected || highlight(d))
      .on("click", (e, d) => {
        e.stopPropagation();
        HR.select(HR.selected === d.data.key ? null : d.data.key);
      })
      .on("keydown", (e, d) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          HR.select(d.data.key);
        }
      })
      .append("title")
      .text((d) => `${d.data.name}: ${d.edges.length} links`);

    svg.on("click", () => HR.select(null));
    drawn = true;

    // Keep the selection through a re-layout when it is still drawn.
    highlight(HR.selected ? leaves.get(HR.selected) : null);
    paintFilter();
  }

  function highlight(leaf) {
    for (const node of lit) node.classList.remove("on", "hit");
    lit = [];
    chart.classList.toggle("active", !!leaf);
    hot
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
    lit.push(leaf.text);
    for (const e of leaf.edges) {
      e.other.text.classList.add("hit");
      lit.push(e.other.text);
    }
  }

  // Marks the matching names and draws the links between matching heroes and the categories that
  // matched. Only classes and one group of paths change; the layout stays.
  function paintFilter() {
    if (!drawn) return;
    for (const node of litQ) node.classList.remove("match");
    litQ = [];
    const r = HR.pick?.result;
    const on = !!r && r.heroIds.size > 0;
    chart.classList.toggle("filtering", on);
    if (on) {
      const keys = [...[...r.heroIds].map((id) => `hero:${id}`), ...r.catIds];
      for (const key of keys) {
        const leaf = leaves.get(key);
        if (!leaf) continue;
        leaf.text.classList.add("match");
        litQ.push(leaf.text);
      }
    }
    drawFilterLinks();
  }

  function drawFilterLinks() {
    // A hovered or selected name owns the links.
    if (!hot || HR.selected || chart.classList.contains("active")) return;
    const paths = [];
    const r = HR.pick?.result;
    if (r) {
      for (const id of r.heroIds) {
        const leaf = leaves.get(`hero:${id}`);
        for (const e of leaf?.edges ?? []) if (r.catIds.has(e.other.data.key)) paths.push(e.d);
      }
    }
    hot
      .selectAll("path")
      .data(paths)
      .join("path")
      .attr("class", "out")
      .attr("d", (d) => d);
    chart.classList.toggle("linked", paths.length > 0);
  }

  function onSelect(key) {
    if (!drawn) return;
    if (key && HR.categories.has(key)) {
      const group = HR.categories.get(key).group;
      if (!visible.has(group)) {
        visible.add(group);
        root.querySelector(`[data-group="${CSS.escape(group)}"]`)?.setAttribute("aria-pressed", "true");
        render();
        return;
      }
    }
    highlight(key ? leaves.get(key) : null);
  }

  HR.views.relationships = {
    mount,
    apply() {},
    params: () => ({}),
    onSelect,
    onQuery: paintFilter,
  };
})();
