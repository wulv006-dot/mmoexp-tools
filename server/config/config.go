package config

type Server struct {
	System   System   `mapstructure:"system" yaml:"system"`
	Gateway  Gateway  `mapstructure:"gateway" yaml:"gateway"`
	Database Database `mapstructure:"database" yaml:"database"`
	Auth     Auth     `mapstructure:"auth" yaml:"auth"`
}

type System struct {
	Host string `mapstructure:"host" yaml:"host"`
	Addr int    `mapstructure:"addr" yaml:"addr"`
	Env  string `mapstructure:"env" yaml:"env"`
}

type Gateway struct {
	DataFile            string            `mapstructure:"dataFile" yaml:"dataFile"`
	WebRoot             string            `mapstructure:"webRoot" yaml:"webRoot"`
	StaticRoot          string            `mapstructure:"staticRoot" yaml:"staticRoot"`
	ToolsIndexFile      string            `mapstructure:"toolsIndexFile" yaml:"toolsIndexFile"`
	CanonicalOrigin     string            `mapstructure:"canonicalOrigin" yaml:"canonicalOrigin"`
	ProxyHost           string            `mapstructure:"proxyHost" yaml:"proxyHost"`
	ProxyTimeoutSeconds int               `mapstructure:"proxyTimeoutSeconds" yaml:"proxyTimeoutSeconds"`
	Upstreams           map[string]string `mapstructure:"upstreams" yaml:"upstreams"`
}

type Database struct {
	DSNEnv                        string `mapstructure:"dsnEnv" yaml:"dsnEnv"`
	MaxIdleConns                  int    `mapstructure:"maxIdleConns" yaml:"maxIdleConns"`
	MaxOpenConns                  int    `mapstructure:"maxOpenConns" yaml:"maxOpenConns"`
	ConnMaxLifetimeMinutes        int    `mapstructure:"connMaxLifetimeMinutes" yaml:"connMaxLifetimeMinutes"`
	ConnectTimeoutSeconds         int    `mapstructure:"connectTimeoutSeconds" yaml:"connectTimeoutSeconds"`
	CredentialQueryTimeoutSeconds int    `mapstructure:"credentialQueryTimeoutSeconds" yaml:"credentialQueryTimeoutSeconds"`
}

type Auth struct {
	UsernameEnv        string `mapstructure:"usernameEnv" yaml:"usernameEnv"`
	PasswordHashEnv    string `mapstructure:"passwordHashEnv" yaml:"passwordHashEnv"`
	CredentialsFile    string `mapstructure:"credentialsFile" yaml:"credentialsFile"`
	SessionIdleMinutes int    `mapstructure:"sessionIdleMinutes" yaml:"sessionIdleMinutes"`
	SessionMaxHours    int    `mapstructure:"sessionMaxHours" yaml:"sessionMaxHours"`
	CookieName         string `mapstructure:"cookieName" yaml:"cookieName"`
	CookiePath         string `mapstructure:"cookiePath" yaml:"cookiePath"`
	CookieSecure       bool   `mapstructure:"cookieSecure" yaml:"cookieSecure"`
}
