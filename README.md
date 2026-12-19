# Heroes of the Storm: Hero Relationships

A radial graph of every hero linked to their role, attack type, difficulty, franchise, resource, high ratings, crowd control, strengths, map play, style and talent keywords. Every link comes from the game's own data by a stated rule; nothing is assigned by opinion. Click a name for its details: title, description, ratings, the in-game search tags, the talents behind each talent keyword, the game AI's hints for the hero, and the heroes most alike.

## Data

`src/Heroes.Relationships` reads a [heroes-data2](https://github.com/HeroesToolChest/heroes-data2) snapshot (hero data and English game strings) and writes `src/website/data.json`:

```sh
dotnet run --project src/Heroes.Relationships/Heroes.Relationships -- <heroes-data2 folder> src/website/data.json
```

The folder can be an extracted release or any folder above `herodata_<build>.json`; the newest build is used. Or with Dagger, straight from a release:

```sh
dagger call heroes-data --dir src/Heroes.Relationships --version 2.57.1.98858 export --path src/website/data.json
```

### Rules

| Group | Rule |
| --- | --- |
| Role, Difficulty, Resource | The hero's expanded role, difficulty and energy type from the game strings. A resource only one hero spends is `Unique resource`. |
| Attack, Franchise | `isMelee` and `franchise` from the hero data. |
| Rating | An in-game rating of 7 or more out of 10. |
| Crowd control, Strength, Map, Style | A whole word or phrase in the hero's in-game search text (`Stun`, `Dive`, `Double Soak`...). |
| Talent keyword | A talent's text names it (`Unstoppable`, `Teleport`, `Taunt`...), or the talent is a quest. The details list each matching talent. |

A category with fewer than two heroes links nobody, so it is left out.

## Website

`src/website` is a static page (D3 7.9.0 from jsDelivr). Serve it with any static server, for example `npx http-server src/website`. A link such as `#hero:Xalatath` or `#Crowd control/Stun` opens with that name selected. GitHub Pages deploys it on every push to `main`.
