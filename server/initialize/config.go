package initialize

import (
	"fmt"
	"strings"

	"gearing-gva/config"
	"github.com/spf13/viper"
)

func Config() (config.Server, error) {
	v := viper.New()
	v.SetConfigName("config")
	v.SetConfigType("yaml")
	v.AddConfigPath(".")
	v.SetEnvPrefix("GEARING")
	v.SetEnvKeyReplacer(strings.NewReplacer(".", "_", "-", "_"))
	v.AutomaticEnv()
	v.SetDefault("system.addr", 8888)
	v.SetDefault("system.host", "127.0.0.1")
	v.SetDefault("system.env", "debug")
	v.SetDefault("gateway.dataFile", "data/routes.json")
	v.SetDefault("gateway.webRoot", "../web/dist")
	v.SetDefault("gateway.staticRoot", "")
	v.SetDefault("gateway.toolsIndexFile", "")
	v.SetDefault("gateway.canonicalOrigin", "")
	v.SetDefault("gateway.proxyHost", "")
	v.SetDefault("gateway.proxyTimeoutSeconds", 30)
	v.SetDefault("database.dsnEnv", "")
	v.SetDefault("database.maxIdleConns", 2)
	v.SetDefault("database.maxOpenConns", 5)
	v.SetDefault("database.connMaxLifetimeMinutes", 10)
	v.SetDefault("database.connectTimeoutSeconds", 3)
	v.SetDefault("database.credentialQueryTimeoutSeconds", 3)
	v.SetDefault("auth.usernameEnv", "TOOLS_ADMIN_USERNAME")
	v.SetDefault("auth.passwordHashEnv", "TOOLS_ADMIN_PASSWORD_HASH")
	v.SetDefault("auth.credentialsFile", "")
	v.SetDefault("auth.sessionIdleMinutes", 30)
	v.SetDefault("auth.sessionMaxHours", 8)
	v.SetDefault("auth.cookieName", "tools_admin_session")
	v.SetDefault("auth.cookiePath", "/tools-hub/api/v1/admin")
	v.SetDefault("auth.cookieSecure", false)

	if err := v.ReadInConfig(); err != nil {
		return config.Server{}, fmt.Errorf("read config: %w", err)
	}

	var cfg config.Server
	if err := v.Unmarshal(&cfg); err != nil {
		return config.Server{}, fmt.Errorf("decode config: %w", err)
	}
	return cfg, nil
}
