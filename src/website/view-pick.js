"use strict";

// Quick pick tab. Typing filters live: the words are read by quickpick.js and the results list sits
// under the input. The ring (Relationships tab) marks the same heroes through HR.onQuery.

(function () {
  const { el, esc, GROUP_COLORS } = HR;
  const EXAMPLES = ["tank stun", "soak", "healer", "cc root", "high health"];
  const pick = (HR.pick = { index: null, result: null, timer: 0, limit: { all: 24, some: 12 }, text: "" });
  let input;

  function mount() {
    input = el("search");
    pick.index = QuickPick.createIndex(HR.data);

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
        if (top) HR.select(top.key);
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
      if (res) HR.select(res.dataset.key);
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

    el("readings").addEventListener("click", (e) => {
      const example = e.target.closest("[data-q]");
      if (example) {
        input.value = example.dataset.q;
        runQuery(input.value);
        input.focus();
        return;
      }
      const target = e.target.closest("[data-key]");
      if (target) HR.select(target.dataset.key);
    });

    const q = new URLSearchParams(location.search).get("q");
    if (q) input.value = q;
    runQuery(input.value, false);
  }

  function runQuery(text, syncUrl = true) {
    const query = text.trim();
    if (query !== pick.text) pick.limit = { all: 24, some: 12 };
    pick.text = query;
    pick.result = query ? pick.index.search(query) : null;
    renderPick();
    HR.onQuery?.();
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

  HR.views.pick = {
    mount,
    params: () => ({}),
    apply() {},
    onSelect() {},
    focus(select = false) {
      input.focus();
      if (select) input.select();
    },
    hasText: () => !!input?.value,
    clear() {
      input.value = "";
      runQuery("");
      input.focus();
    },
  };
})();
