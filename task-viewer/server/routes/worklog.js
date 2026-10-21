// Worklog — scrape ke web UI TaskMgr (known-fragile, terisolasi di sini).
// Jalur baru: sesi aktif (cookie TM disimpan saat POST /api/session).
// Fallback legacy: body membawa username/password (frontend lama) — dihapus
// setelah fase 2 frontend pindah ke sesi.
import { Router } from 'express'
import express from 'express'
import { config } from '../config.js'
import { getSession, sessionIdOf } from '../auth.js'

export const worklogRouter = Router()

worklogRouter.post(
  '/api/worklog',
  express.urlencoded({ extended: false }),
  express.json(),
  async (req, res) => {
    const { taskId, description, date, hours } = req.body || {}
    if (!taskId || !date || !hours) {
      return res.status(400).json({ error: 'taskId, date, hours required' })
    }

    // credentials: active session first, legacy body as fallback
    let cookieHeader = ''
    let csrfToken = ''
    const session = getSession(sessionIdOf(req))
    if (session?.taskmgrCookie) {
      cookieHeader = session.taskmgrCookie
      csrfToken = session.taskmgrCsrf
    } else {
      const { username, password } = req.body || {}
      if (!username || !password) {
        return res.status(401).json({ error: 'Not logged in — open the app session or send username/password' })
      }
      // Step 1: login as the user to get session cookies + CSRF token
      const loginRes = await fetch(`${config.tmBase}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ username, password }),
        redirect: 'manual',
      })
      const setCookies = loginRes.headers.getSetCookie?.() || []
      cookieHeader = setCookies.map(c => c.split(';')[0]).join('; ')
      const csrfMatch = cookieHeader.match(/taskmgn_csrf=([^;]+)/)
      csrfToken = csrfMatch ? csrfMatch[1] : ''
      if (!cookieHeader.includes('taskmgn_session')) {
        return res.status(401).json({ error: 'Login failed — check credentials' })
      }
    }

    try {
      // Step 2: submit worklog as the user
      const worklogRes = await fetch(`${config.tmBase}/tasks/${encodeURIComponent(taskId)}/worklogs`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'Cookie': cookieHeader,
          'X-CSRF-Token': csrfToken,
        },
        body: new URLSearchParams({ description: description || '', date, hours }),
      })

      if (!worklogRes.ok) {
        const text = await worklogRes.text()
        return res.status(worklogRes.status).json({ error: text || worklogRes.statusText })
      }

      const html = await worklogRes.text()
      res.json({ ok: true, html })
    } catch (err) {
      res.status(500).json({ error: err.message })
    }
  },
)
