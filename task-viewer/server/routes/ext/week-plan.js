// Weekly plan — private local metadata (ekstensi kita, bukan TM).
// Path /api/week-plan dipertahankan agar frontend lama tetap jalan.
import { Router } from 'express'
import express from 'express'
import { db } from '../../db.js'

export const weekPlanRouter = Router()

weekPlanRouter.get('/api/week-plan', (req, res) => {
  const week = String(req.query.week || '')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(week)) return res.status(400).json({ error: 'week (YYYY-MM-DD) required' })
  const rows = db.query('SELECT * FROM week_plan_entries WHERE week = ? ORDER BY execDate, taskID').all(week)
  res.json(Object.fromEntries(rows.map(r => [r.taskID, {
    ...r, isAdhoc: !!r.isAdhoc, carryOver: !!r.carryOver,
  }])))
})

weekPlanRouter.put('/api/week-plan', express.json(), (req, res) => {
  const b = req.body || {}
  if (!b.taskID || !/^\d{4}-\d{2}-\d{2}$/.test(b.week || '')) {
    return res.status(400).json({ error: 'taskID and week (YYYY-MM-DD) required' })
  }
  const text = key => String(b[key] || '').trim()
  db.run(`INSERT INTO week_plan_entries (taskID, week, execDate, priority, isAdhoc, carryOver, firstPlanned, blocker, status, doneDate)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(week, taskID) DO UPDATE SET execDate=excluded.execDate,
      priority=excluded.priority, isAdhoc=excluded.isAdhoc, carryOver=excluded.carryOver,
      firstPlanned=excluded.firstPlanned, blocker=excluded.blocker, status=excluded.status, doneDate=excluded.doneDate`,
    [text('taskID'), text('week'), text('execDate'), text('priority'), b.isAdhoc ? 1 : 0,
      b.carryOver ? 1 : 0, text('firstPlanned'), text('blocker'), text('status') || 'PLANNED', text('doneDate')])
  res.json({ ok: true })
})

weekPlanRouter.delete('/api/week-plan/:taskID', (req, res) => {
  const week = String(req.query.week || '')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(week)) return res.status(400).json({ error: 'week (YYYY-MM-DD) required' })
  db.run('DELETE FROM week_plan_entries WHERE taskID = ? AND week = ?', [req.params.taskID, week])
  res.json({ ok: true })
})
