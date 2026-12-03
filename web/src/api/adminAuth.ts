import request from './request'
import {
  beginSessionCheck, clearAdminSession, setAdminSession,
  type AdminSessionInfo,
} from '@/auth/adminSession'

interface APIResponse<T> {
  code: number
  data: T
  msg: string
}

export interface AdminCredentialChange {
  currentPassword: string
  newUsername: string
  newPassword: string
  newPasswordConfirm: string
}

export async function loginAdmin(username: string, password: string): Promise<AdminSessionInfo> {
  const response = await request.post<APIResponse<AdminSessionInfo>>('/admin/auth/login', { username, password })
  setAdminSession(response.data.data)
  return response.data.data
}

export async function restoreAdminSession(): Promise<AdminSessionInfo | undefined> {
  beginSessionCheck()
  try {
    const response = await request.get<APIResponse<AdminSessionInfo | { authenticated: false }>>('/admin/auth/session')
    if (!response.data.data.authenticated) {
      clearAdminSession(false)
      return undefined
    }
    setAdminSession(response.data.data)
    return response.data.data
  }
  catch {
    clearAdminSession(false)
    return undefined
  }
}

export async function logoutAdmin(): Promise<void> {
  try {
    await request.post('/admin/auth/logout', {})
  }
  finally {
    clearAdminSession(false)
  }
}

export async function changeAdminCredentials(payload: AdminCredentialChange): Promise<void> {
  await request.put('/admin/auth/credentials', payload)
}
