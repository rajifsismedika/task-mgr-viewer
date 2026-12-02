// Composition root: static app → session auth → extension routes →
// worklog → catch-all proxy to TaskMgr (last, always).
import express from 'express'
import { createProxyMiddleware } from 'http-proxy-middleware'
import { config } from './config.js'
import './db.js' // bootstrap schema on boot
import { authRouter } from './auth.js'
import { weekPlanRouter } from './routes/ext/week-plan.js'
import { metaRouter } from './routes/ext/meta.js'
import { aiRouter } from './routes/ext/ai.js'
import { worklogAiRouter } from './routes/ext/worklog-ai.js'
import { worklogRouter } from './routes/worklog.js'
import { assignRouter } from './routes/assign.js'
import { ledgerRouter } from './routes/ext/ledger.js'
import { ledgerSyncRouter } from './routes/ext/ledger-sync.js'
import { leaveRouter } from './routes/ext/leave.js'
import tmRouter from './routes/tm.js'

const app = express()

// --- serve built Vue app ---
app.use(express.static(config.distDir))

// --- sessions (menumpang TaskMgr identity) ---
app.use(authRouter)

// --- extension routes (semua fitur tambahan = milik kita) ---
app.use(weekPlanRouter)
app.use(metaRouter)
app.use(aiRouter)
app.use(worklogAiRouter)

// --- worklog (known-fragile scrape, isolated) ---
app.use(worklogRouter)
app.use(assignRouter)
app.use(ledgerRouter)
app.use(ledgerSyncRouter)
app.use(leaveRouter)

// --- proksi TM (fase 2): baca & aksi di-balik sesi, token server-only ---
app.use('/api/tm', tmRouter)

// --- everything else → TaskMgr proxy (keep-open for the pre-fase-2 app) ---
app.use(
  createProxyMiddleware({
    target: config.tmBase,
    changeOrigin: true,
  }),
)

app.listen(config.port, () => {
  console.log(`Task Viewer running on http://0.0.0.0:${config.port} (TM: ${config.tmBase})`)
})
