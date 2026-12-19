"use strict";

// Ratings tab: damage (x) against survivability (y), colour is the role and size is utility.
// The ratings are whole numbers, so many heroes share a point; a force layout spreads them just
// enough that none hides another. The layout runs when the chart is drawn or its width changes,
// never for hover, selection or the role legend.

(function () {
  const { esc, slug } = HR;
  const M = { top: 14, right: 18, bottom: 46, left: 46 };

  let root, box, tip, svg, live;
  let hidden = new Set(); // roles
  let nodes = [];
  let tabStop = null;
  let size = { w: 0, h: 0 };
  let pts, hoverLab, selLab, plot;

  function mount(node, params) {
    root = node;
    root.innerHTML = `
      <div class="toolbar">
        <div class="legend" id="rt-legend" role="group" aria-label="Show roles">${HR.ROLE_ORDER.map(
          (r) =>
            `<button type="button" class="chip toggle role-chip" aria-pressed="true" data-role="${esc(r)}" style="--c:var(--r-${slug(r)})"><span class="dot"></span>${esc(r)}</button>`,
        ).join("")}</div>
        <p class="note">Damage and survivability are the game's own 1 to 10 ratings. Bubble size is utility.</p>
      </div>
      <div class="ratings-box" id="rt-box"></div>
      <p id="rt-live" class="visually-hidden" role="status"></p>`;
    box = root.querySelector("#rt-box");
    live = root.querySelector("#rt-live");
    tip = HR.tooltip(box);
    root.querySelector("#rt-legend").addEventListener("click", (e) => {
      const chip = e.target.closest("[data-role]");
      if (!chip) return;
      const r = chip.dataset.role;
      hidden.has(r) ? hidden.delete(r) : hidden.add(r);
      paintRoles();
      HR.syncUrl();
    });
    apply(params);
    HR.onWidth(box, draw);
  }

  function apply(params) {
    hidden = new Set((params.get("hide") ?? "").split(",").filter((r) => HR.ROLE_ORDER.includes(r)));
    if (svg) paintRoles();
    else for (const c of root.querySelectorAll("[data-role]")) c.setAttribute("aria-pressed", String(!hidden.has(c.dataset.role)));
  }

  function draw(w) {
    const k = Math.max(0.6, Math.min(1, w / 900));
    const height = Math.round(Math.max(340, Math.min(620, w * 0.62)));
    size = { w, h: height };
    const x = d3.scaleLinear([0.5, 10.5], [M.left, w - M.right]);
    const y = d3.scaleLinear([0.5, 10.5], [height - M.bottom, M.top]);
    const r = d3.scaleSqrt([1, 10], [4.5 * k, 12 * k]);

    nodes = HR.heroList.map((h) => ({ h, tx: x(h.ratings.damage), ty: y(h.ratings.survivability), r: r(h.ratings.utility) }));
    for (const n of nodes) {
      n.x = n.tx;
      n.y = n.ty;
    }
    const sim = d3
      .forceSimulation(nodes)
      .randomSource(d3.randomLcg(7))
      .force("x", d3.forceX((n) => n.tx).strength(0.4))
      .force("y", d3.forceY((n) => n.ty).strength(0.4))
      .force("collide", d3.forceCollide((n) => n.r + 0.8).iterations(4))
      .stop();
    for (let i = 0; i < 300; i++) sim.tick();
    for (const n of nodes) {
      n.x = Math.max(M.left - 6, Math.min(w - M.right + 6, n.x));
      n.y = Math.max(M.top - 4, Math.min(height - M.bottom + 4, n.y));
    }
    // Big bubbles first so the small ones stay on top.
    const drawn = [...nodes].sort((a, b) => b.r - a.r);

    // A redraw replaces the SVG, so remember which bubble had focus and give it back.
    const active = document.activeElement;
    const focusKey = active && box.contains(active) && active.__data__?.h ? active.__data__.h.key : null;
    box.querySelector("svg")?.remove();
    tabStop = null;
    svg = d3.select(box).append("svg").attr("class", "rt-svg").attr("width", w).attr("height", height).attr("viewBox", [0, 0, w, height]);
    const ticks = d3.range(1, 11);
    const grid = svg.append("g").attr("class", "rt-grid");
    grid.selectAll(".gx").data(ticks).join("line").attr("class", "gx").attr("x1", x).attr("x2", x).attr("y1", M.top).attr("y2", height - M.bottom);
    grid.selectAll(".gy").data(ticks).join("line").attr("class", "gy").attr("y1", y).attr("y2", y).attr("x1", M.left).attr("x2", w - M.right);
    const ax = svg.append("g").attr("class", "rt-axis");
    ax.selectAll(".tx").data(ticks).join("text").attr("x", x).attr("y", height - M.bottom + 16).attr("text-anchor", "middle").text((d) => d);
    ax.selectAll(".ty").data(ticks).join("text").attr("x", M.left - 10).attr("y", y).attr("dy", "0.32em").attr("text-anchor", "end").text((d) => d);
    ax.append("text").attr("class", "title").attr("x", (M.left + w - M.right) / 2).attr("y", height - 8).attr("text-anchor", "middle").text("Damage →");
    ax.append("text").attr("class", "title").attr("transform", `translate(12,${(M.top + height - M.bottom) / 2}) rotate(-90)`).attr("text-anchor", "middle").text("Survivability →");

    plot = svg.append("g");
    pts = plot
      .selectAll("circle")
      .data(drawn, (n) => n.h.key)
      .join("circle")
      .attr("class", (n) => `pt role-${slug(n.h.role)}`)
      .attr("cx", (n) => n.x)
      .attr("cy", (n) => n.y)
      .attr("r", (n) => n.r)
      .attr("tabindex", -1)
      .attr("role", "button")
      .attr("aria-label", (n) => `${n.h.name}, ${n.h.role}. Damage ${n.h.ratings.damage}, survivability ${n.h.ratings.survivability}, utility ${n.h.ratings.utility}`);
    selLab = svg.append("text").attr("class", "rt-label sel").attr("display", "none");
    hoverLab = svg.append("text").attr("class", "rt-label").attr("display", "none");

    svg.on("pointerover", (e) => {
      const c = e.target.closest(".pt");
      if (c) hover(c.__data__, e.clientX, e.clientY);
    });
    svg.on("pointermove", (e) => {
      const c = e.target.closest(".pt");
      if (c) tip.show(tipHtml(c.__data__.h), e.clientX, e.clientY);
    });
    svg.on("pointerout", (e) => {
      if (e.target.closest(".pt") && document.activeElement !== e.target) unhover();
    });
    svg.on("click", (e) => {
      const c = e.target.closest(".pt");
      if (c) HR.select(c.__data__.h.key === HR.selected ? null : c.__data__.h.key);
    });
    svg.on("focusin", (e) => {
      const c = e.target.closest(".pt");
      if (!c) return;
      const b = c.getBoundingClientRect();
      hover(c.__data__, b.left + b.width, b.top);
      live.textContent = c.getAttribute("aria-label");
    });
    svg.on("focusout", unhover);
    svg.on("keydown", onKey);

    paintRoles();
    if (focusKey && nodes.some((n) => n.h.key === focusKey && !hidden.has(n.h.role))) focusPoint(focusKey);
  }

  function tipHtml(h) {
    const r = h.ratings;
    return `<b>${esc(h.name)}</b> <span class="note">${esc(h.role)}</span><br>Damage ${r.damage} · Survivability ${r.survivability}<br>Utility ${r.utility} · Complexity ${r.complexity}`;
  }

  function place(label, n) {
    const left = n.x < 90;
    const right = n.x > size.w - 90;
    label
      .attr("display", null)
      .attr("x", left ? n.x - n.r : right ? n.x + n.r : n.x)
      .attr("y", n.y - n.r - 6)
      .attr("text-anchor", left ? "start" : right ? "end" : "middle")
      .text(n.h.name);
  }

  function hover(n, cx, cy) {
    place(hoverLab, n);
    tip.show(tipHtml(n.h), cx, cy);
  }

  function unhover() {
    hoverLab.attr("display", "none");
    tip.hide();
  }

  function paintRoles() {
    for (const c of root.querySelectorAll("[data-role]")) c.setAttribute("aria-pressed", String(!hidden.has(c.dataset.role)));
    if (!pts) return;
    pts.attr("display", (n) => (hidden.has(n.h.role) ? "none" : null));
    // One shown bubble stays in the tab order.
    if (!tabStop || hidden.has(tabStop.h.role)) {
      tabStop = nodes.find((n) => !hidden.has(n.h.role)) ?? null;
      pts.attr("tabindex", (n) => (n === tabStop ? 0 : -1));
    }
    markSelected();
  }

  function markSelected() {
    if (!pts) return;
    pts.classed("selected", (n) => n.h.key === HR.selected);
    const n = nodes.find((n) => n.h.key === HR.selected);
    if (n && !hidden.has(n.h.role)) place(selLab, n);
    else selLab.attr("display", "none");
  }

  // Arrow keys move to the nearest shown bubble in that direction; one bubble is in the tab order.
  function onKey(e) {
    const c = e.target.closest(".pt");
    if (!c) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      HR.select(c.__data__.h.key === HR.selected ? null : c.__data__.h.key);
      return;
    }
    const dir = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }[e.key];
    if (!dir) return;
    e.preventDefault();
    const from = c.__data__;
    let best = null;
    let bestScore = Infinity;
    for (const n of nodes) {
      if (n === from || hidden.has(n.h.role)) continue;
      const dx = n.x - from.x;
      const dy = n.y - from.y;
      const along = dx * dir[0] + dy * dir[1];
      if (along <= 0.5) continue;
      const across = Math.abs(dx * dir[1] - dy * dir[0]);
      const score = along + across * 2;
      if (score < bestScore) {
        bestScore = score;
        best = n;
      }
    }
    if (best) focusPoint(best.h.key);
  }

  function focusPoint(key) {
    tabStop = nodes.find((n) => n.h.key === key);
    pts.attr("tabindex", (n) => (n === tabStop ? 0 : -1));
    pts.filter((n) => n === tabStop).node().focus();
  }

  HR.views.ratings = {
    mount,
    apply,
    params: () => ({ hide: [...hidden].join(",") }),
    onSelect: markSelected,
  };
})();
