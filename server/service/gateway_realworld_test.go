package service

import (
	"net/url"
	"os"
	"regexp"
	"strings"
	"testing"
)

// TestRewriteJSBodyOnRealUpstreamPobPanel exercises rewriteProxyText against the
// real upstream PoB2 JS file captured from poe2builds.ai to confirm the JS
// rewriter preserves JS regex literals and template substitutions while still
// rewriting real root-relative paths.
func TestRewriteJSBodyOnRealUpstreamPobPanel(t *testing.T) {
	samplePath := strings.TrimSpace(os.Getenv("TOOLS_REALWORLD_JS_FILE"))
	if samplePath == "" {
		samplePath = `D:\tmp\pobimportpanel-direct.js`
	}
	body, err := os.ReadFile(samplePath)
	if err != nil || len(body) < 10000 {
		t.Skipf("upstream JS not available locally at %s: %v (len=%d)", samplePath, err, len(body))
		return
	}
	target, err := url.Parse("https://poe2builds.ai/gearing-exp")
	if err != nil {
		t.Fatal(err)
	}
	publicPath := "/tools/poe2/gearing"
	result := rewriteProxyText(string(body), target, publicPath, "application/javascript")
	for _, marker := range []string{
		"/tools/poe2/gearing/g\",",
		"/tools/poe2/gearing/s\",",
		"/tools/poe2/gearing/giây\",",
		"/tools/poe2/gearing/ sec",
		"/tools/poe2/gearing/秒",
		`children:[i.pricedCount,"/tools/poe2/gearing/",i.total`,
		"/tools/poe2/gearing/),",
		"/tools/poe2/gearing/g]",
		"}/tools/poe2/gearing/${",
	} {
		if strings.Contains(result, marker) {
			t.Fatalf("regex or string literal was mangled: %q\n%s", marker, snippetAround(result, marker, 80))
		}
	}
	for _, fixture := range []struct {
		source string
		result string
	}{
		{`replace(/\bpermyriad\b/g`, `replace(/\bpermyriad\b/g`},
		{`replace(/\bms\b/g`, `replace(/\bms\b/g`},
	} {
		if strings.Contains(string(body), fixture.source) && !strings.Contains(result, fixture.result) {
			t.Fatalf("expected literal missing after rewriting %q: %q", fixture.source, fixture.result)
		}
	}
	if !strings.Contains(result, publicPath) {
		t.Fatal("rewritten upstream JS contains no public proxy path")
	}
	for _, imageBase := range []string{
		"`${Pe}/img/game-icons/items`",
		"`${Pe}/img/game-icons/gems`",
		"`${Pe}/img/game-icons/items-db`",
	} {
		if strings.Contains(string(body), imageBase) && !strings.Contains(result, imageBase) {
			t.Fatalf("v35 image base changed during display-only repair: %q", imageBase)
		}
	}
	joinedTemplatePattern := regexp.MustCompile(`\$\{[A-Za-z_$][A-Za-z0-9_$]*\}/\$\{`)
	if !joinedTemplatePattern.MatchString(result) {
		t.Fatal("rewritten upstream JS no longer contains an intact ${base}/${file} template join")
	}
	if strings.Contains(string(body), `+"/s"`) {
		if !strings.Contains(result, `+"/s"`) || strings.Contains(result, `+"/tools/poe2/gearing/s"`) {
			t.Fatal("rewritten upstream JS changed a concatenated /s display suffix")
		}
	}
	for _, displayLiteral := range []string{
		`n("/ sec","次/秒")`,
		`children:[i.pricedCount,"/",i.total`,
	} {
		if strings.Contains(string(body), displayLiteral) && !strings.Contains(result, displayLiteral) {
			t.Fatalf("rewritten upstream JS changed display text: %q", displayLiteral)
		}
	}
	// Optional: the multi-line Socket regex literal may be present with
	// embedded whitespace because the proxy keeps inner regex tokens verbatim.
	for _, optional := range []string{`<Socket\b[^>]*\bitemId="(\d+)"/g`, `<Socket\b[^>]*\bitemId="(\d+)"`, `<Slot\b[^>]*\/?>/g`} {
		if !strings.Contains(result, optional) {
			t.Logf("optional regex literal not found (likely ok): %q", optional)
		} else {
			t.Logf("optional regex literal FOUND: %q", optional)
		}
	}
	// Specific check: confirm the Socket regex literal does NOT have "/tools/poe2/" inserted
	idx := strings.Index(result, "matchAll(/<Socket")
	if idx >= 0 {
		end := idx + 200
		if end > len(result) {
			end = len(result)
		}
		t.Logf("matchAll(/<Socket context: %s", result[idx:end])
		if strings.Contains(result[idx:end], "/tools/poe2/g") {
			t.Fatalf("Socket regex was mangled with /tools/poe2/g insertion")
		}
	}
	for _, mustNot := range []string{
		`/tools/poe2/gearing/g,`,
		`/tools/poe2/gearing/s,`,
		`/tools/poe2/gearing/g\`,
		`/tools/poe2/gearing/>`,
	} {
		if strings.Contains(result, mustNot) {
			t.Fatalf("regex or tag was mangled: %q around %s", mustNot, snippetAround(result, mustNot, 60))
		}
	}
	t.Logf("rewrote %d -> %d bytes; %d path rewrites remain; regex '%s' present=%v",
		len(body), len(result), strings.Count(result, "/tools/poe2/gearing/"), "/g]", strings.Contains(result, "/g]"))
}

func snippetAround(body, needle string, radius int) string {
	idx := strings.Index(body, needle)
	if idx < 0 {
		return ""
	}
	start := idx - radius
	if start < 0 {
		start = 0
	}
	end := idx + len(needle) + radius
	if end > len(body) {
		end = len(body)
	}
	return body[start:end]
}
