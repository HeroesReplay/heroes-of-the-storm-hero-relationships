# Heroes of the Storm: Hero Relationships

A radial graph of every hero linked to their role, attack type, difficulty, franchise, resource, high ratings, crowd control, strengths, map play, style and talent keywords. Every link comes from the game's own data by a stated rule; nothing is assigned by opinion. Click a name for its details: title, description, ratings, the in-game search tags, the talents behind each talent keyword, the game AI's hints for the hero, and the heroes most alike.

## Data

`src/Heroes.Relationships` reads a [heroes-data2](https://github.com/HeroesToolChest/heroes-data2) snapshot (hero data and English game strings) and writes `src/website/data.json`:

```sh
dotnet run --project src/Heroes.Relationships/Heroes.Relationships -- <heroes-data2 folder> src/website/data.json
```

The folder can be an extracted release or any folder above `herodata_<build>.json`; the newest build is used. It needs the .NET 11 SDK (`global.json` pins 11.0.101; `src/Heroes.Relationships/Heroes.Relationships.slnx` is the solution).

Or with [Dagger](https://dagger.io) (engine v1.0.0-beta.33, `dagger.json`), straight from a heroes-data2 release. `--version` is a heroes-data2 version (`2.57.1.98858` or `v2.57.1.98858`) and defaults to `latest`, the newest release:

```sh
dagger call heroes-data --dir src/Heroes.Relationships export --path src/website/data.json
dagger call heroes-data --dir src/Heroes.Relationships --version 2.57.1.98858 export --path src/website/data.json
dagger call resolve-version   # the version "latest" means right now
```

### Refreshing the data

The `Refresh hero data` workflow (`.github/workflows/refresh-data.yml`) runs every Monday and on demand from the Actions tab (optional `version` input, default latest). It runs the Dagger function and, when `src/website/data.json` changed, opens or updates a pull request named after the resolved version (`refresh/heroes-data2-<version>`). Merging it to `main` deploys the page. Prerequisite: Settings → Actions → General → "Allow GitHub Actions to create and approve pull requests" must be on.

### Rules

| Group | Rule |
| --- | --- |
| Role, Difficulty, Resource | The hero's expanded role, difficulty and energy type from the game strings. A resource only one hero spends is `Unique resource`. |
| Attack, Franchise | `isMelee` and `franchise` from the hero data. |
| Rating | An in-game rating of 7 or more out of 10. `High health` is the top quarter of heroes by base health (level 1 `life.amount`; 2260 or more on 2.57.1). |
| Crowd control, Strength, Map, Style | A whole word or phrase in the hero's in-game search text (`Stun`, `Dive`, `Double Soak`...). |
| Talent keyword | A talent's text names it (`Unstoppable`, `Teleport`, `Taunt`...), or the talent is a quest. The details list each matching talent. |

A category with fewer than two heroes links nobody, so it is left out.

## Website

`src/website` is a static page (D3 7.9.0 from jsDelivr). Serve it with any static server, for example `npx http-server src/website`. A link such as `#hero:Xalatath` or `#Crowd control/Stun` opens with that name selected. GitHub Pages deploys it on every push to `main`.

**Quick pick.** The box at the top (press `/` to focus it, Esc to clear) is for the few seconds of a hero select: type what you need (`tank stun`, `soak`, `cc root`, `healer`, `high health`) and the heroes that match every word are listed at once, then the ones that match most, with the graph marking them. Words match category names, heroes, roles and in-game search tags by their start (`stu` is Stun); player words such as `soak`, `cc`, `tanky` or `aoe` are mapped to categories by the table at the top of `src/website/quickpick.js`, which is the one place to add more. Each word's reading is shown, and a word that matches nothing is called out. `?q=tank%20stun` opens with a query.
