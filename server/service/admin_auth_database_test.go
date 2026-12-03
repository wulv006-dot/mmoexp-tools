package service

import (
	"context"
	"errors"
	"sync"
	"testing"
	"time"

	"golang.org/x/crypto/bcrypt"
)

type memoryCredentialRepository struct {
	mu          sync.Mutex
	snapshot    AdminCredentialSnapshot
	unavailable bool
}

func (r *memoryCredentialRepository) Current(context.Context) (AdminCredentialSnapshot, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.unavailable {
		return AdminCredentialSnapshot{}, errors.New("database unavailable")
	}
	if r.snapshot.Version == 0 {
		return AdminCredentialSnapshot{}, ErrCredentialNotFound
	}
	return r.snapshot, nil
}

func (r *memoryCredentialRepository) Bootstrap(_ context.Context, username, passwordHash string) (AdminCredentialSnapshot, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.unavailable {
		return AdminCredentialSnapshot{}, errors.New("database unavailable")
	}
	if r.snapshot.Version == 0 {
		r.snapshot = AdminCredentialSnapshot{Username: username, PasswordHash: passwordHash, Version: 1}
	}
	return r.snapshot, nil
}

func (r *memoryCredentialRepository) Change(_ context.Context, expectedVersion uint64, username, passwordHash string) (AdminCredentialSnapshot, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.unavailable {
		return AdminCredentialSnapshot{}, errors.New("database unavailable")
	}
	if r.snapshot.Version != expectedVersion {
		return AdminCredentialSnapshot{}, ErrCredentialConflict
	}
	r.snapshot = AdminCredentialSnapshot{Username: username, PasswordHash: passwordHash, Version: expectedVersion + 1}
	return r.snapshot, nil
}

func TestDatabaseCredentialsBootstrapPersistAndRevokeSessions(t *testing.T) {
	hash, err := bcrypt.GenerateFromPassword([]byte("test-password"), bcrypt.MinCost)
	if err != nil {
		t.Fatal(err)
	}
	repository := &memoryCredentialRepository{}
	options := AdminAuthOptions{
		Username: "admin", PasswordHash: string(hash), IdleTTL: 30 * time.Minute,
		AbsoluteTTL: 8 * time.Hour, CookieName: "tools_admin_session",
		CookiePath: "/tools-hub/api/v1/admin", CredentialRepository: repository,
		CredentialQueryTimeout: time.Second,
	}
	auth, err := NewAdminAuthService(options)
	if err != nil {
		t.Fatal(err)
	}
	session, _, err := auth.Login("admin", "test-password")
	if err != nil {
		t.Fatal(err)
	}
	if err := auth.ChangeCredentials("test-password", "数据库管理员", "new-test-password"); err != nil {
		t.Fatal(err)
	}
	if _, err := auth.Authenticate(session); !errors.Is(err, ErrInvalidSession) {
		t.Fatalf("old session survived database credential change: %v", err)
	}
	if _, _, err := auth.Login("admin", "test-password"); !errors.Is(err, ErrInvalidCredentials) {
		t.Fatalf("old database credentials survived: %v", err)
	}
	if _, _, err := auth.Login("数据库管理员", "new-test-password"); err != nil {
		t.Fatal(err)
	}
	restarted, err := NewAdminAuthService(options)
	if err != nil {
		t.Fatal(err)
	}
	if _, _, err := restarted.Login("数据库管理员", "new-test-password"); err != nil {
		t.Fatal(err)
	}
}

func TestDatabaseCredentialFailureIsFailClosed(t *testing.T) {
	hash, err := bcrypt.GenerateFromPassword([]byte("test-password"), bcrypt.MinCost)
	if err != nil {
		t.Fatal(err)
	}
	repository := &memoryCredentialRepository{snapshot: AdminCredentialSnapshot{Username: "admin", PasswordHash: string(hash), Version: 1}}
	auth, err := NewAdminAuthService(AdminAuthOptions{
		IdleTTL: 30 * time.Minute, AbsoluteTTL: 8 * time.Hour,
		CookieName: "tools_admin_session", CookiePath: "/tools-hub/api/v1/admin",
		CredentialRepository: repository, CredentialQueryTimeout: time.Second,
	})
	if err != nil {
		t.Fatal(err)
	}
	repository.mu.Lock()
	repository.unavailable = true
	repository.mu.Unlock()
	if _, _, err := auth.Login("admin", "test-password"); !errors.Is(err, ErrCredentialUnavailable) {
		t.Fatalf("database outage did not fail closed: %v", err)
	}
}

func TestDatabaseExternalVersionRevokesLocalSession(t *testing.T) {
	hash, _ := bcrypt.GenerateFromPassword([]byte("test-password"), bcrypt.MinCost)
	repository := &memoryCredentialRepository{snapshot: AdminCredentialSnapshot{Username: "admin", PasswordHash: string(hash), Version: 1}}
	auth, err := NewAdminAuthService(AdminAuthOptions{
		IdleTTL: 30 * time.Minute, AbsoluteTTL: 8 * time.Hour,
		CookieName: "tools_admin_session", CookiePath: "/tools-hub/api/v1/admin",
		CredentialRepository: repository, CredentialQueryTimeout: time.Second,
	})
	if err != nil {
		t.Fatal(err)
	}
	session, _, err := auth.Login("admin", "test-password")
	if err != nil {
		t.Fatal(err)
	}
	newHash, _ := bcrypt.GenerateFromPassword([]byte("external-new-password"), bcrypt.MinCost)
	repository.mu.Lock()
	repository.snapshot = AdminCredentialSnapshot{Username: "external-admin", PasswordHash: string(newHash), Version: 2}
	repository.mu.Unlock()
	if _, err := auth.Authenticate(session); !errors.Is(err, ErrInvalidSession) {
		t.Fatalf("external database version did not revoke local session: %v", err)
	}
}
