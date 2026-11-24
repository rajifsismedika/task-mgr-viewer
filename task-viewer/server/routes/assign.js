// Assign via web form TaskMgr: POST /tasks/{id}/assignment
// (mode=preassign, preAssignedUserID) — pola sama dengan worklog: cookie + CSRF
// milik sesi login, jadi aksi tercatat atas nama principal yang login.
import { Router } from 'express'
import express from 'express'
import { config } from '../config.js'
import { requireAuth } from '../auth.js'

export const assignRouter = Router()

const MODES = new Set(['preassign'])
const UID_RE = /^[A-Za-z0-9-]{8,64}$/

assignRouter.post('/api/assign', express.json(), requireAuth, async (req, res) => {
  // Gate server-side (bukan hanya tombol UI): hanya yang boleh manage task.
  if (!req.session?.permissions?.canManageTasks) {
    return res.status(403).json({ error: 'Hanya lead/pengelola task yang boleh assign' })
  }
  const { taskId, preAssignedUserID } = req.body || {}
  const mode = String(req.body?.mode || 'preassign')
  if (!taskId || !preAssignedUserID) {
    return res.status(400).json({ error: 'taskId dan preAssignedUserID wajib' })
  }
  if (!MODES.has(mode)) return res.status(400).json({ error: `mode tidak didukung: ${mode}` })
  if (!UID_RE.test(String(preAssignedUserID))) return res.status(400).json({ error: 'preAssignedUserID tidak valid' })

  const cookie = req.session.taskmgrCookie
  const csrf = req.session.taskmgrCsrf
  if (!cookie) return res.status(401).json({ error: 'Sesi TaskMgr (cookie) tidak ada — logout lalu login ulang' })

  try {
    const r = await fetch(`${config.tmBase}/tasks/${encodeURIComponent(taskId)}/assignment`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Cookie: cookie,
        'X-CSRF-Token': csrf || '',
      },
      body: new URLSearchParams({ mode, preAssignedUserID: String(preAssignedUserID) }),
      redirect: 'manual',
    })
    const loc = r.headers.get('location') || ''
    if (r.status >= 300 && r.status < 400 && /login/i.test(loc)) {
      return res.status(401).json({ error: 'Sesi TaskMgr kedaluwarsa — logout lalu login ulang' })
    }
    if (r.status >= 400) {
      const text = await r.text()
      return res.status(r.status).json({ error: text.slice(0, 400) || r.statusText })
    }
    res.json({ ok: true, status: r.status })
  } catch (err) {
    res.status(502).json({ error: 'TM unreachable: ' + err.message })
  }
})
