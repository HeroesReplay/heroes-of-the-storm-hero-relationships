"use strict";

// Matrix tab: heroes (rows) by categories (columns), a filled cell where the hero links to the
// category. The grid is drawn once. Sorting only moves the rows, hovering only moves a few band
// rectangles, so nothing is laid out again for an interaction.
//
// The scroller holds four SVGs in a grid: the corner, the column headings (sticky on top), the hero
// names (sticky on the left) and the cells, so names and headings stay in view while it scrolls.

(function () {
  const { esc, GROUP_COLORS, slug } = HR;
  const CELL = 16;
  const GAP = 6; // between groups
  const NAME_W = 140;
  const GROUP_H = 22;
  const LABEL_H = 124;
  const HEAD_H = GROUP_H + LABEL_H;
  const MAX_LABEL = 19;

  let root, scroller, wrap, live, tip;
  let cols = []; // selected column ids, in click order
  let sortMode = "role";
  let only = false;
  let order = []; // heroes in row order (the visible ones)
  let posOf = new Map();
  let columns = []; // { id, cat, i, x, group }
  let colById = new Map();
  let colStarts = [];
  let width = 0;
  const cursor = { row: -1, col: -1 };
  let sel = {}; // d3 selections and elements

  const labelOf = (name) => (name.length > MAX_LABEL ? `${name.slice(0, MAX_LABEL - 1)}…` : name);

  function mount(node, params) {
    root = node;
    root.innerHTML = `
      <div class="toolbar matrix-bar">
        <label class="sel"><span>Order heroes by</span><select id="mx-sort"><option value="role">Role</option><option value="name">Name</option></select></label>
        <label class="check"><input type="checkbox" id="mx-only"> Only heroes with every selected column</label>
        <p class="note mx-hint" id="mx-hint">Click a column heading to bring the heroes with that category to the top. Click more headings to stack them.</p>
        <div class="chips" id="mx-chosen" aria-label="Selected columns"></div>
      </div>
      <div class="matrix-wrap">
        <div class="matrix-scroll" id="mx-scroll"></div>
      </div>
      <p id="mx-live" class="visually-hidden" role="status"></p>`;
    wrap = root.querySelector(".matrix-wrap");
    scroller = root.querySelector("#mx-scroll");
    live = root.querySelector("#mx-live");
    tip = HR.tooltip(wrap);

    // Columns: groups in reading order, a gap between groups.
    let x = 0;
    for (const g of HR.GROUP_ORDER.filter((g) => HR.groups.includes(g))) {
      for (const cat of HR.data.categories.filter((c) => c.group === g)) {
        const col = { id: cat.id, cat, i: columns.length, x, group: g };
        columns.push(col);
        colById.set(cat.id, col);
        x += CELL;
      }
      x += GAP;
    }
    width = x - GAP;
    colStarts = columns.map((c) => c.x);

    build();

    root.querySelector("#mx-sort").addEventListener("change", (e) => {
      sortMode = e.target.value;
      layout();
      HR.syncUrl();
    });
    root.querySelector("#mx-only").addEventListener("change", (e) => {
      only = e.target.checked;
      layout();
      HR.syncUrl();
    });
    root.querySelector("#mx-chosen").addEventListener("click", (e) => {
      const b = e.target.closest("[data-col]");
      if (b) toggleCol(b.dataset.col);
      else if (e.target.closest("[data-clear]")) setCols([]);
    });
    apply(params);
  }

  function build() {
    const n = HR.heroList.length;
    const grid = d3.select(scroller).append("div").attr("class", "mx-grid").style("grid-template-columns", `${NAME_W}px ${width}px`);

    // Corner.
    grid.append("svg").attr("class", "mx-corner").attr("width", NAME_W).attr("height", HEAD_H).attr("aria-hidden", "true");

    // Column headings.
    const head = grid.append("svg").attr("class", "mx-head").attr("width", width).attr("height", HEAD_H).attr("role", "group").attr("aria-label", "Categories: choose columns to sort by");
    const groups = d3.groups(columns, (c) => c.group);
    const gh = head.append("g");
    for (const [g, cs] of groups) {
      const x0 = cs[0].x;
      const w = cs.length * CELL;
      const gg = gh.append("g");
      gg.append("rect").attr("x", x0).attr("y", 0).attr("width", w).attr("height", GROUP_H - 3).attr("rx", 3).attr("fill", GROUP_COLORS[g]).attr("opacity", 0.22);
      gg.append("rect").attr("x", x0).attr("y", GROUP_H - 3).attr("width", w).attr("height", 3).attr("fill", GROUP_COLORS[g]);
      gg.append("text").attr("class", "mx-group").attr("x", x0 + w / 2).attr("y", 14).attr("text-anchor", "middle").text(g).append("title").text(g);
    }
    sel.headBand = head.append("rect").attr("class", "band").attr("y", GROUP_H).attr("width", CELL).attr("height", LABEL_H).attr("display", "none");
    sel.headSel = head.append("g");
    sel.heads = head
      .append("g")
      .selectAll("g")
      .data(columns)
      .join("g")
      .attr("class", "colhead")
      .attr("role", "button")
      .attr("aria-pressed", "false")
      .attr("aria-label", (c) => `${c.cat.name}, ${c.group}. ${c.cat.heroes.length} heroes. Sort by this column`)
      .attr("tabindex", (c) => (c.i === 0 ? 0 : -1))
      .attr("transform", (c) => `translate(${c.x + CELL / 2 + 4},${HEAD_H - 6}) rotate(-90)`);
    sel.heads.append("rect").attr("class", "hit").attr("x", -LABEL_H + 6).attr("y", -CELL / 2 - 4).attr("width", LABEL_H).attr("height", CELL);
    sel.heads.append("text").attr("class", "mx-col").attr("dy", "0.32em").text((c) => labelOf(c.cat.name));
    sel.heads.append("title").text((c) => `${c.cat.name} (${c.group}): ${c.cat.heroes.length} heroes`);
    head.on("click", (e) => {
      const g = e.target.closest(".colhead");
      if (g) toggleCol(g.__data__.id);
    });
    head.on("keydown", onHeadKey);
    head.on("pointermove", (e) => {
      const g = e.target.closest(".colhead");
      setCursor(-1, g ? g.__data__.i : -1, false);
    });
    head.on("pointerleave", () => setCursor(-1, -1, false));

    // Hero names.
    const names = grid.append("svg").attr("class", "mx-names").attr("width", NAME_W).attr("height", n * CELL).attr("role", "group").attr("aria-label", "Heroes");
    sel.nameBand = names.append("rect").attr("class", "band").attr("width", NAME_W).attr("height", CELL).attr("display", "none");
    sel.nameSel = names.append("rect").attr("class", "band current").attr("width", NAME_W).attr("height", CELL).attr("display", "none");
    sel.names = names
      .append("g")
      .selectAll("g")
      .data(HR.heroList, (h) => h.key)
      .join("g")
      .attr("class", (h) => `mx-name role-${slug(h.role)}`);
    sel.names.append("circle").attr("class", "rdot").attr("cx", 9).attr("cy", CELL / 2).attr("r", 3.5);
    sel.names.append("text").attr("class", "n").attr("x", 18).attr("y", CELL / 2).attr("dy", "0.34em").text((h) => h.name);
    sel.names.append("text").attr("class", "score").attr("x", NAME_W - 6).attr("y", CELL / 2).attr("dy", "0.34em").attr("text-anchor", "end");
    sel.names.append("title").text((h) => `${h.name}, ${h.role}`);
    names.on("click", (e) => {
      const g = e.target.closest(".mx-name");
      if (g) HR.select(g.__data__.key === HR.selected ? null : g.__data__.key);
    });
    names.on("pointermove", (e) => {
      const g = e.target.closest(".mx-name");
      setCursor(g ? posOf.get(g.__data__.key) : -1, -1, false);
    });
    names.on("pointerleave", () => setCursor(-1, -1, false));

    // Cells.
    const body = grid
      .append("svg")
      .attr("class", "mx-body")
      .attr("width", width)
      .attr("height", n * CELL)
      .attr("tabindex", 0)
      .attr("role", "application")
      .attr("aria-label", "Matrix of heroes and categories. Arrow keys move, Enter opens the hero, Space sorts by the column.");
    sel.body = body;
    body.append("g").selectAll("rect").data(d3.range(Math.ceil(n / 2))).join("rect").attr("class", "stripe").attr("x", 0).attr("y", (i) => (i * 2 + 1) * CELL).attr("width", width).attr("height", CELL);
    // Group separators.
    body
      .append("g")
      .selectAll("rect")
      .data(groups.slice(1))
      .join("rect")
      .attr("class", "sep")
      .attr("x", ([, cs]) => cs[0].x - GAP)
      .attr("width", GAP)
      .attr("y", 0)
      .attr("height", n * CELL);
    sel.selCols = body.append("g");
    sel.rowBand = body.append("rect").attr("class", "band").attr("width", width).attr("height", CELL).attr("display", "none");
    sel.rowSel = body.append("rect").attr("class", "band current").attr("width", width).attr("height", CELL).attr("display", "none");
    sel.colBand = body.append("rect").attr("class", "band").attr("width", CELL).attr("height", n * CELL).attr("display", "none");
    sel.rows = body
      .append("g")
      .selectAll("g")
      .data(HR.heroList, (h) => h.key)
      .join("g")
      .attr("class", "mx-row");
    sel.rows.each(function (h) {
      d3.select(this)
        .selectAll("rect")
        .data(h.links.filter((id) => colById.has(id)).map((id) => colById.get(id)))
        .join("rect")
        .attr("class", "cell")
        .attr("x", (c) => c.x + 2)
        .attr("y", 2)
        .attr("width", CELL - 4)
        .attr("height", CELL - 4)
        .attr("rx", 3)
        .attr("fill", (c) => GROUP_COLORS[c.group]);
    });
    sel.ring = body.append("rect").attr("class", "cellring").attr("width", CELL).attr("height", CELL).attr("rx", 3).attr("display", "none");

    body.on("pointermove", (e) => {
      const [x, y] = d3.pointer(e, body.node());
      const col = colAt(x);
      const row = Math.floor(y / CELL);
      setCursor(row < order.length ? row : -1, col, true, e.clientX, e.clientY);
    });
    body.on("pointerleave", () => {
      if (document.activeElement !== body.node()) setCursor(-1, -1, false);
    });
    body.on("click", (e) => {
      const y = d3.pointer(e, body.node())[1];
      const h = order[Math.floor(y / CELL)];
      if (h) HR.select(h.key === HR.selected ? null : h.key);
    });
    body.on("keydown", onBodyKey);
    body.on("blur", () => setCursor(-1, -1, false));
  }

  function colAt(x) {
    let i = d3.bisect(colStarts, x) - 1;
    if (i < 0) return -1;
    return x < colStarts[i] + CELL ? i : -1;
  }

  // Moves the hover/focus bands. Only a few attributes change.
  function setCursor(row, col, tipOn = false, cx = 0, cy = 0) {
    cursor.row = row;
    cursor.col = col;
    const hasRow = row >= 0 && row < order.length;
    sel.rowBand.attr("display", hasRow ? null : "none").attr("y", row * CELL);
    sel.nameBand.attr("display", hasRow ? null : "none").attr("y", row * CELL);
    sel.colBand.attr("display", col >= 0 ? null : "none").attr("x", col >= 0 ? columns[col].x : 0);
    sel.headBand.attr("display", col >= 0 ? null : "none").attr("x", col >= 0 ? columns[col].x : 0);
    sel.ring.attr("display", hasRow && col >= 0 ? null : "none");
    if (hasRow && col >= 0) sel.ring.attr("x", columns[col].x).attr("y", row * CELL);
    if (tipOn && hasRow && col >= 0) tip.show(cellTip(order[row], columns[col]), cx, cy);
    else tip.hide();
  }

  function cellTip(h, col) {
    const linked = h.linkSet.has(col.id);
    const talents = h.evidence?.[col.id];
    const extra = talents ? `<br>${talents.map((t) => `${esc(t.name)} <span class="note">(level ${t.level})</span>`).join("<br>")}` : "";
    return `<b>${esc(h.name)}</b> · ${esc(col.cat.name)}<br><span class="note">${esc(col.group)}</span> · ${linked ? "yes" : "no"}${linked ? extra : ""}`;
  }

  function announce(h, col) {
    live.textContent = `${h.name}, ${col.cat.name}: ${h.linkSet.has(col.id) ? "yes" : "no"}`;
  }

  function onBodyKey(e) {
    const rows = order.length;
    if (!rows) return;
    let { row, col } = cursor;
    const k = e.key;
    if (k === "Enter" || k === " ") {
      if (row < 0) return;
      e.preventDefault();
      if (k === "Enter" || col < 0) HR.select(order[row].key);
      else toggleCol(columns[col].id);
      return;
    }
    if (row < 0 || col < 0) {
      if (!["ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight", "Home", "End"].includes(k)) return;
      row = Math.max(0, row);
      col = Math.max(0, col);
    } else if (k === "ArrowDown") row = Math.min(rows - 1, row + 1);
    else if (k === "ArrowUp") row = Math.max(0, row - 1);
    else if (k === "ArrowRight") col = Math.min(columns.length - 1, col + 1);
    else if (k === "ArrowLeft") col = Math.max(0, col - 1);
    else if (k === "Home") col = 0;
    else if (k === "End") col = columns.length - 1;
    else if (k === "PageDown") row = Math.min(rows - 1, row + 10);
    else if (k === "PageUp") row = Math.max(0, row - 10);
    else return;
    e.preventDefault();
    const rect = sel.body.node().getBoundingClientRect();
    revealCell(row, col);
    setCursor(row, col, true, rect.left + columns[col].x + CELL, rect.top + row * CELL);
    announce(order[row], columns[col]);
  }

  // Scrolls so the cell is clear of the sticky names and headings.
  function revealCell(row, col) {
    revealCol(col);
    const y = row * CELL;
    const viewH = scroller.clientHeight - HEAD_H;
    if (y < scroller.scrollTop) scroller.scrollTop = y - 4;
    else if (y + CELL > scroller.scrollTop + viewH) scroller.scrollTop = y + CELL - viewH + 4;
  }

  // Scrolls sideways so the column is clear of the sticky name column.
  function revealCol(col) {
    const x = columns[col].x;
    const viewW = scroller.clientWidth - NAME_W;
    if (x < scroller.scrollLeft) scroller.scrollLeft = Math.max(0, x - 8);
    else if (x + CELL > scroller.scrollLeft + viewW) scroller.scrollLeft = x + CELL - viewW + 8;
  }

  function onHeadKey(e) {
    const g = e.target.closest(".colhead");
    if (!g) return;
    const i = g.__data__.i;
    let next = i;
    if (e.key === "ArrowRight") next = Math.min(columns.length - 1, i + 1);
    else if (e.key === "ArrowLeft") next = Math.max(0, i - 1);
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = columns.length - 1;
    else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      toggleCol(g.__data__.id);
      return;
    } else return;
    e.preventDefault();
    sel.heads.attr("tabindex", (c) => (c.i === next ? 0 : -1));
    sel.heads.filter((c) => c.i === next).node().focus({ preventScroll: true });
    revealCol(next);
  }

  function toggleCol(id) {
    if (!colById.has(id)) return;
    setCols(cols.includes(id) ? cols.filter((c) => c !== id) : [...cols, id]);
  }

  function setCols(next) {
    cols = next;
    if (!cols.length) only = false;
    layout();
    HR.syncUrl();
  }

  // Rows move, columns light up. The cells themselves are never redrawn.
  function layout() {
    const base = sortMode === "name" ? [...HR.heroList].sort((a, b) => a.name.localeCompare(b.name)) : HR.heroList;
    const score = (h) => cols.reduce((n, id) => n + (h.linkSet.has(id) ? 1 : 0), 0);
    const scored = base.map((h) => ({ h, s: score(h) }));
    if (cols.length) scored.sort((a, b) => b.s - a.s);
    const list = only && cols.length ? scored.filter((x) => x.s === cols.length) : scored;
    order = list.map((x) => x.h);
    posOf = new Map(order.map((h, i) => [h.key, i]));
    const scores = new Map(list.map((x) => [x.h.key, x.s]));

    const place = (s) =>
      s
        .attr("display", (h) => (posOf.has(h.key) ? null : "none"))
        .attr("transform", (h) => `translate(0,${(posOf.get(h.key) ?? 0) * CELL})`);
    place(sel.rows);
    place(sel.names);
    sel.names.select(".score").text((h) => (cols.length > 1 && posOf.has(h.key) ? `${scores.get(h.key)}/${cols.length}` : ""));

    const H = Math.max(order.length, 1) * CELL;
    scroller.querySelector(".mx-names").setAttribute("height", H);
    sel.body.attr("height", H);
    sel.body.selectAll(".stripe").attr("display", (_, i) => ((i * 2 + 1) * CELL < H ? null : "none"));
    sel.body.selectAll(".sep").attr("height", H);
    sel.colBand.attr("height", H);

    sel.selCols
      .selectAll("rect")
      .data(cols.map((id) => colById.get(id)))
      .join("rect")
      .attr("class", "selcol")
      .attr("x", (c) => c.x)
      .attr("y", 0)
      .attr("width", CELL)
      .attr("height", H);
    sel.headSel
      .selectAll("rect")
      .data(cols.map((id) => colById.get(id)))
      .join("rect")
      .attr("class", "selcol")
      .attr("x", (c) => c.x)
      .attr("y", GROUP_H)
      .attr("width", CELL)
      .attr("height", LABEL_H);
    sel.heads.attr("aria-pressed", (c) => String(cols.includes(c.id))).classed("on", (c) => cols.includes(c.id));

    root.querySelector("#mx-chosen").innerHTML = cols.length
      ? `${cols.map((id) => `<button type="button" class="chip link" data-col="${esc(id)}" style="--c:${GROUP_COLORS[colById.get(id).group]}" aria-label="Remove ${esc(colById.get(id).cat.name)}"><span class="dot"></span>${esc(colById.get(id).cat.name)} ×</button>`).join("")}<button type="button" class="more" data-clear>Clear</button>`
      : "";
    root.querySelector("#mx-hint").hidden = cols.length > 0;
    root.querySelector("#mx-sort").value = sortMode;
    root.querySelector("#mx-only").checked = only;
    root.querySelector("#mx-only").disabled = !cols.length;
    markSelected();
    setCursor(-1, -1, false);
  }

  function markSelected() {
    const pos = HR.selected ? posOf.get(HR.selected) : undefined;
    sel.rowSel.attr("display", pos === undefined ? "none" : null).attr("y", (pos ?? 0) * CELL);
    sel.nameSel.attr("display", pos === undefined ? "none" : null).attr("y", (pos ?? 0) * CELL);
    sel.names.classed("selected", (h) => h.key === HR.selected);
  }

  function apply(params) {
    cols = params.getAll("cols").filter((id) => colById.has(id));
    sortMode = params.get("sort") === "name" ? "name" : "role";
    only = params.get("only") === "1" && cols.length > 0;
    layout();
  }

  HR.views.matrix = {
    mount,
    apply,
    params: () => ({ cols, sort: sortMode === "name" ? "name" : "", only: only ? "1" : "" }),
    onSelect: () => root && sel.rowSel && markSelected(),
  };
})();
