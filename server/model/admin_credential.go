package model

import "time"

// AdminCredential is the single authoritative administrator credential row.
// PasswordHash must always contain a bcrypt hash; plaintext passwords are never persisted.
type AdminCredential struct {
	ID                uint8     `gorm:"column:id;primaryKey;autoIncrement:false"`
	Username          string    `gorm:"column:username;size:64;not null"`
	PasswordHash      string    `gorm:"column:password_hash;size:255;not null"`
	CredentialVersion uint64    `gorm:"column:credential_version;not null"`
	CreatedAt         time.Time `gorm:"column:created_at;not null"`
	UpdatedAt         time.Time `gorm:"column:updated_at;not null"`
}

func (AdminCredential) TableName() string { return "admin_credentials" }
