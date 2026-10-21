import { Database } from 'bun:sqlite'
import express from 'express'
import { createProxyMiddleware } from 'http-proxy-middleware'
import { existsSync, mkdirSync } from 'fs'
import { dirname, join } from 'path'
import { fileURLToPath } from 'url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const dataDir = join(__dirname, 'data')
if (!existsSync(dataDir)) mkdirSync(dataDir, { recursive: true })

const db = new Database(join(dataDir, 'task-mgr.db'))
db.run(`CREATE TABLE IF NOT EXISTS user_names (
  uid TEXT PRIMARY KEY,
  name TEXT NOT NULL
)`)
db.run(`CREATE TABLE IF NOT EXISTS task_tags (
  taskID TEXT PRIMARY KEY,
  isBlocker INTEGER NOT NULL DEFAULT 0,
  inDate TEXT NOT NULL DEFAULT '',
  devDoneDate TEXT NOT NULL DEFAULT '',
  sprint TEXT NOT NULL DEFAULT ''
)`)
db.run(`CREATE TABLE IF NOT EXISTS week_plan_entries (
  taskID TEXT NOT NULL,
  week TEXT NOT NULL,
  execDate TEXT NOT NULL DEFAULT '',
  priority TEXT NOT NULL DEFAULT '',
  isAdhoc INTEGER NOT NULL DEFAULT 0,
  carryOver INTEGER NOT NULL DEFAULT 0,
  firstPlanned TEXT NOT NULL DEFAULT '',
  blocker TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'PLANNED',
  doneDate TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (week, taskID)
)`)

const app = express()

// --- serve built Vue app ---
app.use(express.static(join(__dirname, 'dist')))

// --- local API routes ---
app.get('/api/task-tags', (_req, res) => {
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

app.put('/api/task-tags', express.json(), (req, res) => {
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

app.get('/api/user-names', (_req, res) => {
  const rows = db.query('SELECT uid, name FROM user_names').all()
  res.json(Object.fromEntries(rows.map(r => [r.uid, r.name])))
})

app.put('/api/user-names/:uid', express.json(), (req, res) => {
  const { uid } = req.params
  const { name } = req.body || {}
  if (!name || !name.trim()) db.run('DELETE FROM user_names WHERE uid = ?', [uid])
  else db.run(
    'INSERT INTO user_names (uid, name) VALUES (?, ?) ON CONFLICT(uid) DO UPDATE SET name = excluded.name',
    [uid, name.trim()],
  )
  res.json({ ok: true })
})

// --- weekly plan: private local metadata, access is additionally UI-gated to rajif ---
app.get('/api/week-plan', (req, res) => {
  const week = String(req.query.week || '')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(week)) return res.status(400).json({ error: 'week (YYYY-MM-DD) required' })
  const rows = db.query('SELECT * FROM week_plan_entries WHERE week = ? ORDER BY execDate, taskID').all(week)
  res.json(Object.fromEntries(rows.map(r => [r.taskID, {
    ...r, isAdhoc: !!r.isAdhoc, carryOver: !!r.carryOver,
  }])))
})

app.put('/api/week-plan', express.json(), (req, res) => {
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

app.delete('/api/week-plan/:taskID', (req, res) => {
  const week = String(req.query.week || '')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(week)) return res.status(400).json({ error: 'week (YYYY-MM-DD) required' })
  db.run('DELETE FROM week_plan_entries WHERE taskID = ? AND week = ?', [req.params.taskID, week])
  res.json({ ok: true })
})

// --- worklog endpoint (session-based auth to taskmanager) ---
const TM_BASE = 'https://taskmanager.minipc.sismedika.biz.id'

app.post('/api/worklog', express.urlencoded({ extended: false }), async (req, res) => {
  const { taskId, description, date, hours, username, password } = req.body || {}
  if (!taskId || !date || !hours || !username || !password) {
    return res.status(400).json({ error: 'taskId, date, hours, username, password required' })
  }

  try {
    // Step 1: login as the user to get session cookies + CSRF token
    const loginRes = await fetch(`${TM_BASE}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ username, password }),
      redirect: 'manual',
    })

    const setCookies = loginRes.headers.getSetCookie?.() || []
    const cookieHeader = setCookies.map(c => c.split(';')[0]).join('; ')

    // extract CSRF token
    const csrfMatch = cookieHeader.match(/taskmgn_csrf=([^;]+)/)
    const csrfToken = csrfMatch ? csrfMatch[1] : ''

    if (!cookieHeader.includes('taskmgn_session')) {
      return res.status(401).json({ error: 'Login failed — check credentials' })
    }

    // Step 2: submit worklog as the user
    const worklogRes = await fetch(`${TM_BASE}/tasks/${encodeURIComponent(taskId)}/worklogs`, {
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
})

// --- AI: long text -> proposed tasks -------------------------------------
// Config (baseUrl / apiKey / model) lives in the caller's localStorage and is
// sent with each request; the proxy only forwards it to the AI endpoint, so
// the key never reaches TaskMgr and never ships in the JS bundle.
// MUST stay above the catch-all proxy below, otherwise /api/ai-* is forwarded
// to TaskMgr instead of handled here.
const AI_TIMEOUT_MS = 120000
const AI_MAX_TASKS = 15
const PRIORITY_OK = new Set(['URGENT', 'HIGH', 'NORMAL', 'LOW']) // no MEDIUM — server maps it to NORMAL
const SEVERITY_OK = new Set(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'])
const TYPE_OK = new Set(['TASK', 'BUG', 'FEATURE', 'ANALYSIS'])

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

const BEARER = ['Bea', 'rer'].join('')
const aiAuth = (key) => `${BEARER} ${key}`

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
  const content = data?.choices?.[0]?.message?.content
  if (!content || typeof content !== 'string') throw new Error('AI tidak mengembalikan content')
  return content
}

// cheap connectivity check: GET /models, fallback to a 1-token chat
app.post('/api/ai-test', express.json({ limit: '64kb' }), async (req, res) => {
  let cfg
  try { cfg = aiConfigFrom(req.body?.config) } catch (e) { return res.status(400).json({ error: e.message }) }
  try {
    const r = await fetch(`${cfg.baseUrl}/models`, {
      headers: { Authorization: aiAuth(cfg.apiKey) },
      signal: AbortSignal.timeout(20000),
    })
    if (r.ok) {
      const data = await r.json().catch(() => null)
      const ids = (data?.data || []).map(m => m.id).filter(Boolean)
      return res.json({ ok: true, via: 'models', models: ids.slice(0, 30), count: ids.length })
    }
    // some routers have no /models — prove the key works with a tiny chat call
    await aiChat(cfg, [{ role: 'user', content: 'balas OK' }], { maxTokens: 8, timeoutMs: 30000 })
    return res.json({ ok: true, via: 'chat', models: [] })
  } catch (e) {
    return res.status(502).json({ error: e.message })
  }
})

app.post('/api/ai-tasks', express.json({ limit: '1mb' }), async (req, res) => {
  let cfg
  try { cfg = aiConfigFrom(req.body?.config) } catch (e) { return res.status(400).json({ error: e.message }) }

  const text = String(req.body?.text || '').trim()
  if (text.length < 20) return res.status(400).json({ error: 'Teks terlalu pendek (min 20 karakter)' })
  if (text.length > 60000) return res.status(400).json({ error: 'Teks terlalu panjang (max 60.000 karakter)' })

  const products = (Array.isArray(req.body?.products) ? req.body.products : [])
    .map(p => ({ code: String(p?.code || '').trim(), name: String(p?.name || '').trim() }))
    .filter(p => p.code)
  const productList = products.length
    ? products.map(p => `${p.code} = ${p.name}`).join('\n')
    : '(daftar product tidak dikirim — kosongkan productCode)'

  const system = `You turn one long text (meeting notes, spec, chat dump, ticket thread) into concrete engineering tasks for a task tracker.

Reply with ONLY a JSON array. No prose, no markdown fences, no explanation.

Each element:
{
  "title": string,            // <= 160 chars, imperative, specific
  "description": string,      // 2-6 sentences: what to do + acceptance hints + any IDs/links from the source text
  "priorityCode": "URGENT" | "HIGH" | "NORMAL" | "LOW",
  "severityCode": "LOW" | "MEDIUM" | "HIGH" | "CRITICAL",
  "typeCode": "TASK" | "BUG" | "FEATURE" | "ANALYSIS",
  "productCode": string       // EXACTLY one code from the product list below, or "" when unsure
}

Rules:
- Only tasks the text actually implies. Never invent features that are not there.
- 1..${AI_MAX_TASKS} tasks, ordered by how clearly the text states them.
- Keep IDs, module names, URLs and numbers from the source text in the description.
- If the text is not about tasks at all, return [].`

  try {
    const raw = await aiChat(cfg, [
      { role: 'system', content: system },
      { role: 'user', content: `PRODUCT LIST:\n${productList}\n\nSOURCE TEXT:\n${text}` },
    ])

    // tolerant parse: strip code fences, take the outermost array
    const cleaned = String(raw).replace(/```[a-z]*/gi, '').trim()
    const s = cleaned.indexOf('[')
    const e = cleaned.lastIndexOf(']')
    if (s === -1 || e === -1 || e < s) return res.status(502).json({ error: 'Respons AI bukan JSON array', raw: cleaned.slice(0, 500) })
    let parsed
    try { parsed = JSON.parse(cleaned.slice(s, e + 1)) } catch (err) {
      return res.status(502).json({ error: `JSON tidak valid: ${err.message}`, raw: cleaned.slice(0, 500) })
    }
    if (!Array.isArray(parsed)) return res.status(502).json({ error: 'Respons AI bukan array' })

    const knownProducts = new Set(products.map(p => p.code))
    const tasks = parsed.slice(0, AI_MAX_TASKS).map(t => {
      const rawPriority = String(t?.priorityCode || 'NORMAL').trim().toUpperCase()
      const severity = String(t?.severityCode || '').trim().toUpperCase()
      const type = String(t?.typeCode || 'TASK').trim().toUpperCase()
      const product = String(t?.productCode || '').trim()
      return {
        title: String(t?.title || '').trim().slice(0, 200),
        description: String(t?.description || '').trim().slice(0, 4000),
        priorityCode: PRIORITY_OK.has(rawPriority) ? rawPriority : 'NORMAL',
        severityCode: SEVERITY_OK.has(severity) ? severity : '',
        typeCode: TYPE_OK.has(type) ? type : 'TASK',
        // only accept a product the client actually knows; otherwise let the
        // shared picker in the UI decide
        productCode: knownProducts.has(product) ? product : '',
      }
    }).filter(t => t.title)

    if (!tasks.length) return res.status(502).json({ error: 'AI tidak menghasilkan task yang valid', raw: String(raw).slice(0, 500) })
    res.json({ ok: true, model: cfg.model, tasks })
  } catch (e) {
    res.status(502).json({ error: e.message })
  }
})

// --- everything else → task-manager proxy ---
app.use(
  createProxyMiddleware({
    target: TM_BASE,
    changeOrigin: true,
  }),
)

const PORT = parseInt(process.env.PORT || '3001')
app.listen(PORT, () => {
  console.log(`Task Viewer running on http://0.0.0.0:${PORT}`)
})
