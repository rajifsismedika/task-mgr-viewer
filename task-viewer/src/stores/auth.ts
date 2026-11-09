import { defineStore } from 'pinia'
import { ref } from 'vue'
import { fetchSession, postLogout, postSession } from '@/api/session'
import type { SessionPermissions, SessionUser } from '@/api/session'

export const useAuthStore = defineStore('auth', () => {
  const user = ref<SessionUser | null>(null)
  const permissions = ref<SessionPermissions>({})
  const busy = ref(false)
  const error = ref('')

  // Restore sekali per load halaman; guard menunggu promise ini.
  let restorePromise: Promise<void> | null = null
  const restore = (): Promise<void> => {
    if (!restorePromise) {
      restorePromise = (async () => {
        try {
          const s = await fetchSession()
          if (s) {
            user.value = s.user
            permissions.value = s.permissions || {}
          }
        } catch {
          user.value = null // gagal restore = anggap belum login; guard yang putuskan
        }
      })()
    }
    return restorePromise
  }

  const login = async (username: string, password: string): Promise<boolean> => {
    busy.value = true
    error.value = ''
    try {
      const s = await postSession(username, password)
      user.value = s.user
      permissions.value = s.permissions || {}
      return true
    } catch (err) {
      error.value = err instanceof Error ? err.message : String(err)
      return false
    } finally {
      busy.value = false
    }
  }

  const logout = async (): Promise<void> => {
    await postLogout()
    user.value = null
    permissions.value = {}
  }

  // Permission helper (menumpang TM) — gate 'rajif' lama menyusul di fase 3.
  const can = (perm: string): boolean => Boolean(permissions.value[perm])

  return { user, permissions, busy, error, restore, login, logout, can }
})
