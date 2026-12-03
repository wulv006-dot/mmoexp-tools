package service

import (
	"bytes"
	"compress/gzip"
	"context"
	"errors"
	"fmt"
	"html/template"
	"io"
	"net"
	"net/http"
	"net/http/httputil"
	"net/netip"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"

	"gearing-gva/model"
	"github.com/gin-gonic/gin"
	htmltoken "golang.org/x/net/html"
)

type GatewayService struct {
	tools           *ToolService
	webRoot         string
	staticRoot      string
	toolsIndexFile  string
	canonicalOrigin string
	proxyHost       string
	upstreams       map[string]*url.URL
	transport       *http.Transport
	directTransport *http.Transport
}

func NewGatewayService(tools *ToolService, webRoot, staticRoot, toolsIndexFile, canonicalOrigin, proxyHost string, upstreams map[string]string, timeout time.Duration) (*GatewayService, error) {
	canonicalOrigin, err := normalizePublicOrigin(canonicalOrigin)
	if err != nil {
		return nil, fmt.Errorf("invalid canonical origin: %w", err)
	}
	if canonicalOrigin == "" {
		return nil, errors.New("canonical origin is required")
	}
	staticRoot = strings.TrimSpace(staticRoot)
	proxyHost, err = normalizeProxyHost(proxyHost)
	if err != nil {
		return nil, err
	}
	parsedUpstreams := make(map[string]*url.URL, len(upstreams))
	for key, raw := range upstreams {
		if !keyPattern.MatchString(key) {
			return nil, fmt.Errorf("invalid upstream key %q", key)
		}
		parsed, err := url.Parse(raw)
		if err != nil || parsed.Host == "" || (parsed.Scheme != "http" && parsed.Scheme != "https") || parsed.User != nil || unsafeProxyPath(parsed.EscapedPath()) {
			return nil, fmt.Errorf("invalid upstream URL for %q", key)
		}
		parsedUpstreams[key] = parsed
	}
	if timeout <= 0 {
		timeout = 30 * time.Second
	}
	standardDialer := &netDialer{timeout: timeout}
	return &GatewayService{
		tools: tools, webRoot: webRoot, staticRoot: staticRoot, toolsIndexFile: toolsIndexFile, canonicalOrigin: canonicalOrigin, proxyHost: proxyHost, upstreams: parsedUpstreams,
		transport: &http.Transport{
			Proxy:                 http.ProxyFromEnvironment,
			DialContext:           standardDialer.DialContext,
			ResponseHeaderTimeout: timeout,
			IdleConnTimeout:       90 * time.Second,
			MaxIdleConns:          100,
		},
		directTransport: &http.Transport{
			DialContext:           (&publicNetDialer{timeout: timeout}).DialContext,
			ResponseHeaderTimeout: timeout,
			IdleConnTimeout:       90 * time.Second,
			MaxIdleConns:          100,
		},
	}, nil
}

// netDialer keeps the constructor testable without exposing transport details.
type netDialer struct{ timeout time.Duration }

func (dialer *netDialer) DialContext(ctx context.Context, network, address string) (net.Conn, error) {
	return (&net.Dialer{Timeout: dialer.timeout, KeepAlive: 30 * time.Second}).DialContext(ctx, network, address)
}

type publicNetDialer struct {
	timeout  time.Duration
	resolver *net.Resolver
}

func (dialer *publicNetDialer) DialContext(ctx context.Context, network, address string) (net.Conn, error) {
	host, port, err := net.SplitHostPort(address)
	if err != nil {
		return nil, fmt.Errorf("split proxy address: %w", err)
	}
	resolver := dialer.resolver
	if resolver == nil {
		resolver = net.DefaultResolver
	}
	resolved, err := resolver.LookupIPAddr(ctx, host)
	if err != nil {
		return nil, fmt.Errorf("resolve proxy target: %w", err)
	}
	if len(resolved) == 0 {
		return nil, errors.New("proxy target did not resolve")
	}
	addresses := make([]netip.Addr, 0, len(resolved))
	for _, candidate := range resolved {
		addr, ok := netip.AddrFromSlice(candidate.IP)
		if !ok || !isPublicProxyIP(addr.Unmap()) {
			return nil, errors.New("proxy target resolved to a non-public address")
		}
		addresses = append(addresses, addr.Unmap())
	}
	var lastErr error
	for _, addr := range addresses {
		connection, dialErr := (&net.Dialer{Timeout: dialer.timeout, KeepAlive: 30 * time.Second}).DialContext(ctx, network, net.JoinHostPort(addr.String(), port))
		if dialErr == nil {
			return connection, nil
		}
		lastErr = dialErr
	}
	return nil, fmt.Errorf("connect proxy target: %w", lastErr)
}

var blockedProxyNetworks = []netip.Prefix{
	netip.MustParsePrefix("0.0.0.0/8"), netip.MustParsePrefix("10.0.0.0/8"),
	netip.MustParsePrefix("100.64.0.0/10"), netip.MustParsePrefix("127.0.0.0/8"),
	netip.MustParsePrefix("169.254.0.0/16"), netip.MustParsePrefix("172.16.0.0/12"),
	netip.MustParsePrefix("192.0.0.0/24"), netip.MustParsePrefix("192.0.2.0/24"),
	netip.MustParsePrefix("192.168.0.0/16"), netip.MustParsePrefix("198.18.0.0/15"),
	netip.MustParsePrefix("198.51.100.0/24"), netip.MustParsePrefix("203.0.113.0/24"),
	netip.MustParsePrefix("224.0.0.0/4"), netip.MustParsePrefix("240.0.0.0/4"),
	netip.MustParsePrefix("::/128"), netip.MustParsePrefix("::1/128"),
	netip.MustParsePrefix("fc00::/7"), netip.MustParsePrefix("fe80::/10"),
	netip.MustParsePrefix("ff00::/8"), netip.MustParsePrefix("2001:db8::/32"),
}

func isPublicProxyIP(addr netip.Addr) bool {
	if !addr.IsValid() || !addr.IsGlobalUnicast() {
		return false
	}
	for _, network := range blockedProxyNetworks {
		if network.Contains(addr) {
			return false
		}
	}
	return true
}

func (s *GatewayService) ServeIndex(c *gin.Context) {
	if c.Request.Method != http.MethodGet && c.Request.Method != http.MethodHead {
		c.Status(http.StatusMethodNotAllowed)
		return
	}
	indexFile := s.toolsIndexFile
	if indexFile == "" {
		indexFile = filepath.Join(s.webRoot, "index.html")
	}
	indexHTML, err := os.ReadFile(indexFile)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"code": 50003, "msg": "public page unavailable"})
		return
	}
	contexts, _, _, err := s.tools.Contexts()
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"code": 50001, "msg": "route configuration unavailable"})
		return
	}
	seo := pageSEO{
		Title:        "Game Tool Center | MMOEXP",
		Description:  "Explore free MMOEXP game tools for Path of Exile 2, Diablo 4, gear planning, build analysis, and more.",
		CanonicalURL: s.canonicalOrigin + "/tools",
		Index:        true,
	}
	rendered, err := renderToolsIndexHTML(string(indexHTML), contexts, seo)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"code": 50003, "msg": "public page unavailable"})
		return
	}
	c.Header("Cache-Control", "no-store")
	c.Header("Content-Type", "text/html; charset=utf-8")
	c.Header("Content-Length", strconv.Itoa(len(rendered)))
	if c.Request.Method == http.MethodHead {
		c.Status(http.StatusOK)
		return
	}
	c.Data(http.StatusOK, "text/html; charset=utf-8", []byte(rendered))
}

func (s *GatewayService) ServeAdminIndex(c *gin.Context) {
	c.Header("X-Robots-Tag", "noindex, nofollow")
	s.serveIndexFile(c, "")
}

func (s *GatewayService) serveIndexFile(c *gin.Context, indexFile string) {
	if c.Request.Method != http.MethodGet && c.Request.Method != http.MethodHead {
		c.Status(http.StatusMethodNotAllowed)
		return
	}
	c.Header("Cache-Control", "no-store")
	if indexFile == "" {
		indexFile = filepath.Join(s.webRoot, "index.html")
	}
	c.File(indexFile)
}

func (s *GatewayService) Dispatch(c *gin.Context) {
	if strings.HasPrefix(c.Request.URL.Path, "/tools/_supabase/") {
		s.reverseProxySupabase(c)
		return
	}
	tool, rest, err := s.tools.ToolByPath(c.Request.URL.Path)
	if writeGatewayLookupError(c, err) {
		return
	}
	setGinParam(c, "rest", rest)
	s.dispatchTool(c, tool)
}

// RootDispatch is an origin-only compatibility path for upstreams that strip
// the public /tools prefix. Canonical links emitted by the application remain
// under /tools.
func (s *GatewayService) RootDispatch(c *gin.Context) {
	// The Supabase reverse proxy is reachable both as /tools/_supabase/...
	// (full public path) and /_supabase/... (after the customer-facing Nginx
	// strips the leading /tools prefix before forwarding to this origin).
	if strings.HasPrefix(c.Request.URL.Path, "/_supabase/") {
		s.reverseProxySupabase(c)
		return
	}
	key := c.Param("key")
	rest := c.Param("rest")
	// The customer-facing Nginx route intentionally strips the leading
	// /tools prefix before forwarding to this origin. Reconstruct the public
	// path so configured multi-segment routes keep working without requiring
	// a separate proxy rule for every tool.
	strippedPublicPath := "/tools/" + key + rest
	if tool, suffix, err := s.tools.ToolByPath(strippedPublicPath); err == nil {
		setGinParam(c, "rest", suffix)
		s.dispatchTool(c, tool)
		return
	} else if !errors.Is(err, ErrToolNotFound) {
		writeGatewayLookupError(c, err)
		return
	}
	if rest == "/tools" || rest == "/tools/" {
		if c.Request.Method != http.MethodGet && c.Request.Method != http.MethodHead {
			c.Status(http.StatusMethodNotAllowed)
			return
		}
		if _, _, err := s.tools.RawContext(key); writeGatewayLookupError(c, err) {
			return
		}
		c.Redirect(http.StatusPermanentRedirect, "/tools")
		return
	}
	if strings.HasPrefix(rest, "/tools/") {
		legacyPath := strings.TrimPrefix(rest, "/tools/")
		slug, suffix, _ := strings.Cut(legacyPath, "/")
		tool, err := s.tools.Tool(key, slug)
		if writeGatewayLookupError(c, err) {
			return
		}
		if suffix != "" {
			suffix = "/" + suffix
		}
		setGinParam(c, "rest", suffix)
		if c.Request.Method != http.MethodGet && c.Request.Method != http.MethodHead {
			s.dispatchTool(c, tool)
			return
		}
		c.Redirect(http.StatusPermanentRedirect, canonicalToolLocation(c, tool))
		return
	}
	setGinParam(c, "slug", key)
	tool, err := s.tools.ToolBySlug(key)
	if writeGatewayLookupError(c, err) {
		return
	}
	s.dispatchTool(c, tool)
}

func setGinParam(c *gin.Context, key, value string) {
	for index := range c.Params {
		if c.Params[index].Key == key {
			c.Params[index].Value = value
			return
		}
	}
	c.Params = append(c.Params, gin.Param{Key: key, Value: value})
}

func (s *GatewayService) LegacyIndex(c *gin.Context) {
	if c.Request.Method != http.MethodGet && c.Request.Method != http.MethodHead {
		c.Status(http.StatusMethodNotAllowed)
		return
	}
	if _, _, err := s.tools.RawContext(c.Param("context")); writeGatewayLookupError(c, err) {
		return
	}
	c.Redirect(http.StatusPermanentRedirect, "/tools")
}

func (s *GatewayService) LegacyDispatch(c *gin.Context) {
	tool, err := s.tools.Tool(c.Param("context"), c.Param("slug"))
	if writeGatewayLookupError(c, err) {
		return
	}
	if c.Request.Method != http.MethodGet && c.Request.Method != http.MethodHead {
		s.dispatchTool(c, tool)
		return
	}
	c.Redirect(http.StatusPermanentRedirect, canonicalToolLocation(c, tool))
}

func canonicalToolLocation(c *gin.Context, tool model.ToolMapping) string {
	location := tool.Path + c.Param("rest")
	if c.Request.URL.RawQuery != "" {
		location += "?" + c.Request.URL.RawQuery
	}
	return location
}

func writeGatewayLookupError(c *gin.Context, err error) bool {
	if errors.Is(err, ErrContextNotFound) || errors.Is(err, ErrToolNotFound) {
		c.JSON(http.StatusNotFound, gin.H{"code": 40402, "msg": "tool route not found"})
		return true
	}
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"code": 50001, "msg": "route configuration unavailable"})
		return true
	}
	return false
}

func (s *GatewayService) dispatchTool(c *gin.Context, tool model.ToolMapping) {
	switch tool.Kind {
	case model.ToolKindPage:
		s.serveTransitionPage(c, tool)
	case model.ToolKindExternal:
		if c.Request.Method != http.MethodGet && c.Request.Method != http.MethodHead {
			c.Status(http.StatusMethodNotAllowed)
			return
		}
		c.Redirect(http.StatusFound, tool.Target)
	case model.ToolKindProxy:
		s.reverseProxy(c, tool)
	case model.ToolKindComingSoon:
		s.ServeIndex(c)
	case model.ToolKindStatic:
		s.serveStatic(c, tool)
	default:
		c.JSON(http.StatusInternalServerError, gin.H{"code": 50002, "msg": "unsupported route kind"})
	}
}

// serveStatic 把本地静态资源包挂载到工具路径下：
//   - 请求 {tool.Path} 或 {tool.Path}/ 时返回资源包首页（默认 index.html）；
//   - 请求 {tool.Path}/<相对路径> 时返回资源包内对应文件；
//   - 未命中的非资源型路径回退到首页，支持前端 history 路由；
//   - 只解析静态根目录内的文件，拒绝任何目录穿越（../ 或符号链接逃逸）。
//
// 静态目录按约定从 gateway.staticRoot 与工具 slug 推导，例如
// staticRoot=/app/static、slug=fc27 时目录为 /app/static/fc27。
func (s *GatewayService) serveStatic(c *gin.Context, tool model.ToolMapping) {
	if c.Request.Method != http.MethodGet && c.Request.Method != http.MethodHead {
		c.Status(http.StatusMethodNotAllowed)
		return
	}
	if strings.TrimSpace(s.staticRoot) == "" {
		c.JSON(http.StatusInternalServerError, gin.H{"code": 50004, "msg": "静态资源根目录未配置"})
		return
	}
	// 工具 slug 已由清单校验限制为安全字符，这里再显式拒绝路径分隔符，防止越权拼接。
	if strings.ContainsAny(tool.Slug, `/\`) || tool.Slug == "" {
		c.JSON(http.StatusInternalServerError, gin.H{"code": 50004, "msg": "静态工具标识非法"})
		return
	}
	root := filepath.Join(s.staticRoot, tool.Slug)
	indexName := strings.TrimSpace(tool.StaticIndex)
	if indexName == "" {
		indexName = "index.html"
	}
	rest := c.Param("rest")
	relative := strings.TrimPrefix(path.Clean("/"+strings.TrimPrefix(rest, "/")), "/")
	if relative == "" {
		relative = indexName
	}
	filePath, ok := s.resolveStaticFile(root, relative, indexName)
	if !ok {
		// 直接文件不存在时，回退到首页，兼容前端 history 路由；
		// 但带扩展名的静态资源缺失必须如实返回 404，避免返回 HTML 掩盖破图/破脚本。
		if path.Ext(relative) != "" {
			c.JSON(http.StatusNotFound, gin.H{"code": 40403, "msg": "静态资源不存在"})
			return
		}
		filePath, ok = s.resolveStaticFile(root, indexName, indexName)
	}
	if !ok {
		c.JSON(http.StatusNotFound, gin.H{"code": 40403, "msg": "静态资源不存在"})
		return
	}
	s.serveStaticFile(c, filePath, indexName, tool.Path)
}

// resolveStaticFile 在静态根目录内安全解析相对路径：
//   - 相对路径先做 path.Clean 规范化，禁止逃出 root；
//   - 命中目录时回退到该目录下的 indexName；
//   - 命中真实文件时进一步用符号链接真实路径二次校验，防止软链逃逸。
func (s *GatewayService) resolveStaticFile(root, relative, indexName string) (string, bool) {
	candidate := filepath.Join(root, filepath.FromSlash(relative))
	absRoot, err := filepath.Abs(root)
	if err != nil {
		return "", false
	}
	absCandidate, err := filepath.Abs(candidate)
	if err != nil {
		return "", false
	}
	if !isWithinDir(absCandidate, absRoot) {
		return "", false
	}
	if info, statErr := os.Stat(absCandidate); statErr == nil && info.IsDir() {
		absCandidate = filepath.Join(absCandidate, indexName)
	}
	info, statErr := os.Stat(absCandidate)
	if statErr != nil || info.IsDir() {
		return "", false
	}
	if resolved, evalErr := filepath.EvalSymlinks(absCandidate); evalErr == nil {
		if !isWithinDir(resolved, absRoot) {
			return "", false
		}
	}
	return absCandidate, true
}

// isWithinDir 判断 candidate 是否位于 base 目录之内（含 base 本身）。
// 该函数使用操作系统的路径语义（filepath.Rel），可在 Windows 与 Linux 上
// 正确处理盘符、反斜杠与 ".." 越界，避免误用 URL 专用分隔符判断导致静态目录
// 解析在 Windows 下全部失败。
func isWithinDir(candidate, base string) bool {
	rel, err := filepath.Rel(base, candidate)
	if err != nil {
		return false
	}
	if rel == "." {
		return true
	}
	prefix := ".." + string(filepath.Separator)
	return rel != ".." && !strings.HasPrefix(rel, prefix) && !filepath.IsAbs(rel)
}

// serveStaticFile 输出静态文件，并设置适合活动页的缓存与内容类型策略：
//   - HTML 与进入目录的入口不做强缓存，保证活动内容更新后立即生效；
//   - 图片/字体/CSS/JS 允许短时缓存，兼顾加载性能与更新时效。
func (s *GatewayService) serveStaticFile(c *gin.Context, filePath, indexName, basePath string) {
	info, err := os.Stat(filePath)
	if err != nil || info.IsDir() {
		c.JSON(http.StatusNotFound, gin.H{"code": 40403, "msg": "静态资源不存在"})
		return
	}
	if strings.EqualFold(filepath.Base(filePath), indexName) {
		c.Header("Cache-Control", "no-store")
	} else {
		c.Header("Cache-Control", "public, max-age=300, must-revalidate")
	}
	c.Header("X-Content-Type-Options", "nosniff")
	// 活动页 HTML 使用相对路径引用资源。无尾斜杠的入口 URL（如
	// /tools/fc27/city-paris-matchday）下，浏览器会把 styles.css/app.js/assets
	// 解析到上一层目录而 404，导致整页无样式；而公网入口网关会把重定向改写掉，
	// 无法用 301 规范地址。这里直接把 HTML 里“纯相对”的 src/href 改写为
	// 基于工具路径的绝对地址，从而与是否带尾斜杠无关。
	if strings.EqualFold(filepath.Ext(filePath), ".html") {
		body, readErr := os.ReadFile(filePath)
		if readErr != nil {
			c.JSON(http.StatusNotFound, gin.H{"code": 40403, "msg": "静态资源不存在"})
			return
		}
		c.Data(http.StatusOK, "text/html; charset=utf-8", []byte(rewriteStaticHTMLAssets(string(body), basePath)))
		return
	}
	c.File(filePath)
}

// staticAssetAttrPattern 匹配 HTML 标签中标准的 src/href 属性（双引号或单引号）。
var staticAssetAttrPattern = regexp.MustCompile(`(?i)\b(src|href)=("([^"]*)"|'([^']*)')`)

// rewriteStaticHTMLAssets 把 HTML 中“纯相对”的 src/href 值改写为 basePath 下的绝对路径，
// 保持片段锚点（#...）、站内绝对路径（/...）、完整 URL（http(s)://、//）、
// 以及 data:/mailto:/tel:/javascript: 等特殊协议不变。
func rewriteStaticHTMLAssets(body, basePath string) string {
	if basePath == "" {
		return body
	}
	return staticAssetAttrPattern.ReplaceAllStringFunc(body, func(match string) string {
		groups := staticAssetAttrPattern.FindStringSubmatch(match)
		quoted := groups[2]
		if len(quoted) < 2 {
			return match
		}
		quote := quoted[0]
		value := quoted[1 : len(quoted)-1]
		if !isPlainRelativeAssetURL(value) {
			return match
		}
		return groups[1] + "=" + string(quote) + basePath + "/" + value + string(quote)
	})
}

// isPlainRelativeAssetURL 判断是否为可安全改写为绝对地址的纯相对资源引用。
func isPlainRelativeAssetURL(value string) bool {
	trimmed := strings.TrimSpace(value)
	if trimmed == "" {
		return false
	}
	if strings.HasPrefix(trimmed, "/") || strings.HasPrefix(trimmed, "#") {
		return false
	}
	if strings.Contains(trimmed, "://") || strings.HasPrefix(trimmed, "//") {
		return false
	}
	lower := strings.ToLower(trimmed)
	for _, prefix := range []string{"data:", "mailto:", "tel:", "javascript:", "blob:"} {
		if strings.HasPrefix(lower, prefix) {
			return false
		}
	}
	return true
}

func (s *GatewayService) serveTransitionPage(c *gin.Context, tool model.ToolMapping) {
	if c.Request.Method != http.MethodGet && c.Request.Method != http.MethodHead {
		c.Status(http.StatusMethodNotAllowed)
		return
	}
	data := struct {
		Title, Message, Target, Button string
		Refresh                        string
	}{
		Title: tool.PageTitle, Message: tool.PageMessage,
		Target: tool.Target, Button: tool.ButtonLabel,
	}
	if data.Title == "" {
		data.Title = tool.Name
	}
	if data.Message == "" {
		data.Message = tool.Description
	}
	if data.Button == "" {
		data.Button = "Continue"
	}
	if tool.AutoRedirectSeconds > 0 && tool.Target != "" {
		data.Refresh = strconv.Itoa(tool.AutoRedirectSeconds) + ";url=" + tool.Target
	}
	c.Header("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'self'")
	c.Header("Cache-Control", "no-store")
	c.Header("X-Content-Type-Options", "nosniff")
	c.Status(http.StatusOK)
	_ = transitionTemplate.Execute(c.Writer, data)
}

func (s *GatewayService) reverseProxy(c *gin.Context, tool model.ToolMapping) {
	if c.GetHeader("X-Tools-Proxy-Depth") != "" && c.GetHeader("X-Tools-Proxy-Depth") != "0" {
		c.JSON(http.StatusLoopDetected, gin.H{"code": 50801, "msg": "proxy loop detected"})
		return
	}
	target, directTarget, err := s.proxyTarget(tool)
	if err != nil {
		c.JSON(http.StatusBadGateway, gin.H{"code": 50201, "msg": "proxy upstream is not configured"})
		return
	}
	if strings.EqualFold(target.Host, c.Request.Host) {
		c.JSON(http.StatusLoopDetected, gin.H{"code": 50802, "msg": "self proxy is not allowed"})
		return
	}
	if !directTarget && (s.proxyHost == "" || !strings.EqualFold(s.proxyHost, c.Request.Host)) {
		c.JSON(http.StatusMisdirectedRequest, gin.H{"code": 42101, "msg": "proxy tools require the configured isolated host"})
		return
	}
	if unsafeProxyPath(tool.ProxyPath) || unsafeProxyPath(c.Param("rest")) {
		c.JSON(http.StatusBadRequest, gin.H{"code": 40020, "msg": "invalid proxy path"})
		return
	}

	proxy := httputil.NewSingleHostReverseProxy(target)
	proxy.Transport = s.transport
	if directTarget {
		proxy.Transport = s.directTransport
	}
	originalDirector := proxy.Director
	proxy.Director = func(request *http.Request) {
		originalDirector(request)
		stripProxyRequestCredentials(request.Header)
		rest := c.Param("rest")
		if directTarget && rest != "" {
			request.URL.Path = joinURLPath(rest)
		} else {
			request.URL.Path = joinURLPath(target.Path, tool.ProxyPath, rest)
		}
		request.Host = target.Host
		request.Header.Set("Accept-Encoding", "identity")
		request.Header.Set("X-Tools-Proxy-Depth", "1")
		request.Header.Set("X-Forwarded-Host", c.Request.Host)
		request.Header.Set("X-Forwarded-Proto", forwardedProto(c.Request))
	}
	proxy.ModifyResponse = func(response *http.Response) error {
		response.Header.Del("Set-Cookie")
		response.Header.Del("Clear-Site-Data")
		response.Header.Set("Referrer-Policy", "no-referrer")
		response.Header.Set("X-Content-Type-Options", "nosniff")
		// The proxy rewrites HTML, CSS, JavaScript, and SVG bodies in-place, so
		// those responses must never be cached by an edge (e.g. Cloudflare) with
		// the upstream's long max-age. HTML additionally keeps its sandbox CSP.
		// JSON and other unmodified media keep the upstream cache policy.
		mediaType := strings.ToLower(strings.TrimSpace(strings.SplitN(response.Header.Get("Content-Type"), ";", 2)[0]))
		if isRewritableContentType(mediaType) {
			response.Header.Set("Cache-Control", "no-store, no-transform")
			if strings.HasPrefix(mediaType, "text/html") {
				response.Header.Set("Content-Security-Policy", "sandbox allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-downloads; default-src * data: blob: 'unsafe-inline' 'unsafe-eval'; base-uri 'self'; frame-ancestors 'self'")
			}
		}
		if directTarget {
			var seo *pageSEO
			if isRootProxyHTMLDocument(c, response) {
				response.Header.Set("X-Robots-Tag", "index, follow")
				if c.Request.Method == http.MethodGet {
					seo = &pageSEO{
						Description:  tool.Description,
						CanonicalURL: s.canonicalOrigin + tool.Path,
						Index:        true,
					}
				}
			}
			if err := rewriteProxyBody(response, target, tool.Path, tool.ShouldRewriteProxyPaths(), seo); err != nil {
				return err
			}
		}
		if response.StatusCode < 300 || response.StatusCode >= 400 {
			return nil
		}
		location := response.Header.Get("Location")
		if location == "" {
			return nil
		}
		parsed, err := target.Parse(location)
		allowedBase := joinURLPath(target.Path, tool.ProxyPath)
		if err != nil || !strings.EqualFold(parsed.Host, target.Host) || (!directTarget && !pathWithinBase(parsed.Path, allowedBase)) {
			return errors.New("upstream redirect escaped the configured host")
		}
		if directTarget {
			response.Header.Set("Location", canonicalProxyLocation(tool.Path, target.Path, parsed))
		}
		return nil
	}
	proxy.ErrorHandler = func(writer http.ResponseWriter, _ *http.Request, _ error) {
		writer.Header().Set("Content-Type", "application/json; charset=utf-8")
		writer.WriteHeader(http.StatusBadGateway)
		_, _ = writer.Write([]byte(`{"code":50202,"msg":"proxy upstream failed"}`))
	}
	proxy.ServeHTTP(c.Writer, c.Request)
}

func (s *GatewayService) proxyTarget(tool model.ToolMapping) (*url.URL, bool, error) {
	if tool.Target != "" {
		target, err := url.Parse(tool.Target)
		if err != nil {
			return nil, false, err
		}
		return target, true, nil
	}
	target, exists := s.upstreams[tool.UpstreamKey]
	if !exists {
		return nil, false, errors.New("proxy upstream is not configured")
	}
	return target, false, nil
}

// supabaseReverseProxyHosts enumerates the Supabase REST endpoints referenced
// by upstream applications routed through this gateway. When the rewritten
// HTML/JS contains a fetch to https://<host>/rest/v1/..., the proxy replaces
// the absolute URL with /tools/_supabase/... so the browser issues a
// same-origin request — avoiding CORS preflight failures that would otherwise
// block authenticated GET requests from a sandboxed iframe context.
var supabaseReverseProxyHosts = []string{
	"tvoqdolswkqqgnxjztcs.supabase.co",
}

// reverseProxySupabase serves /tools/_supabase/<rest> by tunneling to the
// first configured Supabase REST endpoint. It preserves all client request
// headers (notably `apikey` and `authorization`) so authenticated calls
// continue to work, and it strips any cross-origin response headers the
// browser no longer needs.
//
// The upstream application builds fetch URLs by concatenating
// `${supabaseURL}/<publicPath>/rest/v1/...`, so the browser may request
// paths like /tools/_supabase/tools/poe2/gearing/rest/v1/builds. Strip any
// prefix before the Supabase API segment (/rest/v1/, /auth/v1/, ...) so the
// request is forwarded to the canonical Supabase path.
func (s *GatewayService) reverseProxySupabase(c *gin.Context) {
	rest := strings.TrimPrefix(c.Request.URL.Path, "/tools/_supabase")
	rest = strings.TrimPrefix(rest, "/_supabase")
	const upstreamAPI = "/rest/"
	const upstreamAPIs = "/auth/ /storage/ /realtime/ /functions/ /pg/ /analytics_events"
	if idx := strings.Index(rest, upstreamAPI); idx >= 0 {
		rest = rest[idx:]
	} else {
		// fall back to the first known Supabase API segment
		for _, segment := range []string{"/auth/v1/", "/auth/", "/storage/v1/", "/storage/", "/realtime/v1/", "/functions/v1/", "/pg/", "/analytics_events"} {
			if i := strings.Index(rest, segment); i >= 0 {
				rest = rest[i:]
				break
			}
		}
	}
	for _, host := range supabaseReverseProxyHosts {
		if strings.EqualFold(host, c.Request.Host) {
			c.JSON(http.StatusLoopDetected, gin.H{"code": 50802, "msg": "self proxy is not allowed"})
			return
		}
		target := &url.URL{Scheme: "https", Host: host}
		proxy := httputil.NewSingleHostReverseProxy(target)
		proxy.Transport = s.transport
		proxy.Director = func(request *http.Request) {
			request.URL.Scheme = target.Scheme
			request.URL.Host = target.Host
			request.URL.Path = rest
			request.Host = target.Host
			request.Header.Set("Accept-Encoding", "identity")
			request.Header.Set("X-Tools-Proxy-Depth", "1")
			request.Header.Set("X-Forwarded-Host", c.Request.Host)
			request.Header.Set("X-Forwarded-Proto", forwardedProto(c.Request))
		}
		proxy.ModifyResponse = func(response *http.Response) error {
			response.Header.Del("Set-Cookie")
			return nil
		}
		proxy.ServeHTTP(c.Writer, c.Request)
		return
	}
	c.JSON(http.StatusBadGateway, gin.H{"code": 50202, "msg": "supabase upstream is not configured"})
}

const maxProxyRewriteBytes = 32 << 20

type pageSEO struct {
	Title        string
	Description  string
	CanonicalURL string
	Index        bool
}

var (
	quotedRootOnlyPattern = regexp.MustCompile("([\\\"'`])/([\\\"'`])")
	quotedRootPathPattern = regexp.MustCompile("([\\\"'`])/([^/\\\"'`\\s<>][^\\\"'`\\s<>]*)")
	// supabaseURLPattern matches absolute Supabase REST URLs the upstream
	// applications fetch (e.g. https://<id>.supabase.co/rest/v1/...). The
	// rewriter routes them through /tools/_supabase/<rest> so the browser
	// stays same-origin and avoids CORS preflight failures.
	supabaseURLPattern = regexp.MustCompile(`https://[a-z0-9]+\.supabase\.co`)
	// astroCacheBustVersion is appended to hashed _astro asset URLs as a query
	// parameter so that browsers and edge caches (e.g. Cloudflare) that cached
	// a previously broken version are forced to re-fetch the asset from origin.
	// Bump this value whenever the rewritten asset content changes.
	astroCacheBustVersion       = "35"
	astroAssetURLSuffixPattern  = regexp.MustCompile("(?i)/_astro/[a-z0-9][a-z0-9._~-]*\\.(?:json|js|css|svg|webp|png|jpe?g|woff2?|map)(?:\\?[^\\s\\\"'`<>#()]*)?(?:#[^\\s\\\"'`<>()]*)?")
	cssRootPathPattern          = regexp.MustCompile(`(?i)url\(\s*/([^/\s)][^\s)]*)`)
	cssQuotedRootPathPattern    = regexp.MustCompile(`(?i)url\(\s*(?:"/[^/"][^"]*"|'/[^/'][^']*')\s*\)`)
	inlineStyleBlockPattern     = regexp.MustCompile(`(?is)<style\b[^>]*>.*?</style\s*>`)
	inlineStyleAttributePattern = regexp.MustCompile(`(?is)\bstyle\s*=\s*(?:"[^"]*"|'[^']*')`)
	markupRootPathPattern       = regexp.MustCompile(`(?i)(?:href|src|action|poster|data|xlink:href|component-url|renderer-url|before-hydration-url)\s*=\s*(?:"/(?:[^/"][^"]*)?"|'/(?:[^/'][^']*)?')`)
	emptyAppElementPattern      = regexp.MustCompile(`(?is)<div\b[^>]*\bid\s*=\s*(?:"app"|'app')[^>]*>\s*</div>`)
)

func rewriteProxyBody(response *http.Response, target *url.URL, publicPath string, rewritePaths bool, seo *pageSEO) error {
	contentType := strings.ToLower(response.Header.Get("Content-Type"))
	if !isRewritableContentType(contentType) || response.Body == nil || (!rewritePaths && seo == nil) {
		return nil
	}
	if response.ContentLength > maxProxyRewriteBytes || strings.Contains(strings.ToLower(response.Header.Get("Content-Disposition")), "attachment") {
		return nil
	}
	originalBody := response.Body
	reader := io.Reader(originalBody)
	encoding := strings.ToLower(strings.TrimSpace(response.Header.Get("Content-Encoding")))
	var gzipReader *gzip.Reader
	var err error
	switch encoding {
	case "", "identity":
	case "gzip":
		gzipReader, err = gzip.NewReader(originalBody)
		if err != nil {
			return fmt.Errorf("open gzip proxy response: %w", err)
		}
		reader = gzipReader
	default:
		return fmt.Errorf("unsupported proxy content encoding %q", encoding)
	}
	body, err := io.ReadAll(io.LimitReader(reader, maxProxyRewriteBytes+1))
	if err != nil {
		_ = originalBody.Close()
		return err
	}
	if len(body) > maxProxyRewriteBytes {
		if gzipReader != nil {
			_ = gzipReader.Close()
			_ = originalBody.Close()
			return errors.New("compressed proxy response is too large to rewrite safely")
		}
		response.Body = &prefixedReadCloser{Reader: io.MultiReader(bytes.NewReader(body), originalBody), Closer: originalBody}
		return nil
	}
	if gzipReader != nil {
		_ = gzipReader.Close()
	}
	_ = originalBody.Close()
	rewritten := string(body)
	if rewritePaths {
		rewritten = rewriteProxyText(rewritten, target, publicPath, contentType)
	}
	if seo != nil {
		rewritten, err = rewriteHTMLSEO(rewritten, *seo)
		if err != nil {
			return err
		}
	}
	payload := []byte(rewritten)
	if encoding == "gzip" {
		var compressed bytes.Buffer
		writer := gzip.NewWriter(&compressed)
		if _, err := writer.Write(payload); err != nil {
			return fmt.Errorf("compress rewritten proxy response: %w", err)
		}
		if err := writer.Close(); err != nil {
			return fmt.Errorf("close rewritten proxy response: %w", err)
		}
		payload = compressed.Bytes()
		response.Header.Set("Content-Encoding", "gzip")
	} else {
		response.Header.Del("Content-Encoding")
	}
	response.Body = io.NopCloser(bytes.NewReader(payload))
	response.ContentLength = int64(len(payload))
	response.Header.Set("Content-Length", strconv.Itoa(len(payload)))
	response.Header.Del("ETag")
	response.Header.Del("Content-MD5")
	return nil
}

func isRootProxyHTMLDocument(c *gin.Context, response *http.Response) bool {
	if c.Request.Method != http.MethodGet && c.Request.Method != http.MethodHead {
		return false
	}
	if response.StatusCode != http.StatusOK || strings.Trim(c.Param("rest"), "/") != "" {
		return false
	}
	mediaType := strings.TrimSpace(strings.SplitN(strings.ToLower(response.Header.Get("Content-Type")), ";", 2)[0])
	return mediaType == "text/html" || mediaType == "application/xhtml+xml"
}

func renderToolsIndexHTML(indexHTML string, contexts []model.PublicToolContext, seo pageSEO) (string, error) {
	rendered, err := rewriteHTMLSEO(indexHTML, seo)
	if err != nil {
		return "", err
	}
	match := emptyAppElementPattern.FindStringIndex(rendered)
	if match == nil {
		return "", errors.New("public index is missing an empty #app mount element")
	}
	segment := rendered[match[0]:match[1]]
	openingEnd := strings.Index(segment, ">")
	if openingEnd < 0 {
		return "", errors.New("public index app mount element is malformed")
	}
	var fallback strings.Builder
	if err := toolsIndexFallbackTemplate.Execute(&fallback, contexts); err != nil {
		return "", fmt.Errorf("render public fallback: %w", err)
	}
	replacement := segment[:openingEnd+1] + fallback.String() + "</div>"
	return rendered[:match[0]] + replacement + rendered[match[1]:], nil
}

func rewriteHTMLSEO(body string, seo pageSEO) (string, error) {
	tokenizer := htmltoken.NewTokenizer(strings.NewReader(body))
	var output strings.Builder
	output.Grow(len(body) + 512)
	inHead := false
	foundHead := false
	injected := false
	skippingTitle := false

	for {
		tokenType := tokenizer.Next()
		if tokenType == htmltoken.ErrorToken {
			if errors.Is(tokenizer.Err(), io.EOF) {
				break
			}
			return "", fmt.Errorf("tokenize html for seo: %w", tokenizer.Err())
		}
		raw := string(tokenizer.Raw())
		token := tokenizer.Token()

		if skippingTitle {
			if tokenType == htmltoken.EndTagToken && strings.EqualFold(token.Data, "title") {
				skippingTitle = false
			}
			continue
		}

		switch tokenType {
		case htmltoken.StartTagToken, htmltoken.SelfClosingTagToken:
			if strings.EqualFold(token.Data, "head") {
				inHead = true
				foundHead = true
			}
			if inHead && seo.Title != "" && strings.EqualFold(token.Data, "title") {
				if tokenType == htmltoken.StartTagToken {
					skippingTitle = true
				}
				continue
			}
			if inHead && strings.EqualFold(token.Data, "meta") {
				name := strings.ToLower(strings.TrimSpace(htmlAttribute(token, "name")))
				if name == "description" || name == "robots" || name == "googlebot" {
					continue
				}
			}
			if inHead && strings.EqualFold(token.Data, "link") && hasHTMLRel(token, "canonical") {
				continue
			}
		case htmltoken.EndTagToken:
			if inHead && strings.EqualFold(token.Data, "head") {
				var head strings.Builder
				if err := seoHeadTemplate.Execute(&head, seo); err != nil {
					return "", fmt.Errorf("render seo head: %w", err)
				}
				output.WriteString(head.String())
				output.WriteString(raw)
				inHead = false
				injected = true
				continue
			}
		}
		output.WriteString(raw)
	}
	if !foundHead || !injected {
		return "", errors.New("html document is missing a complete head element")
	}
	return output.String(), nil
}

func htmlAttribute(token htmltoken.Token, key string) string {
	for _, attribute := range token.Attr {
		if strings.EqualFold(attribute.Key, key) {
			return attribute.Val
		}
	}
	return ""
}

func hasHTMLRel(token htmltoken.Token, expected string) bool {
	for _, relation := range strings.Fields(strings.ToLower(htmlAttribute(token, "rel"))) {
		if relation == expected {
			return true
		}
	}
	return false
}

type prefixedReadCloser struct {
	io.Reader
	io.Closer
}

func isRewritableContentType(contentType string) bool {
	mediaType := strings.TrimSpace(strings.SplitN(contentType, ";", 2)[0])
	switch mediaType {
	case "text/html", "application/xhtml+xml", "text/css", "text/javascript", "application/javascript", "application/ecmascript", "text/ecmascript", "image/svg+xml":
		return true
	default:
		return false
	}
}

// jsLexState tracks JavaScript tokenization state for safe path rewriting.
type jsLexState int

const (
	jsStateCode           jsLexState = iota
	jsStateDoubleString              // "..."
	jsStateSingleString              // '...'
	jsStateTemplateString            // `...`
	jsStateLineComment               // // ...
	jsStateBlockComment              // /* ... */
	jsStateRegex                     // /pattern/flags
)

// postRegexPhase records the trailing part of a regex literal consumption
// sequence so we can recognise the "regex replacement" context that follows.
// Detect chains like `.replace(/abc/g,"/",)` so the second argument stays
// untouched even when it begins with a forward slash.
type postRegexPhase int

const (
	postRegexNone          postRegexPhase = iota
	postRegexFlagConsuming                // we just emitted a regex closing "/" and may consume flags next
	postRegexAfterFlags                   // flags consumed (or skipped), waiting for punctuation
	postRegexAfterComma                   // saw the comma after the flags, waiting for an opening quote
)

// rewriteJSBody rewrites root-relative paths inside JavaScript text without
// corrupting regex literals, comments, or template substitutions. The
// rewritePath callback maps a path to its new public path; rewriteJSBody
// only invokes it on string/template-literal text that looks like an absolute
// root-relative path.
func rewriteJSBody(body, targetOrigin, protocolRelativeOrigin string, rewritePath func(string) string) string {
	if !strings.ContainsRune(body, '/') {
		return body
	}
	rootPrefixHelpers := detectJSRootPrefixHelpers(body, targetOrigin, protocolRelativeOrigin)
	bodyLen := len(body)
	out := strings.Builder{}
	out.Grow(bodyLen + 256)
	literal := strings.Builder{}
	state := jsStateCode
	prevSig := byte(0)
	postRegex := postRegexNone
	inRegexReplacement := false
	// Only an independent literal can establish a root-relative URL. In
	// `${base}/${file}` the `/` segment after the first substitution is a
	// separator; in value + "/s" the quoted string is a display/path suffix.
	// Neither suffix may receive the public proxy prefix.
	rewriteLiteral := true
	i := 0

	flushLiteral := func(endChar byte) {
		text := literal.String()
		literal.Reset()
		// A bare slash between array elements is commonly a visible separator
		// (for example `children:[pricedCount,"/",total]`), not a URL. Keep it
		// verbatim while still allowing standalone assignments such as home="/"
		// to route through the public proxy path.
		displaySlashLiteral := isJSDisplaySlashLiteral(text, prevSig)
		if text != "" && rewriteLiteral && !displaySlashLiteral && !inRegexReplacement && (isRewritableJSLiteral(text) || text == targetOrigin || text == protocolRelativeOrigin) {
			text = rewritePath(text)
		}
		if text != "" {
			out.WriteString(text)
		}
		if endChar != 0 {
			out.WriteByte(endChar)
		}
	}
	flushLiteralOnly := func() {
		text := literal.String()
		literal.Reset()
		displaySlashLiteral := isJSDisplaySlashLiteral(text, prevSig)
		if text != "" && rewriteLiteral && !displaySlashLiteral && !inRegexReplacement && (isRewritableJSLiteral(text) || text == targetOrigin || text == protocolRelativeOrigin) {
			text = rewritePath(text)
		}
		if text != "" {
			out.WriteString(text)
		}
	}

	updatePostRegex := func(c byte) {
		switch postRegex {
		case postRegexFlagConsuming:
			if isRegexFlagChar(c) {
				return
			}
			if isJSWhitespace(c) {
				return
			}
			if c == ',' || c == ')' || c == '(' || c == ';' || c == '}' {
				if c == ',' {
					postRegex = postRegexAfterComma
				} else {
					postRegex = postRegexNone
				}
				return
			}
			postRegex = postRegexNone
		case postRegexAfterFlags:
			if isJSWhitespace(c) {
				return
			}
			if c == ',' {
				postRegex = postRegexAfterComma
				return
			}
			if c == '(' || c == ')' || c == ';' || c == '}' {
				postRegex = postRegexNone
				return
			}
			postRegex = postRegexNone
		case postRegexAfterComma:
			if isJSWhitespace(c) {
				return
			}
			if c == '"' || c == '\'' || c == '`' {
				inRegexReplacement = true
				postRegex = postRegexNone
				return
			}
			if c == '(' || c == ')' || c == ';' || c == '}' {
				postRegex = postRegexNone
				return
			}
			postRegex = postRegexNone
		default:
			inRegexReplacement = false
		}
	}

	for i < bodyLen {
		c := body[i]
		switch state {
		case jsStateLineComment:
			out.WriteByte(c)
			if c == '\n' {
				state = jsStateCode
			}
			i++
		case jsStateBlockComment:
			out.WriteByte(c)
			if c == '*' && i+1 < bodyLen && body[i+1] == '/' {
				out.WriteByte('/')
				i += 2
				state = jsStateCode
				continue
			}
			i++
		case jsStateDoubleString:
			if c == '\\' && i+1 < bodyLen {
				literal.WriteByte(c)
				literal.WriteByte(body[i+1])
				i += 2
				continue
			}
			if c == '"' {
				flushLiteral('"')
				state = jsStateCode
				inRegexReplacement = false
				i++
				continue
			}
			literal.WriteByte(c)
			i++
		case jsStateSingleString:
			if c == '\\' && i+1 < bodyLen {
				literal.WriteByte(c)
				literal.WriteByte(body[i+1])
				i += 2
				continue
			}
			if c == '\'' {
				flushLiteral('\'')
				state = jsStateCode
				inRegexReplacement = false
				i++
				continue
			}
			literal.WriteByte(c)
			i++
		case jsStateTemplateString:
			if c == '\\' && i+1 < bodyLen {
				literal.WriteByte(c)
				literal.WriteByte(body[i+1])
				i += 2
				continue
			}
			if c == '$' && i+1 < bodyLen && body[i+1] == '{' {
				flushLiteral(0)
				out.WriteString("${")
				i += 2
				braceDepth := 1
				for i < bodyLen && braceDepth > 0 {
					ch := body[i]
					if ch == '{' {
						braceDepth++
						out.WriteByte(ch)
						i++
						continue
					}
					if ch == '}' {
						braceDepth--
						out.WriteByte(ch)
						i++
						continue
					}
					if ch == '"' || ch == '\'' || ch == '`' {
						out.WriteByte(ch)
						i++
						for i < bodyLen {
							inner := body[i]
							out.WriteByte(inner)
							if inner == '\\' && i+1 < bodyLen {
								out.WriteByte(body[i+1])
								i += 2
								continue
							}
							if inner == ch {
								i++
								break
							}
							i++
						}
						continue
					}
					out.WriteByte(ch)
					if !isJSWhitespace(ch) {
						prevSig = ch
						if postRegex != postRegexNone {
							updatePostRegex(ch)
						}
					}
					i++
				}
				// Every following literal segment extends the value produced by
				// the preceding substitution. Treat it as a suffix, not as a new
				// root-relative URL.
				rewriteLiteral = false
				continue
			}
			if c == '`' {
				flushLiteral('`')
				state = jsStateCode
				inRegexReplacement = false
				i++
				continue
			}
			literal.WriteByte(c)
			i++
		case jsStateRegex:
			if c == '\\' && i+1 < bodyLen {
				out.WriteByte(c)
				out.WriteByte(body[i+1])
				i += 2
				continue
			}
			if c == '[' {
				out.WriteByte(c)
				i++
				for i < bodyLen {
					ch := body[i]
					out.WriteByte(ch)
					if ch == '\\' && i+1 < bodyLen {
						out.WriteByte(body[i+1])
						i += 2
						continue
					}
					if ch == ']' {
						i++
						break
					}
					i++
				}
				continue
			}
			out.WriteByte(c)
			if c == '/' {
				i++
				postRegex = postRegexFlagConsuming
				inRegexReplacement = false
				for i < bodyLen && isRegexFlagChar(body[i]) {
					out.WriteByte(body[i])
					prevSig = body[i]
					i++
				}
				state = jsStateCode
				continue
			}
			i++
		default: // jsStateCode
			if c == '/' && i+1 < bodyLen {
				next := body[i+1]
				if next == '/' {
					state = jsStateLineComment
					out.WriteByte(c)
					out.WriteByte(next)
					i += 2
					continue
				}
				if next == '*' {
					state = jsStateBlockComment
					out.WriteByte(c)
					out.WriteByte(next)
					i += 2
					continue
				}
				if canStartRegexLiteral(prevSig) {
					state = jsStateRegex
					out.WriteByte(c)
					i++
					continue
				}
			}
			if c == '"' || c == '\'' || c == '`' {
				if postRegex != postRegexNone {
					updatePostRegex(c)
				}
				callName := jsCallNameBeforeLiteral(body, i)
				_, rootPrefixHelperArgument := rootPrefixHelpers[callName]
				rewriteLiteral = prevSig != '+' && !rootPrefixHelperArgument && !isJSStringInspectionMethod(callName) && !isJSComparisonLiteral(body, i)
				switch c {
				case '"':
					state = jsStateDoubleString
				case '\'':
					state = jsStateSingleString
				default:
					state = jsStateTemplateString
				}
				out.WriteByte(c)
				i++
				continue
			}
			out.WriteByte(c)
			if !isJSWhitespace(c) {
				if postRegex != postRegexNone {
					updatePostRegex(c)
				}
				prevSig = c
			}
			i++
		}
	}
	// Flush any unterminated literal best-effort without appending an end char.
	flushLiteralOnly()
	return out.String()
}

var jsRootPrefixHelperPattern = regexp.MustCompile(`(?:^|[^A-Za-z0-9_$])([A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*([A-Za-z_$][A-Za-z0-9_$]*)\s*=>\s*([A-Za-z_$][A-Za-z0-9_$]*)\.startsWith\(\s*(?:"/"|'/')\s*\)\s*\?\s*([A-Za-z_$][A-Za-z0-9_$]*)\s*\+\s*([A-Za-z_$][A-Za-z0-9_$]*)\s*:\s*([A-Za-z_$][A-Za-z0-9_$]*)`)

// detectJSRootPrefixHelpers finds small URL-normalizer functions such as
// `toURL=p=>p.startsWith("/")?origin+p:p` when origin is the configured
// upstream. Their root-path arguments must remain unmodified because the
// helper's upstream origin literal itself is rewritten to the public path.
func detectJSRootPrefixHelpers(body, targetOrigin, protocolRelativeOrigin string) map[string]struct{} {
	originVariables := make(map[string]struct{})
	for _, origin := range []string{targetOrigin, protocolRelativeOrigin} {
		if origin == "" {
			continue
		}
		assignmentPattern := regexp.MustCompile(`(?:^|[^A-Za-z0-9_$])([A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*(?:"` + regexp.QuoteMeta(origin) + `"|'` + regexp.QuoteMeta(origin) + `')`)
		for _, match := range assignmentPattern.FindAllStringSubmatch(body, -1) {
			originVariables[match[1]] = struct{}{}
		}
	}
	helpers := make(map[string]struct{})
	for _, match := range jsRootPrefixHelperPattern.FindAllStringSubmatch(body, -1) {
		parameter := match[2]
		if match[3] != parameter || match[5] != parameter || match[6] != parameter {
			continue
		}
		if _, exists := originVariables[match[4]]; exists {
			helpers[match[1]] = struct{}{}
		}
	}
	return helpers
}

func jsCallNameBeforeLiteral(body string, quoteIndex int) string {
	i := quoteIndex - 1
	for i >= 0 && isJSWhitespace(body[i]) {
		i--
	}
	if i < 0 || body[i] != '(' {
		return ""
	}
	i--
	for i >= 0 && isJSWhitespace(body[i]) {
		i--
	}
	end := i + 1
	for i >= 0 && (isJSIdentifierChar(body[i])) {
		i--
	}
	if end == i+1 {
		return ""
	}
	return body[i+1 : end]
}

func isJSIdentifierChar(c byte) bool {
	return c == '_' || c == '$' || c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' || c >= '0' && c <= '9'
}

func isJSStringInspectionMethod(name string) bool {
	switch name {
	case "startsWith", "endsWith", "includes":
		return true
	default:
		return false
	}
}

func isJSComparisonLiteral(body string, quoteIndex int) bool {
	i := quoteIndex - 1
	for i >= 0 && isJSWhitespace(body[i]) {
		i--
	}
	if i < 0 || body[i] != '=' {
		return false
	}
	i--
	for i >= 0 && isJSWhitespace(body[i]) {
		i--
	}
	return i >= 0 && (body[i] == '=' || body[i] == '!' || body[i] == '<' || body[i] == '>')
}

// isJSDisplaySlashLiteral preserves only the slash-prefixed unit labels and
// the JSX count separator observed in the current upstream bundle. Keeping
// this exception outside isRewritableJSLiteral deliberately retains v35's
// existing URL/image rewrite behavior for every other literal.
func isJSDisplaySlashLiteral(text string, prevSig byte) bool {
	if text == "/" && prevSig == ',' {
		return true
	}
	switch text {
	case "/ sec", "/ Sek", "/ s", "/秒", "/초", "/ giây":
		return true
	default:
		return false
	}
}

// isRewritableJSLiteral reports whether the captured contents of a JS string
// or template-literal segment look like a root-relative URL path. This keeps
// the v35 acceptance rules byte-for-byte; display-only exceptions are handled
// separately by isJSDisplaySlashLiteral.
func isRewritableJSLiteral(text string) bool {
	if len(text) == 0 || len(text) > 4096 {
		return false
	}
	if text[0] != '/' {
		return false
	}
	for i := 1; i < len(text); i++ {
		c := text[i]
		if c == '\\' {
			return false
		}
		if c == '"' || c == '\'' || c == '`' || c == '<' || c == '>' || c == '\n' || c == '\r' {
			return false
		}
	}
	return true
}

// canStartRegexLiteral returns true when the previous significant JavaScript
// character is a token that may precede a regex literal rather than a division
// operator.
func canStartRegexLiteral(c byte) bool {
	switch c {
	case 0, '\n', '(', '[', '{', ',', ';', ':', '&', '|', '?', '!', '=', '<', '>', '+', '-', '*', '/', '%', '^', '~':
		return true
	}
	return false
}

func isRegexFlagChar(c byte) bool {
	switch c {
	case 'g', 'i', 'm', 's', 'u', 'v', 'y', 'd':
		return true
	}
	return false
}

func isJSWhitespace(c byte) bool {
	return c == ' ' || c == '\t' || c == '\n' || c == '\r'
}

func rewriteProxyText(body string, target *url.URL, publicPath, contentType string) string {
	publicPath = strings.TrimSuffix(publicPath, "/")
	targetPath := path.Clean("/" + strings.TrimPrefix(target.Path, "/"))
	origin := target.Scheme + "://" + target.Host
	protocolRelative := "//" + target.Host
	rewritePath := func(candidate string) string {
		rewritten := candidate
		switch {
		case candidate == publicPath || strings.HasPrefix(candidate, publicPath+"/"):
			// already rewritten
		case candidate == origin || candidate == protocolRelative:
			rewritten = publicPath
		case candidate == targetPath:
			rewritten = publicPath
		case targetPath != "/" && strings.HasPrefix(candidate, targetPath+"/"):
			rewritten = publicPath + strings.TrimPrefix(candidate, targetPath)
		default:
			rewritten = publicPath + candidate
		}
		// Cache-bust hashed Astro assets: the HTML page itself is served
		// no-store, so bumping the asset query forces every browser/CDN that
		// cached an older (possibly corrupted) asset to re-fetch from origin.
		return withAstroCacheBust(rewritten)
	}
	rewriteCSSRootPaths := func(value string) string {
		value = cssQuotedRootPathPattern.ReplaceAllStringFunc(value, func(match string) string {
			quoteIndex := strings.IndexAny(match, "\"'")
			if quoteIndex < 0 {
				return match
			}
			endQuote := strings.LastIndex(match, match[quoteIndex:quoteIndex+1])
			if endQuote <= quoteIndex+1 {
				return match
			}
			return match[:quoteIndex+1] + rewritePath(match[quoteIndex+1:endQuote]) + match[endQuote:]
		})
		return cssRootPathPattern.ReplaceAllStringFunc(value, func(match string) string {
			open := match[:strings.Index(match, "/")]
			return open + rewritePath(match[len(open):])
		})
	}
	mediaType := strings.TrimSpace(strings.SplitN(contentType, ";", 2)[0])
	switch mediaType {
	case "text/html", "application/xhtml+xml", "image/svg+xml":
		body = markupRootPathPattern.ReplaceAllStringFunc(body, func(value string) string {
			quoteIndex := strings.IndexAny(value, "\"'")
			if quoteIndex < 0 || quoteIndex+1 >= len(value) {
				return value
			}
			return value[:quoteIndex+1] + rewritePath(value[quoteIndex+1:len(value)-1]) + value[len(value)-1:]
		})
		if mediaType != "image/svg+xml" {
			body = inlineStyleBlockPattern.ReplaceAllStringFunc(body, rewriteCSSRootPaths)
			body = inlineStyleAttributePattern.ReplaceAllStringFunc(body, rewriteCSSRootPaths)
		}
	case "text/css":
		body = rewriteCSSRootPaths(body)
	case "text/javascript", "application/javascript", "application/ecmascript", "text/ecmascript":
		body = rewriteJSBody(body, origin, protocolRelative, rewritePath)
	}
	body = strings.ReplaceAll(body, origin+targetPath, publicPath)
	body = strings.ReplaceAll(body, protocolRelative+targetPath, publicPath)
	body = strings.ReplaceAll(body, origin+"/", publicPath+"/")
	body = strings.ReplaceAll(body, protocolRelative+"/", publicPath+"/")
	// Absolute upstream Astro URLs reach this point through the origin
	// replacement above rather than rewritePath. Apply the same cache version
	// after every URL form has been normalized so an upstream switching between
	// root-relative and absolute asset URLs cannot revive stale rewritten JS.
	body = astroAssetURLSuffixPattern.ReplaceAllStringFunc(body, withAstroCacheBust)
	// Route absolute Supabase REST URLs (https://<id>.supabase.co/...) through
	// /tools/_supabase/<rest> so the browser issues a same-origin fetch and
	// avoids CORS preflight failures on authenticated GETs.
	body = supabaseURLPattern.ReplaceAllString(body, "/tools/_supabase")
	// Do not inject a <base href>. All asset and resource URLs in the
	// proxied HTML are already rewritten to absolute public-path form by
	// markupRootPathPattern, and injecting a base would re-route relative
	// fetch() URLs in inline scripts (e.g. Supabase REST calls) onto the
	// wrong path, breaking authenticated cross-origin requests.
	return body
}
func withAstroCacheBust(candidate string) string {
	if !strings.Contains(candidate, "/_astro/") {
		return candidate
	}
	base, fragment, hasFragment := strings.Cut(candidate, "#")
	pathPart, rawQuery, hasQuery := strings.Cut(base, "?")
	if hasQuery {
		parameters := strings.Split(rawQuery, "&")
		updated := false
		for index, parameter := range parameters {
			key, _, _ := strings.Cut(parameter, "=")
			if key == "v" {
				parameters[index] = "v=" + astroCacheBustVersion
				updated = true
			}
		}
		if !updated {
			parameters = append(parameters, "v="+astroCacheBustVersion)
		}
		base = pathPart + "?" + strings.Join(parameters, "&")
	} else {
		base += "?v=" + astroCacheBustVersion
	}
	if hasFragment {
		base += "#" + fragment
	}
	return base
}

func canonicalProxyLocation(publicPath, targetPath string, parsed *url.URL) string {
	targetPath = path.Clean("/" + strings.TrimPrefix(targetPath, "/"))
	location := strings.TrimSuffix(publicPath, "/")
	escapedPath := parsed.EscapedPath()
	if parsed.Path != targetPath {
		if targetPath != "/" && strings.HasPrefix(parsed.Path, targetPath+"/") {
			escapedTargetPath := (&url.URL{Path: targetPath}).EscapedPath()
			escapedPath = strings.TrimPrefix(escapedPath, escapedTargetPath)
		}
		location += escapedPath
	}
	if parsed.RawQuery != "" {
		location += "?" + parsed.RawQuery
	}
	if parsed.Fragment != "" {
		location += "#" + parsed.Fragment
	}
	return location
}

func normalizeProxyHost(raw string) (string, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return "", nil
	}
	parsed, err := url.Parse("//" + raw)
	if err != nil || parsed.Host == "" || parsed.User != nil || parsed.Path != "" || parsed.RawQuery != "" || parsed.Fragment != "" {
		return "", errors.New("proxyHost must be a host with an optional port")
	}
	return strings.ToLower(parsed.Host), nil
}

func unsafeProxyPath(raw string) bool {
	decoded, err := url.PathUnescape(raw)
	if err != nil || strings.ContainsRune(decoded, '\x00') {
		return true
	}
	decoded = strings.ReplaceAll(decoded, "\\", "/")
	for _, segment := range strings.Split(decoded, "/") {
		if segment == "." || segment == ".." {
			return true
		}
	}
	return false
}

func stripProxyRequestCredentials(header http.Header) {
	header.Del("Authorization")
	header.Del("Proxy-Authorization")
	header.Del("Cookie")
	header.Del("X-Admin-CSRF")
}

func pathWithinBase(candidate, base string) bool {
	cleanBase := path.Clean("/" + strings.TrimPrefix(base, "/"))
	cleanCandidate := path.Clean("/" + strings.TrimPrefix(candidate, "/"))
	return cleanBase == "/" || cleanCandidate == cleanBase || strings.HasPrefix(cleanCandidate, cleanBase+"/")
}

func joinURLPath(parts ...string) string {
	joined := "/"
	for _, part := range parts {
		if part == "" || part == "/" {
			continue
		}
		joined = strings.TrimSuffix(joined, "/") + "/" + strings.Trim(part, "/")
	}
	return joined
}

func forwardedProto(request *http.Request) string {
	if value := request.Header.Get("X-Forwarded-Proto"); value == "http" || value == "https" {
		return value
	}
	if request.TLS != nil {
		return "https"
	}
	return "http"
}

var seoHeadTemplate = template.Must(template.New("seo-head").Parse(`{{if .Title}}<title>{{.Title}}</title>{{end}}
<meta name="description" content="{{.Description}}">
<meta name="robots" content="{{if .Index}}index, follow{{else}}noindex, nofollow{{end}}">
<link rel="canonical" href="{{.CanonicalURL}}">
`))

var toolsIndexFallbackTemplate = template.Must(template.New("tools-index-fallback").Parse(`<main data-server-rendered-seo="true">
  <h1>Game Tool Center</h1>
  <p>Explore tools for every supported game in one place.</p>
  {{range .}}<section>
    <h2>{{.Label}}</h2>
    <ul>{{range .Tools}}<li>
      <a href="{{.Path}}"><h3>{{.Name}}</h3><p>{{.Description}}</p></a>
    </li>{{end}}</ul>
  </section>{{end}}
</main>`))

var transitionTemplate = template.Must(template.New("transition").Parse(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{{.Title}} · Tools Router</title>{{if .Refresh}}<meta http-equiv="refresh" content="{{.Refresh}}">{{end}}
<style>*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;background:#0c111c;color:#e7ecf5;font-family:system-ui,sans-serif}.card{width:min(680px,100%);padding:44px;border:1px solid #ffffff1c;border-radius:18px;background:#0f1624;text-align:center;box-shadow:0 24px 80px #0008}.tag{color:#d6a65a;font-size:12px;font-weight:700;letter-spacing:.16em}h1{font-size:clamp(32px,6vw,54px);margin:14px 0}p{color:#9aa5b9;line-height:1.8}.button{display:inline-flex;margin-top:20px;padding:12px 22px;border-radius:9px;background:#d6a65a;color:#171109;text-decoration:none;font-weight:700}.route{margin-top:26px;color:#627087;font-size:12px}</style></head>
<body><main class="card"><div class="tag">TOOLS TRANSFER STATION</div><h1>{{.Title}}</h1><p>{{.Message}}</p>{{if .Target}}<a class="button" href="{{.Target}}" rel="noopener noreferrer">{{.Button}}</a>{{end}}<div class="route">This page is served by the dynamic tools router.</div></main></body></html>`))
