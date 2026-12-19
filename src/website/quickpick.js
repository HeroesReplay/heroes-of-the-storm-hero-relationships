"use strict";

// Quick pick: the words someone types in a hurry ("tank stun", "soak", "cc root", "healer") read
// against the graph's own categories, heroes, roles and in-game search tags. No DOM here, so the
// page and a Node check can run the same code.
//
// How a query is read:
//   1. It is split into words, and filler words ("i need a ...") are dropped.
//   2. Neighbouring words that name something together ("double soak", "high health", "li ming")
//      are read as one phrase, the longest first.
//   3. Each word or phrase is an exact reading when it equals a category, a group, a hero, a
//      synonym or an in-game search tag (a plural "s" is dropped once). Without one, it is read as
//      a prefix: the start of a category or one of its words, of a synonym, of a hero's name, then
//      of a search tag, so "stu" is Stun.
//   4. Words are AND-ed. A word that matches nothing is ignored and reported, never silent.
// The order of the heroes: the ones matching every word first, then the ones matching most.

(function (root) {
  // Player words and what they mean. One row: [words, categories]. A category is a category id from
  // data.json, or "group:<Group>" for every category in that group. Rows are the only place to edit
  // to teach the page a new word; ids that do not exist in data.json are skipped.
  const SYNONYMS = [
    ["soak, soaker, soaking, soaks", ["Map/Double soak", "Map/Offlaner"]],
    ["cc, hard cc, hardcc, disabler, lockdown, control", ["group:Crowd control"]],
    ["healer, healers, medic, heal, heals, healing", ["Role/Healer"]],
    // An exact role or category name means exactly that category: "support" is the 4 Support heroes,
    // not the healers too, and "hp" is the 23 heroes rated High health.
    ["support, supports, supp", ["Role/Support"]],
    ["health, hp, hitpoints, hit points, health pool, high health, high hp, high hitpoints", ["Rating/High health"]],
    // Colloquial words for "hard to kill" are broader: High health or High survivability.
    [
      "tanky, tankier, life, beefy, bulky, sturdy, durable, durability, survive, survivable, survival",
      ["Rating/High health", "Rating/High Survivability"],
    ],
    ["mobile, mobility, move, movement, fast, speed, speedy", ["Strength/Mobility"]],
    ["escape, escapes, escaping, flee", ["Strength/Escape"]],
    ["aoe, waveclear, waveclearer, wc, minions", ["Map/Wave clear"]],
    ["ranged, range, rng", ["Attack/Ranged"]],
    ["easy, simple, beginner, newbie, noob", ["Difficulty/Easy"]],
    ["damage, dmg, dps", ["Rating/High Damage"]],
    ["nuke, nuker", ["Strength/Burst"]],
    ["knockback, knockbacks, kb, pull, displacement, yank", ["Crowd control/Displace"]],
    ["invisible, invis, camo", ["Strength/Stealth"]],
    ["carry, adc, marksmen", ["Style/Marksman"]],
    ["engage, engager, initiator, initiate, frontline", ["Strength/Initiation"]],
    ["gank, ganking, ganks", ["Map/Ganker"]],
    ["roamer, roaming", ["Map/Roam"]],
    ["diver, diving", ["Strength/Dive"]],
    ["resurrect, res, rez", ["Talent keyword/Revive"]],
  ];

  // Groups a word may name as a whole ("crowd" is every crowd control). The others (Role, Map...)
  // would match nearly every hero.
  const GROUP_NAMES = ["Crowd control", "Strength", "Talent keyword"];

  // Words that carry no meaning in "I need a tank with stun".
  const FILLER = new Set(
    "a an and the or with who that can has have hero heroes need needs want i im me my some for to of is it in on any good best plus also".split(" "),
  );

  const MAX_PHRASE_WORDS = 3;
  const MIN_WORD = 2;
  const MIN_PREFIX = 3; // heroes, groups, synonyms and tags match by prefix from this length
  const MIN_TAG = 2; // a 2-character in-game tag (SC, OW, D3) matches only when typed whole

  const norm = (s) =>
    String(s ?? "")
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim();

  const synonymRows = SYNONYMS.map(([words, targets]) => ({
    keys: words.split(",").map(norm).filter(Boolean),
    targets,
  }));

  function createIndex(data) {
    const cats = data.categories.map((c) => {
      const name = norm(c.name);
      return { id: c.id, group: c.group, label: c.name, name, words: name.split(" "), heroes: new Set(c.heroes) };
    });
    const catById = new Map(cats.map((c) => [c.id, c]));

    const groups = [];
    for (const g of GROUP_NAMES) {
      const members = cats.filter((c) => c.group === g);
      if (!members.length) continue;
      const name = norm(g);
      groups.push({
        group: g,
        name,
        words: name.split(" "),
        heroes: new Set(members.flatMap((m) => [...m.heroes])),
        cats: members.map((m) => m.id),
      });
    }

    const heroes = data.heroes.map((h) => {
      const name = norm(h.name);
      return { id: h.id, label: h.name, name, words: name.split(" "), compact: name.replace(/ /g, "") };
    });

    // Search tags: every word the in-game search matches, minus noise.
    const tags = new Map();
    for (const h of data.heroes) {
      for (const raw of h.searchTags ?? []) {
        const t = norm(raw);
        if (t.length < MIN_TAG || /^\d+$/.test(t) || FILLER.has(t)) continue;
        if (!tags.has(t)) tags.set(t, { label: raw, heroes: new Set() });
        tags.get(t).heroes.add(h.id);
      }
    }

    const synonyms = [];
    for (const row of synonymRows) {
      const targets = [];
      for (const target of row.targets) {
        if (target.startsWith("group:")) {
          const g = target.slice(6);
          const members = cats.filter((c) => c.group === g);
          if (members.length) targets.push(groupReading(g, members));
        } else if (catById.has(target)) {
          targets.push(catReading(catById.get(target)));
        }
      }
      if (targets.length) for (const key of row.keys) synonyms.push({ key, targets });
    }

    function catReading(c) {
      return { kind: "cat", key: c.id, label: c.label, group: c.group, heroes: c.heroes, cats: [c.id] };
    }
    function groupReading(group, members) {
      return {
        kind: "group",
        key: null,
        label: `${group} (any)`,
        group,
        heroes: new Set(members.flatMap((m) => [...m.heroes])),
        cats: members.map((m) => m.id),
      };
    }
    const heroReading = (h) => ({ kind: "hero", key: `hero:${h.id}`, label: h.label, group: null, heroes: new Set([h.id]), cats: [] });
    const tagReading = (t) => ({ kind: "tag", key: null, label: `tag: ${t.label}`, group: null, heroes: t.heroes, cats: [] });

    // What a text is read as: the exact readings, else the prefix readings. A reading is dropped
    // when another with the same key or label is already there.
    function readingsFor(text) {
      let found = exact(text);
      if (!found.length && text.length > 3 && text.endsWith("s")) found = exact(text.slice(0, -1));
      return found.length ? found : prefix(text);
    }

    function collector() {
      const seen = new Map();
      const list = [];
      return {
        add(r) {
          const id = `${r.kind}|${r.key ?? r.label}`;
          if (seen.has(id)) return;
          seen.set(id, r);
          list.push(r);
        },
        list,
      };
    }

    function exact(t) {
      const out = collector();
      for (const s of synonyms) if (s.key === t) s.targets.forEach(out.add);
      for (const c of cats) if (c.name === t) out.add(catReading(c));
      for (const g of groups) if (g.name === t) out.add(groupReading(g.group, cats.filter((c) => c.group === g.group)));
      const compact = t.replace(/ /g, "");
      for (const h of heroes) {
        if (h.name === t || h.compact === compact || (!t.includes(" ") && t.length >= MIN_WORD && h.words.includes(t))) out.add(heroReading(h));
      }
      // A search tag only fills in when nothing else read the word ("Tank" is also a Siege Tank).
      const tag = tags.get(t);
      if (tag && !out.list.length) out.add(tagReading(tag));
      return qualify(out.list);
    }

    // A name read as a hero and as a category or group ("Diablo": the hero and the franchise) is
    // labelled with what each is, so the two readings are told apart.
    function qualify(list) {
      for (const h of list.filter((r) => r.kind === "hero")) {
        const twins = list.filter((r) => r.kind !== "hero" && norm(r.label.replace(/ (any)$/, "")) === norm(h.label));
        if (!twins.length) continue;
        h.label = `${h.label} (hero)`;
        for (const t of twins) t.label = `${t.label} (${(t.group ?? "category").toLowerCase()})`;
      }
      return list;
    }

    function prefix(t) {
      if (t.length < MIN_WORD) return [];
      const out = collector();
      for (const c of cats) if (c.name.startsWith(t) || c.words.some((w) => w.startsWith(t))) out.add(catReading(c));
      if (t.length >= MIN_PREFIX) {
        for (const g of groups) {
          if (g.name.startsWith(t) || g.words.some((w) => w.startsWith(t))) out.add(groupReading(g.group, cats.filter((c) => c.group === g.group)));
        }
      }
      // A synonym's start, a hero's name and a search tag only fill in when no category or group
      // read the text, so "stu" is Stun, not also Sturdy or Stukov.
      if (out.list.length || t.length < MIN_PREFIX) return out.list;
      for (const s of synonyms) if (s.key.startsWith(t)) s.targets.forEach(out.add);
      if (out.list.length) return out.list;
      const compact = t.replace(/ /g, "");
      for (const h of heroes) {
        if (h.name.startsWith(t) || h.words.some((w) => w.startsWith(t)) || h.compact.startsWith(compact)) out.add(heroReading(h));
      }
      if (out.list.length) return out.list;
      for (const [name, tag] of tags) if (name.startsWith(t)) out.add(tagReading(tag));
      return out.list;
    }

    function readUnits(query) {
      const words = norm(query).split(" ").filter(Boolean);
      const units = [];
      for (let i = 0; i < words.length; ) {
        let took = 0;
        for (let n = Math.min(MAX_PHRASE_WORDS, words.length - i); n >= 2 && !took; n--) {
          const phrase = words.slice(i, i + n).join(" ");
          const readings = readingsFor(phrase);
          if (readings.length) {
            units.push({ text: phrase, readings });
            took = n;
          }
        }
        if (!took) {
          const w = words[i];
          if (!FILLER.has(w)) {
            if (w.length >= MIN_WORD) units.push({ text: w, readings: readingsFor(w) });
            else units.push({ text: w, readings: [], short: true });
          }
          took = 1;
        }
        i += took;
      }
      return units;
    }

    const byId = new Map(data.heroes.map((h) => [h.id, h]));

    function search(query) {
      const units = readUnits(query);
      // A word that is a hero and a category too ("diablo healer") filters by the category when the
      // query has other category words; alone it keeps both, and the hero ranks first.
      for (const u of units) {
        if (!u.readings.some((r) => r.kind === "hero") || !u.readings.some((r) => r.kind === "cat" || r.kind === "group")) continue;
        const others = units.some((o) => o !== u && o.readings.some((r) => r.kind === "cat" || r.kind === "group"));
        if (others) u.readings = u.readings.filter((r) => r.kind !== "hero");
      }
      const resolved = units.filter((u) => u.readings.length);
      const ignored = units.filter((u) => !u.readings.length && !u.short).map((u) => u.text);
      const short = units.filter((u) => u.short).map((u) => u.text);
      const total = resolved.length;
      for (const u of resolved) u.heroes = new Set(u.readings.flatMap((r) => [...r.heroes]));

      const all = [];
      const some = [];
      const catIds = new Set();
      for (const u of resolved) for (const r of u.readings) r.cats.forEach((c) => catIds.add(c));
      for (const hero of data.heroes) {
        let count = 0;
        const matched = new Map(); // category id -> reading
        const extras = []; // hero-name and tag readings
        for (const u of resolved) {
          if (!u.heroes.has(hero.id)) continue;
          count++;
          for (const r of u.readings) {
            if (!r.heroes.has(hero.id)) continue;
            if (r.kind === "cat") {
              matched.set(r.key, r);
            } else if (r.kind === "group") {
              for (const id of r.cats) {
                if (catById.get(id).heroes.has(hero.id)) matched.set(id, catReading(catById.get(id)));
              }
            } else if (r.kind === "tag") {
              extras.push(r);
            }
          }
        }
        if (!count) continue;
        const entry = {
          id: hero.id,
          key: `hero:${hero.id}`,
          name: hero.name,
          role: hero.role,
          count,
          total,
          named: resolved.some((u) => u.readings.some((r) => r.kind === "hero" && r.heroes.has(hero.id))),
          cats: [...matched.values()].map((r) => ({ id: r.key, label: r.label, group: r.group })),
          tags: extras.map((r) => r.label),
        };
        (count === total ? all : some).push(entry);
      }
      const rank = (a, b) =>
        b.count - a.count || Number(b.named) - Number(a.named) || b.cats.length - a.cats.length || a.name.localeCompare(b.name);
      all.sort(rank);
      some.sort(rank);
      // heroIds are the heroes the graph marks: the ones matching every word, else only the ones
      // matching the most words (the list still shows every partial match).
      const marked = all.length ? all : some.filter((e) => e.count === some[0].count);
      return { query, units, resolved: total, ignored, short, all, some, heroIds: new Set(marked.map((e) => e.id)), catIds };
    }

    return { search, readingsFor };
  }

  const api = { SYNONYMS, GROUP_NAMES, createIndex };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.QuickPick = api;
})(typeof self !== "undefined" ? self : this);
