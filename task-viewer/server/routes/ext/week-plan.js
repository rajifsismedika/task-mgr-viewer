// Weekly Plan compatibility API. Canonical storage: sprints + sprint_tasks.
import { Router } from 'express'
import express from 'express'
import { db } from '../../db.js'

export const weekPlanRouter = Router()
const dateOnly = value => String(value || '').slice(0, 10)
const mondayOf = value => {
  const date = new Date(`${dateOnly(value)}T12:00:00Z`)
  if (Number.isNaN(date.getTime())) return ''
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7))
  return date.toISOString().slice(0, 10)
}
const weekEnd = week => { const date = new Date(`${week}T12:00:00Z`); date.setUTCDate(date.getUTCDate() + 6); return date.toISOString().slice(0, 10) }
const priorityToCanonical = value => ({ High: 'HIGH', Medium: 'MEDIUM', Normal: 'NORMAL', Low: 'LOW' }[value] || String(value || 'NORMAL').toUpperCase())
const priorityFromCanonical = value => ({ HIGH: 'High', MEDIUM: 'Medium', NORMAL: 'Normal', LOW: 'Low' }[value] || value || 'Normal')
const statusToCanonical = value => ({ 'Not Started': 'PLANNED', 'In Progress': 'IN_PROGRESS', Blocked: 'BLOCKED', Done: 'DONE', Declined: 'DROPPED' }[value] || String(value || 'PLANNED').toUpperCase())
const statusFromCanonical = value => ({ PLANNED: 'Not Started', IN_PROGRESS: 'In Progress', BLOCKED: 'Blocked', DONE: 'Done', DROPPED: 'Declined' }[value] || value || 'Not Started')
function ensureSprint(week) {
  const existing = db.query('SELECT * FROM sprints WHERE startAt = ? LIMIT 1').get(`${week}T00:00:00Z`)
  if (existing) return existing
  const now = new Date().toISOString()
  const result = db.run(`INSERT INTO sprints (name, startAt, endAt, status, createdAt) VALUES (?, ?, ?, 'DRAFT', ?)`, [`Weekly Plan ${week}`, `${week}T00:00:00Z`, `${weekEnd(week)}T23:59:59Z`, now])
  return db.query('SELECT * FROM sprints WHERE id = ?').get(result.lastInsertRowid)
}

weekPlanRouter.get('/api/week-plan', (req, res) => {
  const week = mondayOf(req.query.week)
  if (!week) return res.status(400).json({ error: 'week (YYYY-MM-DD) required' })
  const sprint = db.query('SELECT id FROM sprints WHERE startAt = ? LIMIT 1').get(`${week}T00:00:00Z`)
  if (!sprint) return res.json({})
  const rows = db.query(`SELECT * FROM sprint_tasks WHERE sprintID = ? AND removedAt = '' ORDER BY targetAt, taskID`).all(sprint.id)
  res.json(Object.fromEntries(rows.map(r => [r.taskID, {
    taskID: r.taskID, week, execDate: dateOnly(r.targetAt), priority: priorityFromCanonical(r.priority),
    isAdhoc: r.planningCategory === 'ADHOC' || r.planningCategory === 'UNPLANNED_BUGFIX', carryOver: !!r.carryOver,
    firstPlanned: dateOnly(r.firstPlanned), blocker: r.blocker || '', status: statusFromCanonical(r.planStatus), doneDate: dateOnly(r.doneDate),
  }])))
})

weekPlanRouter.put('/api/week-plan', express.json(), (req, res) => {
  const b = req.body || {}
  const taskID = String(b.taskID || '').trim()
  const week = mondayOf(b.week)
  if (!taskID || !week) return res.status(400).json({ error: 'taskID and week (YYYY-MM-DD) required' })
  const sprint = ensureSprint(week)
  const now = new Date().toISOString()
  const execDate = dateOnly(b.execDate) || week
  const firstPlanned = dateOnly(b.firstPlanned) || week
  db.run(`INSERT INTO sprint_tasks (sprintID, taskID, planningCategory, targetAt, priority, carryOver, firstPlanned, blocker, planStatus, doneDate, addedAt, source)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'WEEK_PLAN_ADAPTER')
    ON CONFLICT(sprintID, taskID) DO UPDATE SET planningCategory=excluded.planningCategory, targetAt=excluded.targetAt,
      priority=excluded.priority, carryOver=excluded.carryOver, firstPlanned=excluded.firstPlanned, blocker=excluded.blocker,
      planStatus=excluded.planStatus, doneDate=excluded.doneDate, removedAt=''`,
  [sprint.id, taskID, b.isAdhoc ? 'ADHOC' : 'PLANNED', `${execDate}T00:00:00Z`, priorityToCanonical(b.priority), b.carryOver ? 1 : 0,
    firstPlanned, String(b.blocker || '').trim(), statusToCanonical(b.status), dateOnly(b.doneDate), now])
  res.json({ ok: true })
})

weekPlanRouter.delete('/api/week-plan/:taskID', (req, res) => {
  const week = mondayOf(req.query.week)
  if (!week) return res.status(400).json({ error: 'week (YYYY-MM-DD) required' })
  const sprint = db.query('SELECT id FROM sprints WHERE startAt = ? LIMIT 1').get(`${week}T00:00:00Z`)
  if (sprint) db.run(`UPDATE sprint_tasks SET removedAt = ?, removalReason = 'REMOVED_FROM_PLAN' WHERE sprintID = ? AND taskID = ?`, [new Date().toISOString(), sprint.id, req.params.taskID])
  res.json({ ok: true })
})
