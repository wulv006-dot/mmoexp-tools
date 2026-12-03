package service

import (
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"testing"
	"time"

	"golang.org/x/crypto/bcrypt"
)

func newTestAdminAuth(t *testing.T, idle, absolute time.Duration) *AdminAuthService {
	t.Helper()
	hash, err := bcrypt.GenerateFromPassword([]byte("correct-horse-battery-staple"), bcrypt.MinCost)
	if err != nil {
		t.Fatal(err)
	}
	auth, err := NewAdminAuthService(AdminAuthOptions{
		Username: "admin", PasswordHash: string(hash), IdleTTL: idle, AbsoluteTTL: absolute,
		CookieName: "tools_admin_session", CookiePath: "/tools-hub/api/v1/admin",
	})
	if err != nil {
		t.Fatal(err)
	}
	return auth
}

func TestAdminAuthLoginAuthenticateCSRFAndLogout(t *testing.T) {
	auth := newTestAdminAuth(t, 30*time.Minute, 8*time.Hour)
	rawSession, info, err := auth.Login("admin", "correct-horse-battery-staple")
	if err != nil || rawSession == "" || info.CSRFToken == "" || info.Username != "admin" {
		t.Fatalf("unexpected login result: session=%t info=%#v err=%v", rawSession != "", info, err)
	}
	if _, err := auth.AuthorizeMutation(rawSession, "wrong"); !errors.Is(err, ErrInvalidCSRF) {
		t.Fatalf("expected csrf rejection, got %v", err)
	}
	if _, err := auth.AuthorizeMutation(rawSession, info.CSRFToken); err != nil {
		t.Fatalf("valid csrf rejected: %v", err)
	}
	auth.Logout(rawSession)
	if _, err := auth.Authenticate(rawSession); !errors.Is(err, ErrInvalidSession) {
		t.Fatalf("logged out session remained valid: %v", err)
	}
}

func TestAdminAuthRejectsCredentialsAndInvalidConfiguration(t *testing.T) {
	auth := newTestAdminAuth(t, 30*time.Minute, 8*time.Hour)
	for _, testCase := range []struct{ username, password string }{
		{"other", "correct-horse-battery-staple"},
		{"admin", "wrong"},
		{"", "correct-horse-battery-staple"},
		{"admin", string(make([]byte, 73))},
	} {
		if _, _, err := auth.Login(testCase.username, testCase.password); !errors.Is(err, ErrInvalidCredentials) {
			t.Fatalf("credentials should be rejected: user=%q err=%v", testCase.username, err)
		}
	}
	if _, err := NewAdminAuthService(AdminAuthOptions{Username: "admin", PasswordHash: "plaintext"}); err == nil {
		t.Fatal("plaintext password configuration was accepted")
	}
}

func TestAdminAuthIdleAndAbsoluteExpiration(t *testing.T) {
	auth := newTestAdminAuth(t, 10*time.Minute, time.Hour)
	now := time.Date(2026, 8, 3, 8, 0, 0, 0, time.UTC)
	auth.now = func() time.Time { return now }
	rawSession, _, err := auth.Login("admin", "correct-horse-battery-staple")
	if err != nil {
		t.Fatal(err)
	}
	now = now.Add(9 * time.Minute)
	if _, err := auth.Authenticate(rawSession); err != nil {
		t.Fatalf("active session expired too early: %v", err)
	}
	now = now.Add(11 * time.Minute)
	if _, err := auth.Authenticate(rawSession); !errors.Is(err, ErrInvalidSession) {
		t.Fatalf("idle session did not expire: %v", err)
	}

	auth = newTestAdminAuth(t, 20*time.Minute, time.Hour)
	now = time.Date(2026, 8, 3, 8, 0, 0, 0, time.UTC)
	auth.now = func() time.Time { return now }
	rawSession, _, _ = auth.Login("admin", "correct-horse-battery-staple")
	for range 5 {
		now = now.Add(10 * time.Minute)
		if _, err := auth.Authenticate(rawSession); err != nil {
			t.Fatalf("session expired before absolute lifetime: %v", err)
		}
	}
	now = now.Add(10 * time.Minute)
	if _, err := auth.Authenticate(rawSession); !errors.Is(err, ErrInvalidSession) {
		t.Fatalf("absolute lifetime was extended: %v", err)
	}
}

func TestAdminAuthConcurrentValidationAndLogout(t *testing.T) {
	auth := newTestAdminAuth(t, 30*time.Minute, 8*time.Hour)
	rawSession, _, err := auth.Login("admin", "correct-horse-battery-staple")
	if err != nil {
		t.Fatal(err)
	}
	var wait sync.WaitGroup
	for range 20 {
		wait.Add(1)
		go func() {
			defer wait.Done()
			for range 25 {
				_, _ = auth.Authenticate(rawSession)
			}
		}()
	}
	wait.Wait()
	auth.Logout(rawSession)
}

func TestAdminAuthChangesAndPersistsCredentials(t *testing.T) {
	credentialFile := filepath.Join(t.TempDir(), "private", "admin-credentials.json")
	auth := newPersistentTestAdminAuth(t, credentialFile)
	firstSession, _, err := auth.Login("admin", "correct-horse-battery-staple")
	if err != nil {
		t.Fatal(err)
	}
	secondSession, _, err := auth.Login("admin", "correct-horse-battery-staple")
	if err != nil {
		t.Fatal(err)
	}
	if err := auth.ChangeCredentials("correct-horse-battery-staple", "管理员", "new-correct-horse-battery-staple"); err != nil {
		t.Fatalf("change credentials failed: %v", err)
	}
	for _, session := range []string{firstSession, secondSession} {
		if _, err := auth.Authenticate(session); !errors.Is(err, ErrInvalidSession) {
			t.Fatalf("old session remained valid: %v", err)
		}
	}
	if _, _, err := auth.Login("admin", "correct-horse-battery-staple"); !errors.Is(err, ErrInvalidCredentials) {
		t.Fatalf("old credentials remained valid: %v", err)
	}
	if _, _, err := auth.Login("管理员", "new-correct-horse-battery-staple"); err != nil {
		t.Fatalf("new credentials rejected: %v", err)
	}
	info, err := os.Stat(credentialFile)
	if err != nil {
		t.Fatal(err)
	}
	if runtime.GOOS != "windows" && info.Mode().Perm()&0o077 != 0 {
		t.Fatalf("credential file permissions are too broad: %o", info.Mode().Perm())
	}
	credentialData, err := os.ReadFile(credentialFile)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(credentialData), "new-correct-horse-battery-staple") {
		t.Fatal("credential file contains plaintext password")
	}

	restarted, err := NewAdminAuthService(AdminAuthOptions{
		Username: "ignored", PasswordHash: "$2a$04$invalidinvalidinvalidinvalidinvalidinvalidinvalidinvalidi",
		CredentialFile: credentialFile, IdleTTL: 30 * time.Minute, AbsoluteTTL: 8 * time.Hour,
		CookieName: "tools_admin_session", CookiePath: "/tools-hub/api/v1/admin",
	})
	if err != nil {
		t.Fatalf("reload persisted credentials failed: %v", err)
	}
	if _, _, err := restarted.Login("管理员", "new-correct-horse-battery-staple"); err != nil {
		t.Fatalf("persisted credentials rejected after restart: %v", err)
	}
}

func TestAdminAuthCredentialChangeFailureKeepsOldState(t *testing.T) {
	credentialFile := filepath.Join(t.TempDir(), "private", "admin-credentials.json")
	auth := newPersistentTestAdminAuth(t, credentialFile)
	rawSession, _, err := auth.Login("admin", "correct-horse-battery-staple")
	if err != nil {
		t.Fatal(err)
	}
	if err := auth.ChangeCredentials("wrong-password", "new-admin", "new-correct-horse-battery-staple"); !errors.Is(err, ErrCurrentPassword) {
		t.Fatalf("wrong current password was not rejected: %v", err)
	}
	if _, err := auth.Authenticate(rawSession); err != nil {
		t.Fatalf("wrong current password revoked session: %v", err)
	}
	blockingFile := filepath.Join(t.TempDir(), "not-a-directory")
	if err := os.WriteFile(blockingFile, []byte("x"), 0o600); err != nil {
		t.Fatal(err)
	}
	auth.credentialsFile = filepath.Join(blockingFile, "credentials.json")
	if err := auth.ChangeCredentials("correct-horse-battery-staple", "new-admin", "new-correct-horse-battery-staple"); !errors.Is(err, ErrCredentialPersistence) {
		t.Fatalf("persistence failure was not returned: %v", err)
	}
	if _, err := auth.Authenticate(rawSession); err != nil {
		t.Fatalf("persistence failure revoked session: %v", err)
	}
	if _, _, err := auth.Login("admin", "correct-horse-battery-staple"); err != nil {
		t.Fatalf("persistence failure changed credentials: %v", err)
	}
}

func TestAdminAuthRejectsInvalidCredentialChangesAndCorruptFile(t *testing.T) {
	credentialFile := filepath.Join(t.TempDir(), "private", "admin-credentials.json")
	auth := newPersistentTestAdminAuth(t, credentialFile)
	for _, testCase := range []struct{ username, password string }{
		{"", "new-correct-horse-battery-staple"},
		{" admin", "new-correct-horse-battery-staple"},
		{"admin\n", "new-correct-horse-battery-staple"},
		{"admin", "too-short"},
		{"admin", string(make([]byte, 73))},
	} {
		if err := auth.ChangeCredentials("correct-horse-battery-staple", testCase.username, testCase.password); !errors.Is(err, ErrInvalidCredentialChange) {
			t.Fatalf("invalid change accepted: username=%q err=%v", testCase.username, err)
		}
	}
	if err := auth.ChangeCredentials("correct-horse-battery-staple", "admin", "correct-horse-battery-staple"); !errors.Is(err, ErrCredentialsUnchanged) {
		t.Fatalf("unchanged credentials accepted: %v", err)
	}
	if err := os.WriteFile(credentialFile, []byte("{broken"), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := NewAdminAuthService(AdminAuthOptions{
		CredentialFile: credentialFile, IdleTTL: 30 * time.Minute, AbsoluteTTL: 8 * time.Hour,
		CookieName: "tools_admin_session", CookiePath: "/tools-hub/api/v1/admin",
	}); err == nil {
		t.Fatal("corrupt credential file did not fail closed")
	}
}

func TestAdminAuthConcurrentOldLoginCannotSurviveCredentialChange(t *testing.T) {
	auth := newPersistentTestAdminAuth(t, filepath.Join(t.TempDir(), "private", "admin-credentials.json"))
	start := make(chan struct{})
	var wait sync.WaitGroup
	var sessionsMu sync.Mutex
	var sessions []string
	for range 8 {
		wait.Add(1)
		go func() {
			defer wait.Done()
			<-start
			for range 10 {
				raw, _, err := auth.Login("admin", "correct-horse-battery-staple")
				if err == nil {
					sessionsMu.Lock()
					sessions = append(sessions, raw)
					sessionsMu.Unlock()
				}
			}
		}()
	}
	close(start)
	if err := auth.ChangeCredentials("correct-horse-battery-staple", "new-admin", "new-correct-horse-battery-staple"); err != nil {
		t.Fatal(err)
	}
	wait.Wait()
	for _, raw := range sessions {
		if _, err := auth.Authenticate(raw); !errors.Is(err, ErrInvalidSession) {
			t.Fatalf("old-password login survived credential change: %v", err)
		}
	}
}

func newPersistentTestAdminAuth(t *testing.T, credentialFile string) *AdminAuthService {
	t.Helper()
	hash, err := bcrypt.GenerateFromPassword([]byte("correct-horse-battery-staple"), bcrypt.MinCost)
	if err != nil {
		t.Fatal(err)
	}
	auth, err := NewAdminAuthService(AdminAuthOptions{
		Username: "admin", PasswordHash: string(hash), CredentialFile: credentialFile,
		IdleTTL: 30 * time.Minute, AbsoluteTTL: 8 * time.Hour,
		CookieName: "tools_admin_session", CookiePath: "/tools-hub/api/v1/admin",
	})
	if err != nil {
		t.Fatal(err)
	}
	return auth
}
