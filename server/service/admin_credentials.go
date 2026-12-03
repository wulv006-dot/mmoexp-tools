package service

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"golang.org/x/crypto/bcrypt"
)

const adminCredentialSchemaVersion = 1

type adminCredentialRecord struct {
	SchemaVersion int       `json:"schemaVersion"`
	Username      string    `json:"username"`
	PasswordHash  string    `json:"passwordHash"`
	UpdatedAt     time.Time `json:"updatedAt"`
}

func loadAdminCredentials(path, fallbackUsername, fallbackPasswordHash string) (string, string, error) {
	if path == "" {
		if err := validateStoredAdminCredentials(fallbackUsername, fallbackPasswordHash); err != nil {
			return "", "", err
		}
		return fallbackUsername, fallbackPasswordHash, nil
	}
	record, err := readAdminCredentialRecord(path)
	if err == nil {
		return record.Username, record.PasswordHash, nil
	}
	if !errors.Is(err, os.ErrNotExist) {
		return "", "", err
	}
	if err := validateStoredAdminCredentials(fallbackUsername, fallbackPasswordHash); err != nil {
		return "", "", fmt.Errorf("initialize admin credentials: %w", err)
	}
	if err := persistAdminCredentials(path, fallbackUsername, fallbackPasswordHash); err != nil {
		return "", "", fmt.Errorf("initialize admin credential file: %w", err)
	}
	return fallbackUsername, fallbackPasswordHash, nil
}

func readAdminCredentialRecord(path string) (adminCredentialRecord, error) {
	info, err := os.Lstat(path)
	if err != nil {
		return adminCredentialRecord{}, err
	}
	if info.Mode()&os.ModeSymlink != 0 || !info.Mode().IsRegular() {
		return adminCredentialRecord{}, errors.New("admin credential path is not a regular file")
	}
	if info.Size() > 16<<10 {
		return adminCredentialRecord{}, errors.New("admin credential file is too large")
	}
	if runtime.GOOS != "windows" && info.Mode().Perm()&0o077 != 0 {
		return adminCredentialRecord{}, errors.New("admin credential file permissions are too broad")
	}
	file, err := os.Open(path)
	if err != nil {
		return adminCredentialRecord{}, fmt.Errorf("open admin credential file: %w", err)
	}
	defer file.Close()
	decoder := json.NewDecoder(io.LimitReader(file, 16<<10))
	decoder.DisallowUnknownFields()
	var record adminCredentialRecord
	if err := decoder.Decode(&record); err != nil {
		return adminCredentialRecord{}, fmt.Errorf("decode admin credential file: %w", err)
	}
	if err := ensureJSONEOF(decoder); err != nil {
		return adminCredentialRecord{}, err
	}
	if record.SchemaVersion != adminCredentialSchemaVersion {
		return adminCredentialRecord{}, errors.New("unsupported admin credential schema version")
	}
	if err := validateStoredAdminCredentials(record.Username, record.PasswordHash); err != nil {
		return adminCredentialRecord{}, err
	}
	return record, nil
}

func persistAdminCredentials(path, username, passwordHash string) error {
	if err := validateStoredAdminCredentials(username, passwordHash); err != nil {
		return err
	}
	directory := filepath.Dir(path)
	if err := os.MkdirAll(directory, 0o700); err != nil {
		return fmt.Errorf("create admin credential directory: %w", err)
	}
	if err := os.Chmod(directory, 0o700); err != nil {
		return fmt.Errorf("protect admin credential directory: %w", err)
	}
	if info, err := os.Lstat(path); err == nil {
		if info.Mode()&os.ModeSymlink != 0 || !info.Mode().IsRegular() {
			return errors.New("admin credential path is not a regular file")
		}
	} else if !errors.Is(err, os.ErrNotExist) {
		return fmt.Errorf("inspect admin credential file: %w", err)
	}
	record := adminCredentialRecord{
		SchemaVersion: adminCredentialSchemaVersion,
		Username:      username,
		PasswordHash:  passwordHash,
		UpdatedAt:     time.Now().UTC(),
	}
	data, err := json.MarshalIndent(record, "", "  ")
	if err != nil {
		return fmt.Errorf("encode admin credential file: %w", err)
	}
	data = append(data, '\n')
	temporary, err := os.CreateTemp(directory, ".admin-credentials-*.tmp")
	if err != nil {
		return fmt.Errorf("create temporary admin credential file: %w", err)
	}
	temporaryPath := temporary.Name()
	defer os.Remove(temporaryPath)
	if err := temporary.Chmod(0o600); err != nil {
		temporary.Close()
		return fmt.Errorf("protect temporary admin credential file: %w", err)
	}
	if _, err := temporary.Write(data); err != nil {
		temporary.Close()
		return fmt.Errorf("write admin credential file: %w", err)
	}
	if err := temporary.Sync(); err != nil {
		temporary.Close()
		return fmt.Errorf("sync admin credential file: %w", err)
	}
	if err := temporary.Close(); err != nil {
		return fmt.Errorf("close admin credential file: %w", err)
	}
	if err := replaceCredentialFile(temporaryPath, path); err != nil {
		return err
	}
	if directoryHandle, err := os.Open(directory); err == nil {
		_ = directoryHandle.Sync()
		_ = directoryHandle.Close()
	}
	return nil
}

func replaceCredentialFile(temporaryPath, targetPath string) error {
	if err := os.Rename(temporaryPath, targetPath); err == nil {
		return nil
	} else if runtime.GOOS != "windows" {
		return fmt.Errorf("publish admin credential file: %w", err)
	}
	backupPath := targetPath + ".bak"
	_ = os.Remove(backupPath)
	if err := os.Rename(targetPath, backupPath); err != nil && !errors.Is(err, os.ErrNotExist) {
		return fmt.Errorf("backup admin credential file: %w", err)
	}
	if err := os.Rename(temporaryPath, targetPath); err != nil {
		_ = os.Rename(backupPath, targetPath)
		return fmt.Errorf("publish admin credential file: %w", err)
	}
	_ = os.Remove(backupPath)
	return nil
}

func validateStoredAdminCredentials(username, passwordHash string) error {
	if !validAdminUsername(username) {
		return errors.New("admin username is missing or invalid")
	}
	if _, err := bcrypt.Cost([]byte(passwordHash)); err != nil {
		return errors.New("admin password hash is missing or invalid")
	}
	return nil
}

func validAdminUsername(username string) bool {
	if username == "" || len(username) > 64 || !utf8.ValidString(username) || strings.TrimSpace(username) != username {
		return false
	}
	for _, value := range username {
		if unicode.IsControl(value) {
			return false
		}
	}
	return true
}

func validAdminPassword(password string) bool {
	return utf8.ValidString(password) && len(password) >= 12 && len(password) <= 72
}

func ensureJSONEOF(decoder *json.Decoder) error {
	var extra any
	if err := decoder.Decode(&extra); !errors.Is(err, io.EOF) {
		if err == nil {
			return errors.New("admin credential file contains trailing data")
		}
		return fmt.Errorf("decode trailing admin credential data: %w", err)
	}
	return nil
}
