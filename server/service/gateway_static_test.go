package service

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"gearing-gva/model"
	"github.com/gin-gonic/gin"
)

// newStaticGateway 构造一个使用临时静态根目录的网关，工具路径为
// /tools/fc27/city-paris-matchday，静态内容位于 {staticRoot}/fc27/。
func newStaticGateway(t *testing.T, staticIndex string) (*GatewayService, *httptest.Server) {
	t.Helper()
	gin.SetMode(gin.TestMode)
	staticRoot := t.TempDir()
	toolDir := filepath.Join(staticRoot, "fc27")
	if err := os.MkdirAll(filepath.Join(toolDir, "assets"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(toolDir, "index.html"), []byte(`<html><head><link rel="stylesheet" href="styles.css?v=6"></head><body><div id="page">city-paris</div><script src="app.js"></script><img src="assets/logo.png" alt="l"><a href="#bundles">b</a><a href="https://example.com/x">e</a></body></html>`), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(toolDir, "app.js"), []byte(`console.log("app")`), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(toolDir, "styles.css"), []byte(`.a{color:red}`), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(toolDir, "assets", "logo.png"), []byte("PNGDATA"), 0o600); err != nil {
		t.Fatal(err)
	}
	manifest := testManifest()
	manifest.Contexts[0].Tools = []model.ToolMapping{{
		Slug: "fc27", Name: "City vs Paris", Path: "/tools/fc27/city-paris-matchday",
		Description: "FC27 matchday bundles", Icon: "grid", Kind: model.ToolKindStatic, StaticIndex: staticIndex,
	}}
	gateway, err := NewGatewayService(newTestToolService(t, manifest), staticRoot, staticRoot, "", "https://www.mmoexp.com", "", nil, time.Second)
	if err != nil {
		t.Fatal(err)
	}
	router := gin.New()
	router.Any("/tools/:slug", gateway.Dispatch)
	router.Any("/tools/:slug/*rest", gateway.Dispatch)
	router.Any("/:key/*rest", gateway.RootDispatch)
	server := httptest.NewServer(router)
	t.Cleanup(server.Close)
	return gateway, server
}

func TestStaticMountServesFilesSafely(t *testing.T) {
	_, server := newStaticGateway(t, "")

	cases := []struct {
		name     string
		path     string
		status   int
		bodyPart string
	}{
		{"root serves index", "/tools/fc27/city-paris-matchday/", http.StatusOK, "city-paris"},
		{"explicit index", "/tools/fc27/city-paris-matchday/index.html", http.StatusOK, "city-paris"},
		{"nested asset", "/tools/fc27/city-paris-matchday/assets/logo.png", http.StatusOK, "PNGDATA"},
		{"top level asset", "/tools/fc27/city-paris-matchday/app.js", http.StatusOK, "console.log"},
		{"stripped prefix alias", "/fc27/city-paris-matchday/assets/logo.png", http.StatusOK, "PNGDATA"},
		{"unknown extensionless falls back to index", "/tools/fc27/city-paris-matchday/bundles", http.StatusOK, "city-paris"},
		{"missing asset is 404", "/tools/fc27/city-paris-matchday/nope.png", http.StatusNotFound, "静态资源不存在"},
	}
	for _, testCase := range cases {
		t.Run(testCase.name, func(t *testing.T) {
			response, err := http.Get(server.URL + testCase.path)
			if err != nil {
				t.Fatal(err)
			}
			body, _ := io.ReadAll(response.Body)
			_ = response.Body.Close()
			if response.StatusCode != testCase.status {
				t.Fatalf("status=%d want=%d body=%s", response.StatusCode, testCase.status, body)
			}
			if !strings.Contains(string(body), testCase.bodyPart) {
				t.Fatalf("body missing %q: %s", testCase.bodyPart, body)
			}
		})
	}
}

// TestStaticMountRewritesRelativeAssets 确认 HTML 里纯相对的 src/href 会被改写为
// 基于工具路径的绝对地址，从而在“无尾斜杠”和“带尾斜杠”入口下都能正确加载资源，
// 同时保持片段锚点、站内绝对路径与完整 URL 不变。
func TestStaticMountRewritesRelativeAssets(t *testing.T) {
	for _, path := range []string{"/tools/fc27/city-paris-matchday", "/tools/fc27/city-paris-matchday/"} {
		_, server := newStaticGateway(t, "")
		response, err := http.Get(server.URL + path)
		if err != nil {
			t.Fatal(err)
		}
		body, _ := io.ReadAll(response.Body)
		_ = response.Body.Close()
		if response.StatusCode != http.StatusOK {
			t.Fatalf("status=%d path=%s", response.StatusCode, path)
		}
		text := string(body)
		for _, expected := range []string{
			`href="/tools/fc27/city-paris-matchday/styles.css?v=6"`,
			`src="/tools/fc27/city-paris-matchday/app.js"`,
			`src="/tools/fc27/city-paris-matchday/assets/logo.png"`,
			`href="#bundles"`,
			`href="https://example.com/x"`,
		} {
			if !strings.Contains(text, expected) {
				t.Fatalf("path=%s missing %q in %s", path, expected, text)
			}
		}
	}
}

// TestStaticMountRejectsPathTraversal 确认带 ../ 的目录穿越请求无法逃出活动目录：
// 规范化后落到其它工具的既有 index.html，而不是泄漏兄弟目录内容。
func TestStaticMountRejectsPathTraversal(t *testing.T) {
	staticRoot := t.TempDir()
	toolDir := filepath.Join(staticRoot, "fc27")
	if err := os.MkdirAll(toolDir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(toolDir, "index.html"), []byte(`<div id="page">city-paris</div>`), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(staticRoot, "secret.txt"), []byte("TOPSECRET"), 0o600); err != nil {
		t.Fatal(err)
	}
	manifest := testManifest()
	manifest.Contexts[0].Tools = []model.ToolMapping{{
		Slug: "fc27", Name: "City vs Paris", Path: "/tools/fc27/city-paris-matchday",
		Kind: model.ToolKindStatic,
	}}
	gateway, err := NewGatewayService(newTestToolService(t, manifest), staticRoot, staticRoot, "", "https://www.mmoexp.com", "", nil, time.Second)
	if err != nil {
		t.Fatal(err)
	}
	router := gin.New()
	router.Any("/tools/:slug", gateway.Dispatch)
	router.Any("/tools/:slug/*rest", gateway.Dispatch)
	server := httptest.NewServer(router)
	defer server.Close()

	request, err := http.NewRequest(http.MethodGet, server.URL+"/tools/fc27/city-paris-matchday/../../secret.txt", nil)
	if err != nil {
		t.Fatal(err)
	}
	response, err := http.DefaultClient.Do(request)
	if err != nil {
		t.Fatal(err)
	}
	body, _ := io.ReadAll(response.Body)
	_ = response.Body.Close()
	if strings.Contains(string(body), "TOPSECRET") {
		t.Fatalf("path traversal leaked sibling file: %s", body)
	}
}

func TestStaticMountCustomIndexAndContentTypes(t *testing.T) {
	staticRoot := t.TempDir()
	toolDir := filepath.Join(staticRoot, "fc27")
	if err := os.MkdirAll(toolDir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(toolDir, "home.html"), []byte(`CUSTOM-HOME`), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(toolDir, "campaign.js"), []byte(`var a=1;`), 0o600); err != nil {
		t.Fatal(err)
	}
	manifest := testManifest()
	manifest.Contexts[0].Tools = []model.ToolMapping{{
		Slug: "fc27", Name: "Campaign", Path: "/tools/fc27/matchday",
		Kind: model.ToolKindStatic, StaticIndex: "home.html",
	}}
	gateway, err := NewGatewayService(newTestToolService(t, manifest), staticRoot, staticRoot, "", "https://www.mmoexp.com", "", nil, time.Second)
	if err != nil {
		t.Fatal(err)
	}
	router := gin.New()
	router.Any("/tools/:slug", gateway.Dispatch)
	router.Any("/tools/:slug/*rest", gateway.Dispatch)

	recorder := httptest.NewRecorder()
	router.ServeHTTP(recorder, httptest.NewRequest(http.MethodGet, "/tools/fc27/matchday/", nil))
	if recorder.Code != http.StatusOK || !strings.Contains(recorder.Body.String(), "CUSTOM-HOME") {
		t.Fatalf("custom index not served: status=%d body=%s", recorder.Code, recorder.Body.String())
	}
	if !strings.Contains(recorder.Header().Get("Cache-Control"), "no-store") {
		t.Fatalf("custom index should be no-store: %q", recorder.Header().Get("Cache-Control"))
	}

	recorder = httptest.NewRecorder()
	router.ServeHTTP(recorder, httptest.NewRequest(http.MethodGet, "/tools/fc27/matchday/campaign.js", nil))
	if recorder.Code != http.StatusOK || !strings.Contains(recorder.Header().Get("Content-Type"), "javascript") {
		t.Fatalf("js content type mismatch: status=%d ct=%q", recorder.Code, recorder.Header().Get("Content-Type"))
	}
	if !strings.Contains(recorder.Header().Get("Cache-Control"), "max-age") {
		t.Fatalf("static asset should be cacheable: %q", recorder.Header().Get("Cache-Control"))
	}
}

func TestStaticKindValidation(t *testing.T) {
	base := model.ToolMapping{Slug: "fc27", Name: "FC27", Path: "/tools/fc27/matchday", Kind: model.ToolKindStatic}
	if err := validateTool(base); err != nil {
		t.Fatalf("valid static tool rejected: %v", err)
	}
	withTarget := base
	withTarget.Target = "https://example.org/x"
	if err := validateTool(withTarget); err == nil || !strings.Contains(err.Error(), "static cannot have") {
		t.Fatalf("static tool with target must be rejected, got %v", err)
	}
	badIndex := base
	badIndex.StaticIndex = "../index.html"
	if err := validateTool(badIndex); err == nil {
		t.Fatal("staticIndex with traversal must be rejected")
	}
}

func TestStaticToolPublicViewHidesInternalFields(t *testing.T) {
	tool := model.ToolMapping{
		Slug: "fc27", Name: "FC27", Path: "/tools/fc27/matchday", Kind: model.ToolKindStatic, StaticIndex: "index.html",
	}
	public := tool.Public()
	if public.Kind != model.ToolKindStatic || public.Path != "/tools/fc27/matchday" {
		t.Fatalf("unexpected public projection: %#v", public)
	}
}

// TestSeedManifestContainsFC27StaticTool 校验仓库内置的脱敏初始清单
// （server/data/routes.json）本身合法，且已包含 FC-27 静态活动页路由，供全新
// 空数据卷首次初始化时直接可用。
func TestSeedManifestContainsFC27StaticTool(t *testing.T) {
	data, err := os.ReadFile(filepath.Join("..", "data", "routes.json"))
	if err != nil {
		t.Skipf("seed manifest not available: %v", err)
	}
	var manifest model.RouteManifest
	if err := json.Unmarshal(data, &manifest); err != nil {
		t.Fatalf("seed manifest is not valid JSON: %v", err)
	}
	if err := ValidateManifest(&manifest); err != nil {
		t.Fatalf("seed manifest failed validation: %v", err)
	}
	found := false
	for _, context := range manifest.Contexts {
		for _, tool := range context.Tools {
			if tool.Slug == "city-paris-matchday" {
				found = true
				if tool.Kind != model.ToolKindStatic || tool.Path != "/tools/fc27/city-paris-matchday" {
					t.Fatalf("fc27 seed route unexpected: %#v", tool)
				}
			}
		}
	}
	if !found {
		t.Fatal("seed manifest is missing the city-paris-matchday static tool")
	}
}
