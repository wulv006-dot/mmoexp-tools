package v1

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"net/http"
	"strings"
	"sync"
	"time"

	"gearing-gva/response"
	"gearing-gva/service"
	"github.com/gin-gonic/gin"
)

const maxLoginBodyBytes = 4096

type AdminAuthAPI struct {
	service     *service.AdminAuthService
	loginLimits *loginLimiter
	verifySlots chan struct{}
}

func NewAdminAuthAPI(authService *service.AdminAuthService) *AdminAuthAPI {
	return &AdminAuthAPI{
		service: authService, loginLimits: newLoginLimiter(time.Minute, 10, 60), verifySlots: make(chan struct{}, 4),
	}
}

func (a *AdminAuthAPI) Login(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !strings.HasPrefix(strings.ToLower(c.GetHeader("Content-Type")), "application/json") {
		response.Fail(c, http.StatusBadRequest, 40010, "账号或密码格式不正确")
		return
	}
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, maxLoginBodyBytes)
	var request struct {
		Username string `json:"username" binding:"required"`
		Password string `json:"password" binding:"required"`
	}
	if err := c.ShouldBindJSON(&request); err != nil {
		response.Fail(c, http.StatusBadRequest, 40010, "账号或密码格式不正确")
		return
	}
	limitKey := loginLimitKey(c.ClientIP(), request.Username)
	if !a.loginLimits.allow(c.ClientIP(), limitKey, time.Now()) {
		c.Header("Retry-After", "60")
		response.Fail(c, http.StatusTooManyRequests, 42910, "登录尝试过于频繁，请稍后重试")
		return
	}
	select {
	case a.verifySlots <- struct{}{}:
		defer func() { <-a.verifySlots }()
	default:
		c.Header("Retry-After", "1")
		response.Fail(c, http.StatusTooManyRequests, 42910, "登录服务繁忙，请稍后重试")
		return
	}
	rawSession, info, err := a.service.Login(request.Username, request.Password)
	if err != nil {
		if errors.Is(err, service.ErrCredentialUnavailable) {
			response.Fail(c, http.StatusServiceUnavailable, 50310, "账号数据库暂时不可用，请稍后重试")
			return
		}
		if errors.Is(err, service.ErrInvalidCredentials) {
			response.Fail(c, http.StatusUnauthorized, 40110, "账号或密码错误")
			return
		}
		response.Fail(c, http.StatusInternalServerError, 50010, "登录服务暂不可用")
		return
	}
	a.loginLimits.reset(limitKey)
	a.setSessionCookie(c, rawSession, int(a.service.AbsoluteTTL().Seconds()), time.Now().Add(a.service.AbsoluteTTL()))
	response.OK(c, info)
}

func (a *AdminAuthAPI) Session(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	rawSession, err := c.Cookie(a.service.CookieName())
	if err != nil {
		response.OK(c, gin.H{"authenticated": false})
		return
	}
	info, err := a.service.Authenticate(rawSession)
	if err != nil {
		if errors.Is(err, service.ErrCredentialUnavailable) {
			response.Fail(c, http.StatusServiceUnavailable, 50310, "账号数据库暂时不可用，请稍后重试")
			return
		}
		a.clearSessionCookie(c)
		response.OK(c, gin.H{"authenticated": false})
		return
	}
	response.OK(c, info)
}

func (a *AdminAuthAPI) Logout(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	rawSession, err := c.Cookie(a.service.CookieName())
	if err != nil {
		a.clearSessionCookie(c)
		response.OK(c, gin.H{"loggedOut": true})
		return
	}
	if _, err := a.service.AuthorizeMutation(rawSession, c.GetHeader("X-Admin-CSRF")); err != nil {
		if errors.Is(err, service.ErrCredentialUnavailable) {
			response.Fail(c, http.StatusServiceUnavailable, 50310, "账号数据库暂时不可用，请稍后重试")
			return
		}
		if errors.Is(err, service.ErrInvalidCSRF) {
			response.Fail(c, http.StatusForbidden, 40310, "请求安全校验失败，请刷新页面后重试")
			return
		}
		a.clearSessionCookie(c)
		response.Fail(c, http.StatusUnauthorized, 40111, "未登录或会话已失效")
		return
	}
	a.service.Logout(rawSession)
	a.clearSessionCookie(c)
	response.OK(c, gin.H{"loggedOut": true})
}

func (a *AdminAuthAPI) ChangeCredentials(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	if !strings.HasPrefix(strings.ToLower(c.GetHeader("Content-Type")), "application/json") {
		response.Fail(c, http.StatusBadRequest, 40011, "账号或密码格式不正确")
		return
	}
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, maxLoginBodyBytes)
	var request struct {
		CurrentPassword    string `json:"currentPassword" binding:"required"`
		NewUsername        string `json:"newUsername" binding:"required"`
		NewPassword        string `json:"newPassword" binding:"required"`
		NewPasswordConfirm string `json:"newPasswordConfirm" binding:"required"`
	}
	if err := c.ShouldBindJSON(&request); err != nil || request.NewPassword != request.NewPasswordConfirm {
		response.Fail(c, http.StatusBadRequest, 40011, "账号或密码格式不正确")
		return
	}
	if err := a.service.ChangeCredentials(request.CurrentPassword, request.NewUsername, request.NewPassword); err != nil {
		switch {
		case errors.Is(err, service.ErrInvalidCredentialChange):
			response.Fail(c, http.StatusBadRequest, 40011, "新账号或新密码格式不正确")
		case errors.Is(err, service.ErrCurrentPassword):
			response.Fail(c, http.StatusUnauthorized, 40112, "当前密码不正确")
		case errors.Is(err, service.ErrCredentialsUnchanged):
			response.Fail(c, http.StatusConflict, 40910, "新账号密码不能与当前账号密码完全相同")
		case errors.Is(err, service.ErrCredentialConflict):
			response.Fail(c, http.StatusConflict, 40911, "账号密码已被其他会话修改，请重新登录")
		case errors.Is(err, service.ErrCredentialUnavailable):
			response.Fail(c, http.StatusServiceUnavailable, 50310, "账号数据库暂时不可用，请稍后重试")
		default:
			response.Fail(c, http.StatusInternalServerError, 50011, "账号密码保存失败，请稍后重试")
		}
		return
	}
	a.clearSessionCookie(c)
	response.OK(c, gin.H{"credentialsChanged": true, "reloginRequired": true})
}

func (a *AdminAuthAPI) setSessionCookie(c *gin.Context, value string, maxAge int, expires time.Time) {
	http.SetCookie(c.Writer, &http.Cookie{
		Name: a.service.CookieName(), Value: value, Path: a.service.CookiePath(),
		MaxAge: maxAge, Expires: expires.UTC(), HttpOnly: true,
		Secure: a.service.CookieSecure(), SameSite: http.SameSiteStrictMode,
	})
}

func (a *AdminAuthAPI) clearSessionCookie(c *gin.Context) {
	a.setSessionCookie(c, "", -1, time.Unix(1, 0))
}

type loginLimitEntry struct {
	windowStart time.Time
	attempts    int
}

type loginLimiter struct {
	mu          sync.Mutex
	window      time.Duration
	pairLimit   int
	clientLimit int
	entries     map[string]loginLimitEntry
}

func newLoginLimiter(window time.Duration, pairLimit, clientLimit int) *loginLimiter {
	return &loginLimiter{window: window, pairLimit: pairLimit, clientLimit: clientLimit, entries: make(map[string]loginLimitEntry)}
}

func (l *loginLimiter) allow(clientIP, pairKey string, now time.Time) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	if !l.incrementAllowed("client:"+clientIP, l.clientLimit, now) {
		return false
	}
	if !l.incrementAllowed("pair:"+pairKey, l.pairLimit, now) {
		return false
	}
	if len(l.entries) > 4096 {
		for key, entry := range l.entries {
			if now.Sub(entry.windowStart) >= l.window {
				delete(l.entries, key)
			}
		}
	}
	return true
}

func (l *loginLimiter) incrementAllowed(key string, limit int, now time.Time) bool {
	entry := l.entries[key]
	if entry.windowStart.IsZero() || now.Sub(entry.windowStart) >= l.window {
		entry = loginLimitEntry{windowStart: now}
	}
	if entry.attempts >= limit {
		l.entries[key] = entry
		return false
	}
	entry.attempts++
	l.entries[key] = entry
	return true
}

func (l *loginLimiter) reset(pairKey string) {
	l.mu.Lock()
	delete(l.entries, "pair:"+pairKey)
	l.mu.Unlock()
}

func loginLimitKey(clientIP, username string) string {
	digest := sha256.Sum256([]byte(strings.ToLower(strings.TrimSpace(username))))
	return clientIP + ":" + hex.EncodeToString(digest[:])
}
