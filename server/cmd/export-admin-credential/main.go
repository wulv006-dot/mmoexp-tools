package main

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"time"

	_ "github.com/go-sql-driver/mysql"
)

type credentialRecord struct {
	SchemaVersion int       `json:"schemaVersion"`
	Username      string    `json:"username"`
	PasswordHash  string    `json:"passwordHash"`
	UpdatedAt     time.Time `json:"updatedAt"`
}

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, "credential export failed")
		os.Exit(1)
	}
}

func run() error {
	dsn := os.Getenv("TOOLS_TIDB_DSN")
	output := os.Getenv("TOOLS_CREDENTIAL_EXPORT_PATH")
	if dsn == "" || output == "" {
		return errors.New("required environment is missing")
	}

	database, err := sql.Open("mysql", dsn)
	if err != nil {
		return err
	}
	defer database.Close()

	var record credentialRecord
	record.SchemaVersion = 1
	if err := database.QueryRow(
		"SELECT username, password_hash, updated_at FROM admin_credentials WHERE id = 1",
	).Scan(&record.Username, &record.PasswordHash, &record.UpdatedAt); err != nil {
		return err
	}
	if record.Username == "" || record.PasswordHash == "" {
		return errors.New("credential row is invalid")
	}

	data, err := json.MarshalIndent(record, "", "  ")
	if err != nil {
		return err
	}
	data = append(data, '\n')

	directory := filepath.Dir(output)
	if err := os.MkdirAll(directory, 0o700); err != nil {
		return err
	}
	temporary, err := os.CreateTemp(directory, ".credential-export-*.tmp")
	if err != nil {
		return err
	}
	temporaryPath := temporary.Name()
	defer os.Remove(temporaryPath)
	if err := temporary.Chmod(0o600); err != nil {
		temporary.Close()
		return err
	}
	if _, err := temporary.Write(data); err != nil {
		temporary.Close()
		return err
	}
	if err := temporary.Sync(); err != nil {
		temporary.Close()
		return err
	}
	if err := temporary.Close(); err != nil {
		return err
	}
	if err := os.Rename(temporaryPath, output); err != nil {
		return err
	}
	return os.Chmod(output, 0o600)
}
