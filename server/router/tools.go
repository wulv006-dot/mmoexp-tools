package router

import (
	"errors"
	"net/http"
	"time"

	v1 "gearing-gva/api/v1"
	"gearing-gva/response"
	"gearing-gva/service"
	"github.com/gin-gonic/gin"
)

func RegisterTools(group *gin.RouterGroup, toolAPI *v1.ToolAPI) {
	tools := group.Group("/tools")
	{
		tools.GET("/contexts", toolAPI.Contexts)
		tools.GET("/contexts/:key", toolAPI.Context)
	}
}

func RegisterAdmin(group *gin.RouterGroup, adminAPI *v1.AdminAPI, authAPI *v1.AdminAuthAPI, authService *service.AdminAuthService) {
	group.POST("/admin/auth/login", authAPI.Login)
	group.GET("/admin/auth/session", authAPI.Session)
	group.POST("/admin/auth/logout", authAPI.Logout)

	admin := group.Group("/admin", adminAuth(authService), adminCSRF(authService))
	{
		admin.GET("/manifest", adminAPI.Manifest)
		admin.PUT("/auth/credentials", authAPI.ChangeCredentials)
		admin.PUT("/settings/public-origin", adminAPI.UpdatePublicOrigin)
		admin.PUT("/contexts/:key", adminAPI.UpsertContext)
		admin.DELETE("/contexts/:key", adminAPI.DeleteContext)
		admin.PUT("/contexts/:key/tools/:slug", adminAPI.UpsertTool)
		admin.DELETE("/contexts/:key/tools/:slug", adminAPI.DeleteTool)
	}
}

func adminAuth(authService *service.AdminAuthService) gin.HandlerFunc {
	return func(c *gin.Context) {
		c.Header("Cache-Control", "no-store")
		rawSession, err := c.Cookie(authService.CookieName())
		if err != nil {
			response.Fail(c, http.StatusUnauthorized, 40111, "未登录或会话已失效")
			c.Abort()
			return
		}
		info, err := authService.Authenticate(rawSession)
		if err != nil {
			if errors.Is(err, service.ErrCredentialUnavailable) {
				response.Fail(c, http.StatusServiceUnavailable, 50310, "账号数据库暂时不可用，请稍后重试")
				c.Abort()
				return
			}
			response.Fail(c, http.StatusUnauthorized, 40111, "未登录或会话已失效")
			c.Abort()
			return
		}
		c.Header("X-Admin-Session-Expires", info.ExpiresAt.Format(time.RFC3339))
		c.Set("adminSession", rawSession)
		c.Next()
	}
}

func adminCSRF(authService *service.AdminAuthService) gin.HandlerFunc {
	return func(c *gin.Context) {
		if c.Request.Method == http.MethodGet || c.Request.Method == http.MethodHead || c.Request.Method == http.MethodOptions {
			c.Next()
			return
		}
		rawSession, exists := c.Get("adminSession")
		if !exists {
			response.Fail(c, http.StatusUnauthorized, 40111, "未登录或会话已失效")
			c.Abort()
			return
		}
		if _, err := authService.AuthorizeMutation(rawSession.(string), c.GetHeader("X-Admin-CSRF")); err != nil {
			if errors.Is(err, service.ErrCredentialUnavailable) {
				response.Fail(c, http.StatusServiceUnavailable, 50310, "账号数据库暂时不可用，请稍后重试")
			} else if errors.Is(err, service.ErrInvalidCSRF) {
				response.Fail(c, http.StatusForbidden, 40310, "请求安全校验失败，请刷新页面后重试")
			} else {
				response.Fail(c, http.StatusUnauthorized, 40111, "未登录或会话已失效")
			}
			c.Abort()
			return
		}
		c.Next()
	}
}
