// Local delivery/KPI ledger read endpoints.
// This first slice exposes durable local data; upstream sync is intentionally
// separate so the UI can distinguish fresh, stale, and never-synced data.
import express, { Router } from 'express'
import { db } from '../../db.js'
import { requireAuth } from '../../auth.js'

export const ledgerRouter = Router()
ledgerRouter.use(express.json())
ledgerRouter.use(requireAuth)

ledgerRouter.get('/api/ext/ledger/status', (_req, res) => {
  const last = db.query(`SELECT * FROM sync_runs WHERE status = 'SUCCESS' ORDER BY id DESC LIMIT 1`).get()
  const latest = db.query('SELECT MAX(syncedAt) AS syncedAt FROM task_snapshots').get()
  const lastAttempt = db.query('SELECT * FROM sync_runs ORDER BY id DESC LIMIT 1').get()
  const ageMs = last?.finishedAt ? Date.now() - Date.parse(last.finishedAt) : null
  const stale = ageMs === null || !Number.isFinite(ageMs) || ageMs > 15 * 60 * 1000
  res.json({
    status: last ? (stale ? 'stale' : 'available') : 'never-synced',
    lastSuccessfulSyncAt: last?.finishedAt || '',
    latestTaskSyncedAt: latest?.syncedAt || '',
    lastAttemptAt: lastAttempt?.finishedAt || lastAttempt?.startedAt || '',
    sourceReachable: !!lastAttempt?.sourceReachable,
    stale,
  })
  
})

ledgerRouter.get('/api/ext/ledger/tasks/:taskID', (req, res) => {
  const row = db.query('SELECT * FROM task_snapshots WHERE taskID = ?').get(req.params.taskID)
  if (!row) return res.status(404).json({ error: 'task snapshot not found' })
  res.json({ ...row, rawPayload: JSON.parse(row.rawPayload || '{}') })
})

ledgerRouter.post('/api/ext/ledger/tasks/:taskID', (req, res) => {
  const task = req.body || {}
  const taskID = String(task.taskID || task.id || req.params.taskID)
  if (!taskID) return res.status(400).json({ error: 'taskID required' })
  const now = new Date().toISOString()
  db.run(`INSERT INTO task_snapshots (taskID, title, productCode, moduleCode, status, priority, severity, assigneeUserID, sourceCreatedAt, sourceUpdatedAt, syncedAt, rawPayload) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(taskID) DO UPDATE SET title=excluded.title, productCode=excluded.productCode, moduleCode=excluded.moduleCode, status=excluded.status, priority=excluded.priority, severity=excluded.severity, assigneeUserID=excluded.assigneeUserID, sourceCreatedAt=excluded.sourceCreatedAt, sourceUpdatedAt=excluded.sourceUpdatedAt, syncedAt=excluded.syncedAt, rawPayload=excluded.rawPayload`, [taskID, String(task.title || ''), String(task.productCode || task.product || ''), String(task.moduleCode || task.module || ''), String(task.status || ''), String(task.priority || ''), String(task.severity || ''), String(task.assigneeUserID || task.preAssignedUserID || task.takenByUserID || ''), String(task.createdAt || task.reportedAt || ''), String(task.updatedAt || ''), now, JSON.stringify(task)])
  res.json({ ok: true, syncedAt: now })
})

ledgerRouter.get('/api/ext/ledger/sync-history', (req, res) => {
  const limit = Math.min(Math.max(Number(req.query.limit) || 20, 1), 100)
  const rows = db.query('SELECT * FROM sync_runs ORDER BY id DESC LIMIT ?').all(limit)
  res.json({ data: rows.map(row => ({ ...row, products: JSON.parse(row.productsJson || '[]') })) })
})

ledgerRouter.get('/api/ext/ledger/tasks', (req, res) => {
  const filters = []
  const values = []
  const add = (column, value) => {
    if (value) { filters.push(`${column} = ?`); values.push(String(value)) }
  }
  add('assigneeUserID', req.query.assignee)
  add('productCode', req.query.product)
  add('moduleCode', req.query.module)
  add('status', req.query.status)
  const where = filters.length ? `WHERE ${filters.join(' AND ')}` : ''
  const rows = db.query(`SELECT * FROM task_snapshots ${where} ORDER BY displayOrder ASC, taskID`).all(...values)
  res.json({ data: rows.map(row => {
    let payload = {}
    try { payload = JSON.parse(row.rawPayload || '{}') } catch {}
    return { ...payload, ...row }
  }) })
})

ledgerRouter.get('/api/ext/ledger/commitments', (req, res) => {
  const values = []
  let where = ''
  if (req.query.developer) { where = 'WHERE developerID = ?'; values.push(String(req.query.developer)) }
  const rows = db.query(`SELECT * FROM growth_commitments ${where} ORDER BY periodEnd, developerID, id`).all(...values)
  res.json({ data: rows })
})
