using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

// Reads a heroes-data2 snapshot (https://github.com/HeroesToolChest/heroes-data2) and writes
// the graph the website draws: one entry per hero with its details, and one per category
// with the heroes it links to. Every link comes from game data by a rule stated in the
// category's "source"; nothing is assigned by opinion.
//
// Usage: Heroes.Relationships <heroes-data2 folder> <output data.json>
// The folder can be an extracted release or any folder above herodata_<build>.json; the
// newest build found is used.

if (args.Length != 2)
{
    Console.Error.WriteLine("Usage: Heroes.Relationships <heroes-data2 folder> <output data.json>");
    return 2;
}

var snapshot = Snapshot.Find(args[0]);
var graph = Graph.Build(snapshot);
var json = JsonSerializer.Serialize(graph, Graph.JsonOptions);
File.WriteAllText(args[1], json);

Console.WriteLine(
    $"Build {snapshot.Version}: {graph.Heroes.Count} heroes, {graph.Categories.Count} categories, "
        + $"{graph.Heroes.Sum(h => h.Links.Count)} links -> {Path.GetFullPath(args[1])}"
);
foreach (var empty in Graph.Definitions.Where(d => graph.Categories.All(c => c.Id != d.Id)))
    Console.WriteLine($"  {empty.Id}: fewer than 2 heroes, left out");
return 0;

sealed record Snapshot(string Version, JsonObject Heroes, JsonObject Strings)
{
    public static Snapshot Find(string folder)
    {
        var heroFile =
            Directory
                .EnumerateFiles(folder, "herodata_*.json", SearchOption.AllDirectories)
                .Where(f => !f.Contains("localized", StringComparison.OrdinalIgnoreCase))
                .OrderByDescending(BuildOf)
                .FirstOrDefault()
            ?? throw new FileNotFoundException($"No herodata_<build>.json under {folder}.");
        var build = BuildOf(heroFile);
        var stringsFile =
            Directory
                .EnumerateFiles(folder, $"gamestrings_{build}_enus.json", SearchOption.AllDirectories)
                .FirstOrDefault()
            ?? throw new FileNotFoundException($"No gamestrings_{build}_enus.json under {folder}.");

        var heroes = Load(heroFile);
        var version = heroes["meta"]?["heroesVersion"]?.GetValue<string>() ?? build.ToString();
        return new Snapshot(version, heroes["items"]!.AsObject(), Load(stringsFile)["items"]!.AsObject());
    }

    static int BuildOf(string file) =>
        int.Parse(Regex.Match(Path.GetFileNameWithoutExtension(file), @"_(\d+)").Groups[1].Value);

    static JsonObject Load(string file) => JsonNode.Parse(File.ReadAllText(file))!.AsObject();

    public string? HeroString(string field, string heroId) =>
        Strings["hero"]?[field]?[heroId]?.GetValue<string>();

    public string? TalentString(string field, string linkId) =>
        Strings["talent"]?[field]?[linkId]?.GetValue<string>();
}

sealed record Category(string Id, string Group, string Name, string Source, List<string> Heroes);

sealed record Rating(int Complexity, int Damage, int Survivability, int Utility);

sealed record TalentMatch(string Name, int Level);

sealed record Hero(
    string Id,
    string Name,
    string? Title,
    string? Description,
    string Role,
    string Attack,
    string Difficulty,
    string Franchise,
    string Energy,
    string? ReleaseDate,
    Rating Ratings,
    int Health,
    List<string> SearchTags,
    List<string> Playstyles,
    List<string> Links,
    Dictionary<string, List<TalentMatch>> Evidence
);

sealed record Graph(string GameVersion, List<Hero> Heroes, List<Category> Categories)
{
    public static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        DefaultIgnoreCondition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull,
        Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
    };

    /// <summary>A category a hero can link to, and the rule that links it.</summary>
    public sealed record Definition(string Id, string Group, string Name, string Source, Func<Facts, bool> Rule);

    /// <summary>What the rules read about one hero.</summary>
    public sealed record Facts(Hero Hero, HashSet<string> SearchWords, string SearchText, List<(TalentMatch Talent, string Text)> Talents)
    {
        public bool Searches(string phrase) =>
            phrase.Contains(' ')
                ? Regex.IsMatch(SearchText, $@"(^|\s){Regex.Escape(phrase)}(\s|$)", RegexOptions.IgnoreCase)
                : SearchWords.Contains(phrase);

        public IEnumerable<TalentMatch> TalentsMatching(Regex pattern) =>
            Talents.Where(t => pattern.IsMatch(t.Text)).Select(t => t.Talent);
    }

    static Definition Field(string group, string name, string source, Func<Hero, bool> rule) =>
        new($"{group}/{name}", group, name, source, f => rule(f.Hero));

    static Definition Search(string group, string name, params string[] phrases) =>
        new(
            $"{group}/{name}",
            group,
            name,
            $"Search tag: {string.Join(" or ", phrases.Select(p => $"\"{p}\""))} in the hero's in-game search text.",
            f => phrases.Any(f.Searches)
        );

    static readonly Dictionary<string, Regex> TalentPatterns = new();

    static Definition Talent(string name, string source, string pattern)
    {
        var id = $"Talent keyword/{name}";
        TalentPatterns[id] = new Regex(pattern, RegexOptions.IgnoreCase | RegexOptions.Compiled);
        return new(id, "Talent keyword", name, source, f => f.TalentsMatching(TalentPatterns[id]).Any());
    }

    static Definition RatingLevel(string stat, Func<Rating, int> value)
    {
        return new($"Rating/High {stat}", "Rating", $"High {stat.ToLowerInvariant()}", $"In-game {stat.ToLowerInvariant()} rating of 7 or more (out of 10).", f => value(f.Hero.Ratings) >= 7);
    }

    public static readonly Definition[] Definitions =
    [
        .. new[] { "Tank", "Bruiser", "Healer", "Support", "Ranged Assassin", "Melee Assassin" }.Select(r =>
            Field("Role", r, "The hero's role in the game's hero collection.", h => h.Role == r)
        ),
        Field("Attack", "Melee", "Basic attacks are melee.", h => h.Attack == "Melee"),
        Field("Attack", "Ranged", "Basic attacks are ranged.", h => h.Attack == "Ranged"),
        .. new[] { "Easy", "Medium", "Hard", "Very Hard" }.Select(d =>
            Field("Difficulty", d, "The hero's difficulty in the game's hero collection.", h => h.Difficulty == d)
        ),
        .. new[] { "Warcraft", "StarCraft", "Diablo", "Overwatch", "Nexus" }.Select(fr =>
            Field("Franchise", fr, "The universe the hero comes from.", h => h.Franchise == fr)
        ),
        RatingLevel("Damage", r => r.Damage),
        RatingLevel("Survivability", r => r.Survivability),
        RatingLevel("Utility", r => r.Utility),
        RatingLevel("Complexity", r => r.Complexity),
        Search("Crowd control", "Stun", "Stun"),
        Search("Crowd control", "Root", "Root"),
        Search("Crowd control", "Slow", "Slow"),
        Search("Crowd control", "Displace", "Displace"),
        Search("Crowd control", "Silence", "Silence"),
        Search("Crowd control", "Blind", "Blind"),
        Search("Crowd control", "Sleep", "Sleep"),
        Search("Crowd control", "Polymorph", "Polymorph"),
        Search("Crowd control", "Time stop", "Time Stop"),
        Search("Crowd control", "Disable", "Disable"),
        Search("Strength", "Burst", "Burst"),
        Search("Strength", "Sustain", "Sustain"),
        Search("Strength", "Dive", "Dive"),
        Search("Strength", "Initiation", "Initiation"),
        Search("Strength", "Escape", "Escape"),
        Search("Strength", "Mobility", "Mobility", "Mobile"),
        Search("Strength", "Stealth", "Stealth", "Cloak"),
        Search("Strength", "Shields", "Shields"),
        Search("Strength", "Global", "Global"),
        Search("Map", "Offlaner", "Offlaner"),
        Search("Map", "Double soak", "Double Soak"),
        Search("Map", "Push", "Push"),
        Search("Map", "Siege", "Siege"),
        Search("Map", "Wave clear", "Clear"),
        Search("Map", "Camps", "Camps"),
        Search("Map", "Ganker", "Ganker", "Gank"),
        Search("Map", "Roam", "Roam"),
        Search("Style", "Mage", "Mage"),
        Search("Style", "Marksman", "Marksman"),
        Search("Style", "Summoner", "Summoner"),
        Search("Style", "Artillery", "Artillery"),
        Talent("Quest", "Has a quest talent.", @"\[quest\]"),
        Talent("Unstoppable", "A talent's text names Unstoppable.", @"\bUnstoppable\b"),
        Talent("Stasis", "A talent's text names Stasis.", @"\bStasis\b"),
        Talent("Teleport", "A talent's text names Teleport.", @"\bTeleport"),
        Talent("Taunt", "A talent's text names Taunt.", @"\bTaunt"),
        Talent("Revive", "A talent's text names Revive or Resurrect.", @"\b(Revive|Resurrect)"),
        Talent("Cooldown reset on takedown", "A talent's text resets a cooldown on a Takedown.", @"Takedown.{0,80}\breset|\breset.{0,80}Takedown"),
        Talent("Stored charges", "A talent's text stores charges.", @"\bstores? up to \d+ charges|\bcharges? stored|\bstore[sd]? .{0,20}charges"),
        Talent("Mercenary bribe", "A talent's text names Bribe.", @"\bBribe"),
        Talent("Gambit", "A talent's text names Gambit (a bonus lost on death).", @"\bGambit\b"),
        Talent("Cleanse", "A talent's text removes Stuns, Roots and Slows.", @"\b(Cleanse|removes? all Stuns|removing all (Stuns|disabling))"),
    ];

    static string FranchiseName(string? raw) =>
        raw switch
        {
            "Starcraft" => "StarCraft",
            "Classic" or "Nexus" or null => "Nexus",
            _ => raw,
        };

    /// <summary>A category with fewer heroes relates nobody, so it is left out.</summary>
    const int MinimumHeroes = 2;

    static readonly Regex Markup =new("<[^>]+>|~~[^~]*~~", RegexOptions.Compiled);

    public static Graph Build(Snapshot snapshot)
    {
        var facts = new List<Facts>();
        foreach (var (heroId, node) in snapshot.Heroes)
        {
            var data = node!.AsObject();
            var ratings = data["ratings"];
            var searchText = snapshot.HeroString("searchText", heroId) ?? "";
            var talents = new List<(TalentMatch, string)>();
            foreach (var (level, list) in data["talents"]?.AsObject() ?? [])
            foreach (var t in list!.AsArray())
            {
                var linkId = t!["linkId"]!.GetValue<string>();
                var name = snapshot.TalentString("name", linkId) ?? t["talentId"]!.GetValue<string>();
                var text = Markup.Replace(snapshot.TalentString("fullText", linkId) ?? "", " ");
                var tier = int.Parse(Regex.Match(level, @"\d+").Value);
                var flags = (t["isQuest"]?.GetValue<bool>() == true ? " [quest]" : "")
;
                talents.Add((new TalentMatch(name, tier), text + flags));
            }

            var hero = new Hero(
                Id: heroId,
                Name: snapshot.HeroString("name", heroId) ?? heroId,
                Title: snapshot.HeroString("title", heroId),
                Description: snapshot.HeroString("description", heroId),
                Role: snapshot.HeroString("expandedRole", heroId) ?? "Unknown",
                Attack: data["isMelee"]?.GetValue<bool>() == true ? "Melee" : "Ranged",
                Difficulty: snapshot.HeroString("difficulty", heroId) ?? "Unknown",
                Franchise: FranchiseName(data["franchise"]?.GetValue<string>()),
                Energy: snapshot.HeroString("energyType", heroId) ?? "None",
                ReleaseDate: data["releaseDate"]?.GetValue<string>(),
                Ratings: new Rating(
                    ratings?["complexity"]?.GetValue<int>() ?? 0,
                    ratings?["damage"]?.GetValue<int>() ?? 0,
                    ratings?["survivability"]?.GetValue<int>() ?? 0,
                    ratings?["utility"]?.GetValue<int>() ?? 0
                ),
                Health: data["life"]?["amount"]?.GetValue<double>() is { } life ? (int)Math.Round(life) : 0,
                SearchTags: searchText.Split(' ', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).Distinct().ToList(),
                Playstyles: data["playstyles"]?.AsArray().Select(p => p!.GetValue<string>()).ToList() ?? [],
                Links: [],
                Evidence: []
            );
            facts.Add(new Facts(hero, hero.SearchTags.ToHashSet(StringComparer.OrdinalIgnoreCase), searchText, talents));
        }

        var categories = new List<Category>();
        // A resource only one hero spends links to nothing else, so those share one category.
        var shared = facts.GroupBy(f => f.Hero.Energy).Where(g => g.Count() >= MinimumHeroes).Select(g => g.Key).ToHashSet();
        var resources = shared
            .Order()
            .Select(e =>
                e == "None"
                    ? Field("Resource", "No resource", "The hero's abilities cost nothing.", h => h.Energy == e)
                    : Field("Resource", e, "The resource the hero's abilities spend.", h => h.Energy == e)
            )
            .Append(Field("Resource", "Unique resource", "A resource no other hero spends (Fury, Brew, Scrap...).", h => !shared.Contains(h.Energy)));

        // High health: the top quarter of heroes by base health (level 1 life from the hero data).
        // Ties at the threshold are all in, so the category can hold a few more than a quarter.
        var healths = facts.Select(f => f.Hero.Health).OrderByDescending(h => h).ToList();
        var healthThreshold = healths[(int)Math.Ceiling(healths.Count / 4.0) - 1];
        var highHealth = Field(
            "Rating",
            "High health",
            $"Base health of {healthThreshold} or more at level 1: the top quarter of {healths.Count} heroes by life in the hero data.",
            h => h.Health >= healthThreshold
        );
        var ordered = Definitions.Concat(resources).ToList();
        ordered.Insert(ordered.FindLastIndex(d => d.Group == "Rating") + 1, highHealth);
        Console.WriteLine($"High health threshold: {healthThreshold}");

        foreach (var definition in ordered)
        {
            var linked = facts.Where(definition.Rule).ToList();
            if (linked.Count < MinimumHeroes)
                continue;
            categories.Add(new Category(definition.Id, definition.Group, definition.Name, definition.Source, linked.Select(f => f.Hero.Id).Order().ToList()));
            foreach (var f in linked)
            {
                f.Hero.Links.Add(definition.Id);
                if (TalentPatterns.TryGetValue(definition.Id, out var pattern))
                    f.Hero.Evidence[definition.Id] = f.TalentsMatching(pattern).Distinct().ToList();
            }
        }

        foreach (var f in facts)
        {
            if (!f.Hero.Links.Any(l => l.StartsWith("Role/")))
                Console.Error.WriteLine($"  {f.Hero.Name}: role \"{f.Hero.Role}\" has no category");
            if (!f.Hero.Links.Any(l => l.StartsWith("Resource/")))
                Console.Error.WriteLine($"  {f.Hero.Name}: resource \"{f.Hero.Energy}\" has no category");
            if (!f.Hero.Links.Any(l => l.StartsWith("Franchise/")))
                Console.Error.WriteLine($"  {f.Hero.Name}: franchise \"{f.Hero.Franchise}\" has no category");
        }

        return new Graph(snapshot.Version, facts.Select(f => f.Hero).OrderBy(h => h.Name, StringComparer.Ordinal).ToList(), categories);
    }
}
