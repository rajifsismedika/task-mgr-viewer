// Auth: server-side sessions over TaskMgr identity (menumpang TM).
// The browser logs in with its TaskMgr account; WE call TM, store the
// results in SQLite, and hand back only an httpOnly cookie.
import { randomBytes } from 'crypto'
import { Router } from 'express'
import express from 'express'
import { db } from './db.js'
import { config } from './config.js'

const COOKIE_NAME = 'tv_session'
const SESSION_TTL_MS = 12 * 3600 * 1000 // 12h — shorter than the TM web cookie (24h)

// --- TaskMgr logins -------------------------------------------------------
// API login → JWT (used for /api/v1/* mutations on behalf of the user later).
export async function loginTmApi(username, password) {
  const res = await fetch(`${config.tmBase}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  })
  if (!res.ok) throw Object.assign(new Error(`TaskMgr API login failed (HTTP ${res.status})`), { status: res.status })
  return res.json() // { accessToken, expiresAt, user, permissions }
}
// Web UI login → taskmgn_session + taskmgn_csrf cookies (needed by the
// worklog scrape endpoint; the API login does not set cookies).
export async function loginTmWeb(username, password) {
  const res = await fetch(`${config.tmBase}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ username, password }),
    redirect: 'manual',
  })
  const setCookies = res.headers.getSetCookie?.() || []
  const cookieHeader = setCookies.map(c => c.split(';')[0]).join('; ')
  if (!cookieHeader.includes('taskmgn_session')) {
    throw Object.assign(new Error('TaskMgr web login failed — check credentials'), { status: 401 })
  }
  const csrfMatch = cookieHeader.match(/taskmgn_csrf=([^;]+)/)
  return { cookie: cookieHeader, csrf: csrfMatch ? csrfMatch[1] : '' }
}

// Service account (read-all). Cached with 5-minute pre-expiry refresh so the
// list endpoints never notice a token rotation. Credentials come from env.
let serviceCache = { token: '', expiresAt: 0 }
export async function serviceToken() {
  if (!config.serviceUser || !config.servicePassword) {
    throw Object.assign(new Error('TM_SERVICE_USER / TM_SERVICE_PASSWORD not configured'), { status: 500 })
  }
  if (serviceCache.token && Date.now() < serviceCache.expiresAt - 5 * 60_000) return serviceCache.token
  const data = await loginTmApi(config.serviceUser, config.servicePassword)
  serviceCache = {
    token: data.accessToken,
    expiresAt: data.expiresAt ? Date.parse(data.expiresAt) : Date.now() + 3600_000,
  }
  return serviceCache.token
}

// --- session store --------------------------------------------------------
export function createSession({ user, permissions, token, tokenExpiresAt, taskmgrCookie, taskmgrCsrf }) {
  const id = randomBytes(32).toString('hex')
  db.run(
    `INSERT INTO sessions (id, user, permissions, token, tokenExpiresAt, taskmgrCookie, taskmgrCsrf, createdAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, JSON.stringify(user || {}), JSON.stringify(permissions || {}), token || '',
     tokenExpiresAt || '', taskmgrCookie || '', taskmgrCsrf || '', new Date().toISOString()],
  )
  return id
}
export function getSession(id) {
  if (!id) return null
  const row = db.query('SELECT * FROM sessions WHERE id = ?').get(id)
  if (!row) return null
  if (row.tokenExpiresAt && Date.parse(row.tokenExpiresAt) < Date.now()) {
    db.run('DELETE FROM sessions WHERE id = ?', [id])
    return null
  }
  return row
}
export function deleteSession(id) {
  if (id) db.run('DELETE FROM sessions WHERE id = ?', [id])
}

const parseCookies = (header) => {
  const out = {}
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=')
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim()
  }
  return out
}
export const sessionIdOf = (req) => parseCookies(req.headers.cookie)[COOKIE_NAME] || ''
export const setSessionCookie = (res, id, maxAgeMs = SESSION_TTL_MS) => {
  res.setHeader('Set-Cookie', `${COOKIE_NAME}=${id}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${Math.floor(maxAgeMs / 1000)}`)
}
export const clearSessionCookie = (res) => {
  res.setHeader('Set-Cookie', `${COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`)
}

// Per-route guard (mounted explicitly — the catch-all TM proxy stays open so
// the pre-login app keeps working until fase 2 moves the frontend onto sessions).
export function requireAuth(req, res, next) {
  const row = getSession(sessionIdOf(req))
  if (!row) return res.status(401).json({ error: 'not logged in' })
  req.session = {
    id: row.id,
    user: JSON.parse(row.user || '{}'),
    permissions: JSON.parse(row.permissions || '{}'),
    token: row.token,
    taskmgrCookie: row.taskmgrCookie,
    taskmgrCsrf: row.taskmgrCsrf,
  }
  next()
}

// --- routes ---------------------------------------------------------------
export const authRouter = Router()

authRouter.post('/api/session', express.json(), async (req, res) => {
  const username = String(req.body?.username || '').trim()
  const password = String(req.body?.password || '')
  if (!username || !password) return res.status(400).json({ error: 'username and password required' })
  try {
    const [api, web] = await Promise.all([
      loginTmApi(username, password),
      loginTmWeb(username, password).catch(() => ({ cookie: '', csrf: '' })), // worklog degrades, login does not fail
    ])
    const id = createSession({
      user: api.user, permissions: api.permissions,
      token: api.accessToken, tokenExpiresAt: api.expiresAt,
      taskmgrCookie: web.cookie, taskmgrCsrf: web.csrf,
    })
    setSessionCookie(res, id)
    res.json({ user: api.user, permissions: api.permissions })
  } catch (err) {
    res.status(err.status || 502).json({ error: err.message })
  }
})

authRouter.get('/api/session', (req, res) => {
  const row = getSession(sessionIdOf(req))
  if (!row) return res.status(401).json({ error: 'not logged in' })
  res.json({ user: JSON.parse(row.user || '{}'), permissions: JSON.parse(row.permissions || '{}') })
})

authRouter.post('/api/logout', (req, res) => {
  deleteSession(sessionIdOf(req))
  clearSessionCookie(res)
  res.json({ ok: true })
})

// Interim bridge for the pre-fase-2 frontend: it fetches the service token
// here instead of embedding the rajif password in the JS bundle. Exposure is
// equal to the old hardcoded-password bundle (any visitor could extract it),
// and disappears in fase 2 when reads go through the session server-side.
authRouter.get('/api/service-token', async (_req, res) => {
  try {
    res.json({ accessToken: await serviceToken() })
  } catch (err) {
    res.status(err.status || 502).json({ error: err.message })
  }
})

// Smoke endpoint proving requireAuth end-to-end; also the first consumer of
// the session for future extension routes.
authRouter.get('/api/ext/ping', requireAuth, (req, res) => {
  res.json({ ok: true, user: req.session.user })
})
