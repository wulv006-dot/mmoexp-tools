package service

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"net/netip"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"

	"gearing-gva/model"
)

var (
	ErrContextNotFound  = errors.New("tool context not found")
	ErrToolNotFound     = errors.New("tool route not found")
	ErrConflict         = errors.New("route conflict")
	ErrInvalidRoute     = errors.New("invalid route configuration")
	keyPattern          = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9-]{0,63}$`)
	routeSegmentPattern = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._~-]{0,127}$`)
	reservedRootSlugs   = map[string]struct{}{
		"api": {}, "assets": {}, "health": {}, "tools": {}, "tools-hub": {},
	}
)

type ToolService struct {
	mu       sync.RWMutex
	writeMu  sync.Mutex
	dataFile string
	modTime  time.Time
	manifest model.RouteManifest
}

func NewToolService(dataFile string) (*ToolService, error) {
	service := &ToolService{dataFile: dataFile}
	if _, err := os.Stat(dataFile); os.IsNotExist(err) {
		if restoreErr := restoreFile(dataFile+".bak", dataFile); restoreErr != nil && !os.IsNotExist(restoreErr) {
			return nil, fmt.Errorf("restore route data: %w", restoreErr)
		}
	}
	if err := service.reload(true); err != nil {
		return nil, err
	}
	return service, nil
}

func (s *ToolService) reload(force bool) error {
	info, err := os.Stat(s.dataFile)
	if err != nil {
		if !force && os.IsNotExist(err) {
			s.mu.RLock()
			hasSnapshot := s.manifest.Version > 0
			s.mu.RUnlock()
			if hasSnapshot {
				return nil
			}
		}
		return fmt.Errorf("stat route data: %w", err)
	}

	s.mu.RLock()
	unchanged := !force && !info.ModTime().After(s.modTime)
	s.mu.RUnlock()
	if unchanged {
		return nil
	}

	data, err := os.ReadFile(s.dataFile)
	if err != nil {
		return fmt.Errorf("read route data: %w", err)
	}
	var manifest model.RouteManifest
	if err := json.Unmarshal(data, &manifest); err != nil {
		return fmt.Errorf("decode route data: %w", err)
	}
	if err := ValidateManifest(&manifest); err != nil {
		return err
	}

	s.mu.Lock()
	s.manifest = manifest
	s.modTime = info.ModTime()
	s.mu.Unlock()
	return nil
}

func (s *ToolService) Snapshot() (model.RouteManifest, error) {
	if err := s.reload(false); err != nil {
		return model.RouteManifest{}, err
	}
	s.mu.RLock()
	defer s.mu.RUnlock()
	return cloneManifest(s.manifest), nil
}

func (s *ToolService) Contexts() ([]model.PublicToolContext, int, string, error) {
	manifest, err := s.Snapshot()
	if err != nil {
		return nil, 0, "", err
	}
	contexts := make([]model.PublicToolContext, 0, len(manifest.Contexts))
	for _, context := range manifest.Contexts {
		contexts = append(contexts, context.Public())
	}
	return contexts, manifest.Version, manifest.PublicOrigin, nil
}

func (s *ToolService) Context(key string) (model.PublicToolContext, int, string, error) {
	manifest, err := s.Snapshot()
	if err != nil {
		return model.PublicToolContext{}, 0, "", err
	}
	for _, context := range manifest.Contexts {
		if strings.EqualFold(context.ContextKey, key) {
			return context.Public(), manifest.Version, manifest.PublicOrigin, nil
		}
	}
	return model.PublicToolContext{}, manifest.Version, manifest.PublicOrigin, ErrContextNotFound
}

func (s *ToolService) RawContext(key string) (model.ToolContext, int, error) {
	manifest, err := s.Snapshot()
	if err != nil {
		return model.ToolContext{}, 0, err
	}
	for _, context := range manifest.Contexts {
		if strings.EqualFold(context.ContextKey, key) {
			return context, manifest.Version, nil
		}
	}
	return model.ToolContext{}, manifest.Version, ErrContextNotFound
}

func (s *ToolService) Tool(contextKey, slug string) (model.ToolMapping, error) {
	context, _, err := s.RawContext(contextKey)
	if err != nil {
		return model.ToolMapping{}, err
	}
	for _, tool := range context.Tools {
		if strings.EqualFold(tool.Slug, slug) {
			return tool, nil
		}
	}
	return model.ToolMapping{}, ErrToolNotFound
}

func (s *ToolService) ToolBySlug(slug string) (model.ToolMapping, error) {
	manifest, err := s.Snapshot()
	if err != nil {
		return model.ToolMapping{}, err
	}
	for _, context := range manifest.Contexts {
		for _, tool := range context.Tools {
			if strings.EqualFold(tool.Slug, slug) {
				return tool, nil
			}
		}
	}
	return model.ToolMapping{}, ErrToolNotFound
}

// ToolByPath resolves a canonical /tools path and returns the unmatched suffix.
// Tool paths are configuration data, so nested routes do not need code changes.
func (s *ToolService) ToolByPath(requestPath string) (model.ToolMapping, string, error) {
	manifest, err := s.Snapshot()
	if err != nil {
		return model.ToolMapping{}, "", err
	}
	cleanRequestPath := path.Clean("/" + strings.TrimPrefix(requestPath, "/"))
	var matched model.ToolMapping
	matchedPath := ""
	for _, context := range manifest.Contexts {
		for _, tool := range context.Tools {
			canonical := strings.TrimSuffix(tool.Path, "/")
			if !strings.EqualFold(cleanRequestPath, canonical) && !strings.HasPrefix(strings.ToLower(cleanRequestPath), strings.ToLower(canonical)+"/") {
				continue
			}
			if len(canonical) > len(matchedPath) {
				matched = tool
				matchedPath = canonical
			}
		}
	}
	if matchedPath == "" {
		return model.ToolMapping{}, "", ErrToolNotFound
	}
	rest := cleanRequestPath[len(matchedPath):]
	return matched, rest, nil
}

func (s *ToolService) UpsertContext(context model.ToolContext) error {
	s.writeMu.Lock()
	defer s.writeMu.Unlock()
	if !keyPattern.MatchString(context.ContextKey) {
		return fmt.Errorf("%w: invalid context key", ErrInvalidRoute)
	}
	manifest, err := s.Snapshot()
	if err != nil {
		return err
	}
	updated := false
	for index := range manifest.Contexts {
		if strings.EqualFold(manifest.Contexts[index].ContextKey, context.ContextKey) {
			context.Tools = manifest.Contexts[index].Tools
			manifest.Contexts[index] = context
			updated = true
			break
		}
	}
	if !updated {
		context.Tools = []model.ToolMapping{}
		manifest.Contexts = append(manifest.Contexts, context)
	}
	return s.save(manifest)
}

func (s *ToolService) DeleteContext(key string) error {
	s.writeMu.Lock()
	defer s.writeMu.Unlock()
	manifest, err := s.Snapshot()
	if err != nil {
		return err
	}
	next := manifest.Contexts[:0]
	found := false
	for _, context := range manifest.Contexts {
		if strings.EqualFold(context.ContextKey, key) {
			found = true
			continue
		}
		next = append(next, context)
	}
	if !found {
		return ErrContextNotFound
	}
	manifest.Contexts = next
	return s.save(manifest)
}

func (s *ToolService) UpsertTool(contextKey string, tool model.ToolMapping) error {
	s.writeMu.Lock()
	defer s.writeMu.Unlock()
	manifest, err := s.Snapshot()
	if err != nil {
		return err
	}
	foundContext := false
	for contextIndex := range manifest.Contexts {
		context := &manifest.Contexts[contextIndex]
		if !strings.EqualFold(context.ContextKey, contextKey) {
			continue
		}
		foundContext = true
		if strings.TrimSpace(tool.Path) == "" {
			tool.Path = "/tools/" + tool.Slug
		}
		updated := false
		for toolIndex := range context.Tools {
			if strings.EqualFold(context.Tools[toolIndex].Slug, tool.Slug) {
				context.Tools[toolIndex] = tool
				updated = true
				break
			}
		}
		if !updated {
			context.Tools = append(context.Tools, tool)
		}
		break
	}
	if !foundContext {
		return ErrContextNotFound
	}
	return s.save(manifest)
}

func (s *ToolService) DeleteTool(contextKey, slug string) error {
	s.writeMu.Lock()
	defer s.writeMu.Unlock()
	manifest, err := s.Snapshot()
	if err != nil {
		return err
	}
	foundContext := false
	foundTool := false
	for contextIndex := range manifest.Contexts {
		context := &manifest.Contexts[contextIndex]
		if !strings.EqualFold(context.ContextKey, contextKey) {
			continue
		}
		foundContext = true
		next := context.Tools[:0]
		for _, tool := range context.Tools {
			if strings.EqualFold(tool.Slug, slug) {
				foundTool = true
				continue
			}
			next = append(next, tool)
		}
		context.Tools = next
		break
	}
	if !foundContext {
		return ErrContextNotFound
	}
	if !foundTool {
		return ErrToolNotFound
	}
	return s.save(manifest)
}

func (s *ToolService) UpdatePublicOrigin(raw string) error {
	s.writeMu.Lock()
	defer s.writeMu.Unlock()
	manifest, err := s.Snapshot()
	if err != nil {
		return err
	}
	manifest.PublicOrigin = raw
	return s.save(manifest)
}

func (s *ToolService) save(manifest model.RouteManifest) error {
	manifest.Version++
	manifest.UpdatedAt = time.Now().UTC()
	if err := ValidateManifest(&manifest); err != nil {
		if errors.Is(err, ErrConflict) {
			return err
		}
		return fmt.Errorf("%w: %v", ErrInvalidRoute, err)
	}
	data, err := json.MarshalIndent(manifest, "", "  ")
	if err != nil {
		return fmt.Errorf("encode route data: %w", err)
	}
	data = append(data, '\n')
	if err := os.MkdirAll(filepath.Dir(s.dataFile), 0o750); err != nil {
		return fmt.Errorf("create data directory: %w", err)
	}
	temporary, err := os.CreateTemp(filepath.Dir(s.dataFile), "routes-*.json")
	if err != nil {
		return fmt.Errorf("create temporary route data: %w", err)
	}
	temporaryPath := temporary.Name()
	defer os.Remove(temporaryPath)
	if _, err := temporary.Write(data); err != nil {
		temporary.Close()
		return fmt.Errorf("write route data: %w", err)
	}
	if err := temporary.Chmod(0o640); err != nil {
		temporary.Close()
		return fmt.Errorf("chmod route data: %w", err)
	}
	if err := temporary.Sync(); err != nil {
		temporary.Close()
		return fmt.Errorf("sync route data: %w", err)
	}
	if err := temporary.Close(); err != nil {
		return fmt.Errorf("close route data: %w", err)
	}

	backupPath := s.dataFile + ".bak"
	_ = os.Remove(backupPath)
	if err := copyFile(s.dataFile, backupPath); err != nil && !os.IsNotExist(err) {
		return fmt.Errorf("backup route data: %w", err)
	}
	if err := os.Rename(temporaryPath, s.dataFile); err != nil {
		if removeErr := os.Remove(s.dataFile); removeErr != nil && !os.IsNotExist(removeErr) {
			return fmt.Errorf("prepare route data replacement: %w", removeErr)
		}
		if retryErr := os.Rename(temporaryPath, s.dataFile); retryErr != nil {
			_ = restoreFile(backupPath, s.dataFile)
			return fmt.Errorf("publish route data: %w", retryErr)
		}
	}
	_ = os.Remove(backupPath)

	info, err := os.Stat(s.dataFile)
	if err != nil {
		return fmt.Errorf("stat saved route data: %w", err)
	}
	s.mu.Lock()
	s.manifest = cloneManifest(manifest)
	s.modTime = info.ModTime()
	s.mu.Unlock()
	return nil
}

func copyFile(source, destination string) error {
	data, err := os.ReadFile(source)
	if err != nil {
		return err
	}
	return os.WriteFile(destination, data, 0o640)
}

func restoreFile(source, destination string) error {
	if err := copyFile(source, destination); err != nil {
		return err
	}
	return os.Remove(source)
}

func ValidateManifest(manifest *model.RouteManifest) error {
	publicOrigin, err := normalizePublicOrigin(manifest.PublicOrigin)
	if err != nil {
		return err
	}
	manifest.PublicOrigin = publicOrigin

	seenContexts := map[string]struct{}{}
	seenTools := map[string]string{}
	seenPaths := map[string]string{}
	for contextIndex := range manifest.Contexts {
		context := &manifest.Contexts[contextIndex]
		if !keyPattern.MatchString(context.ContextKey) {
			return fmt.Errorf("invalid context key %q", context.ContextKey)
		}
		contextKey := strings.ToLower(context.ContextKey)
		if _, exists := seenContexts[contextKey]; exists {
			return fmt.Errorf("%w: duplicate context %q", ErrConflict, context.ContextKey)
		}
		seenContexts[contextKey] = struct{}{}
		for toolIndex := range context.Tools {
			tool := &context.Tools[toolIndex]
			if !keyPattern.MatchString(tool.Slug) {
				return fmt.Errorf("invalid tool slug %q", tool.Slug)
			}
			toolKey := strings.ToLower(tool.Slug)
			if _, reserved := reservedRootSlugs[toolKey]; reserved {
				return fmt.Errorf("%w: tool slug %q is reserved by the root application", ErrConflict, tool.Slug)
			}
			if existingContext, exists := seenTools[toolKey]; exists {
				return fmt.Errorf("%w: duplicate tool %q in %q and %q", ErrConflict, tool.Slug, existingContext, context.ContextKey)
			}
			seenTools[toolKey] = context.ContextKey
			tool.Path, err = normalizeToolPath(tool.Path, tool.Slug)
			if err != nil {
				return fmt.Errorf("tool %s/%s: %w", context.ContextKey, tool.Slug, err)
			}
			pathKey := strings.ToLower(tool.Path)
			for existingPath, existingTool := range seenPaths {
				if pathKey == existingPath || strings.HasPrefix(pathKey, existingPath+"/") || strings.HasPrefix(existingPath, pathKey+"/") {
					return fmt.Errorf("%w: tool path %q overlaps %q", ErrConflict, tool.Path, existingTool)
				}
			}
			seenPaths[pathKey] = tool.Path
			if err := validateTool(*tool); err != nil {
				return fmt.Errorf("tool %s/%s: %w", context.ContextKey, tool.Slug, err)
			}
		}
	}
	return nil
}

func normalizeToolPath(raw, slug string) (string, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		raw = "/tools/" + slug
	}
	if strings.Contains(raw, "\\") || strings.ContainsAny(raw, "?#") || unsafeProxyPath(raw) {
		return "", errors.New("path must be a safe root-relative /tools path")
	}
	cleaned := path.Clean("/" + strings.TrimPrefix(raw, "/"))
	if !strings.HasPrefix(cleaned, "/tools/") {
		return "", errors.New("path must start with /tools/")
	}
	segments := strings.Split(strings.TrimPrefix(cleaned, "/tools/"), "/")
	for _, segment := range segments {
		if !routeSegmentPattern.MatchString(segment) {
			return "", fmt.Errorf("invalid path segment %q", segment)
		}
	}
	if _, reserved := reservedRootSlugs[strings.ToLower(segments[0])]; reserved || strings.EqualFold(segments[0], "favicon.png") {
		return "", fmt.Errorf("%w: path %q is reserved by the tools application", ErrConflict, cleaned)
	}
	return cleaned, nil
}

func normalizePublicOrigin(raw string) (string, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return "", nil
	}
	parsed, err := url.Parse(raw)
	if err != nil || parsed.Hostname() == "" || (parsed.Scheme != "http" && parsed.Scheme != "https") {
		return "", errors.New("publicOrigin must be an absolute http/https origin")
	}
	if parsed.User != nil {
		return "", errors.New("publicOrigin credentials are not allowed")
	}
	if (parsed.Path != "" && parsed.Path != "/") || parsed.RawQuery != "" || parsed.ForceQuery || parsed.Fragment != "" {
		return "", errors.New("publicOrigin must not include a path, query, or fragment")
	}
	return strings.ToLower(parsed.Scheme) + "://" + strings.ToLower(parsed.Host), nil
}

func validateTool(tool model.ToolMapping) error {
	if tool.Kind != model.ToolKindProxy && tool.PathRewriteEnabled != nil {
		return errors.New("pathRewriteEnabled is only supported for proxy routes")
	}
	switch tool.Kind {
	case model.ToolKindPage:
		if tool.Target != "" {
			if err := validateHTTPURL(tool.Target); err != nil {
				return err
			}
		}
	case model.ToolKindExternal:
		if tool.Target == "" {
			return errors.New("external target is required")
		}
		return validateHTTPURL(tool.Target)
	case model.ToolKindProxy:
		if tool.Target == "" && !keyPattern.MatchString(tool.UpstreamKey) {
			return errors.New("proxy target or valid upstreamKey is required")
		}
		if tool.Target != "" && tool.UpstreamKey != "" {
			return errors.New("proxy must use either target or upstreamKey, not both")
		}
		if tool.Target != "" {
			if err := validateDirectProxyURL(tool.Target); err != nil {
				return err
			}
		}
		if tool.ProxyPath != "" && (!strings.HasPrefix(tool.ProxyPath, "/") || unsafeProxyPath(tool.ProxyPath)) {
			return errors.New("proxyPath must be an absolute path without traversal segments")
		}
	case model.ToolKindComingSoon:
		if tool.Target != "" || tool.UpstreamKey != "" {
			return errors.New("comingSoon cannot have a target")
		}
	case model.ToolKindStatic:
		// 静态资源包必须指定工具路径与安全 slug，静态目录由约定推导，
		// 因此不允许同时配置任何代理/外跳目标，避免出现多重语义。
		if tool.Target != "" || tool.UpstreamKey != "" || tool.ProxyPath != "" {
			return errors.New("static cannot have a target, upstreamKey, or proxyPath")
		}
		if tool.StaticIndex != "" {
			if strings.Contains(tool.StaticIndex, "\\") || strings.HasPrefix(tool.StaticIndex, "/") || unsafeProxyPath(tool.StaticIndex) {
				return errors.New("staticIndex must be a safe relative file path")
			}
		}
	default:
		return fmt.Errorf("unsupported kind %q", tool.Kind)
	}
	if tool.AutoRedirectSeconds < 0 || tool.AutoRedirectSeconds > 300 {
		return errors.New("autoRedirectSeconds must be between 0 and 300")
	}
	return nil
}

func validateHTTPURL(raw string) error {
	parsed, err := url.Parse(raw)
	if err != nil || parsed.Host == "" || (parsed.Scheme != "http" && parsed.Scheme != "https") {
		return errors.New("target must be an absolute http/https URL")
	}
	if parsed.User != nil {
		return errors.New("target URL credentials are not allowed")
	}
	return nil
}

func validateDirectProxyURL(raw string) error {
	parsed, err := url.Parse(raw)
	if err != nil || parsed.Hostname() == "" || parsed.Scheme != "https" || parsed.User != nil || parsed.RawQuery != "" || parsed.Fragment != "" || unsafeProxyPath(parsed.EscapedPath()) {
		return errors.New("direct proxy target must be an absolute public HTTPS base URL without credentials, query, fragment, or path traversal")
	}
	hostname := strings.ToLower(strings.TrimSuffix(parsed.Hostname(), "."))
	if hostname == "localhost" || strings.HasSuffix(hostname, ".localhost") {
		return errors.New("direct proxy target must use a public host")
	}
	if address, err := netip.ParseAddr(hostname); err == nil && !isPublicProxyIP(address.Unmap()) {
		return errors.New("direct proxy target must use a public address")
	}
	return nil
}

func cloneManifest(manifest model.RouteManifest) model.RouteManifest {
	data, _ := json.Marshal(manifest)
	var clone model.RouteManifest
	decoder := json.NewDecoder(bytes.NewReader(data))
	_ = decoder.Decode(&clone)
	return clone
}
