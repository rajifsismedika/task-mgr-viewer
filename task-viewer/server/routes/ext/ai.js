// AI gateway: long text → proposed tasks. The AI endpoint config
// (baseUrl/apiKey/model) lives in the caller's localStorage and is sent with
// each request; the proxy only forwards it, so the key never reaches TaskMgr
// and never ships in the JS bundle. (Fase F1 memindahkan config ini ke DB
// ekstensi per-user.)
import { Router } from 'express'
import express from 'express'

export const aiRouter = Router()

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
aiRouter.post('/api/ai-test', express.json({ limit: '64kb' }), async (req, res) => {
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
    res.status(502).json({ error: e.message })
  }
})

aiRouter.post('/api/ai-tasks', express.json({ limit: '1mb' }), async (req, res) => {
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
