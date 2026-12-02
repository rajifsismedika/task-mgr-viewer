// Central config — everything from env with safe dev defaults.
// On the VPS the values live in /home/ubuntu/task-viewer/.env (EnvironmentFile
// of the systemd unit); .env is excluded from rsync and never in git.
import { dirname, join } from 'path'
import { fileURLToPath } from 'url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const rootDir = join(__dirname, '..')

const trimSlash = (s) => String(s || '').trim().replace(/\/+$/, '')

export const config = {
  port: parseInt(process.env.PORT || '3001', 10),
  tmBase: trimSlash(process.env.TM_BASE) || 'https://taskmanager.apps.sismedika.com',
  // Absolute on the VPS (points OUTSIDE the release dir so deploys never
  // touch live data); relative default keeps `bun server/index.js` working locally.
  dbPath: process.env.DB_PATH || join(rootDir, 'data', 'task-mgr.db'),
  // Service account (read-all list visibility). Set on the VPS via .env only —
  // never hardcode credentials in source.
  serviceUser: String(process.env.TM_SERVICE_USER || '').trim(),
  servicePassword: String(process.env.TM_SERVICE_PASSWORD || '').trim(),
  sessionCredentialKey: String(process.env.SESSION_CREDENTIAL_KEY || process.env.SESSION_SECRET || '').trim(),
  distDir: join(rootDir, 'dist'),
  pythonBin: process.env.PYTHON_BIN || 'python3',
  leaveTemplatePath: process.env.LEAVE_TEMPLATE_PATH || join(rootDir, 'storage', 'Form Cuti.xlsx'),
  leaveStorageDir: process.env.LEAVE_STORAGE_DIR || join(rootDir, 'storage', 'generated-leave'),
  docusealApiBase: trimSlash(process.env.DOCUSEAL_API_BASE) || 'https://docusign.sebelahwc.my.id/api',
  docusealApiKey: String(process.env.DOCUSEAL_API_KEY || '').trim(),
  docusealTemplateId: parseInt(process.env.DOCUSEAL_TEMPLATE_ID || '7', 10),
  documensoApiBase: trimSlash(process.env.DOCUMENSO_API_BASE) || 'https://sign.sebelahwc.my.id/api/v2',
  documensoApiToken: String(process.env.DOCUMENSO_API_TOKEN || '').trim(),
  documensoWebhookSecret: String(process.env.DOCUMENSO_WEBHOOK_SECRET || '').trim(),
  signingProvider: String(process.env.SIGNING_PROVIDER || 'documenso').trim().toLowerCase(),
  publicBaseUrl: trimSlash(process.env.PUBLIC_BASE_URL),
}
