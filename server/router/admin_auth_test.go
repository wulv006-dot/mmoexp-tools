package router

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	v1 "gearing-gva/api/v1"
	"gearing-gva/service"
	"github.com/gin-gonic/gin"
	"golang.org/x/crypto/bcrypt"
)

func TestAdminCookieSessionFlowAndCSRF(t *testing.T) {
	gin.SetMode(gin.TestMode)
	auth := testAuthService(t, true)
	toolService := testToolService(t)
	engine := gin.New()
	RegisterAdmin(engine.Group("/tools-hub/api/v1"), v1.NewAdminAPI(toolService), v1.NewAdminAuthAPI(auth), auth)

	login := performJSON(engine, http.MethodPost, "/tools-hub/api/v1/admin/auth/login", `{"username":"admin","password":"test-password"}`, "", "")
	if login.Code != http.StatusOK {
		t.Fatalf("login failed: status=%d body=%s", login.Code, login.Body.String())
	}
	cookies := login.Result().Cookies()
	if len(cookies) != 1 {
		t.Fatalf("expected one session cookie, got %d", len(cookies))
	}
	cookie := cookies[0]
	if !cookie.HttpOnly || !cookie.Secure || cookie.SameSite != http.SameSiteStrictMode || cookie.Path != "/tools-hub/api/v1/admin" || cookie.Domain != "" {
		t.Fatalf("unsafe cookie attributes: %#v", cookie)
	}
	var payload struct {
		Data struct {
			CSRFToken string `json:"csrfToken"`
		} `json:"data"`
	}
	if err := json.Unmarshal(login.Body.Bytes(), &payload); err != nil || payload.Data.CSRFToken == "" {
		t.Fatalf("missing csrf token: %v body=%s", err, login.Body.String())
	}

	manifest := performJSON(engine, http.MethodGet, "/tools-hub/api/v1/admin/manifest", "", cookie.String(), "")
	if manifest.Code != http.StatusOK {
		t.Fatalf("authenticated manifest failed: status=%d body=%s", manifest.Code, manifest.Body.String())
	}
	withoutCSRF := performJSON(engine, http.MethodPut, "/tools-hub/api/v1/admin/settings/public-origin", `{"publicOrigin":""}`, cookie.String(), "")
	if withoutCSRF.Code != http.StatusForbidden || !strings.Contains(withoutCSRF.Body.String(), `"code":40310`) {
		t.Fatalf("missing csrf was not rejected: status=%d body=%s", withoutCSRF.Code, withoutCSRF.Body.String())
	}
	logout := performJSON(engine, http.MethodPost, "/tools-hub/api/v1/admin/auth/logout", `{}`, cookie.String(), payload.Data.CSRFToken)
	if logout.Code != http.StatusOK || len(logout.Result().Cookies()) != 1 || logout.Result().Cookies()[0].MaxAge != -1 {
		t.Fatalf("logout failed to clear cookie: status=%d headers=%v body=%s", logout.Code, logout.Header(), logout.Body.String())
	}
	afterLogout := performJSON(engine, http.MethodGet, "/tools-hub/api/v1/admin/manifest", "", cookie.String(), "")
	if afterLogout.Code != http.StatusUnauthorized {
		t.Fatalf("logged out cookie remained valid: status=%d body=%s", afterLogout.Code, afterLogout.Body.String())
	}
}

func TestAdminLoginUsesGenericFailureAndBodyLimit(t *testing.T) {
	auth := testAuthService(t, false)
	toolService := testToolService(t)
	engine := gin.New()
	RegisterAdmin(engine.Group("/tools-hub/api/v1"), v1.NewAdminAPI(toolService), v1.NewAdminAuthAPI(auth), auth)
	for _, body := range []string{
		`{"username":"unknown","password":"test-password"}`,
		`{"username":"admin","password":"wrong-password"}`,
	} {
		response := performJSON(engine, http.MethodPost, "/tools-hub/api/v1/admin/auth/login", body, "", "")
		if response.Code != http.StatusUnauthorized || !strings.Contains(response.Body.String(), `"code":40110`) {
			t.Fatalf("unexpected credential failure: status=%d body=%s", response.Code, response.Body.String())
		}
	}
	largeBody := `{"username":"admin","password":"` + strings.Repeat("x", 5000) + `"}`
	response := performJSON(engine, http.MethodPost, "/tools-hub/api/v1/admin/auth/login", largeBody, "", "")
	if response.Code != http.StatusBadRequest {
		t.Fatalf("oversized login body was accepted: status=%d body=%s", response.Code, response.Body.String())
	}
}

func TestAdminLoginTemporarilyRateLimitsRepeatedFailures(t *testing.T) {
	gin.SetMode(gin.TestMode)
	auth := testAuthService(t, true)
	toolService := testToolService(t)
	engine := gin.New()
	RegisterAdmin(engine.Group("/tools-hub/api/v1"), v1.NewAdminAPI(toolService), v1.NewAdminAuthAPI(auth), auth)

	for attempt := 1; attempt <= 11; attempt++ {
		result := performJSON(engine, http.MethodPost, "/tools-hub/api/v1/admin/auth/login", `{"username":"admin","password":"wrong-password"}`, "", "")
		if attempt <= 10 && result.Code != http.StatusUnauthorized {
			t.Fatalf("attempt %d status=%d body=%s", attempt, result.Code, result.Body.String())
		}
		if attempt == 11 {
			if result.Code != http.StatusTooManyRequests || result.Header().Get("Retry-After") == "" {
				t.Fatalf("rate limit status=%d retry=%q body=%s", result.Code, result.Header().Get("Retry-After"), result.Body.String())
			}
		}
	}
}

func TestAdminCredentialChangeRequiresSessionCSRFAndCurrentPassword(t *testing.T) {
	auth := testAuthService(t, true)
	toolService := testToolService(t)
	engine := gin.New()
	RegisterAdmin(engine.Group("/tools-hub/api/v1"), v1.NewAdminAPI(toolService), v1.NewAdminAuthAPI(auth), auth)

	login := performJSON(engine, http.MethodPost, "/tools-hub/api/v1/admin/auth/login", `{"username":"admin","password":"test-password"}`, "", "")
	if login.Code != http.StatusOK {
		t.Fatalf("login failed: status=%d body=%s", login.Code, login.Body.String())
	}
	cookie := login.Result().Cookies()[0]
	var loginPayload struct {
		Data struct {
			CSRFToken string `json:"csrfToken"`
		} `json:"data"`
	}
	if err := json.Unmarshal(login.Body.Bytes(), &loginPayload); err != nil {
		t.Fatal(err)
	}
	path := "/tools-hub/api/v1/admin/auth/credentials"
	body := `{"currentPassword":"test-password","newUsername":"新管理员","newPassword":"new-test-password","newPasswordConfirm":"new-test-password"}`
	unauthenticated := performJSON(engine, http.MethodPut, path, body, "", "")
	if unauthenticated.Code != http.StatusUnauthorized {
		t.Fatalf("unauthenticated credential change was accepted: status=%d", unauthenticated.Code)
	}
	withoutCSRF := performJSON(engine, http.MethodPut, path, body, cookie.String(), "")
	if withoutCSRF.Code != http.StatusForbidden {
		t.Fatalf("credential change without csrf was accepted: status=%d body=%s", withoutCSRF.Code, withoutCSRF.Body.String())
	}
	wrongCurrent := performJSON(engine, http.MethodPut, path, strings.Replace(body, "test-password", "wrong-password", 1), cookie.String(), loginPayload.Data.CSRFToken)
	if wrongCurrent.Code != http.StatusUnauthorized || !strings.Contains(wrongCurrent.Body.String(), `"code":40112`) {
		t.Fatalf("wrong current password response mismatch: status=%d body=%s", wrongCurrent.Code, wrongCurrent.Body.String())
	}
	manifest := performJSON(engine, http.MethodGet, "/tools-hub/api/v1/admin/manifest", "", cookie.String(), "")
	if manifest.Code != http.StatusOK {
		t.Fatalf("wrong current password invalidated session: status=%d", manifest.Code)
	}
	mismatch := performJSON(engine, http.MethodPut, path, strings.Replace(body, `"newPasswordConfirm":"new-test-password"`, `"newPasswordConfirm":"different-password"`, 1), cookie.String(), loginPayload.Data.CSRFToken)
	if mismatch.Code != http.StatusBadRequest {
		t.Fatalf("password confirmation mismatch was accepted: status=%d body=%s", mismatch.Code, mismatch.Body.String())
	}
	largeBody := `{"currentPassword":"test-password","newUsername":"admin","newPassword":"` + strings.Repeat("x", 5000) + `","newPasswordConfirm":"` + strings.Repeat("x", 5000) + `"}`
	oversized := performJSON(engine, http.MethodPut, path, largeBody, cookie.String(), loginPayload.Data.CSRFToken)
	if oversized.Code != http.StatusBadRequest {
		t.Fatalf("oversized credential change was accepted: status=%d", oversized.Code)
	}
	changed := performJSON(engine, http.MethodPut, path, body, cookie.String(), loginPayload.Data.CSRFToken)
	if changed.Code != http.StatusOK || len(changed.Result().Cookies()) != 1 || changed.Result().Cookies()[0].MaxAge != -1 {
		t.Fatalf("credential change failed: status=%d headers=%v body=%s", changed.Code, changed.Header(), changed.Body.String())
	}
	afterChange := performJSON(engine, http.MethodGet, "/tools-hub/api/v1/admin/manifest", "", cookie.String(), "")
	if afterChange.Code != http.StatusUnauthorized {
		t.Fatalf("old session remained valid: status=%d", afterChange.Code)
	}
	oldLogin := performJSON(engine, http.MethodPost, "/tools-hub/api/v1/admin/auth/login", `{"username":"admin","password":"test-password"}`, "", "")
	if oldLogin.Code != http.StatusUnauthorized {
		t.Fatalf("old credentials remained valid: status=%d", oldLogin.Code)
	}
	newLogin := performJSON(engine, http.MethodPost, "/tools-hub/api/v1/admin/auth/login", `{"username":"新管理员","password":"new-test-password"}`, "", "")
	if newLogin.Code != http.StatusOK {
		t.Fatalf("new credentials rejected: status=%d body=%s", newLogin.Code, newLogin.Body.String())
	}
}

func testAuthService(t *testing.T, secure bool) *service.AdminAuthService {
	t.Helper()
	hash, err := bcrypt.GenerateFromPassword([]byte("test-password"), bcrypt.MinCost)
	if err != nil {
		t.Fatal(err)
	}
	auth, err := service.NewAdminAuthService(service.AdminAuthOptions{
		Username: "admin", PasswordHash: string(hash), IdleTTL: 30 * time.Minute,
		AbsoluteTTL: 8 * time.Hour, CookieName: "tools_admin_session",
		CookiePath: "/tools-hub/api/v1/admin", CookieSecure: secure,
		CredentialFile: filepath.Join(t.TempDir(), "private", "admin-credentials.json"),
	})
	if err != nil {
		t.Fatal(err)
	}
	return auth
}

func testToolService(t *testing.T) *service.ToolService {
	t.Helper()
	dataFile := filepath.Join(t.TempDir(), "routes.json")
	data := `{"version":1,"updatedAt":"2026-08-03T00:00:00Z","contexts":[{"contextKey":"Poe-2","label":"Path of Exile 2","shortLabel":"POE 2","tools":[]}]}`
	if err := os.WriteFile(dataFile, []byte(data), 0o600); err != nil {
		t.Fatal(err)
	}
	toolService, err := service.NewToolService(dataFile)
	if err != nil {
		t.Fatal(err)
	}
	return toolService
}

func performJSON(handler http.Handler, method, path, body, cookie, csrf string) *httptest.ResponseRecorder {
	request := httptest.NewRequest(method, path, bytes.NewBufferString(body))
	request.Header.Set("Content-Type", "application/json")
	if cookie != "" {
		request.Header.Set("Cookie", cookie)
	}
	if csrf != "" {
		request.Header.Set("X-Admin-CSRF", csrf)
	}
	response := httptest.NewRecorder()
	handler.ServeHTTP(response, request)
	return response
}
