export type ToolKind = 'page' | 'external' | 'proxy' | 'comingSoon' | 'static'

export interface ToolMapping {
  slug: string
  name: string
  path: string
  description: string
  icon: string
  kind: ToolKind
}

export interface ToolContext {
  contextKey: string
  label: string
  shortLabel: string
  publicOrigin?: string
  tools: ToolMapping[]
}

export function buildToolPath(slug: string, configuredPath?: string): string {
  if (configuredPath && /^\/tools\/[A-Za-z0-9][A-Za-z0-9._~-]{0,127}(?:\/[A-Za-z0-9][A-Za-z0-9._~-]{0,127})*$/.test(configuredPath))
    return configuredPath
  return `/tools/${encodeURIComponent(slug)}`
}

export function buildToolsHubPath(): string {
  return '/tools'
}

export function resolvePublicOrigin(publicOrigin?: string): string {
  if (!publicOrigin) return window.location.origin
  try {
    const parsed = new URL(publicOrigin)
    if ((parsed.protocol === 'http:' || parsed.protocol === 'https:') && !parsed.username && !parsed.password)
      return parsed.origin
  }
  catch {
    // Invalid runtime data safely falls back to the domain currently serving the page.
  }
  return window.location.origin
}

export function buildAppUrl(path: string, publicOrigin?: string): string {
  return new URL(path, resolvePublicOrigin(publicOrigin)).toString()
}

export function buildToolUrl(slug: string, publicOrigin?: string, configuredPath?: string): string {
  return buildAppUrl(buildToolPath(slug, configuredPath), publicOrigin)
}

export function buildToolsHubUrl(publicOrigin?: string): string {
  return buildAppUrl(buildToolsHubPath(), publicOrigin)
}

export function buildAssetUrl(path: string): string {
  return `/tools/${path.replace(/^\/+/, '')}`
}
