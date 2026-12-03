package global

import (
	"log/slog"

	"gearing-gva/config"
)

var (
	GVA_CONFIG config.Server
	GVA_LOG    *slog.Logger
)
