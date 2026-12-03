import axios from 'axios'
import request from './request'
import type { ToolContext, ToolKind } from '@/config/tools'

const publicRequest = axios.create({
  baseURL: '/tools/api/v1',
  timeout: 10000,
  headers: { 'Content-Type': 'application/json' },
})

interface APIResponse<T> {
  code: number
  data: T
  msg: string
}

export interface RouteManifest {
  version: number
  updatedAt: string
  publicOrigin?: string
  contexts: AdminToolContext[]
}

export interface AdminToolContext {
  contextKey: string
  label: string
  shortLabel: string
  tools: AdminTool[]
}

export interface AdminTool {
  slug: string
  name: string
  path?: string
  description: string
  icon: string
  kind: ToolKind
  target?: string
  upstreamKey?: string
  proxyPath?: string
  pathRewriteEnabled?: boolean
  pageTitle?: string
  pageMessage?: string
  buttonLabel?: string
  autoRedirectSeconds?: number
  staticIndex?: string
}

export async function fetchToolContext(contextKey: string): Promise<ToolContext> {
  const response = await publicRequest.get<APIResponse<{ context: ToolContext, version: number, publicOrigin?: string }>>(
    `/tools/contexts/${encodeURIComponent(contextKey)}`,
  )
  return { ...response.data.data.context, publicOrigin: response.data.data.publicOrigin }
}

export async function fetchToolContexts(): Promise<ToolContext[]> {
  const response = await publicRequest.get<APIResponse<{
    list: ToolContext[]
    total: number
    version: number
    publicOrigin?: string
  }>>('/tools/contexts')
  const { list, publicOrigin } = response.data.data
  return list.map(context => ({ ...context, publicOrigin }))
}

export async function fetchManifest(): Promise<RouteManifest> {
  const response = await request.get<APIResponse<RouteManifest>>('/admin/manifest')
  return response.data.data
}

export async function savePublicOrigin(publicOrigin: string): Promise<void> {
  await request.put('/admin/settings/public-origin', { publicOrigin })
}

export async function saveContext(context: Omit<AdminToolContext, 'tools'>): Promise<void> {
  await request.put(`/admin/contexts/${encodeURIComponent(context.contextKey)}`, context)
}

export async function removeContext(contextKey: string): Promise<void> {
  await request.delete(`/admin/contexts/${encodeURIComponent(contextKey)}`)
}

export async function saveTool(contextKey: string, tool: AdminTool): Promise<void> {
  await request.put(
    `/admin/contexts/${encodeURIComponent(contextKey)}/tools/${encodeURIComponent(tool.slug)}`,
    tool,
  )
}

export async function removeTool(contextKey: string, slug: string): Promise<void> {
  await request.delete(
    `/admin/contexts/${encodeURIComponent(contextKey)}/tools/${encodeURIComponent(slug)}`,
  )
}
