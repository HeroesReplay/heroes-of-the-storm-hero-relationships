"use strict";

// Heroes tab: every hero as a compact card grouped by role, with a name filter. Selecting a card
// opens what the hero matches in the details beside the list.

(function () {
  const { esc, norm } = HR;
  let root, input, list, status;
  let find = "";

  function mount(node, params) {
    root = node;
    root.innerHTML = `
      <div class="toolbar">
        <label class="find"><span class="visually-hidden">Filter heroes by name</span>
          <input type="search" id="hero-find" placeholder="Find a hero" autocomplete="off" autocapitalize="off" spellcheck="false" aria-controls="hero-list">
        </label>
        <p class="note" id="hero-status" role="status"></p>
      </div>
      <div id="hero-list" class="role-groups"></div>`;
    input = root.querySelector("input");
    list = root.querySelector("#hero-list");
    status = root.querySelector("#hero-status");
    input.addEventListener("input", () => {
      find = input.value;
      render();
      HR.syncUrl();
    });
    list.addEventListener("click", (e) => {
      const card = e.target.closest(".card");
      if (card) HR.select(card.dataset.key === HR.selected ? null : card.dataset.key);
    });
    apply(params);
    // A link that names a hero opens with its card in view.
    root.querySelector('.card[aria-pressed="true"]')?.scrollIntoView({ block: "center" });
  }

  function apply(params) {
    find = params.get("find") ?? "";
    if (input) input.value = find;
    render();
  }

  function render() {
    const q = norm(find);
    const heroes = q ? HR.heroList.filter((h) => norm(h.name).includes(q) || norm(h.title).includes(q) || norm(h.id).includes(q)) : HR.heroList;
    list.innerHTML = heroes.length ? HR.heroGroups(heroes) : `<p class="none">No hero matches “${esc(find.trim())}”.</p>`;
    status.textContent = q ? `${heroes.length} of ${HR.heroList.length} heroes` : `${HR.heroList.length} heroes`;
  }

  HR.views.heroes = {
    mount,
    apply,
    params: () => (find.trim() ? { find: find.trim() } : {}),
    onSelect: () => root && HR.markCards(root),
  };
})();
