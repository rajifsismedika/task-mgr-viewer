// SQLite (bun:sqlite) — WAL mode, schema bootstrap, shared handle.
import { Database } from 'bun:sqlite'
import { mkdirSync } from 'fs'
import { dirname } from 'path'
import { config } from './config.js'

mkdirSync(dirname(config.dbPath), { recursive: true })

export const db = new Database(config.dbPath)
db.run('PRAGMA journal_mode = WAL')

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
// Server-side sessions (fase 1): the browser only ever holds an httpOnly
// cookie; TaskMgr tokens + worklog cookies live here.
db.run(`CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user TEXT NOT NULL,
  permissions TEXT NOT NULL DEFAULT '{}',
  token TEXT NOT NULL DEFAULT '',
  tokenExpiresAt TEXT NOT NULL DEFAULT '',
  taskmgrCookie TEXT NOT NULL DEFAULT '',
  taskmgrCsrf TEXT NOT NULL DEFAULT '',
  createdAt TEXT NOT NULL DEFAULT ''
)`)
