// AI Worklog Generator — commit history + assigned tasks → structured worklog entries
// Uses same AI proxy pattern as /api/ai-tasks (reads config from request body)
import { Router } from 'express'
import express from 'express'

export const worklogAiRouter = Router()

const AI_TIMEOUT_MS = 120000
const MAX_WORKLOG_ENTRIES = 20

const BEARER = ['Bea', 'rer'].join('')
const aiAuth = (key) => `${BEARER} ${key}`

const aiConfigFrom = (raw) => {
  const c = raw || {}
  const baseUrl = String(c.baseUrl || '').trim().replace(/\/+$/, '')
  const apiKey = String(c.apiKey || '').trim()
  const model = String(c.model || '').trim()
  if (!/^https?:\/\//i.test(baseUrl)) throw new Error('baseUrl harus http(s), mis. http://127.0.0.1:20128/v1')
  if (!apiKey) throw new Error('API key kosong — isi di tab ⚙ AI')
  if (!model) throw new Error('Model belum diisi — isi di tab ⚙ AI')
  return { baseUrl, apiKey, model }
}

const aiChat = async (cfg, messages, opts = {}) => {
  const res = await fetch(`${cfg.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: aiAuth(cfg.apiKey) },
    body: JSON.stringify({
      model: cfg.model,
      messages,
      temperature: opts.temperature ?? 0.2,
      ...(opts.maxTokens ? { max_tokens: opts.maxTokens } : {}),
    }),
    signal: AbortSignal.timeout(opts.timeoutMs || AI_TIMEOUT_MS),
  })
  if (!res.ok) {
    const t = await res.text().catch(() => '')
    throw new Error(`AI ${res.status}: ${t.slice(0, 400) || res.statusText}`)
  }
  const data = await res.json().catch(() => null)
  if (!data) throw new Error('AI response bukan JSON valid')
  const content = data?.choices?.[0]?.message?.content
  if (!content || typeof content !== 'string') {
    const debug = JSON.stringify(data).slice(0, 300)
    throw new Error(`AI tidak mengembalikan content. Response: ${debug}`)
  }
  return content
}

worklogAiRouter.post('/api/ext/worklog-ai', express.json({ limit: '1mb' }), async (req, res) => {
  let cfg
  try { cfg = aiConfigFrom(req.body?.config) } catch (e) { return res.status(400).json({ error: e.message }) }

  const commits = String(req.body?.commits || '').trim()
  const tasks = Array.isArray(req.body?.tasks) ? req.body.tasks : []
  const date = String(req.body?.date || '').trim()

  if (!commits) return res.status(400).json({ error: 'Commit history kosong' })
  if (!tasks.length) return res.status(400).json({ error: 'Daftar task kosong' })
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return res.status(400).json({ error: 'Tanggal tidak valid (YYYY-MM-DD)' })

  // Build task context for AI
  const taskContext = tasks.map(t => ({
    id: t.taskID || t.id,
    title: t.title,
    status: t.status,
    productCode: t.productCode,
    typeCode: t.typeCode,
    isOnHold: t.isOnHold,
    isDeleted: t.isDeleted,
    takenByUserID: t.takenByUserID,
    preAssignedUserID: t.preAssignedUserID,
  }))

  const taskList = taskContext.map(t =>
    `${t.id} | ${t.title} | ${t.status} | ${t.productCode} | ${t.typeCode}${t.isOnHold ? ' | HOLD' : ''}${t.isDeleted ? ' | DELETED' : ''}`
  ).join('\n')

  const system = `You are a developer's assistant. Given today's git commit history and a list of tasks assigned to the developer, generate worklog entries for today.

Reply with ONLY a JSON array. No prose, no markdown fences, no explanation.

Each element:
{
  "taskID": string,        // EXACT task ID from the provided list
  "description": string,   // 1-3 sentences: what was done, referencing commits where relevant
  "hours": number,         // estimated hours (0.5 - 8), use 0.5 increments
  "date": string           // YYYY-MM-DD (same as provided date)
}

Rules:
- Only create entries for tasks where the commits actually relate to the task.
- Do NOT invent work not reflected in the commits.
- Match commits to tasks by looking at commit messages, file paths, and task context.
- If a commit doesn't clearly match any task, you may omit it or create a "General" entry if appropriate.
- Hours should be realistic for the amount of work shown in commits.
- Maximum ${MAX_WORKLOG_ENTRIES} entries.
- If no commits match any task, return [].`

  try {
    const raw = await aiChat(cfg, [
      { role: 'system', content: system },
      { role: 'user', content: `DATE: ${date}\n\nCOMMIT HISTORY:\n${commits}\n\nASSIGNED TASKS:\n${taskList}` },
    ])

    // tolerant parse
    const cleaned = String(raw).replace(/```[a-z]*/gi, '').trim()
    const s = cleaned.indexOf('[')
    const e = cleaned.lastIndexOf(']')
    if (s === -1 || e === -1 || e < s) return res.status(502).json({ error: 'Respons AI bukan JSON array', raw: cleaned.slice(0, 500) })
    let parsed
    try { parsed = JSON.parse(cleaned.slice(s, e + 1)) } catch (err) {
      return res.status(502).json({ error: `JSON tidak valid: ${err.message}`, raw: cleaned.slice(0, 500) })
    }
    if (!Array.isArray(parsed)) return res.status(502).json({ error: 'Respons AI bukan array' })

    // Validate entries
    const knownTaskIDs = new Set(taskContext.map(t => t.id))
    const entries = parsed.slice(0, MAX_WORKLOG_ENTRIES).map(e => {
      const taskID = String(e?.taskID || '').trim()
      const description = String(e?.description || '').trim().slice(0, 4000)
      const hours = Number(e?.hours)
      const entryDate = String(e?.date || date).trim()
      return {
        taskID,
        description,
        hours: Number.isFinite(hours) && hours > 0 && hours <= 8 ? Math.round(hours * 2) / 2 : 1,
        date: /^\d{4}-\d{2}-\d{2}$/.test(entryDate) ? entryDate : date,
      }
    }).filter(e => e.taskID && knownTaskIDs.has(e.taskID) && e.description)

    if (!entries.length) return res.status(502).json({ error: 'AI tidak menghasilkan worklog entry yang valid', raw: String(raw).slice(0, 500) })

    res.json({ ok: true, model: cfg.model, entries })
  } catch (e) {
    res.status(502).json({ error: e.message })
  }
})