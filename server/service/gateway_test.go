package service

import (
	"bytes"
	"compress/gzip"
	"context"
	"crypto/tls"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
)

func TestRewriteProxyTextPreservesSVGSelfClosingTags(t *testing.T) {
	target, err := url.Parse("https://example.test/gearing-exp")
	if err != nil {
		t.Fatal(err)
	}
	input := `<svg xmlns="http://www.w3.org/2000/svg"><stop offset="0"/><circle cx="10" cy="10" r="5"/><image href="/mmoexp/icon.png"/></svg>`
	result := rewriteProxyText(input, target, "/tools/poe2/gearing", "image/svg+xml")
	for _, expected := range []string{
		`<stop offset="0"/>`,
		`<circle cx="10" cy="10" r="5"/>`,
		`href="/tools/poe2/gearing/mmoexp/icon.png"/>`,
	} {
		if !strings.Contains(result, expected) {
			t.Fatalf("rewritten SVG missing %q: %s", expected, result)
		}
	}
	if strings.Contains(result, `"/tools/poe2/gearing/>`) {
		t.Fatalf("SVG self-closing tag was corrupted: %s", result)
	}
}

func TestRewriteProxyTextStillRewritesQuotedRoot(t *testing.T) {
	target, err := url.Parse("https://example.test/gearing-exp")
	if err != nil {
		t.Fatal(err)
	}
	result := rewriteProxyText(`<html><head></head><body><a href="/">Home</a></body></html>`, target, "/tools/poe2/gearing", "text/html")
	if !strings.Contains(result, `href="/tools/poe2/gearing/"`) {
		t.Fatalf("quoted root was not rewritten: %s", result)
	}
}

func TestManagedDirectProxyKeepsNestedPublicPathAndRewritesResources(t *testing.T) {
	gin.SetMode(gin.TestMode)
	var mu sync.Mutex
	requestedPaths := []string{}
	var upstream *httptest.Server
	upstream = httptest.NewTLSServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		mu.Lock()
		requestedPaths = append(requestedPaths, request.URL.Path)
		mu.Unlock()
		if request.URL.Path != "/gearing-exp" {
			writer.Header().Set("Content-Type", "application/javascript")
			_, _ = writer.Write([]byte(`import "/_astro/chunk.js"`))
			return
		}
		writer.Header().Set("Content-Type", "text/html; charset=utf-8")
		_, _ = writer.Write([]byte(`<html><head><link href="/mmoexp/site.css"></head><body><a href="/gearing-exp">Gear</a><script type="module" src="/_astro/app.js"></script><a href="https://proxy.example/gearing-exp">Absolute</a></body></html>`))
	}))
	defer upstream.Close()

	manifest := testManifest()
	manifest.Contexts[0].Tools[0].Path = "/tools/poe2/gearing"
	manifest.Contexts[0].Tools[0].Kind = "proxy"
	manifest.Contexts[0].Tools[0].Target = "https://proxy.example/gearing-exp"
	gateway, err := NewGatewayService(newTestToolService(t, manifest), t.TempDir(), "", "", "https://www.mmoexp.com", "", nil, 2*time.Second)
	if err != nil {
		t.Fatal(err)
	}
	routeDirectProxyToTestServer(gateway, upstream)
	router := gin.New()
	router.Any("/tools/:slug/*rest", gateway.Dispatch)
	gatewayServer := httptest.NewServer(router)
	defer gatewayServer.Close()

	page, err := http.Get(gatewayServer.URL + "/tools/poe2/gearing")
	if err != nil {
		t.Fatal(err)
	}
	pageBody, _ := io.ReadAll(page.Body)
	_ = page.Body.Close()
	if page.StatusCode != http.StatusOK || page.Header.Get("Location") != "" {
		t.Fatalf("status=%d location=%q body=%s", page.StatusCode, page.Header.Get("Location"), pageBody)
	}
	for _, expected := range []string{
		`<base href="/tools/poe2/gearing/">`,
		`href="/tools/poe2/gearing/mmoexp/site.css"`,
		`href="/tools/poe2/gearing"`,
		`src="/tools/poe2/gearing/_astro/app.js"`,
	} {
		if !strings.Contains(string(pageBody), expected) {
			t.Fatalf("rewritten page missing %q: %s", expected, pageBody)
		}
	}
	if strings.Contains(string(pageBody), "proxy.example") {
		t.Fatalf("upstream domain leaked into response: %s", pageBody)
	}

	asset, err := http.Get(gatewayServer.URL + "/tools/poe2/gearing/_astro/app.js")
	if err != nil {
		t.Fatal(err)
	}
	assetBody, _ := io.ReadAll(asset.Body)
	_ = asset.Body.Close()
	if asset.StatusCode != http.StatusOK || !strings.Contains(string(assetBody), `"/tools/poe2/gearing/_astro/chunk.js"`) {
		t.Fatalf("asset status=%d body=%s", asset.StatusCode, assetBody)
	}
	mu.Lock()
	defer mu.Unlock()
	if len(requestedPaths) != 2 || requestedPaths[0] != "/gearing-exp" || requestedPaths[1] != "/_astro/app.js" {
		t.Fatalf("unexpected upstream paths: %#v", requestedPaths)
	}
}

func TestManagedDirectProxyRewritesSameUpstreamRedirect(t *testing.T) {
	gin.SetMode(gin.TestMode)
	upstream := httptest.NewTLSServer(http.HandlerFunc(func(writer http.ResponseWriter, _ *http.Request) {
		writer.Header().Set("Location", "/gearing-exp/editor?mode=edit#summary")
		writer.WriteHeader(http.StatusFound)
	}))
	defer upstream.Close()
	manifest := testManifest()
	manifest.Contexts[0].Tools[0].Path = "/tools/poe2/gearing"
	manifest.Contexts[0].Tools[0].Kind = "proxy"
	manifest.Contexts[0].Tools[0].Target = "https://proxy.example/gearing-exp"
	gateway, err := NewGatewayService(newTestToolService(t, manifest), t.TempDir(), "", "", "https://www.mmoexp.com", "", nil, time.Second)
	if err != nil {
		t.Fatal(err)
	}
	routeDirectProxyToTestServer(gateway, upstream)
	router := gin.New()
	router.Any("/tools/:slug/*rest", gateway.Dispatch)
	gatewayServer := httptest.NewServer(router)
	defer gatewayServer.Close()
	client := &http.Client{CheckRedirect: func(_ *http.Request, _ []*http.Request) error { return http.ErrUseLastResponse }}
	response, err := client.Get(gatewayServer.URL + "/tools/poe2/gearing")
	if err != nil {
		t.Fatal(err)
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusFound || response.Header.Get("Location") != "/tools/poe2/gearing/editor?mode=edit#summary" {
		t.Fatalf("status=%d location=%q", response.StatusCode, response.Header.Get("Location"))
	}
}

func TestRewriteProxyBodyHandlesGzipAndLeavesJSONUntouched(t *testing.T) {
	target, err := url.Parse("https://proxy.example/gearing-exp")
	if err != nil {
		t.Fatal(err)
	}
	var compressed bytes.Buffer
	writer := gzip.NewWriter(&compressed)
	_, _ = writer.Write([]byte(`import "/_astro/app.js"`))
	_ = writer.Close()
	response := &http.Response{Header: make(http.Header), Body: io.NopCloser(bytes.NewReader(compressed.Bytes())), ContentLength: int64(compressed.Len())}
	response.Header.Set("Content-Type", "application/javascript")
	response.Header.Set("Content-Encoding", "gzip")
	if err := rewriteProxyBody(response, target, "/tools/poe2/gearing", true, nil); err != nil {
		t.Fatal(err)
	}
	reader, err := gzip.NewReader(response.Body)
	if err != nil {
		t.Fatal(err)
	}
	rewritten, _ := io.ReadAll(reader)
	_ = reader.Close()
	_ = response.Body.Close()
	if !strings.Contains(string(rewritten), `"/tools/poe2/gearing/_astro/app.js"`) {
		t.Fatalf("gzip response was not rewritten: %s", rewritten)
	}

	jsonBody := `{"pointer":"/components/schemas/User","asset":"/image.png"}`
	jsonResponse := &http.Response{Header: make(http.Header), Body: io.NopCloser(strings.NewReader(jsonBody)), ContentLength: int64(len(jsonBody))}
	jsonResponse.Header.Set("Content-Type", "application/json")
	if err := rewriteProxyBody(jsonResponse, target, "/tools/poe2/gearing", true, nil); err != nil {
		t.Fatal(err)
	}
	unchanged, _ := io.ReadAll(jsonResponse.Body)
	if string(unchanged) != jsonBody {
		t.Fatalf("JSON semantics changed: %s", unchanged)
	}
}

func TestPublicProxyAddressClassification(t *testing.T) {
	for _, raw := range []string{"127.0.0.1", "10.0.0.1", "169.254.169.254", "192.168.2.183", "100.64.0.1", "::1", "fc00::1", "2001:db8::1"} {
		address := net.ParseIP(raw)
		parsed, ok := netip.AddrFromSlice(address)
		if !ok || isPublicProxyIP(parsed.Unmap()) {
			t.Fatalf("non-public address accepted: %s", raw)
		}
	}
	for _, raw := range []string{"1.1.1.1", "8.8.8.8", "2606:4700:4700::1111"} {
		parsed := netip.MustParseAddr(raw)
		if !isPublicProxyIP(parsed) {
			t.Fatalf("public address rejected: %s", raw)
		}
	}
}

func routeDirectProxyToTestServer(gateway *GatewayService, upstream *httptest.Server) {
	address := upstream.Listener.Addr().String()
	gateway.directTransport = &http.Transport{
		TLSClientConfig: &tls.Config{InsecureSkipVerify: true}, // Test-only TLS server.
		DialContext: func(ctx context.Context, network, _ string) (net.Conn, error) {
			return (&net.Dialer{Timeout: time.Second}).DialContext(ctx, network, address)
		},
	}
}

func TestReverseProxyPreservesMethodPathAndQuery(t *testing.T) {
	gin.SetMode(gin.TestMode)
	upstream := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		body, _ := io.ReadAll(request.Body)
		_ = json.NewEncoder(writer).Encode(map[string]any{
			"method": request.Method, "path": request.URL.Path,
			"query": request.URL.RawQuery, "body": string(body),
			"depth":         request.Header.Get("X-Tools-Proxy-Depth"),
			"authorization": request.Header.Get("Authorization"),
			"cookie":        request.Header.Get("Cookie"),
		})
	}))
	defer upstream.Close()

	toolService := newTestToolService(t, testManifest())
	gateway, err := NewGatewayService(toolService, t.TempDir(), "", "", "https://www.mmoexp.com", "proxy.example", map[string]string{"demo": upstream.URL}, 2*time.Second)
	if err != nil {
		t.Fatal(err)
	}
	router := gin.New()
	router.Any("/tools/:slug/*rest", gateway.Dispatch)
	gatewayServer := httptest.NewServer(router)
	defer gatewayServer.Close()

	request, err := http.NewRequest(http.MethodPost, gatewayServer.URL+"/tools/proxy/child?q=1", strings.NewReader("payload"))
	if err != nil {
		t.Fatal(err)
	}
	request.Host = "proxy.example"
	request.Header.Set("Content-Type", "text/plain")
	request.Header.Set("Authorization", "Bearer test-placeholder")
	request.Header.Set("Cookie", "business_session=test-placeholder")
	response, err := http.DefaultClient.Do(request)
	if err != nil {
		t.Fatal(err)
	}
	defer response.Body.Close()
	responseBody, _ := io.ReadAll(response.Body)
	if response.StatusCode != http.StatusOK {
		t.Fatalf("proxy status=%d body=%s", response.StatusCode, responseBody)
	}
	var body map[string]any
	if err := json.Unmarshal(responseBody, &body); err != nil {
		t.Fatal(err)
	}
	if body["method"] != "POST" || body["path"] != "/base/child" || body["query"] != "q=1" || body["depth"] != "1" {
		t.Fatalf("unexpected proxy request: %#v", body)
	}
	if body["authorization"] != "" || body["cookie"] != "" {
		t.Fatalf("proxy leaked request credentials: %#v", body)
	}
}

func TestReverseProxyRequiresIsolatedHostAndRejectsTraversal(t *testing.T) {
	gin.SetMode(gin.TestMode)
	upstream := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, _ *http.Request) {
		writer.WriteHeader(http.StatusNoContent)
	}))
	defer upstream.Close()

	gateway, err := NewGatewayService(newTestToolService(t, testManifest()), t.TempDir(), "", "", "https://www.mmoexp.com", "proxy.example", map[string]string{"demo": upstream.URL}, time.Second)
	if err != nil {
		t.Fatal(err)
	}
	router := gin.New()
	router.Any("/tools/:slug/*rest", gateway.Dispatch)

	wrongHost := httptest.NewRequest(http.MethodGet, "/tools/proxy/child", nil)
	wrongHost.Host = "public.example"
	wrongHostResponse := httptest.NewRecorder()
	router.ServeHTTP(wrongHostResponse, wrongHost)
	if wrongHostResponse.Code != http.StatusMisdirectedRequest {
		t.Fatalf("wrong host status=%d body=%s", wrongHostResponse.Code, wrongHostResponse.Body.String())
	}

	traversal := httptest.NewRequest(http.MethodGet, "/tools/proxy/%252e%252e/private", nil)
	traversal.Host = "proxy.example"
	traversalResponse := httptest.NewRecorder()
	router.ServeHTTP(traversalResponse, traversal)
	if traversalResponse.Code != http.StatusBadRequest {
		t.Fatalf("traversal status=%d body=%s", traversalResponse.Code, traversalResponse.Body.String())
	}
}

func TestReverseProxyStripsResponseCredentialsAndSandboxesHTML(t *testing.T) {
	gin.SetMode(gin.TestMode)
	upstream := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, _ *http.Request) {
		writer.Header().Set("Content-Type", "text/html; charset=utf-8")
		writer.Header().Set("Set-Cookie", "upstream_session=test-placeholder; Path=/")
		_, _ = writer.Write([]byte("<html><body>proxied</body></html>"))
	}))
	defer upstream.Close()

	gateway, err := NewGatewayService(newTestToolService(t, testManifest()), t.TempDir(), "", "", "https://www.mmoexp.com", "proxy.example", map[string]string{"demo": upstream.URL}, time.Second)
	if err != nil {
		t.Fatal(err)
	}
	router := gin.New()
	router.Any("/tools/:slug/*rest", gateway.Dispatch)
	gatewayServer := httptest.NewServer(router)
	defer gatewayServer.Close()
	request, err := http.NewRequest(http.MethodGet, gatewayServer.URL+"/tools/proxy/child", nil)
	if err != nil {
		t.Fatal(err)
	}
	request.Host = "proxy.example"
	response, err := http.DefaultClient.Do(request)
	if err != nil {
		t.Fatal(err)
	}
	defer response.Body.Close()

	if response.StatusCode != http.StatusOK {
		t.Fatalf("status=%d", response.StatusCode)
	}
	if response.Header.Get("Set-Cookie") != "" {
		t.Fatalf("proxy forwarded Set-Cookie: %q", response.Header.Get("Set-Cookie"))
	}
	if !strings.Contains(response.Header.Get("Content-Security-Policy"), "sandbox") {
		t.Fatalf("sandbox CSP missing: %q", response.Header.Get("Content-Security-Policy"))
	}
	if !strings.Contains(response.Header.Get("Content-Security-Policy"), "base-uri 'self'") || strings.Contains(response.Header.Get("Content-Security-Policy"), "base-uri 'none'") {
		t.Fatalf("proxy base CSP is incompatible with the injected base element: %q", response.Header.Get("Content-Security-Policy"))
	}
}

func TestGatewayUsesSeparatePublicAndAdminIndexFiles(t *testing.T) {
	gin.SetMode(gin.TestMode)
	webRoot := t.TempDir()
	adminIndex := filepath.Join(webRoot, "index.html")
	toolsIndex := filepath.Join(webRoot, "tools-index.html")
	if err := os.WriteFile(adminIndex, []byte("admin-shell"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(toolsIndex, []byte("tools-shell"), 0o600); err != nil {
		t.Fatal(err)
	}
	gateway, err := NewGatewayService(newTestToolService(t, testManifest()), webRoot, "", toolsIndex, "https://www.mmoexp.com", "", nil, time.Second)
	if err != nil {
		t.Fatal(err)
	}
	for name, testCase := range map[string]struct {
		handler  gin.HandlerFunc
		expected string
	}{
		"admin": {gateway.ServeAdminIndex, "admin-shell"},
		"tools": {gateway.ServeIndex, "tools-shell"},
	} {
		t.Run(name, func(t *testing.T) {
			router := gin.New()
			router.GET("/", testCase.handler)
			recorder := httptest.NewRecorder()
			router.ServeHTTP(recorder, httptest.NewRequest(http.MethodGet, "/", nil))
			if recorder.Code != http.StatusOK || strings.TrimSpace(recorder.Body.String()) != testCase.expected {
				t.Fatalf("status=%d body=%q", recorder.Code, recorder.Body.String())
			}
		})
	}
}

func TestRootToolsHubServesPublicIndex(t *testing.T) {
	gin.SetMode(gin.TestMode)
	webRoot := t.TempDir()
	toolsIndex := filepath.Join(webRoot, "tools-index.html")
	if err := os.WriteFile(toolsIndex, []byte("all-tools-shell"), 0o600); err != nil {
		t.Fatal(err)
	}
	gateway, err := NewGatewayService(newTestToolService(t, testManifest()), webRoot, "", toolsIndex, "https://www.mmoexp.com", "", nil, time.Second)
	if err != nil {
		t.Fatal(err)
	}
	router := gin.New()
	router.GET("/tools", gateway.ServeIndex)
	recorder := httptest.NewRecorder()
	router.ServeHTTP(recorder, httptest.NewRequest(http.MethodGet, "/tools", nil))
	if recorder.Code != http.StatusOK || strings.TrimSpace(recorder.Body.String()) != "all-tools-shell" {
		t.Fatalf("status=%d body=%q", recorder.Code, recorder.Body.String())
	}
}

func TestReverseProxyRejectsLoopDepth(t *testing.T) {
	gin.SetMode(gin.TestMode)
	toolService := newTestToolService(t, testManifest())
	gateway, err := NewGatewayService(toolService, t.TempDir(), "", "", "https://www.mmoexp.com", "proxy.example", map[string]string{"demo": "https://example.org"}, time.Second)
	if err != nil {
		t.Fatal(err)
	}
	router := gin.New()
	router.Any("/tools/:slug/*rest", gateway.Dispatch)
	request := httptest.NewRequest(http.MethodGet, "/tools/proxy/x", nil)
	request.Header.Set("X-Tools-Proxy-Depth", "1")
	recorder := httptest.NewRecorder()
	router.ServeHTTP(recorder, request)
	if recorder.Code != http.StatusLoopDetected {
		t.Fatalf("status=%d body=%s", recorder.Code, recorder.Body.String())
	}
}

func TestPageRouteStaysOnCanonicalURL(t *testing.T) {
	gin.SetMode(gin.TestMode)
	toolService := newTestToolService(t, testManifest())
	gateway, err := NewGatewayService(toolService, t.TempDir(), "", "", "https://www.mmoexp.com", "", nil, time.Second)
	if err != nil {
		t.Fatal(err)
	}
	router := gin.New()
	router.GET("/tools/:slug", gateway.Dispatch)
	recorder := httptest.NewRecorder()
	router.ServeHTTP(recorder, httptest.NewRequest(http.MethodGet, "/tools/gearing-exp", nil))
	if recorder.Code != http.StatusOK || recorder.Header().Get("Location") != "" {
		t.Fatalf("status=%d location=%q", recorder.Code, recorder.Header().Get("Location"))
	}
	if !strings.Contains(recorder.Body.String(), "https://example.org/gearing") {
		t.Fatalf("transition target missing: %s", recorder.Body.String())
	}
}

func TestLegacyPageRouteRedirectsToCanonicalURL(t *testing.T) {
	gin.SetMode(gin.TestMode)
	gateway, err := NewGatewayService(newTestToolService(t, testManifest()), t.TempDir(), "", "", "https://www.mmoexp.com", "", nil, time.Second)
	if err != nil {
		t.Fatal(err)
	}
	router := gin.New()
	router.GET("/:context/tools/:slug", gateway.LegacyDispatch)
	recorder := httptest.NewRecorder()
	router.ServeHTTP(recorder, httptest.NewRequest(http.MethodGet, "/Poe-2/tools/gearing-exp?q=1", nil))
	if recorder.Code != http.StatusPermanentRedirect || recorder.Header().Get("Location") != "/tools/gearing-exp?q=1" {
		t.Fatalf("status=%d location=%q", recorder.Code, recorder.Header().Get("Location"))
	}
}

func TestLegacyRouteRejectsWrongContext(t *testing.T) {
	gin.SetMode(gin.TestMode)
	gateway, err := NewGatewayService(newTestToolService(t, testManifest()), t.TempDir(), "", "", "https://www.mmoexp.com", "", nil, time.Second)
	if err != nil {
		t.Fatal(err)
	}
	router := gin.New()
	router.GET("/:context/tools/:slug", gateway.LegacyDispatch)
	recorder := httptest.NewRecorder()
	router.ServeHTTP(recorder, httptest.NewRequest(http.MethodGet, "/D4/tools/gearing-exp", nil))
	if recorder.Code != http.StatusNotFound {
		t.Fatalf("status=%d body=%s", recorder.Code, recorder.Body.String())
	}
}
