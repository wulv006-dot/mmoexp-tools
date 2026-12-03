package main

import (
	"errors"
	"log/slog"
	"net"
	"net/http"
	"os"
	"strconv"
	"time"

	"gearing-gva/global"
	"gearing-gva/initialize"
	"gearing-gva/service"
	"github.com/gin-gonic/gin"
)

func main() {
	global.GVA_LOG = slog.New(slog.NewJSONHandler(os.Stdout, nil))
	cfg, err := initialize.Config()
	if err != nil {
		global.GVA_LOG.Error("load config failed", "error", err)
		os.Exit(1)
	}
	global.GVA_CONFIG = cfg
	if cfg.System.Env == "release" {
		gin.SetMode(gin.ReleaseMode)
	}

	toolService, err := service.NewToolService(cfg.Gateway.DataFile)
	if err != nil {
		global.GVA_LOG.Error("load routes failed", "error", err)
		os.Exit(1)
	}
	gatewayService, err := service.NewGatewayService(
		toolService,
		cfg.Gateway.WebRoot,
		cfg.Gateway.StaticRoot,
		cfg.Gateway.ToolsIndexFile,
		cfg.Gateway.CanonicalOrigin,
		cfg.Gateway.ProxyHost,
		cfg.Gateway.Upstreams,
		time.Duration(cfg.Gateway.ProxyTimeoutSeconds)*time.Second,
	)
	if err != nil {
		global.GVA_LOG.Error("initialize gateway failed", "error", err)
		os.Exit(1)
	}
	var credentialRepository service.AdminCredentialRepository
	if cfg.Database.DSNEnv != "" {
		database, databaseErr := initialize.Database(cfg.Database, os.Getenv(cfg.Database.DSNEnv))
		if databaseErr != nil {
			global.GVA_LOG.Error("initialize credential database failed")
			os.Exit(1)
		}
		credentialRepository = service.NewGormAdminCredentialRepository(database)
	}

	authService, err := service.NewAdminAuthService(service.AdminAuthOptions{
		Username:               os.Getenv(cfg.Auth.UsernameEnv),
		PasswordHash:           os.Getenv(cfg.Auth.PasswordHashEnv),
		IdleTTL:                time.Duration(cfg.Auth.SessionIdleMinutes) * time.Minute,
		AbsoluteTTL:            time.Duration(cfg.Auth.SessionMaxHours) * time.Hour,
		CookieName:             cfg.Auth.CookieName,
		CookiePath:             cfg.Auth.CookiePath,
		CookieSecure:           cfg.Auth.CookieSecure,
		CredentialFile:         cfg.Auth.CredentialsFile,
		CredentialRepository:   credentialRepository,
		CredentialQueryTimeout: time.Duration(cfg.Database.CredentialQueryTimeoutSeconds) * time.Second,
	})
	if err != nil {
		global.GVA_LOG.Error("initialize admin authentication failed", "error", err)
		os.Exit(1)
	}
	addr := net.JoinHostPort(cfg.System.Host, strconv.Itoa(cfg.System.Addr))
	server := &http.Server{
		Addr:              addr,
		Handler:           initialize.Router(cfg, toolService, gatewayService, authService),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       15 * time.Second,
		WriteTimeout:      60 * time.Second,
		IdleTimeout:       60 * time.Second,
		MaxHeaderBytes:    1 << 20,
	}
	global.GVA_LOG.Info("tools router service started", "addr", addr, "adminEnabled", true)
	if err := server.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
		global.GVA_LOG.Error("server stopped", "error", err)
		os.Exit(1)
	}
}
