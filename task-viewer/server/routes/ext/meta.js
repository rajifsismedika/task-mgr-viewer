// Meta: user display-name overrides + per-task custom tags (sprint/blocker).
// Path lama dipertahankan (/api/user-names, /api/task-tags).
import { Router } from 'express'
import express from 'express'
import { db } from '../../db.js'

export const metaRouter = Router()

metaRouter.get('/api/task-tags', (_req, res) => {
  const rows = db.query('SELECT * FROM task_tags').all()
  const out = {}
  for (const r of rows) {
    out[r.taskID] = {
      isBlocker: !!r.isBlocker,
      inDate: r.inDate || '',
      devDoneDate: r.devDoneDate || '',
      sprint: r.sprint || '',
    }
  }
  res.json(out)
})

metaRouter.put('/api/task-tags', express.json(), (req, res) => {
  const { taskID } = req.body || {}
  const b = req.body || {}
  if (!taskID) return res.status(400).json({ error: 'taskID required' })

  const isBlocker = b.isBlocker ? 1 : 0
  const inDate = String(b.inDate || '')
  const devDoneDate = String(b.devDoneDate || '')
  const sprint = String(b.sprint || '')

  // If everything empty → delete row
  if (!isBlocker && !inDate && !devDoneDate && !sprint) {
    db.run('DELETE FROM task_tags WHERE taskID = ?', [taskID])
  } else {
    db.run(
      `INSERT INTO task_tags (taskID, isBlocker, inDate, devDoneDate, sprint)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(taskID) DO UPDATE SET
         isBlocker = excluded.isBlocker,
         inDate = excluded.inDate,
         devDoneDate = excluded.devDoneDate,
         sprint = excluded.sprint`,
      [taskID, isBlocker, inDate, devDoneDate, sprint],
    )
  }
  res.json({ ok: true })
})

metaRouter.get('/api/user-names', (_req, res) => {
  const rows = db.query('SELECT uid, name FROM user_names').all()
  res.json(Object.fromEntries(rows.map(r => [r.uid, r.name])))
})

metaRouter.put('/api/user-names/:uid', express.json(), (req, res) => {
  const { uid } = req.params
  const { name } = req.body || {}
  if (!name || !name.trim()) db.run('DELETE FROM user_names WHERE uid = ?', [uid])
  else db.run(
    'INSERT INTO user_names (uid, name) VALUES (?, ?) ON CONFLICT(uid) DO UPDATE SET name = excluded.name',
    [uid, name.trim()],
  )
  res.json({ ok: true })
})
