package initialize

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"gearing-gva/config"
	"gearing-gva/model"
	"gearing-gva/service"
	"github.com/gin-gonic/gin"
	"golang.org/x/crypto/bcrypt"
)

func TestRouterSeparatesPublicToolsPathsFromManagementPaths(t *testing.T) {
	engine := newTestRouter(t)

	tests := []struct {
		path       string
		statusCode int
		body       string
		location   string
	}{
		{path: "/", statusCode: http.StatusOK, body: "Game Tool Center"},
		{path: "/api/v1/tools/contexts", statusCode: http.StatusOK, body: `"contextKey":"Poe-2"`},
		{path: "/tools/api/v1/tools/contexts", statusCode: http.StatusOK, body: `"contextKey":"Poe-2"`},
		{path: "/tools-hub/api/v1/tools/contexts", statusCode: http.StatusNotFound},
		{path: "/assets/test.js", statusCode: http.StatusOK, body: "public-tools-asset"},
		{path: "/tools/assets/test.js", statusCode: http.StatusOK, body: "public-tools-asset"},
		{path: "/tools-hub/assets/test.js", statusCode: http.StatusNotFound},
		{path: "/favicon.png", statusCode: http.StatusOK, body: "test-favicon"},
		{path: "/tools/favicon.png", statusCode: http.StatusOK, body: "test-favicon"},
		{path: "/tools-hub/favicon.png", statusCode: http.StatusNotFound},
		{path: "/gearing-exp", statusCode: http.StatusFound, location: "https://readdy-76427e.pages.dev/gearing-exp"},
		{path: "/poe2/gearing", statusCode: http.StatusFound, location: "https://readdy-76427e.pages.dev/gearing-exp"},
		{path: "/tools", statusCode: http.StatusOK, body: "Game Tool Center"},
		{path: "/tools/gearing-exp", statusCode: http.StatusFound, location: "https://readdy-76427e.pages.dev/gearing-exp"},
		{path: "/Poe-2/tools/gearing-exp", statusCode: http.StatusPermanentRedirect, location: "/tools/gearing-exp"},
		{path: "/tools-hub/admin", statusCode: http.StatusOK, body: "management-console"},
	}

	for _, test := range tests {
		t.Run(test.path, func(t *testing.T) {
			request := httptest.NewRequest(http.MethodGet, test.path, nil)
			response := httptest.NewRecorder()
			engine.ServeHTTP(response, request)
			if response.Code != test.statusCode {
				t.Fatalf("status = %d, want %d; body = %s", response.Code, test.statusCode, response.Body.String())
			}
			if test.body != "" && !strings.Contains(response.Body.String(), test.body) {
				t.Fatalf("body %q does not contain %q", response.Body.String(), test.body)
			}
			if test.location != "" && response.Header().Get("Location") != test.location {
				t.Fatalf("location = %q, want %q", response.Header().Get("Location"), test.location)
			}
		})
	}

	request := httptest.NewRequest(http.MethodPost, "/tools/api/v1/admin/auth/login", strings.NewReader(`{"username":"admin","password":"test-password"}`))
	request.Header.Set("Content-Type", "application/json")
	response := httptest.NewRecorder()
	engine.ServeHTTP(response, request)
	if response.Code != http.StatusNotFound {
		t.Fatalf("public API exposed management login with status %d", response.Code)
	}

	request = httptest.NewRequest(http.MethodGet, "/tools/api/v1/admin/manifest", nil)
	response = httptest.NewRecorder()
	engine.ServeHTTP(response, request)
	if response.Code != http.StatusNotFound {
		t.Fatalf("public API exposed management manifest with status %d", response.Code)
	}

	request = httptest.NewRequest(http.MethodPost, "/tools/gearing-exp", nil)
	response = httptest.NewRecorder()
	engine.ServeHTTP(response, request)
	if response.Code != http.StatusMethodNotAllowed {
		t.Fatalf("external tool accepted POST with status %d", response.Code)
	}
}

func TestProxyHostIsolationHidesManagementPaths(t *testing.T) {
	engine := gin.New()
	engine.Use(proxyHostIsolation("proxy.example"))
	engine.GET("/tools/demo", func(c *gin.Context) { c.Status(http.StatusOK) })
	engine.GET("/tools-hub/admin", func(c *gin.Context) { c.Status(http.StatusOK) })

	publicRequest := httptest.NewRequest(http.MethodGet, "/tools/demo", nil)
	publicRequest.Host = "proxy.example"
	publicResponse := httptest.NewRecorder()
	engine.ServeHTTP(publicResponse, publicRequest)
	if publicResponse.Code != http.StatusOK {
		t.Fatalf("proxy tool status=%d", publicResponse.Code)
	}

	adminRequest := httptest.NewRequest(http.MethodGet, "/tools-hub/admin", nil)
	adminRequest.Host = "proxy.example"
	adminResponse := httptest.NewRecorder()
	engine.ServeHTTP(adminResponse, adminRequest)
	if adminResponse.Code != http.StatusNotFound {
		t.Fatalf("management path exposed on proxy host with status=%d", adminResponse.Code)
	}
}

func newTestRouter(t *testing.T) http.Handler {
	t.Helper()
	root := t.TempDir()
	webRoot := filepath.Join(root, "web")
	if err := os.MkdirAll(filepath.Join(webRoot, "assets"), 0o750); err != nil {
		t.Fatal(err)
	}
	for path, contents := range map[string]string{
		filepath.Join(webRoot, "index.html"):            `<html><head><title>management-console</title></head><body><div id="app"></div></body></html>`,
		filepath.Join(webRoot, "assets", "favicon.png"): "test-favicon",
		filepath.Join(webRoot, "assets", "test.js"):     "public-tools-asset",
	} {
		if err := os.WriteFile(path, []byte(contents), 0o640); err != nil {
			t.Fatal(err)
		}
	}

	dataFile := filepath.Join(root, "routes.json")
	manifest := model.RouteManifest{
		Version: 1,
		Contexts: []model.ToolContext{{
			ContextKey: "Poe-2", Label: "Path of Exile 2", ShortLabel: "POE 2",
			Tools: []model.ToolMapping{
				{
					Slug: "gearing-exp", Name: "Gearing Exp", Kind: model.ToolKindExternal,
					Target: "https://readdy-76427e.pages.dev/gearing-exp",
				},
				{
					Slug: "nested-gearing", Name: "Nested Gearing", Path: "/tools/poe2/gearing",
					Kind: model.ToolKindExternal, Target: "https://readdy-76427e.pages.dev/gearing-exp",
				},
			},
		}},
	}
	data, err := json.Marshal(manifest)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(dataFile, data, 0o640); err != nil {
		t.Fatal(err)
	}

	toolService, err := service.NewToolService(dataFile)
	if err != nil {
		t.Fatal(err)
	}
	gatewayService, err := service.NewGatewayService(toolService, webRoot, "", "", "https://www.mmoexp.com", "", nil, time.Second)
	if err != nil {
		t.Fatal(err)
	}
	passwordHash, err := bcrypt.GenerateFromPassword([]byte("test-password"), bcrypt.MinCost)
	if err != nil {
		t.Fatal(err)
	}
	authService, err := service.NewAdminAuthService(service.AdminAuthOptions{
		Username: "admin", PasswordHash: string(passwordHash),
		IdleTTL: time.Minute, AbsoluteTTL: time.Hour,
		CookieName: "tools_admin_session", CookiePath: "/tools-hub/api/v1/admin",
	})
	if err != nil {
		t.Fatal(err)
	}

	cfg := config.Server{Gateway: config.Gateway{WebRoot: webRoot}}
	return Router(cfg, toolService, gatewayService, authService)
}
