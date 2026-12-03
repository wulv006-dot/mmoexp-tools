package service

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"gearing-gva/model"
)

func TestContextLookupAndPublicManifest(t *testing.T) {
	service := newTestToolService(t, testManifest())
	context, version, publicOrigin, err := service.Context("poe-2")
	if err != nil {
		t.Fatalf("lookup context: %v", err)
	}
	if version != 1 || context.ContextKey != "Poe-2" || len(context.Tools) != 3 {
		t.Fatalf("unexpected context: version=%d context=%#v", version, context)
	}
	if publicOrigin != "" {
		t.Fatalf("unexpected public origin: %q", publicOrigin)
	}
	if context.Tools[0].Kind != model.ToolKindPage {
		t.Fatalf("unexpected tool kind: %#v", context.Tools[0])
	}

	encoded, err := json.Marshal(context)
	if err != nil {
		t.Fatal(err)
	}
	if string(encoded) == "" || containsAny(string(encoded), "target", "upstreamKey", "proxyPath", "pathRewriteEnabled") {
		t.Fatalf("public context leaked private routing fields: %s", encoded)
	}
}

func TestPathRewriteSettingDefaultsAndPersistsExplicitFalse(t *testing.T) {
	legacy := model.ToolMapping{Kind: model.ToolKindProxy}
	if !legacy.ShouldRewriteProxyPaths() {
		t.Fatal("legacy proxy route without pathRewriteEnabled must remain enabled")
	}

	disabled := false
	service := newTestToolService(t, testManifest())
	tool := model.ToolMapping{
		Slug: "gear", Path: "/tools/poe2/gearing", Name: "Gear", Description: "Gear planner",
		Icon: "grid", Kind: model.ToolKindProxy, Target: "https://example.org/gearing-exp",
		PathRewriteEnabled: &disabled,
	}
	if err := service.UpsertTool("Poe-2", tool); err != nil {
		t.Fatalf("save disabled rewrite setting: %v", err)
	}
	stored, err := service.Tool("Poe-2", "gear")
	if err != nil {
		t.Fatalf("read disabled rewrite setting: %v", err)
	}
	if stored.PathRewriteEnabled == nil || stored.ShouldRewriteProxyPaths() {
		t.Fatalf("explicit false was not retained in memory: %#v", stored.PathRewriteEnabled)
	}
	raw, err := os.ReadFile(service.dataFile)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(raw), `"pathRewriteEnabled": false`) {
		t.Fatalf("explicit false was omitted from persisted JSON: %s", raw)
	}
	reloaded, err := NewToolService(service.dataFile)
	if err != nil {
		t.Fatalf("reload route manifest: %v", err)
	}
	stored, err = reloaded.Tool("Poe-2", "gear")
	if err != nil || stored.PathRewriteEnabled == nil || stored.ShouldRewriteProxyPaths() {
		t.Fatalf("explicit false did not survive reload: tool=%#v err=%v", stored, err)
	}
}

func TestPathRewriteSettingIsRejectedOutsideProxyRoutes(t *testing.T) {
	enabled := true
	manifest := testManifest()
	manifest.Contexts[0].Tools[1].PathRewriteEnabled = &enabled
	if err := ValidateManifest(&manifest); err == nil || !strings.Contains(err.Error(), "pathRewriteEnabled") {
		t.Fatalf("expected non-proxy rewrite setting rejection, got %v", err)
	}
}

func TestPublicOriginPersistsAndCanReturnToAutomaticMode(t *testing.T) {
	service := newTestToolService(t, testManifest())
	if err := service.UpdatePublicOrigin("  https://tools.Example.com/  "); err != nil {
		t.Fatalf("update public origin: %v", err)
	}
	manifest, err := service.Snapshot()
	if err != nil {
		t.Fatal(err)
	}
	if manifest.PublicOrigin != "https://tools.example.com" {
		t.Fatalf("unexpected normalized public origin: %q", manifest.PublicOrigin)
	}

	reloaded, err := NewToolService(service.dataFile)
	if err != nil {
		t.Fatal(err)
	}
	manifest, err = reloaded.Snapshot()
	if err != nil || manifest.PublicOrigin != "https://tools.example.com" {
		t.Fatalf("public origin was not persisted: %#v %v", manifest, err)
	}
	if err := reloaded.UpdatePublicOrigin(""); err != nil {
		t.Fatalf("restore automatic mode: %v", err)
	}
	manifest, _ = reloaded.Snapshot()
	if manifest.PublicOrigin != "" {
		t.Fatalf("automatic mode was not restored: %q", manifest.PublicOrigin)
	}
}

func TestPublicOriginRejectsNonOriginURLs(t *testing.T) {
	invalid := []string{
		"ftp://example.com",
		"https://user:pass@example.com",
		"https://example.com/path",
		"https://example.com?next=1",
		"javascript:alert(1)",
	}
	for _, value := range invalid {
		manifest := testManifest()
		manifest.PublicOrigin = value
		if err := ValidateManifest(&manifest); err == nil {
			t.Fatalf("expected public origin rejection for %q", value)
		}
	}
}

func TestConcurrentSettingsAndRouteWritesAreBothPreserved(t *testing.T) {
	service := newTestToolService(t, testManifest())
	errors := make(chan error, 2)
	go func() {
		errors <- service.UpdatePublicOrigin("https://tools.example.com")
	}()
	go func() {
		errors <- service.UpsertTool("Poe-2", model.ToolMapping{
			Slug: "planner", Name: "Planner", Description: "Build planner",
			Icon: "grid", Kind: model.ToolKindComingSoon,
		})
	}()
	for range 2 {
		if err := <-errors; err != nil {
			t.Fatalf("concurrent update: %v", err)
		}
	}
	manifest, err := service.Snapshot()
	if err != nil {
		t.Fatal(err)
	}
	if manifest.PublicOrigin != "https://tools.example.com" {
		t.Fatalf("public origin was lost: %q", manifest.PublicOrigin)
	}
	if _, err := service.Tool("Poe-2", "planner"); err != nil {
		t.Fatalf("route update was lost: %v", err)
	}
}

func TestUpsertToolPersistsWithoutRestart(t *testing.T) {
	service := newTestToolService(t, testManifest())
	tool := model.ToolMapping{
		Name: "News", Description: "News transfer", Icon: "book",
		Kind: model.ToolKindPage, Target: "https://example.org/news",
	}
	if err := service.UpsertTool("Poe-2", toolWithSlug(tool, "news")); err != nil {
		t.Fatalf("upsert tool: %v", err)
	}
	stored, err := service.Tool("Poe-2", "news")
	if err != nil {
		t.Fatalf("read new tool: %v", err)
	}
	if stored.Path != "/tools/news" || stored.Target != "https://example.org/news" {
		t.Fatalf("unexpected stored tool: %#v", stored)
	}

	reloaded, err := NewToolService(service.dataFile)
	if err != nil {
		t.Fatalf("reload service: %v", err)
	}
	if _, err := reloaded.Tool("Poe-2", "news"); err != nil {
		t.Fatalf("new route was not persisted: %v", err)
	}
}

func TestToolServiceRecoversInterruptedPublishFromBackup(t *testing.T) {
	root := t.TempDir()
	dataFile := filepath.Join(root, "routes.json")
	data, err := json.Marshal(testManifest())
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(dataFile+".bak", data, 0o600); err != nil {
		t.Fatal(err)
	}

	service, err := NewToolService(dataFile)
	if err != nil {
		t.Fatalf("recover service: %v", err)
	}
	if _, err := service.ToolBySlug("gearing-exp"); err != nil {
		t.Fatalf("recovered manifest unavailable: %v", err)
	}
	if _, err := os.Stat(dataFile); err != nil {
		t.Fatalf("primary route data was not restored: %v", err)
	}
	if _, err := os.Stat(dataFile + ".bak"); !os.IsNotExist(err) {
		t.Fatalf("backup remains after recovery: %v", err)
	}
}

func TestToolServiceUsesCachedSnapshotDuringReplacementGap(t *testing.T) {
	service := newTestToolService(t, testManifest())
	if err := os.Remove(service.dataFile); err != nil {
		t.Fatal(err)
	}
	if _, err := service.ToolBySlug("gearing-exp"); err != nil {
		t.Fatalf("cached manifest unavailable during replacement gap: %v", err)
	}
}

func TestValidateManifestRejectsUnsafeAndConflictingRoutes(t *testing.T) {
	manifest := testManifest()
	manifest.Contexts[0].Tools[0].Target = "javascript:alert(1)"
	if err := ValidateManifest(&manifest); err == nil {
		t.Fatal("expected unsafe target rejection")
	}

	manifest = testManifest()
	manifest.Contexts[0].Tools = append(manifest.Contexts[0].Tools, manifest.Contexts[0].Tools[0])
	if err := ValidateManifest(&manifest); err == nil {
		t.Fatal("expected duplicate route rejection")
	}
}

func TestToolBySlugAndGlobalSlugUniqueness(t *testing.T) {
	manifest := testManifest()
	manifest.Contexts = append(manifest.Contexts, model.ToolContext{
		ContextKey: "D4", Label: "Diablo 4", ShortLabel: "D4",
		Tools: []model.ToolMapping{{Slug: "helltide", Name: "Helltide", Kind: model.ToolKindComingSoon}},
	})
	service := newTestToolService(t, manifest)
	tool, err := service.ToolBySlug("HELLTIDE")
	if err != nil || tool.Slug != "helltide" {
		t.Fatalf("global lookup failed: tool=%#v err=%v", tool, err)
	}

	manifest.Contexts[1].Tools[0].Slug = "GEARING-EXP"
	if err := ValidateManifest(&manifest); !errors.Is(err, ErrConflict) {
		t.Fatalf("expected global slug conflict, got %v", err)
	}
}

func TestValidateManifestRejectsReservedRootSlugs(t *testing.T) {
	for _, slug := range []string{"api", "assets", "health", "tools", "tools-hub"} {
		manifest := testManifest()
		manifest.Contexts[0].Tools[0].Slug = slug
		if err := ValidateManifest(&manifest); !errors.Is(err, ErrConflict) {
			t.Fatalf("slug %q: expected root reservation conflict, got %v", slug, err)
		}
	}
}

func TestProxyAcceptsManagedDirectTarget(t *testing.T) {
	manifest := testManifest()
	manifest.Contexts[0].Tools[0].Kind = model.ToolKindProxy
	manifest.Contexts[0].Tools[0].Target = "https://example.org"
	manifest.Contexts[0].Tools[0].UpstreamKey = ""
	if err := ValidateManifest(&manifest); err != nil {
		t.Fatalf("direct proxy target rejected: %v", err)
	}
}

func TestDirectProxyRejectsNonPublicOrAmbiguousTargets(t *testing.T) {
	for _, target := range []string{
		"http://example.org/tool",
		"https://127.0.0.1/tool",
		"https://10.0.0.1/tool",
		"https://169.254.169.254/latest/meta-data",
		"https://[::1]/tool",
		"https://localhost/tool",
		"https://service.localhost/tool",
		"https://user:pass@example.org/tool",
		"https://example.org/tool?mode=admin",
		"https://example.org/tool#fragment",
		"https://example.org/../private",
	} {
		manifest := testManifest()
		manifest.Contexts[0].Tools[0].Kind = model.ToolKindProxy
		manifest.Contexts[0].Tools[0].Target = target
		manifest.Contexts[0].Tools[0].UpstreamKey = ""
		if err := ValidateManifest(&manifest); err == nil {
			t.Fatalf("unsafe direct proxy target accepted: %q", target)
		}
	}
}

func TestRepositoryRouteManifestIsValid(t *testing.T) {
	dataFile := filepath.Join("..", "data", "routes.json")
	service, err := NewToolService(dataFile)
	if err != nil {
		t.Fatalf("load repository route manifest: %v", err)
	}
	if _, err := service.Snapshot(); err != nil {
		t.Fatalf("read repository route manifest: %v", err)
	}
}

func TestConfiguredNestedToolPathPersistsAndResolves(t *testing.T) {
	service := newTestToolService(t, testManifest())
	tool := model.ToolMapping{
		Slug: "gear", Path: "/tools/poe2/gearing", Name: "Gear", Description: "Gear planner",
		Icon: "grid", Kind: model.ToolKindProxy, Target: "https://example.org/gearing-exp",
	}
	if err := service.UpsertTool("Poe-2", tool); err != nil {
		t.Fatalf("save nested route: %v", err)
	}
	stored, rest, err := service.ToolByPath("/tools/poe2/gearing/_astro/app.js")
	if err != nil || stored.Slug != "gear" || rest != "/_astro/app.js" {
		t.Fatalf("nested path lookup: tool=%#v rest=%q err=%v", stored, rest, err)
	}
	reloaded, err := NewToolService(service.dataFile)
	if err != nil {
		t.Fatal(err)
	}
	stored, err = reloaded.Tool("Poe-2", "gear")
	if err != nil || stored.Path != "/tools/poe2/gearing" {
		t.Fatalf("nested route was not persisted: tool=%#v err=%v", stored, err)
	}
}

func TestConfiguredToolPathValidation(t *testing.T) {
	for _, invalidPath := range []string{
		"/poe2/gearing", "/tools/api/private", "/tools/../private", "/tools/poe2/gearing?x=1",
	} {
		manifest := testManifest()
		manifest.Contexts[0].Tools[0].Path = invalidPath
		if err := ValidateManifest(&manifest); err == nil {
			t.Fatalf("expected path rejection for %q", invalidPath)
		}
	}

	manifest := testManifest()
	manifest.Contexts[0].Tools[0].Path = "/tools/poe2"
	manifest.Contexts[0].Tools[1].Path = "/tools/poe2/gearing"
	if err := ValidateManifest(&manifest); !errors.Is(err, ErrConflict) {
		t.Fatalf("expected overlapping path conflict, got %v", err)
	}
}

func newTestToolService(t *testing.T, manifest model.RouteManifest) *ToolService {
	t.Helper()
	data, err := json.MarshalIndent(manifest, "", "  ")
	if err != nil {
		t.Fatal(err)
	}
	dataFile := filepath.Join(t.TempDir(), "routes.json")
	if err := os.WriteFile(dataFile, data, 0o600); err != nil {
		t.Fatal(err)
	}
	service, err := NewToolService(dataFile)
	if err != nil {
		t.Fatal(err)
	}
	return service
}

func testManifest() model.RouteManifest {
	return model.RouteManifest{
		Version: 1, UpdatedAt: time.Now().UTC(),
		Contexts: []model.ToolContext{{
			ContextKey: "Poe-2", Label: "Path of Exile 2", ShortLabel: "POE 2",
			Tools: []model.ToolMapping{
				{Slug: "gearing-exp", Name: "Gearing Exp", Path: "/tools/gearing-exp", Kind: model.ToolKindPage, Target: "https://example.org/gearing"},
				{Slug: "dps-sim", Name: "DPS", Path: "/tools/dps-sim", Kind: model.ToolKindComingSoon},
				{Slug: "proxy", Name: "Proxy", Path: "/tools/proxy", Kind: model.ToolKindProxy, UpstreamKey: "demo", ProxyPath: "/base"},
			},
		}},
	}
}

func toolWithSlug(tool model.ToolMapping, slug string) model.ToolMapping {
	tool.Slug = slug
	return tool
}

func containsAny(value string, needles ...string) bool {
	for _, needle := range needles {
		if strings.Contains(value, needle) {
			return true
		}
	}
	return false
}
