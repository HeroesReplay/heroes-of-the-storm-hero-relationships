package main

import (
	"context"
	"dagger/heroes-of-the-storm-hero-relationships/internal/dagger"
)

type HeroesOfTheStormHeroRelationships struct{}

// HeroesData downloads a heroes-data2 release and returns the website's data.json built from it.
// dir is src/Heroes.Relationships. Example:
//
//	dagger call heroes-data --dir src/Heroes.Relationships export --path src/website/data.json
func (m *HeroesOfTheStormHeroRelationships) HeroesData(
	ctx context.Context,
	dir *dagger.Directory,
	// +default="2.57.1.98858"
	version string,
) *dagger.File {
	name := "heroes-data-no-maps-" + version + ".tar.gz"
	tar := dag.HTTP("https://github.com/HeroesToolChest/heroes-data2/releases/download/v" + version + "/" + name)

	data := dag.Container().
		From("alpine:3.20").
		WithFile("/tmp/"+name, tar).
		WithExec([]string{"mkdir", "-p", "/heroesdata"}).
		WithExec([]string{"tar", "-xzf", "/tmp/" + name, "-C", "/heroesdata"}).
		Directory("/heroesdata")

	return dag.Container().
		From("mcr.microsoft.com/dotnet/sdk:10.0").
		WithMountedDirectory("/heroesdata", data).
		WithMountedDirectory("/app", dir).
		WithWorkdir("/app").
		WithExec([]string{"mkdir", "-p", "/out"}).
		WithExec([]string{"dotnet", "run", "--project", "Heroes.Relationships", "--", "/heroesdata", "/out/data.json"}).
		File("/out/data.json")
}
