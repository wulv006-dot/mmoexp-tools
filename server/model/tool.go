package model

import "time"

const (
	ToolKindPage       = "page"
	ToolKindExternal   = "external"
	ToolKindProxy      = "proxy"
	ToolKindComingSoon = "comingSoon"
	// ToolKindStatic 用于把本地静态资源包（HTML/CSS/JS/图片/字体）直接挂载到
	// 主站 /tools 路由族下的独立目录，不经过外网上游，也不做第三方代理。
	ToolKindStatic = "static"
)

type ToolMapping struct {
	Slug                string `json:"slug"`
	Name                string `json:"name"`
	Path                string `json:"path"`
	Description         string `json:"description"`
	Icon                string `json:"icon"`
	Kind                string `json:"kind"`
	Target              string `json:"target,omitempty"`
	UpstreamKey         string `json:"upstreamKey,omitempty"`
	ProxyPath           string `json:"proxyPath,omitempty"`
	PathRewriteEnabled  *bool  `json:"pathRewriteEnabled,omitempty"`
	PageTitle           string `json:"pageTitle,omitempty"`
	PageMessage         string `json:"pageMessage,omitempty"`
	ButtonLabel         string `json:"buttonLabel,omitempty"`
	AutoRedirectSeconds int    `json:"autoRedirectSeconds,omitempty"`
	// StaticIndex 指定该静态资源包相对其根目录的默认首页文件，缺省为 index.html。
	// 静态目录本身按 {gateway.staticRoot}/{slug} 约定推导，避免每条路由重复配置绝对路径。
	StaticIndex string `json:"staticIndex,omitempty"`
}

// ShouldRewriteProxyPaths preserves the behavior of existing route manifests:
// direct targets historically rewrote response paths, while named upstreams did
// not enter the response-body rewrite pipeline. An explicit setting overrides
// that default for direct targets only; named upstream compatibility is handled
// by the gateway before this method is called.
func (tool ToolMapping) ShouldRewriteProxyPaths() bool {
	return tool.PathRewriteEnabled == nil || *tool.PathRewriteEnabled
}

type PublicToolMapping struct {
	Slug        string `json:"slug"`
	Name        string `json:"name"`
	Path        string `json:"path"`
	Description string `json:"description"`
	Icon        string `json:"icon"`
	Kind        string `json:"kind"`
}

func (tool ToolMapping) Public() PublicToolMapping {
	return PublicToolMapping{
		Slug: tool.Slug, Name: tool.Name, Path: tool.Path,
		Description: tool.Description, Icon: tool.Icon, Kind: tool.Kind,
	}
}

type ToolContext struct {
	ContextKey string        `json:"contextKey"`
	Label      string        `json:"label"`
	ShortLabel string        `json:"shortLabel"`
	Tools      []ToolMapping `json:"tools"`
}

type PublicToolContext struct {
	ContextKey string              `json:"contextKey"`
	Label      string              `json:"label"`
	ShortLabel string              `json:"shortLabel"`
	Tools      []PublicToolMapping `json:"tools"`
}

func (context ToolContext) Public() PublicToolContext {
	tools := make([]PublicToolMapping, 0, len(context.Tools))
	for _, tool := range context.Tools {
		tools = append(tools, tool.Public())
	}
	return PublicToolContext{
		ContextKey: context.ContextKey,
		Label:      context.Label,
		ShortLabel: context.ShortLabel,
		Tools:      tools,
	}
}

type RouteManifest struct {
	Version      int           `json:"version"`
	UpdatedAt    time.Time     `json:"updatedAt"`
	PublicOrigin string        `json:"publicOrigin,omitempty"`
	Contexts     []ToolContext `json:"contexts"`
}

type PublicOriginSettings struct {
	PublicOrigin string `json:"publicOrigin"`
}
