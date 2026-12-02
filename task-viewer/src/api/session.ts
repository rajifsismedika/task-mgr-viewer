// Sesi aplikasi: browser hanya memegang cookie httpOnly (tv_session);
// token TaskMgr hidup di server (lihat server/auth.js).
export interface SessionUser {
  id: string
  username: string
  displayName?: string
  role?: string
  [key: string]: unknown
}

export interface SessionPermissions {
  [key: string]: unknown
}

async function readJson(res: Response): Promise<Record<string, unknown>> {
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const msg = (data as { error?: string }).error || `HTTP ${res.status}`
    throw new Error(msg)
  }
  return data
}

/** Login → set cookie httpOnly; balik { user, permissions }. */
export async function postSession(username: string, password: string) {
  const res = await fetch('/api/session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  })
  return readJson(res) as Promise<{ user: SessionUser; permissions: SessionPermissions; offline?: boolean }>
}

/** Restore sesi dari cookie; 401 → null (belum login). */
export async function fetchSession(): Promise<{ user: SessionUser; permissions: SessionPermissions } | null> {
  const res = await fetch('/api/session')
  if (res.status === 401) return null
  return readJson(res) as Promise<{ user: SessionUser; permissions: SessionPermissions }>
}

export async function postLogout(): Promise<void> {
  await fetch('/api/logout', { method: 'POST' }).catch(() => {})
}
