package service

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"errors"
	"fmt"
	"sync"
	"time"

	"golang.org/x/crypto/bcrypt"
)

var (
	ErrInvalidCredentials      = errors.New("invalid credentials")
	ErrInvalidSession          = errors.New("invalid or expired session")
	ErrInvalidCSRF             = errors.New("invalid csrf token")
	ErrInvalidCredentialChange = errors.New("invalid credential change")
	ErrCurrentPassword         = errors.New("current password is incorrect")
	ErrCredentialsUnchanged    = errors.New("credentials are unchanged")
	ErrCredentialConflict      = errors.New("credentials changed concurrently")
	ErrCredentialPersistence   = errors.New("credential persistence failed")
	ErrCredentialUnavailable   = errors.New("credential store unavailable")
)

type AdminAuthOptions struct {
	Username               string
	PasswordHash           string
	IdleTTL                time.Duration
	AbsoluteTTL            time.Duration
	CookieName             string
	CookiePath             string
	CookieSecure           bool
	CredentialFile         string
	CredentialRepository   AdminCredentialRepository
	CredentialQueryTimeout time.Duration
}

type AdminSessionInfo struct {
	Authenticated bool      `json:"authenticated"`
	Username      string    `json:"username"`
	ExpiresAt     time.Time `json:"expiresAt"`
	CSRFToken     string    `json:"csrfToken"`
}

type adminSession struct {
	username          string
	credentialVersion uint64
	csrfToken         string
	absoluteExpiresAt time.Time
	idleExpiresAt     time.Time
}

type AdminAuthService struct {
	username               string
	passwordHash           []byte
	idleTTL                time.Duration
	absoluteTTL            time.Duration
	cookieName             string
	cookiePath             string
	cookieSecure           bool
	credentialsFile        string
	credentialRepository   AdminCredentialRepository
	credentialQueryTimeout time.Duration
	credentialVersion      uint64
	now                    func() time.Time
	mu                     sync.Mutex
	sessions               map[[32]byte]adminSession
}

func NewAdminAuthService(options AdminAuthOptions) (*AdminAuthService, error) {
	queryTimeout := options.CredentialQueryTimeout
	if queryTimeout <= 0 {
		queryTimeout = 3 * time.Second
	}
	username, passwordHash, credentialVersion, err := initialAdminCredentials(options, queryTimeout)
	if err != nil {
		return nil, err
	}
	if options.IdleTTL <= 0 || options.AbsoluteTTL <= 0 || options.IdleTTL > options.AbsoluteTTL {
		return nil, errors.New("admin session lifetime is invalid")
	}
	if options.CookieName == "" || options.CookiePath == "" {
		return nil, errors.New("admin session cookie configuration is invalid")
	}
	return &AdminAuthService{
		username: username, passwordHash: []byte(passwordHash),
		idleTTL: options.IdleTTL, absoluteTTL: options.AbsoluteTTL,
		cookieName: options.CookieName, cookiePath: options.CookiePath,
		cookieSecure: options.CookieSecure, credentialsFile: options.CredentialFile,
		credentialRepository: options.CredentialRepository, credentialQueryTimeout: queryTimeout,
		credentialVersion: credentialVersion, now: time.Now,
		sessions: make(map[[32]byte]adminSession),
	}, nil
}

func (s *AdminAuthService) Login(username, password string) (string, AdminSessionInfo, error) {
	if username == "" || len(username) > 64 || password == "" || len(password) > 72 {
		return "", AdminSessionInfo{}, ErrInvalidCredentials
	}
	if err := s.refreshCredentials(); err != nil {
		return "", AdminSessionInfo{}, err
	}
	s.mu.Lock()
	credentialUsername := s.username
	credentialHash := append([]byte(nil), s.passwordHash...)
	credentialVersion := s.credentialVersion
	s.mu.Unlock()
	usernameMatch := constantTimeStringEqual(username, credentialUsername)
	passwordMatch := bcrypt.CompareHashAndPassword(credentialHash, []byte(password)) == nil
	if !usernameMatch || !passwordMatch {
		return "", AdminSessionInfo{}, ErrInvalidCredentials
	}
	rawSession, err := randomToken()
	if err != nil {
		return "", AdminSessionInfo{}, fmt.Errorf("generate session: %w", err)
	}
	csrfToken, err := randomToken()
	if err != nil {
		return "", AdminSessionInfo{}, fmt.Errorf("generate csrf token: %w", err)
	}
	now := s.now().UTC()
	record := adminSession{
		username: username, credentialVersion: credentialVersion, csrfToken: csrfToken,
		absoluteExpiresAt: now.Add(s.absoluteTTL), idleExpiresAt: now.Add(s.idleTTL),
	}
	s.mu.Lock()
	if credentialVersion != s.credentialVersion {
		s.mu.Unlock()
		return "", AdminSessionInfo{}, ErrInvalidCredentials
	}
	s.deleteExpiredLocked(now)
	s.sessions[sha256.Sum256([]byte(rawSession))] = record
	s.mu.Unlock()
	return rawSession, sessionInfo(record), nil
}

func (s *AdminAuthService) ChangeCredentials(currentPassword, newUsername, newPassword string) error {
	if !validAdminUsername(newUsername) || !validAdminPassword(newPassword) || currentPassword == "" || len(currentPassword) > 72 {
		return ErrInvalidCredentialChange
	}
	if err := s.refreshCredentials(); err != nil {
		return err
	}

	s.mu.Lock()
	currentUsername := s.username
	currentHash := append([]byte(nil), s.passwordHash...)
	credentialVersion := s.credentialVersion
	s.mu.Unlock()
	if bcrypt.CompareHashAndPassword(currentHash, []byte(currentPassword)) != nil {
		return ErrCurrentPassword
	}
	if constantTimeStringEqual(newUsername, currentUsername) && bcrypt.CompareHashAndPassword(currentHash, []byte(newPassword)) == nil {
		return ErrCredentialsUnchanged
	}
	newHash, err := bcrypt.GenerateFromPassword([]byte(newPassword), bcrypt.DefaultCost)
	if err != nil {
		return fmt.Errorf("%w: hash new password", ErrCredentialPersistence)
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	if credentialVersion != s.credentialVersion {
		return ErrCredentialConflict
	}
	if s.credentialRepository != nil {
		ctx, cancel := context.WithTimeout(context.Background(), s.credentialQueryTimeout)
		next, err := s.credentialRepository.Change(ctx, credentialVersion, newUsername, string(newHash))
		cancel()
		if err != nil {
			if errors.Is(err, ErrCredentialConflict) {
				return ErrCredentialConflict
			}
			return fmt.Errorf("%w: update database", ErrCredentialUnavailable)
		}
		if next.Version != credentialVersion+1 {
			return fmt.Errorf("%w: invalid credential version", ErrCredentialUnavailable)
		}
		s.credentialVersion = next.Version
	} else {
		if s.credentialsFile == "" {
			return fmt.Errorf("%w: credential file is not configured", ErrCredentialPersistence)
		}
		if err := persistAdminCredentials(s.credentialsFile, newUsername, string(newHash)); err != nil {
			return fmt.Errorf("%w: %v", ErrCredentialPersistence, err)
		}
		s.credentialVersion++
	}
	s.username = newUsername
	s.passwordHash = newHash
	clear(s.sessions)
	return nil
}

func (s *AdminAuthService) Authenticate(rawSession string) (AdminSessionInfo, error) {
	if rawSession == "" {
		return AdminSessionInfo{}, ErrInvalidSession
	}
	if err := s.refreshCredentials(); err != nil {
		return AdminSessionInfo{}, err
	}
	key := sha256.Sum256([]byte(rawSession))
	now := s.now().UTC()
	s.mu.Lock()
	defer s.mu.Unlock()
	record, exists := s.sessions[key]
	if !exists || record.credentialVersion != s.credentialVersion || !now.Before(record.absoluteExpiresAt) || !now.Before(record.idleExpiresAt) {
		delete(s.sessions, key)
		return AdminSessionInfo{}, ErrInvalidSession
	}
	record.idleExpiresAt = earlierTime(now.Add(s.idleTTL), record.absoluteExpiresAt)
	s.sessions[key] = record
	return sessionInfo(record), nil
}

func initialAdminCredentials(options AdminAuthOptions, queryTimeout time.Duration) (string, string, uint64, error) {
	if options.CredentialRepository == nil {
		username, passwordHash, err := loadAdminCredentials(options.CredentialFile, options.Username, options.PasswordHash)
		return username, passwordHash, 1, err
	}
	ctx, cancel := context.WithTimeout(context.Background(), queryTimeout)
	defer cancel()
	snapshot, err := options.CredentialRepository.Current(ctx)
	if errors.Is(err, ErrCredentialNotFound) {
		username, passwordHash, loadErr := loadAdminCredentials(options.CredentialFile, options.Username, options.PasswordHash)
		if loadErr != nil {
			return "", "", 0, loadErr
		}
		snapshot, err = options.CredentialRepository.Bootstrap(ctx, username, passwordHash)
	}
	if err != nil {
		return "", "", 0, fmt.Errorf("%w: load database", ErrCredentialUnavailable)
	}
	if err := validateStoredAdminCredentials(snapshot.Username, snapshot.PasswordHash); err != nil || snapshot.Version == 0 {
		return "", "", 0, fmt.Errorf("%w: invalid database record", ErrCredentialUnavailable)
	}
	return snapshot.Username, snapshot.PasswordHash, snapshot.Version, nil
}

func (s *AdminAuthService) refreshCredentials() error {
	if s.credentialRepository == nil {
		return nil
	}
	ctx, cancel := context.WithTimeout(context.Background(), s.credentialQueryTimeout)
	snapshot, err := s.credentialRepository.Current(ctx)
	cancel()
	if err != nil {
		return fmt.Errorf("%w: read database", ErrCredentialUnavailable)
	}
	if err := validateStoredAdminCredentials(snapshot.Username, snapshot.PasswordHash); err != nil || snapshot.Version == 0 {
		return fmt.Errorf("%w: invalid database record", ErrCredentialUnavailable)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if snapshot.Version < s.credentialVersion {
		return nil
	}
	if snapshot.Version == s.credentialVersion {
		if !constantTimeStringEqual(snapshot.Username, s.username) || !constantTimeStringEqual(snapshot.PasswordHash, string(s.passwordHash)) {
			return fmt.Errorf("%w: credential version conflict", ErrCredentialUnavailable)
		}
		return nil
	}
	s.username = snapshot.Username
	s.passwordHash = []byte(snapshot.PasswordHash)
	s.credentialVersion = snapshot.Version
	clear(s.sessions)
	return nil
}

func (s *AdminAuthService) AuthorizeMutation(rawSession, csrfToken string) (AdminSessionInfo, error) {
	info, err := s.Authenticate(rawSession)
	if err != nil {
		return AdminSessionInfo{}, err
	}
	if len(csrfToken) != len(info.CSRFToken) || subtle.ConstantTimeCompare([]byte(csrfToken), []byte(info.CSRFToken)) != 1 {
		return AdminSessionInfo{}, ErrInvalidCSRF
	}
	return info, nil
}

func (s *AdminAuthService) Logout(rawSession string) {
	if rawSession == "" {
		return
	}
	s.mu.Lock()
	delete(s.sessions, sha256.Sum256([]byte(rawSession)))
	s.mu.Unlock()
}

func (s *AdminAuthService) CookieName() string         { return s.cookieName }
func (s *AdminAuthService) CookiePath() string         { return s.cookiePath }
func (s *AdminAuthService) CookieSecure() bool         { return s.cookieSecure }
func (s *AdminAuthService) AbsoluteTTL() time.Duration { return s.absoluteTTL }

func (s *AdminAuthService) deleteExpiredLocked(now time.Time) {
	for key, record := range s.sessions {
		if !now.Before(record.absoluteExpiresAt) || !now.Before(record.idleExpiresAt) {
			delete(s.sessions, key)
		}
	}
}

func randomToken() (string, error) {
	value := make([]byte, 32)
	if _, err := rand.Read(value); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(value), nil
}

func constantTimeStringEqual(left, right string) bool {
	leftHash := sha256.Sum256([]byte(left))
	rightHash := sha256.Sum256([]byte(right))
	return subtle.ConstantTimeCompare(leftHash[:], rightHash[:]) == 1
}

func earlierTime(left, right time.Time) time.Time {
	if left.Before(right) {
		return left
	}
	return right
}

func sessionInfo(record adminSession) AdminSessionInfo {
	return AdminSessionInfo{
		Authenticated: true,
		Username:      record.username,
		ExpiresAt:     earlierTime(record.idleExpiresAt, record.absoluteExpiresAt),
		CSRFToken:     record.csrfToken,
	}
}
