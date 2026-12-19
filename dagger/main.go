package main

import (
	"context"
	"dagger/heroes-of-the-storm-hero-relationships/internal/dagger"
	"encoding/json"
	"fmt"
	"regexp"
	"strings"
	"time"
)

const (
	dataRepo     = "HeroesToolChest/heroes-data2"
	dotnetSdk    = "mcr.microsoft.com/dotnet/sdk:11.0"
	latestAlias  = "latest"
	assetPattern = "heroes-data-no-maps-%s.tar.gz"
)

// versionPattern is a heroes-data2 build version, with an optional leading "v": 2.57.1.98858.
var versionPattern = regexp.MustCompile(`^v?[0-9]+(\.[0-9]+){3}$`)

type HeroesOfTheStormHeroRelationships struct{}

// normalizeVersion checks a version against versionPattern and returns it without the "v".
func normalizeVersion(version string) (string, error) {
	if !versionPattern.MatchString(version) {
		return "", fmt.Errorf("invalid heroes-data2 version %q: expected \"latest\" or four numbers like 2.57.1.98858 (optionally with a leading v)", version)
	}
	return strings.TrimPrefix(version, "v"), nil
}

// assetName is the heroes-data2 release asset for a build version, e.g. 2.57.1.98858.
func assetName(version string) string {
	return fmt.Sprintf(assetPattern, version)
}

// assetURL is where that release asset is downloaded from.
func assetURL(version string) string {
	return "https://github.com/" + dataRepo + "/releases/download/v" + version + "/" + assetName(version)
}

// ResolveVersion returns the heroes-data2 build version to use: "latest" is the newest
// release of HeroesToolChest/heroes-data2, anything else is returned as given without a
// leading "v" (so 2.57.1.98858 and v2.57.1.98858 are the same build). A version that is not
// four dot-separated numbers is an error.
//
// +cache="never"
func (m *HeroesOfTheStormHeroRelationships) ResolveVersion(
	ctx context.Context,
	// heroes-data2 version, or "latest"
	// +default="latest"
	version string,
	// GitHub token, to avoid the anonymous API rate limit when resolving "latest"
	// +optional
	token *dagger.Secret,
) (string, error) {
	if version != "" && !strings.EqualFold(version, latestAlias) {
		return normalizeVersion(version)
	}

	ctr := dag.Container().
		From("alpine:3.20").
		WithExec([]string{"apk", "add", "--no-cache", "curl"}).
		// the answer changes over time: never reuse a cached one
		WithEnvVariable("CACHE_BUSTER", time.Now().String())
	headers := []string{"-H", "Accept: application/vnd.github+json"}
	if token != nil {
		ctr = ctr.WithSecretVariable("GITHUB_TOKEN", token)
		headers = append(headers, "-H", "Authorization: Bearer $GITHUB_TOKEN")
	}
	script := "curl -fsSL " + strings.Join(quoteAll(headers), " ") + " https://api.github.com/repos/" + dataRepo + "/releases/latest"
	out, err := ctr.WithExec([]string{"sh", "-c", script}).Stdout(ctx)
	if err != nil {
		return "", err
	}

	var release struct {
		TagName string `json:"tag_name"`
	}
	if err := json.Unmarshal([]byte(out), &release); err != nil {
		return "", err
	}
	if release.TagName == "" {
		return "", fmt.Errorf("latest %s release has no tag_name", dataRepo)
	}
	return normalizeVersion(release.TagName)
}

func quoteAll(args []string) []string {
	quoted := make([]string, len(args))
	for i, a := range args {
		// double quotes keep $GITHUB_TOKEN expandable by the shell
		quoted[i] = "\"" + a + "\""
	}
	return quoted
}

// HeroesData downloads a heroes-data2 release and returns the website's data.json built from it.
// dir is src/Heroes.Relationships. Example:
//
//	dagger call heroes-data --dir src/Heroes.Relationships export --path src/website/data.json
//
// +cache="never"
func (m *HeroesOfTheStormHeroRelationships) HeroesData(
	ctx context.Context,
	dir *dagger.Directory,
	// heroes-data2 version (2.57.1.98858 or v2.57.1.98858), or "latest"
	// +default="latest"
	version string,
	// GitHub token, to avoid the anonymous API rate limit when resolving "latest"
	// +optional
	token *dagger.Secret,
) (*dagger.File, error) {
	resolved, err := m.ResolveVersion(ctx, version, token)
	if err != nil {
		return nil, err
	}
	name := assetName(resolved)
	tar := dag.HTTP(assetURL(resolved))

	data := dag.Container().
		From("alpine:3.20").
		WithFile("/tmp/"+name, tar).
		WithExec([]string{"mkdir", "-p", "/heroesdata"}).
		WithExec([]string{"tar", "-xzf", "/tmp/" + name, "-C", "/heroesdata"}).
		Directory("/heroesdata")

	return dag.Container().
		From(dotnetSdk).
		WithMountedDirectory("/heroesdata", data).
		WithMountedDirectory("/app", dir).
		WithWorkdir("/app").
		WithExec([]string{"mkdir", "-p", "/out"}).
		WithExec([]string{"dotnet", "run", "--project", "Heroes.Relationships", "--", "/heroesdata", "/out/data.json"}).
		File("/out/data.json"), nil
}
