import { Router } from 'express'
import express from 'express'
import { requireAuth, serviceToken } from '../auth.js'
import { config } from '../config.js'

// Proksi TM (fase 2 slice 2): browser memanggil /api/tm/<path TM asli>;
// server menyematkan token — GET pakai token layanan (baca), POST pakai
// token milik pengguna sesi (audit = principal yang benar-benar login).
// Token tak pernah menyentuh browser; whitelist path, selain itu 404.
const router = Router()
router.use(express.json())
router.use(express.urlencoded({ extended: false }))
router.use(requireAuth)

const GET_OK = [
  '/api/v1/tasks',
  '/api/v1/latest-tasks',
  /^\/api\/v1\/tasks\/[^/]+$/,
  /^\/api\/v1\/tasks\/[^/]+\/discussion$/,
  '/api/v1/master/products',
  '/api/v1/master/users',
  '/api/v1/master/modules',
]
const POST_OK = [
  '/api/v1/tasks',
  /^\/api\/v1\/tasks\/[^/]+\/(take|dev-done|release|bulk-release)$/,
  /^\/api\/v1\/tasks\/[^/]+\/(assignments|notes)$/,
]
const inList = (list, p) => list.some(x => (typeof x === 'string' ? x === p : x.test(p)))

router.use(async (req, res) => {
  const url = new URL(req.originalUrl, 'http://local')
  const p = url.pathname.replace(/^\/api\/tm/, '')
  const q = url.search || ''
  const allowed =
    (req.method === 'GET' && inList(GET_OK, p)) ||
    (req.method === 'POST' && inList(POST_OK, p))
  if (!allowed) {
    return res.status(404).json({ error: `not allowed via /api/tm: ${req.method} ${p}` })
  }
  try {
    const token = req.method === 'POST' ? req.session.token : await serviceToken()
    if (!token) return res.status(403).json({ error: 'session has no TM token — login again' })
    const r = await fetch(config.tmBase + p + q, {
      method: req.method,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: req.method === 'POST' ? JSON.stringify(req.body ?? {}) : undefined,
    })
    const text = await r.text()
    res.status(r.status)
    res.type(r.headers.get('content-type') || 'application/json')
    res.send(text)
  } catch (err) {
    res.status(502).json({ error: 'TM unreachable: ' + err.message })
  }
})

export default router
