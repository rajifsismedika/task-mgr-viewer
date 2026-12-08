// SQLite (bun:sqlite) — WAL mode, schema bootstrap, shared handle.
import { Database } from 'bun:sqlite'
import { mkdirSync } from 'fs'
import { dirname } from 'path'
import { config } from './config.js'

mkdirSync(dirname(config.dbPath), { recursive: true })

export const db = new Database(config.dbPath)
db.run('PRAGMA journal_mode = WAL')
db.run('PRAGMA foreign_keys = ON')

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
  credentialsCiphertext TEXT NOT NULL DEFAULT '',
  createdAt TEXT NOT NULL DEFAULT ''
)`)
// Upgrade existing installations without destructive migration.
try { db.run("ALTER TABLE sessions ADD COLUMN credentialsCiphertext TEXT NOT NULL DEFAULT ''") } catch {}

// Durable local ledger: task snapshots and planning/growth metadata remain
// readable when TaskMgr is unavailable. TaskMgr remains the mutation source.
db.run(`CREATE TABLE IF NOT EXISTS task_snapshots (
  taskID TEXT PRIMARY KEY,
  title TEXT NOT NULL DEFAULT '',
  productCode TEXT NOT NULL DEFAULT '',
  moduleCode TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT '',
  priority TEXT NOT NULL DEFAULT '',
  severity TEXT NOT NULL DEFAULT '',
  assigneeUserID TEXT NOT NULL DEFAULT '',
  sourceCreatedAt TEXT NOT NULL DEFAULT '',
  sourceUpdatedAt TEXT NOT NULL DEFAULT '',
  syncedAt TEXT NOT NULL DEFAULT '',
  rawPayload TEXT NOT NULL DEFAULT '{}',
  displayOrder INTEGER NOT NULL DEFAULT 0
)`)
try { db.run("ALTER TABLE task_snapshots ADD COLUMN displayOrder INTEGER NOT NULL DEFAULT 0") } catch {}
db.run(`CREATE TABLE IF NOT EXISTS task_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  taskID TEXT NOT NULL,
  eventType TEXT NOT NULL,
  fromValue TEXT NOT NULL DEFAULT '',
  toValue TEXT NOT NULL DEFAULT '',
  actorID TEXT NOT NULL DEFAULT '',
  sourceOccurredAt TEXT NOT NULL DEFAULT '',
  detectedAt TEXT NOT NULL,
  confidence TEXT NOT NULL DEFAULT 'LOW',
  deduplicationKey TEXT UNIQUE,
  rawPayload TEXT NOT NULL DEFAULT '{}'
)`)
db.run(`CREATE TABLE IF NOT EXISTS sprints (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  startAt TEXT NOT NULL,
  endAt TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'DRAFT',
  createdBy TEXT NOT NULL DEFAULT '',
  finalizedAt TEXT NOT NULL DEFAULT '',
  createdAt TEXT NOT NULL
)`)
db.run(`CREATE TABLE IF NOT EXISTS sprint_tasks (
  sprintID INTEGER NOT NULL,
  taskID TEXT NOT NULL,
  initialAssigneeID TEXT NOT NULL DEFAULT '',
  initialStatus TEXT NOT NULL DEFAULT '',
  planningCategory TEXT NOT NULL DEFAULT 'PLANNED',
  initialComplexity TEXT NOT NULL DEFAULT '',
  initialImpact TEXT NOT NULL DEFAULT '',
  targetAt TEXT NOT NULL DEFAULT '',
  priority TEXT NOT NULL DEFAULT 'NORMAL',
  carryOver INTEGER NOT NULL DEFAULT 0,
  firstPlanned TEXT NOT NULL DEFAULT '',
  blocker TEXT NOT NULL DEFAULT '',
  planStatus TEXT NOT NULL DEFAULT 'PLANNED',
  doneDate TEXT NOT NULL DEFAULT '',
  addedAt TEXT NOT NULL,
  removedAt TEXT NOT NULL DEFAULT '',
  removalReason TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT 'LOCAL',
  PRIMARY KEY (sprintID, taskID),
  FOREIGN KEY (sprintID) REFERENCES sprints(id)
)`)
db.run(`CREATE TABLE IF NOT EXISTS task_ownership_periods (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  taskID TEXT NOT NULL,
  assigneeID TEXT NOT NULL,
  startedAt TEXT NOT NULL,
  endedAt TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL,
  confidence TEXT NOT NULL DEFAULT 'LOW'
)`)
db.run(`CREATE TABLE IF NOT EXISTS task_assignment_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  taskID TEXT NOT NULL,
  fromAssigneeID TEXT NOT NULL DEFAULT '',
  toAssigneeID TEXT NOT NULL DEFAULT '',
  changedBy TEXT NOT NULL DEFAULT '',
  occurredAt TEXT NOT NULL,
  detectedAt TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT 'UNKNOWN',
  source TEXT NOT NULL,
  confidence TEXT NOT NULL DEFAULT 'LOW'
)`)
db.run(`CREATE TABLE IF NOT EXISTS task_assessments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  taskID TEXT NOT NULL,
  phase TEXT NOT NULL,
  complexity TEXT NOT NULL,
  impact TEXT NOT NULL,
  confidence TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  assessedBy TEXT NOT NULL,
  assessedAt TEXT NOT NULL
)`)
db.run(`CREATE TABLE IF NOT EXISTS growth_commitments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  developerID TEXT NOT NULL,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  periodType TEXT NOT NULL,
  periodStart TEXT NOT NULL,
  periodEnd TEXT NOT NULL,
  targetDefinition TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'PLANNED',
  createdBy TEXT NOT NULL DEFAULT '',
  createdAt TEXT NOT NULL,
  completedAt TEXT NOT NULL DEFAULT ''
)`)
db.run(`CREATE TABLE IF NOT EXISTS growth_evidence (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  commitmentID INTEGER NOT NULL,
  evidenceType TEXT NOT NULL,
  urlOrReference TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  submittedBy TEXT NOT NULL DEFAULT '',
  submittedAt TEXT NOT NULL,
  reviewedBy TEXT NOT NULL DEFAULT '',
  reviewedAt TEXT NOT NULL DEFAULT '',
  reviewStatus TEXT NOT NULL DEFAULT 'PENDING',
  FOREIGN KEY (commitmentID) REFERENCES growth_commitments(id)
)`)
db.run('CREATE INDEX IF NOT EXISTS idx_task_snapshots_assignee ON task_snapshots (assigneeUserID)')
db.run('CREATE INDEX IF NOT EXISTS idx_task_snapshots_filters ON task_snapshots (productCode, moduleCode, status)')
db.run('CREATE INDEX IF NOT EXISTS idx_task_snapshots_updated ON task_snapshots (sourceUpdatedAt, syncedAt)')

db.run(`CREATE TABLE IF NOT EXISTS known_users (
  username TEXT PRIMARY KEY,
  credentialsCiphertext TEXT NOT NULL,
  user TEXT NOT NULL DEFAULT '{}',
  permissions TEXT NOT NULL DEFAULT '{}',
  updatedAt TEXT NOT NULL DEFAULT ''
)`)

// Leave requests (SIM v1): source of truth for the leave calendar and DocuSeal handoff.
db.run(`CREATE TABLE IF NOT EXISTS leave_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  employeeUserID TEXT NOT NULL,
  employeeName TEXT NOT NULL,
  employeeEmail TEXT NOT NULL DEFAULT '',
  gender TEXT NOT NULL DEFAULT '',
  supervisorName TEXT NOT NULL,
  supervisorEmail TEXT NOT NULL,
  startDate TEXT NOT NULL,
  endDate TEXT NOT NULL,
  totalDays INTEGER NOT NULL,
  returnDate TEXT NOT NULL,
  leaveType TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  destination TEXT NOT NULL DEFAULT '',
  replacementUserID TEXT NOT NULL,
  replacementName TEXT NOT NULL,
  replacementEmail TEXT NOT NULL,
  tasksJson TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'DRAFT',
  docusealSubmissionID TEXT NOT NULL DEFAULT '',
  docusealURL TEXT NOT NULL DEFAULT '',
  signedDocumentURL TEXT NOT NULL DEFAULT '',
  createdBy TEXT NOT NULL,
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL
)`)
db.run('CREATE INDEX IF NOT EXISTS idx_leave_dates ON leave_requests (startDate, endDate)')
db.run('CREATE INDEX IF NOT EXISTS idx_leave_employee ON leave_requests (employeeUserID)')
db.run(`CREATE TABLE IF NOT EXISTS user_profiles (
  userID TEXT PRIMARY KEY,
  fullName TEXT NOT NULL DEFAULT '',
  gender TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  nip TEXT NOT NULL DEFAULT '',
  birthPlace TEXT NOT NULL DEFAULT '',
  birthDate TEXT NOT NULL DEFAULT '',
  employeePhone TEXT NOT NULL DEFAULT '',
  employeeEmail TEXT NOT NULL DEFAULT '',
  department TEXT NOT NULL DEFAULT '',
  position TEXT NOT NULL DEFAULT '',
  supervisorName TEXT NOT NULL DEFAULT '',
  supervisorEmail TEXT NOT NULL DEFAULT '',
  updatedAt TEXT NOT NULL
)`)
db.run('CREATE INDEX IF NOT EXISTS idx_commitments_developer_period ON growth_commitments (developerID, periodStart, periodEnd)')
db.run('CREATE INDEX IF NOT EXISTS idx_task_events_task_detected ON task_events (taskID, detectedAt)')
db.run('CREATE INDEX IF NOT EXISTS idx_ownership_task_started ON task_ownership_periods (taskID, startedAt)')

// Add columns introduced after the initial prototype schema before importing data.
const sprintTaskColumns = db.query('PRAGMA table_info(sprint_tasks)').all().map(row => row.name)
for (const [name, definition] of [['priority', "TEXT NOT NULL DEFAULT 'NORMAL'"], ['carryOver', 'INTEGER NOT NULL DEFAULT 0'], ['firstPlanned', "TEXT NOT NULL DEFAULT ''"], ['blocker', "TEXT NOT NULL DEFAULT ''"], ['planStatus', "TEXT NOT NULL DEFAULT 'PLANNED'"], ['doneDate', "TEXT NOT NULL DEFAULT ''"]]) {
  if (!sprintTaskColumns.includes(name)) db.run(`ALTER TABLE sprint_tasks ADD COLUMN ${name} ${definition}`)
}

// One-time compatibility import; legacy rows remain untouched for rollback.
db.run(`INSERT INTO sprints (name, startAt, endAt, status, createdAt)
  SELECT 'Weekly Plan ' || week, week || 'T00:00:00Z', date(week, '+6 days') || 'T23:59:59Z', 'DRAFT', datetime('now')
  FROM week_plan_entries w
  WHERE NOT EXISTS (SELECT 1 FROM sprints s WHERE s.startAt = w.week || 'T00:00:00Z')`)
db.run(`INSERT OR IGNORE INTO sprint_tasks
  (sprintID, taskID, targetAt, priority, carryOver, firstPlanned, blocker, planStatus, doneDate, addedAt, source, planningCategory)
  SELECT s.id, w.taskID, w.execDate || 'T00:00:00Z',
    CASE w.priority WHEN 'High' THEN 'HIGH' WHEN 'Medium' THEN 'MEDIUM' WHEN 'Low' THEN 'LOW' ELSE 'NORMAL' END,
    w.carryOver, w.firstPlanned, w.blocker,
    CASE w.status WHEN 'Not Started' THEN 'PLANNED' WHEN 'In Progress' THEN 'IN_PROGRESS' WHEN 'Blocked' THEN 'BLOCKED' WHEN 'Done' THEN 'DONE' WHEN 'Declined' THEN 'DROPPED' ELSE w.status END,
    w.doneDate, datetime('now'), 'LEGACY_IMPORT', CASE WHEN w.isAdhoc = 1 THEN 'ADHOC' ELSE 'PLANNED' END
  FROM week_plan_entries w JOIN sprints s ON s.startAt = w.week || 'T00:00:00Z'`)

db.run(`CREATE TABLE IF NOT EXISTS sync_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  startedAt TEXT NOT NULL,
  finishedAt TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL,
  recordsSeen INTEGER NOT NULL DEFAULT 0,
  recordsChanged INTEGER NOT NULL DEFAULT 0,
  errorMessage TEXT NOT NULL DEFAULT '',
  sourceReachable INTEGER NOT NULL DEFAULT 0,
  productsJson TEXT NOT NULL DEFAULT '[]'
)`)
try { db.run("ALTER TABLE sync_runs ADD COLUMN productsJson TEXT NOT NULL DEFAULT '[]'") } catch {}
