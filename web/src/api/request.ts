import axios from 'axios'
import {
  adminSessionStatus, clearAdminSession, getAdminCSRFToken, updateAdminSessionExpiry,
} from '@/auth/adminSession'

const request = axios.create({
  baseURL: '/tools-hub/api/v1',
  timeout: 10000,
  headers: { 'Content-Type': 'application/json' },
})

request.interceptors.request.use((config) => {
  const method = config.method?.toUpperCase() || 'GET'
  const isAdminMutation = typeof config.url === 'string'
    && config.url.startsWith('/admin/')
    && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)
    && !config.url.endsWith('/auth/login')
  if (isAdminMutation) {
    const csrfToken = getAdminCSRFToken()
    if (csrfToken) config.headers.set('X-Admin-CSRF', csrfToken)
  }
  return config
})

request.interceptors.response.use((response) => {
  const expiresAt = response.headers['x-admin-session-expires']
  if (typeof expiresAt === 'string' && expiresAt) updateAdminSessionExpiry(expiresAt)
  return response
}, (error: unknown) => {
  const response = (error as { response?: { status?: number, data?: { code?: number } } }).response
  const code = response?.data?.code
  const sessionExpired = code === 40111 || (response?.status === 401 && typeof code !== 'number')
  if (sessionExpired && adminSessionStatus.value === 'authenticated') {
    clearAdminSession(true)
  }
  return Promise.reject(error)
})

export default request
