package initialize

import (
	"net/http"
	"path/filepath"
	"strings"

	v1 "gearing-gva/api/v1"
	"gearing-gva/config"
	appRouter "gearing-gva/router"
	"gearing-gva/service"
	"github.com/gin-gonic/gin"
)

func Router(cfg config.Server, toolService *service.ToolService, gatewayService *service.GatewayService, authService *service.AdminAuthService) *gin.Engine {
	r := gin.New()
	r.Use(gin.Logger(), gin.Recovery(), securityHeaders(), proxyHostIsolation(cfg.Gateway.ProxyHost))
	_ = r.SetTrustedProxies([]string{"127.0.0.1", "::1"})

	health := func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"status": "ok", "service": "tools-router"})
	}
	r.GET("/health", health)
	r.GET("/tools-hub/health", health)

	toolAPI := v1.NewToolAPI(toolService)
	adminAPI := v1.NewAdminAPI(toolService)
	authAPI := v1.NewAdminAuthAPI(authService)
	publicAPI := r.Group("/tools/api/v1")
	appRouter.RegisterTools(publicAPI, toolAPI)
	// Keep the former root API on the dedicated origin during migration. The
	// customer domain only needs the /tools route family.
	appRouter.RegisterTools(r.Group("/api/v1"), toolAPI)

	// The tools-hub namespace is management-only. Public consumers use
	// /tools/api/v1 so a customer domain only needs the /tools route family.
	managementAPI := r.Group("/tools-hub/api/v1")
	appRouter.RegisterAdmin(managementAPI, adminAPI, authAPI, authService)

	// Root aliases keep the dedicated origin backward compatible; the public
	// build only references /tools/assets and /tools/favicon.png.
	r.Static("/assets", filepath.Join(cfg.Gateway.WebRoot, "assets"))
	r.StaticFile("/favicon.png", filepath.Join(cfg.Gateway.WebRoot, "assets", "favicon.png"))
	r.Static("/tools/assets", filepath.Join(cfg.Gateway.WebRoot, "assets"))
	r.StaticFile("/tools/favicon.png", filepath.Join(cfg.Gateway.WebRoot, "assets", "favicon.png"))
	r.GET("/tools-hub", gatewayService.ServeAdminIndex)
	r.GET("/tools-hub/", gatewayService.ServeAdminIndex)
	r.GET("/tools-hub/admin", gatewayService.ServeAdminIndex)
	r.GET("/tools-hub/admin/login", gatewayService.ServeAdminIndex)

	// The root aliases support upstreams that strip /tools before proxying. The
	// HTML itself only references /tools/*, so the customer-facing contract is
	// still a single /tools route family.
	r.GET("/", gatewayService.ServeIndex)
	r.HEAD("/", gatewayService.ServeIndex)
	r.GET("/tools", gatewayService.ServeIndex)
	r.HEAD("/tools", gatewayService.ServeIndex)
	r.GET("/tools/", func(c *gin.Context) { c.Redirect(http.StatusPermanentRedirect, "/tools") })
	r.HEAD("/tools/", func(c *gin.Context) { c.Redirect(http.StatusPermanentRedirect, "/tools") })
	r.Any("/tools/:slug", gatewayService.Dispatch)
	r.Any("/tools/:slug/*rest", gatewayService.Dispatch)
	// A single root dispatcher supports stripped upstream requests and legacy
	// /{context}/tools URLs without conflicting Gin root wildcards.
	r.Any("/:key", gatewayService.RootDispatch)
	r.Any("/:key/*rest", gatewayService.RootDispatch)
	return r
}

func proxyHostIsolation(proxyHost string) gin.HandlerFunc {
	return func(c *gin.Context) {
		if proxyHost != "" && strings.EqualFold(c.Request.Host, proxyHost) && c.Request.URL.Path != "/tools" && !strings.HasPrefix(c.Request.URL.Path, "/tools/") {
			c.AbortWithStatus(http.StatusNotFound)
			return
		}
		c.Next()
	}
}

func securityHeaders() gin.HandlerFunc {
	return func(c *gin.Context) {
		c.Header("X-Content-Type-Options", "nosniff")
		c.Header("Referrer-Policy", "strict-origin-when-cross-origin")
		c.Header("X-Frame-Options", "SAMEORIGIN")
		c.Next()
	}
}
