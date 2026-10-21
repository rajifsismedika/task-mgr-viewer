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
  tmBase: trimSlash(process.env.TM_BASE) || 'https://taskmanager.minipc.sismedika.biz.id',
  // Absolute on the VPS (points OUTSIDE the release dir so deploys never
  // touch live data); relative default keeps `bun server/index.js` working locally.
  dbPath: process.env.DB_PATH || join(rootDir, 'data', 'task-mgr.db'),
  // Service account (read-all list visibility). Set on the VPS via .env only —
  // never hardcode credentials in source.
  serviceUser: String(process.env.TM_SERVICE_USER || '').trim(),
  servicePassword: String(process.env.TM_SERVICE_PASSWORD || '').trim(),
  distDir: join(rootDir, 'dist'),
}
