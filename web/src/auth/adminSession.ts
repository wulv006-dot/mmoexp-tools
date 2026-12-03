import { ref } from 'vue'

export type AdminSessionStatus = 'signedOut' | 'checking' | 'authenticated' | 'expired'

export interface AdminSessionInfo {
  authenticated: true
  username: string
  expiresAt: string
  csrfToken: string
}

export const adminSessionStatus = ref<AdminSessionStatus>('signedOut')
export const adminSessionInfo = ref<AdminSessionInfo>()

// Remove the legacy JS-readable Bearer credential during the migration.
sessionStorage.removeItem('tools-admin-token')

export function beginSessionCheck() {
  adminSessionStatus.value = 'checking'
}

export function setAdminSession(info: AdminSessionInfo) {
  adminSessionInfo.value = info
  adminSessionStatus.value = 'authenticated'
}

export function updateAdminSessionExpiry(expiresAt: string) {
  if (adminSessionInfo.value) {
    adminSessionInfo.value = { ...adminSessionInfo.value, expiresAt }
  }
}

export function clearAdminSession(expired = false) {
  adminSessionInfo.value = undefined
  adminSessionStatus.value = expired ? 'expired' : 'signedOut'
}

export function getAdminCSRFToken() {
  return adminSessionInfo.value?.csrfToken || ''
}
