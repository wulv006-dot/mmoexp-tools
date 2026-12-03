package service

import (
	"context"
	"errors"
	"fmt"
	"time"

	"gearing-gva/model"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

var ErrCredentialNotFound = errors.New("admin credential record not found")

type AdminCredentialSnapshot struct {
	Username     string
	PasswordHash string
	Version      uint64
}

type AdminCredentialRepository interface {
	Current(ctx context.Context) (AdminCredentialSnapshot, error)
	Bootstrap(ctx context.Context, username, passwordHash string) (AdminCredentialSnapshot, error)
	Change(ctx context.Context, expectedVersion uint64, username, passwordHash string) (AdminCredentialSnapshot, error)
}

type GormAdminCredentialRepository struct{ db *gorm.DB }

func NewGormAdminCredentialRepository(db *gorm.DB) *GormAdminCredentialRepository {
	return &GormAdminCredentialRepository{db: db}
}

func (r *GormAdminCredentialRepository) Current(ctx context.Context) (AdminCredentialSnapshot, error) {
	var record model.AdminCredential
	err := r.db.WithContext(ctx).Where("id = ?", 1).Take(&record).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return AdminCredentialSnapshot{}, ErrCredentialNotFound
	}
	if err != nil {
		return AdminCredentialSnapshot{}, fmt.Errorf("load admin credential: %w", err)
	}
	return snapshotFromModel(record)
}

func (r *GormAdminCredentialRepository) Bootstrap(ctx context.Context, username, passwordHash string) (AdminCredentialSnapshot, error) {
	now := time.Now().UTC()
	record := model.AdminCredential{
		ID: 1, Username: username, PasswordHash: passwordHash,
		CredentialVersion: 1, CreatedAt: now, UpdatedAt: now,
	}
	if err := r.db.WithContext(ctx).Clauses(clause.OnConflict{DoNothing: true}).Create(&record).Error; err != nil {
		return AdminCredentialSnapshot{}, fmt.Errorf("bootstrap admin credential: %w", err)
	}
	return r.Current(ctx)
}

func (r *GormAdminCredentialRepository) Change(ctx context.Context, expectedVersion uint64, username, passwordHash string) (AdminCredentialSnapshot, error) {
	now := time.Now().UTC()
	result := r.db.WithContext(ctx).Model(&model.AdminCredential{}).
		Where("id = ? AND credential_version = ?", 1, expectedVersion).
		Updates(map[string]any{
			"username": username, "password_hash": passwordHash,
			"credential_version": gorm.Expr("credential_version + 1"), "updated_at": now,
		})
	if result.Error != nil {
		return AdminCredentialSnapshot{}, fmt.Errorf("update admin credential: %w", result.Error)
	}
	if result.RowsAffected != 1 {
		return AdminCredentialSnapshot{}, ErrCredentialConflict
	}
	return AdminCredentialSnapshot{Username: username, PasswordHash: passwordHash, Version: expectedVersion + 1}, nil
}

func snapshotFromModel(record model.AdminCredential) (AdminCredentialSnapshot, error) {
	if record.ID != 1 || record.CredentialVersion == 0 {
		return AdminCredentialSnapshot{}, errors.New("admin credential record is invalid")
	}
	if err := validateStoredAdminCredentials(record.Username, record.PasswordHash); err != nil {
		return AdminCredentialSnapshot{}, err
	}
	return AdminCredentialSnapshot{Username: record.Username, PasswordHash: record.PasswordHash, Version: record.CredentialVersion}, nil
}
