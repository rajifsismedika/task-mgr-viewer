import { Router } from 'express'
import express from 'express'
import { db } from '../../db.js'
import { requireAuth } from '../../auth.js'
import { generateLeaveDocuments, submitToDocuseal } from '../../services/leave-documents.js'
import { submitToDocumenso } from '../../services/documenso.js'
import { config } from '../../config.js'
import { readFile } from 'fs/promises'
import { basename } from 'path'

const enrich = (r) => ({ ...r, tasks: JSON.parse(r.tasksJson || '[]') })


export const leaveRouter = Router()
leaveRouter.use('/api/ext/leave', (req, res, next) => req.path.endsWith('/webhook') ? next() : requireAuth(req, res, next))

const clean = (v) => String(v ?? '').trim()
const now = () => new Date().toISOString()

leaveRouter.get('/api/ext/leave', (_req, res) => {
  const rows = db.query('SELECT * FROM leave_requests ORDER BY startDate DESC, id DESC').all()
  res.json(rows.map(r => ({ ...r, tasks: JSON.parse(r.tasksJson || '[]') })))
})

leaveRouter.post('/api/ext/leave/:id/preview', async (req, res) => {
  const id = Number(req.params.id)
  const row = db.query('SELECT * FROM leave_requests WHERE id = ?').get(id)
  if (!row) return res.status(404).json({ error: 'Pengajuan cuti tidak ditemukan' })
  try {
    const pdfPath = await generateLeaveDocuments(enrich(row))
    res.json({ ok: true, generated: basename(pdfPath), url: `/api/ext/leave/${id}/document` })
  } catch (err) { res.status(500).json({ error: err instanceof Error ? err.message : String(err) }) }
})

leaveRouter.post('/api/ext/leave/:id/generate', async (req, res) => {
  const id = Number(req.params.id)
  const row = db.query('SELECT * FROM leave_requests WHERE id = ?').get(id)
  if (!row) return res.status(404).json({ error: 'Pengajuan cuti tidak ditemukan' })
  try {
    const data = enrich(row)
    const pdfPath = await generateLeaveDocuments(data)
    const submission = config.signingProvider === 'documenso'
      ? await submitToDocumenso(pdfPath, data)
      : await submitToDocuseal(pdfPath, data)
    if (submission) {
      const idValue = submission.id || submission.submission?.id || ''
      const url = submission.url || submission.submission?.url || ''
      db.run('UPDATE leave_requests SET status=?, docusealSubmissionID=?, docusealURL=?, updatedAt=? WHERE id=?', ['PENDING_SIGNATURE', String(idValue), url, now(), id])
    }
    res.json({ ok: true, generated: basename(pdfPath), docuseal: submission, configured: !!submission })
  } catch (err) { res.status(500).json({ error: err instanceof Error ? err.message : String(err) }) }
})

leaveRouter.get('/api/ext/leave/:id/document', async (req, res) => {
  const id = Number(req.params.id)
  const file = `${config.leaveStorageDir}/leave-${id}.pdf`
  try { res.type('application/pdf').send(await readFile(file)) } catch { res.status(404).json({ error: 'Dokumen belum dibuat' }) }
})

leaveRouter.post('/api/ext/leave/webhook', express.json(), (req, res) => {
  const event = req.body || {}; const data = event.data || event.submission || event
  const external = String(data.external_id || '')
  const match = external.match(/^leave-(\d+)$/)
  if (match) {
    const status = event.event_type === 'submission.completed' || event.event_type === 'form.completed' ? 'COMPLETED' : event.event_type === 'submission.expired' || event.event_type === 'form.declined' ? 'DECLINED' : 'PENDING_SIGNATURE'
    db.run('UPDATE leave_requests SET status=?, signedDocumentURL=?, updatedAt=? WHERE id=?', [status, data.combined_document_url || data.document_url || '', now(), Number(match[1])])
  }
  res.json({ ok: true })
})

leaveRouter.get('/api/ext/leave/:id', (req, res) => {
  const row = db.query('SELECT * FROM leave_requests WHERE id = ?').get(Number(req.params.id))
  if (!row) return res.status(404).json({ error: 'Pengajuan cuti tidak ditemukan' })
  res.json({ ...row, tasks: JSON.parse(row.tasksJson || '[]') })
})

leaveRouter.post('/api/ext/leave', express.json(), (req, res) => {
  const b = req.body || {}
  const required = ['employeeName', 'supervisorName', 'supervisorEmail', 'startDate', 'endDate', 'returnDate', 'leaveType', 'replacementName', 'replacementEmail']
  const missing = required.filter(k => !clean(b[k]))
  if (missing.length) return res.status(400).json({ error: `Field wajib belum diisi: ${missing.join(', ')}` })
  const tasks = Array.isArray(b.tasks) ? b.tasks.map(t => ({ description: clean(t.description), dueDate: clean(t.dueDate) })).filter(t => t.description) : []
  const stamp = now()
  const user = req.session.user || {}
  const result = db.run(`INSERT INTO leave_requests
    (employeeUserID, employeeName, employeeEmail, gender, supervisorName, supervisorEmail,
     startDate, endDate, totalDays, returnDate, leaveType, notes, destination,
     replacementUserID, replacementName, replacementEmail, tasksJson, status, createdBy, createdAt, updatedAt)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'DRAFT', ?, ?, ?)`, [
    clean(b.employeeUserID || user.id || user.userID || user.username), clean(b.employeeName), clean(b.employeeEmail), clean(b.gender),
    clean(b.supervisorName), clean(b.supervisorEmail), clean(b.startDate), clean(b.endDate), Number(b.totalDays || 0), clean(b.returnDate),
    clean(b.leaveType), clean(b.notes), clean(b.destination), clean(b.replacementUserID), clean(b.replacementName), clean(b.replacementEmail),
    JSON.stringify(tasks), clean(user.username || user.id), stamp, stamp,
  ])
  const row = db.query('SELECT * FROM leave_requests WHERE id = ?').get(result.lastInsertRowid)
  res.status(201).json({ ...row, tasks })
})

leaveRouter.put('/api/ext/leave/:id', express.json(), (req, res) => {
  const b = req.body || {}
  const id = Number(req.params.id)
  const existing = db.query('SELECT * FROM leave_requests WHERE id = ?').get(id)
  if (!existing) return res.status(404).json({ error: 'Pengajuan cuti tidak ditemukan' })
  const tasks = Array.isArray(b.tasks) ? b.tasks : JSON.parse(existing.tasksJson || '[]')
  db.run(`UPDATE leave_requests SET supervisorName=?, supervisorEmail=?, startDate=?, endDate=?, totalDays=?, returnDate=?, leaveType=?, notes=?, destination=?, replacementUserID=?, replacementName=?, replacementEmail=?, tasksJson=?, updatedAt=? WHERE id=?`, [
    clean(b.supervisorName), clean(b.supervisorEmail), clean(b.startDate), clean(b.endDate), Number(b.totalDays || 0), clean(b.returnDate), clean(b.leaveType), clean(b.notes), clean(b.destination), clean(b.replacementUserID), clean(b.replacementName), clean(b.replacementEmail), JSON.stringify(tasks), now(), id,
  ])
  const row = db.query('SELECT * FROM leave_requests WHERE id = ?').get(id)
  res.json({ ...row, tasks })
})

leaveRouter.get('/api/ext/profile', (req, res) => {
  const id = req.session.user?.id || req.session.user?.userID || req.session.user?.username || ''
  const row = db.query('SELECT * FROM user_profiles WHERE userID = ?').get(id)
  res.json(row || { userID: id, fullName: req.session.user?.displayName || '', gender: '', email: req.session.user?.email || '', phone: '', address: '', nip: '', birthPlace: '', birthDate: '', employeePhone: '', employeeEmail: '', department: '', position: '', supervisorName: '', supervisorEmail: '' })
})

leaveRouter.put('/api/ext/profile', express.json(), (req, res) => {
  const id = req.session.user?.id || req.session.user?.userID || req.session.user?.username || ''
  const b = req.body || {}
  db.run(`INSERT INTO user_profiles (userID, fullName, gender, email, phone, address, nip, birthPlace, birthDate, employeePhone, employeeEmail, department, position, supervisorName, supervisorEmail, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(userID) DO UPDATE SET fullName=excluded.fullName, gender=excluded.gender, email=excluded.email, phone=excluded.phone, address=excluded.address, nip=excluded.nip, birthPlace=excluded.birthPlace, birthDate=excluded.birthDate, employeePhone=excluded.employeePhone, employeeEmail=excluded.employeeEmail, department=excluded.department, position=excluded.position, supervisorName=excluded.supervisorName, supervisorEmail=excluded.supervisorEmail, updatedAt=excluded.updatedAt`, [id, clean(b.fullName), clean(b.gender), clean(b.email), clean(b.phone), clean(b.address), clean(b.nip), clean(b.birthPlace), clean(b.birthDate), clean(b.employeePhone), clean(b.employeeEmail), clean(b.department), clean(b.position), clean(b.supervisorName), clean(b.supervisorEmail), now()])
  res.json(db.query('SELECT * FROM user_profiles WHERE userID = ?').get(id))
})
