// Auth: server-side sessions over TaskMgr identity (menumpang TM).
// The browser logs in with its TaskMgr account; WE call TM, store the
// results in SQLite, and hand back only an httpOnly cookie.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'crypto'
import { Router } from 'express'
import express from 'express'
import { db } from './db.js'
import { config } from './config.js'

const COOKIE_NAME = 'tv_session'
const SESSION_TTL_MS = 12 * 3600 * 1000 // 12h — shorter than the TM web cookie (24h)
const credentialKey = () => config.sessionCredentialKey ? createHash('sha256').update(config.sessionCredentialKey).digest() : null
const encryptCredentials = (username, password) => {
  const key = credentialKey()
  if (!key) return ''
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify({ username, password }), 'utf8'), cipher.final()])
  return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString('base64')
}
const decryptCredentials = (value) => {
  try {
    const raw = Buffer.from(value || '', 'base64')
    if (raw.length < 28) return null
    const decipher = createDecipheriv('aes-256-gcm', credentialKey(), raw.subarray(0, 12))
    decipher.setAuthTag(raw.subarray(12, 28))
    return JSON.parse(Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8'))
  } catch { return null }
}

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
export function createSession({ user, permissions, token, tokenExpiresAt, taskmgrCookie, taskmgrCsrf, credentialsCiphertext }) {
  const id = randomBytes(32).toString('hex')
  db.run(
    `INSERT INTO sessions (id, user, permissions, token, tokenExpiresAt, taskmgrCookie, taskmgrCsrf, credentialsCiphertext, createdAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, JSON.stringify(user || {}), JSON.stringify(permissions || {}), token || '',
     tokenExpiresAt || '', taskmgrCookie || '', taskmgrCsrf || '', credentialsCiphertext || '', new Date().toISOString()],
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
      credentialsCiphertext: encryptCredentials(username, password),
    })
    // Persist to known_users so offline login keeps working after session expires.
    try {
      db.run(
        `INSERT INTO known_users (username, credentialsCiphertext, user, permissions, updatedAt)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(username) DO UPDATE SET credentialsCiphertext=excluded.credentialsCiphertext, user=excluded.user, permissions=excluded.permissions, updatedAt=excluded.updatedAt`,
        [username, encryptCredentials(username, password), JSON.stringify(api.user), JSON.stringify(api.permissions), new Date().toISOString()],
      )
    } catch {}
    setSessionCookie(res, id)
    res.json({ user: api.user, permissions: api.permissions })
  } catch (err) {
    // TM unavailable: authenticate against known_users (persisted) or sessions (legacy).
    try {
      const known = db.query('SELECT * FROM known_users WHERE username = ?').get(username)
      const saved = known ? decryptCredentials(known.credentialsCiphertext) : null
      if (saved && saved.password === password) {
        const id = createSession({
          user: JSON.parse(known.user || '{}'),
          permissions: JSON.parse(known.permissions || '{}'),
          credentialsCiphertext: known.credentialsCiphertext,
        })
        setSessionCookie(res, id)
        return res.json({ user: JSON.parse(known.user || '{}'), permissions: JSON.parse(known.permissions || '{}'), offline: true })
      }
      // Legacy fallback: search sessions table.
      const rows = db.query('SELECT * FROM sessions ORDER BY createdAt DESC').all()
      const cached = rows.find(row => {
        const s = decryptCredentials(row.credentialsCiphertext)
        return s && s.username === username && s.password === password
      })
      if (cached) {
        const id = createSession({
          user: JSON.parse(cached.user || '{}'),
          permissions: JSON.parse(cached.permissions || '{}'),
          credentialsCiphertext: cached.credentialsCiphertext,
        })
        setSessionCookie(res, id)
        return res.json({ user: JSON.parse(cached.user || '{}'), permissions: JSON.parse(cached.permissions || '{}'), offline: true })
      }
    } catch {}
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

// Interim bridge removed in fase 2 slice 2 — the frontend now reads via
// /api/tm/* (server-held token behind the session); no token in browser.

// Smoke endpoint proving requireAuth end-to-end; also the first consumer of
// the session for future extension routes.
authRouter.get('/api/ext/ping', requireAuth, (req, res) => {
  res.json({ ok: true, user: req.session.user })
})
