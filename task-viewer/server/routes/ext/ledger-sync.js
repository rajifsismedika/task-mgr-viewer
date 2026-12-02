// Read-only TaskMgr -> local ledger synchronization.
import { Router } from 'express'
import express from 'express'
import { db } from '../../db.js'
import { requireAuth, serviceToken } from '../../auth.js'
import { config } from '../../config.js'

export const ledgerSyncRouter = Router()
let syncInProgress = false

ledgerSyncRouter.post('/api/ext/ledger/sync', express.json(), requireAuth, async (req, res) => {
  if (syncInProgress) return res.status(409).json({ error: 'sync already in progress' })
  const products = Array.isArray(req.body?.products) ? [...new Set(req.body.products.map(value => String(value || '').trim()).filter(Boolean))] : []
  if (!products.length) return res.status(400).json({ error: 'products required; refusing to sync all products' })
  syncInProgress = true
  const startedAt = new Date().toISOString()
  const after = String(req.body?.updatedAfter || '').trim()
  const before = String(req.body?.updatedBefore || '').trim()
  const run = db.query('INSERT INTO sync_runs (startedAt, status) VALUES (?, ?) RETURNING id').get(startedAt, 'RUNNING')
  let seen = 0; let changed = 0; let displayOrder = 0
  try {
    const token = await serviceToken(); const pageSize = 100
    for (const product of products) {
      let page = 1
      while (true) {
        const q = new URLSearchParams({ page: String(page), pageSize: String(pageSize), includeArchived: 'true', product })
        if (after) q.set('updatedAfter', after); if (before) q.set('updatedBefore', before)
        const upstream = await fetch(`${config.tmBase}/api/v1/latest-tasks?${q}`, { headers: { Authorization: `Bearer ${token}` } })
        if (!upstream.ok) throw new Error(`TaskMgr sync failed (HTTP ${upstream.status})`)
        const payload = await upstream.json(); const items = Array.isArray(payload) ? payload : (payload.items || payload.data || [])
        if (!items.length) break
        for (const task of items) {
          const taskID = String(task.taskID || task.id || ''); if (!taskID) continue
          seen++; const assignee = String(task.assigneeUserID || task.preAssignedUserID || task.takenByUserID || ''); const now = new Date().toISOString()
          const previous = db.query('SELECT * FROM task_snapshots WHERE taskID = ?').get(taskID)
          if (!previous || previous.status !== String(task.status || '') || previous.assigneeUserID !== assignee) changed++
          if (previous && previous.assigneeUserID !== assignee) {
            const occurredAt = task.updatedAt || now
            db.run(`INSERT INTO task_assignment_events (taskID, fromAssigneeID, toAssigneeID, occurredAt, detectedAt, source, confidence) VALUES (?, ?, ?, ?, ?, ?, ?)`, [taskID, previous.assigneeUserID, assignee, occurredAt, now, 'CHANGE_DETECTION', task.updatedAt ? 'MEDIUM' : 'LOW'])
            db.run(`UPDATE task_ownership_periods SET endedAt = ? WHERE taskID = ? AND endedAt = ''`, [occurredAt, taskID])
            if (assignee) db.run(`INSERT INTO task_ownership_periods (taskID, assigneeID, startedAt, source, confidence) VALUES (?, ?, ?, ?, ?)`, [taskID, assignee, occurredAt, 'CHANGE_DETECTION', task.updatedAt ? 'MEDIUM' : 'LOW'])
          }
          db.run(`INSERT INTO task_snapshots (taskID, title, productCode, moduleCode, status, priority, severity, assigneeUserID, sourceCreatedAt, sourceUpdatedAt, syncedAt, rawPayload, displayOrder) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(taskID) DO UPDATE SET title=excluded.title, productCode=excluded.productCode, moduleCode=excluded.moduleCode, status=excluded.status, priority=excluded.priority, severity=excluded.severity, assigneeUserID=excluded.assigneeUserID, sourceCreatedAt=excluded.sourceCreatedAt, sourceUpdatedAt=excluded.sourceUpdatedAt, syncedAt=excluded.syncedAt, rawPayload=excluded.rawPayload, displayOrder=excluded.displayOrder`, [taskID, String(task.title || ''), String(task.productCode || task.product || product), String(task.moduleCode || task.module || ''), String(task.status || ''), String(task.priority || ''), String(task.severity || ''), assignee, String(task.createdAt || task.reportedAt || ''), String(task.updatedAt || ''), now, JSON.stringify(task), displayOrder++])
        }
        if (items.length < pageSize || items.length >= Number(payload.total || 0)) break
        page++
      }
    }
    const finishedAt = new Date().toISOString()
    db.run(`UPDATE sync_runs SET finishedAt=?, status='SUCCESS', recordsSeen=?, recordsChanged=?, sourceReachable=1, productsJson=? WHERE id=?`, [finishedAt, seen, changed, JSON.stringify(products), run.id])
    res.json({ ok: true, runID: run.id, recordsSeen: seen, recordsChanged: changed, finishedAt, products })
  } catch (err) {
    const finishedAt = new Date().toISOString()
    db.run(`UPDATE sync_runs SET finishedAt=?, status='FAILED', recordsSeen=?, recordsChanged=?, errorMessage=?, sourceReachable=0, productsJson=? WHERE id=?`, [finishedAt, seen, changed, err.message, JSON.stringify(products), run.id])
    res.status(502).json({ error: err.message, runID: run.id, recordsSeen: seen })
  } finally { syncInProgress = false }
})
