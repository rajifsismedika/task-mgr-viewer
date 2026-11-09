<script setup lang="ts">
import { ref, onMounted } from 'vue'
import { useAuthStore } from '@/stores/auth'
import { tmGet } from '@/api/tm'

// Types
interface Task {
  taskID?: string
  id: string
  title: string
  status: string
  productCode?: string
  typeCode?: string
  isOnHold: boolean
  isDeleted: boolean
  takenByUserID?: string
  preAssignedUserID?: string
}

interface WorklogEntry {
  taskID: string
  description: string
  hours: number
  date: string
}

interface AiConfig {
  baseUrl: string
  apiKey: string
  model: string
}

const auth = useAuthStore()

// Helper
const localDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

// State
const loading = ref(false)
const error = ref('')
const commits = ref<string>('')
const date = ref(localDate(new Date()))
const tasks = ref<Task[]>([])
const selectedTasks = ref<Set<string>>(new Set())
const aiGenerating = ref(false)
const aiEntries = ref<WorklogEntry[]>([])
const showPreview = ref(false)

// AI Config from localStorage (same pattern as AI Tasks)
const aiConfig = ref<AiConfig>({ baseUrl: '', apiKey: '', model: '' })

// Load AI config from localStorage
const loadAiConfig = () => {
  const key = `task_ai_config_${auth.user?.username}`
  const stored = localStorage.getItem(key)
  if (stored) {
    try {
      aiConfig.value = JSON.parse(stored)
    } catch {}
  }
}

// Load assigned tasks (same logic as MyPage)
const loadTasks = async () => {
  loading.value = true
  error.value = ''
  try {
    const uid = auth.user?.id
    if (!uid) throw new Error('no session')

    const [assigned, reported] = await Promise.all([
      fetchAll(`assigneeUserID=${encodeURIComponent(uid)}`),
      fetchAll('status=REPORTED'),
    ])

    const out = [...assigned]
    const seen = new Set(out.map(t => t.taskID || t.id))
    for (const t of reported) {
      const id = t.taskID || t.id
      if (!seen.has(id) && t.preAssignedUserID === uid && !t.takenByUserID) {
        seen.add(id)
        out.push(t)
      }
    }

    // Filter to only REPORTED, IN_DEV, DEV_DONE
    const allowedStatus = new Set(['REPORTED', 'IN_DEV', 'DEV_DONE'])
    tasks.value = out.filter(t => {
      const status = t.isDeleted ? 'DELETED' : t.isOnHold ? 'HOLD' : t.status
      return allowedStatus.has(status)
    })

    // Auto-select all by default
    selectedTasks.value = new Set(tasks.value.map(t => t.taskID || t.id))
  } catch (err: unknown) {
    error.value = err instanceof Error ? err.message : String(err)
  } finally {
    loading.value = false
  }
}

// Shared fetchAll from MyPage
const fetchAll = async (qs: string) => {
  const first = await tmGet(`/api/v1/tasks?${qs}&pageSize=100&page=1`)
  if (!first.ok) throw new Error(`tasks HTTP ${first.status}`)
  const d = await first.json()
  const total = d.total || (d.items || []).length
  const pages = Math.min(Math.ceil(total / 100), 20)
  if (pages === 1) return (d.items || []) as Task[]
  const rest = await Promise.all(
    Array.from({ length: pages - 1 }, (_, i) =>
      tmGet(`/api/v1/tasks?${qs}&pageSize=100&page=${i + 2}`)
        .then(r => (r.ok ? r.json() : { items: [] })),
    ),
  )
  return [...(d.items || []), ...rest.flatMap(x => (x.items || []))] as Task[]
}

// Toggle task selection
const toggleTask = (taskID: string) => {
  const next = new Set(selectedTasks.value)
  if (next.has(taskID)) next.delete(taskID)
  else next.add(taskID)
  selectedTasks.value = next
}

const selectAll = () => {
  selectedTasks.value = new Set(tasks.value.map(t => t.taskID || t.id))
}

const selectNone = () => {
  selectedTasks.value.clear()
}

// Get selected tasks for AI
const getSelectedTasks = () => tasks.value.filter(t => selectedTasks.value.has(t.taskID || t.id))

// Generate worklog via AI
const generateWorklog = async () => {
  const selected = getSelectedTasks()
  if (!commits.value.trim()) {
    error.value = 'Commit history kosong — paste git log dulu'
    return
  }
  if (!selected.length) {
    error.value = 'Pilih minimal satu task'
    return
  }
  if (!aiConfig.value.baseUrl || !aiConfig.value.apiKey || !aiConfig.value.model) {
    error.value = 'Konfigurasi AI belum diisi — buka tab ⚙ AI Setting'
    return
  }

  aiGenerating.value = true
  error.value = ''
  try {
    const res = await fetch('/api/ext/worklog-ai', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        config: aiConfig.value,
        commits: commits.value.trim(),
        tasks: selected,
        date: date.value,
      }),
    })

    const data = await res.json()
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`)

    aiEntries.value = data.entries || []
    showPreview.value = true
  } catch (err: unknown) {
    error.value = err instanceof Error ? err.message : String(err)
  } finally {
    aiGenerating.value = false
  }
}

// Submit worklog entries to TaskMgr
const submitWorklog = async () => {
  if (!aiEntries.value.length) return

  loading.value = true
  error.value = ''
  try {
    for (const entry of aiEntries.value) {
      const res = await fetch('/api/worklog', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          taskId: entry.taskID,
          description: entry.description,
          date: entry.date,
          hours: entry.hours,
        }),
      })

      if (!res.ok) {
        const text = await res.text()
        throw new Error(`Gagal submit ${entry.taskID}: ${text || res.status}`)
      }
    }
    aiEntries.value = []
    showPreview.value = false
    commits.value = ''
    alert('Worklog berhasil disubmit!')
  } catch (err: unknown) {
    error.value = err instanceof Error ? err.message : String(err)
  } finally {
    loading.value = false
  }
}

// Git commit guide
const gitGuide = `Cara ambil commit history hari ini:

1. Buka terminal di folder project
2. Jalankan:
   git log --since="$(date +%Y-%m-%d) 00:00:00" --until="$(date +%Y-%m-%d) 23:59:59" --author="$(git config user.name)" --pretty=format:"%h %s" --no-merges

3. Copy hasilnya dan paste ke kotak "Commit History" di atas

Contoh output:
a1b2c3d Fix login validation bug
e4f5g6h Add unit tests for auth module
i7j8k9l Refactor user service

Atau untuk format lebih detail:
git log --since="today 00:00" --until="today 23:59" --author="$(git config user.name)" --pretty=format:"%h %s%n%b" --no-merges`

onMounted(() => {
  loadAiConfig()
  loadTasks()
})

// Helper functions for template
function effectiveStatus(t: Task) {
  return t.isDeleted ? 'DELETED' : t.isOnHold ? 'HOLD' : t.status
}

function statusClass(t: Task) {
  const s = effectiveStatus(t)
  const map: Record<string, string> = {
    REPORTED: 'status-reported',
    IN_DEV: 'status-in-dev',
    DEV_DONE: 'status-dev-done',
    QA_IN_PROGRESS: 'status-qa-in-progress',
    QA_DONE: 'status-qa-done',
    QC_IN_PROGRESS: 'status-qc-in-progress',
    QC_DONE: 'status-qc-done',
    HOLD: 'status-hold',
    DELETED: 'status-deleted',
  }
  return map[s] || ''
}

const copyGitGuide = () => navigator.clipboard.writeText(gitGuide)

const toggleAllTasks = (e: Event) => {
  const target = e.target as HTMLInputElement
  if (target) {
    if (target.checked) selectAll()
    else selectNone()
  }
}
</script>

<template>
  <div class="container worklog-ai-page">
    <div class="page-head">
      <h2>🤖 Worklog AI Generator</h2>
      <span class="page-sub">Generate batch worklog dari commit history + task assigned</span>
    </div>

    <div v-if="error" class="error">{{ error }}</div>

    <!-- Step 1: Commit History Input -->
    <div class="card">
      <div class="card-head">
        <h3>1. Commit History Hari Ini</h3>
        <button class="btn-secondary" @click="copyGitGuide">📋 Copy Git Command</button>
      </div>
      <textarea
        v-model="commits"
        class="commits-input"
        placeholder="Paste git log output di sini...&#10;&#10;Contoh:&#10;a1b2c3d Fix login validation bug&#10;e4f5g6h Add unit tests for auth module"
        rows="8"
      />
      <div class="guide-toggle">
        <details>
          <summary>📖 Cara ambil commit history (klik untuk buka)</summary>
          <pre class="git-guide">{{ gitGuide }}</pre>
        </details>
      </div>
    </div>

    <!-- Step 2: Date & Task Selection -->
    <div class="card">
      <div class="card-head">
        <h3>2. Tanggal & Pilih Task</h3>
        <div class="card-actions">
          <input type="date" v-model="date" class="date-input" />
          <button class="btn-secondary" @click="selectAll" :disabled="loading || !tasks.length">✓ Semua</button>
          <button class="btn-secondary" @click="selectNone" :disabled="loading || !tasks.length">✗ Kosongkan</button>
        </div>
      </div>

      <div v-if="loading" class="loading">Memuat task assigned ke kamu...</div>
      <div v-else-if="error && !tasks.length" class="error">{{ error }}</div>
      <div v-else-if="!tasks.length" class="empty">Tidak ada task dengan status REPORTED / IN_DEV / DEV_DONE yang assigned ke kamu.</div>

      <div v-else class="task-list">
        <div class="task-row header">
          <span class="col-check"><input type="checkbox" :checked="selectedTasks.size === tasks.length" @change="toggleAllTasks($event)" /></span>
          <span class="col-id">ID</span>
          <span class="col-title">Title</span>
          <span class="col-status">Status</span>
          <span class="col-product">Product</span>
          <span class="col-type">Type</span>
        </div>
        <div class="task-row" v-for="t in tasks" :key="t.taskID || t.id">
          <span class="col-check"><input type="checkbox" :checked="selectedTasks.has(t.taskID || t.id)" @change="toggleTask(t.taskID || t.id)" /></span>
          <span class="col-id mono">{{ t.taskID || t.id }}</span>
          <span class="col-title">{{ t.title }}</span>
          <span class="col-status"><span class="status-pill" :class="statusClass(t)">{{ effectiveStatus(t) }}</span></span>
          <span class="col-product mono">{{ t.productCode || '' }}</span>
          <span class="col-type">{{ t.typeCode || '' }}</span>
        </div>
      </div>
    </div>

    <!-- Step 3: Generate -->
    <div class="card">
      <div class="card-head">
        <h3>3. Generate Worklog (AI)</h3>
      </div>
      <button
        class="btn-primary btn-wide"
        @click="generateWorklog"
        :disabled="aiGenerating || !commits.trim() || selectedTasks.size === 0 || loading"
      >
        {{ aiGenerating ? '🤖 Generating...' : '🤖 Generate Worklog' }}
      </button>
    </div>

    <!-- Preview & Submit -->
    <div v-if="showPreview && aiEntries.length" class="card">
      <div class="card-head">
        <h3>4. Review & Submit</h3>
        <span class="badge">{{ aiEntries.length }} entries</span>
      </div>
      <div class="preview-table-wrap">
        <table class="preview-table">
          <thead>
            <tr>
              <th>Task ID</th>
              <th>Description</th>
              <th>Hours</th>
              <th>Date</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(e, i) in aiEntries" :key="i">
              <td class="mono">{{ e.taskID }}</td>
              <td>{{ e.description }}</td>
              <td><input type="number" v-model.number="e.hours" min="0.5" max="8" step="0.5" class="hours-input" /></td>
              <td><input type="date" v-model="e.date" class="date-input" /></td>
              <td><button class="btn-danger btn-sm" @click="aiEntries.splice(i, 1)">Hapus</button></td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="card-actions">
        <button class="btn-primary btn-wide" @click="submitWorklog" :disabled="loading">✅ Submit Semua ke TaskMgr</button>
        <button class="btn-secondary" @click="showPreview = false">✖ Batal</button>
      </div>
    </div>

    <div v-if="showPreview && !aiEntries.length" class="card warn">
      AI tidak menemukan worklog yang cocok dari commit history untuk task yang dipilih.
    </div>
  </div>
</template>

<style scoped>
.worklog-ai-page {
  max-width: 1000px;
  margin: 0 auto;
}
.page-head {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-bottom: 16px;
}
.page-head h2 { margin: 0; font-size: 1.3rem; }
.page-sub { color: #6b7280; font-size: 0.9rem; }

.card {
  background: #fff;
  border: 1px solid var(--card-border, #e5e7eb);
  border-radius: var(--card-radius, 8px);
  box-shadow: var(--card-shadow, 0 4px 6px -1px rgba(0,0,0,0.1));
  margin-bottom: 16px;
  overflow: hidden;
}
.card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 16px;
  border-bottom: 1px solid var(--line, #e5e7eb);
}
.card-head h3 { margin: 0; font-size: 1rem; }
.card-actions { display: flex; gap: 8px; flex-wrap: wrap; }

.commits-input {
  width: 100%;
  padding: 12px;
  border: 1px solid var(--line-strong, #d1d5db);
  border-radius: var(--ctl-radius, 6px);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 0.85rem;
  line-height: 1.5;
  box-sizing: border-box;
  resize: vertical;
  background: #fafafa;
}
.commits-input:focus { outline: none; border-color: #0d6efd; background: #fff; }

.guide-toggle { margin-top: 8px; }
.git-guide {
  background: #f3f4f6;
  padding: 12px;
  border-radius: var(--ctl-radius, 6px);
  font-size: 0.8rem;
  line-height: 1.6;
  overflow-x: auto;
  white-space: pre-wrap;
  color: #374151;
}

.date-input, .hours-input {
  padding: 6px 8px;
  border: 1px solid var(--line-strong, #d1d5db);
  border-radius: var(--ctl-radius, 6px);
  font-size: 0.85rem;
}

.task-list { max-height: 400px; overflow-y: auto; }
.task-row {
  display: grid;
  grid-template-columns: 36px 80px 1fr 100px 80px 80px;
  gap: 8px;
  align-items: center;
  padding: 8px 12px;
  border-bottom: 1px solid var(--line, #e5e7eb);
  font-size: 0.85rem;
}
.task-row.header {
  position: sticky;
  top: 0;
  background: #f9fafb;
  font-weight: 600;
  color: #6b7280;
  z-index: 1;
}
.task-row:last-child { border-bottom: none; }
.task-row:hover { background: #fafafa; }
.col-check { display: flex; align-items: center; justify-content: center; }
.col-id { font-family: ui-monospace, monospace; font-size: 0.8rem; }
.col-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.status-pill {
  display: inline-block;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 0.7rem;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.3px;
}
.status-reported { background: #e5e7eb; color: #374151; }
.status-in-dev { background: #dbeafe; color: #1d4ed8; }
.status-dev-done { background: #ede9fe; color: #6d28d9; }
.status-qa-in-progress { background: #fef3c7; color: #92400e; }
.status-qa-done { background: #fed7aa; color: #9a3412; }
.status-qc-in-progress { background: #cffafe; color: #0e7490; }
.status-qc-done { background: #dcfce7; color: #166534; }
.status-hold { background: #fee2e2; color: #991b1b; }
.status-deleted { background: #fee2e2; color: #991b1b; }

.preview-table-wrap { overflow-x: auto; }
.preview-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.85rem;
}
.preview-table th, .preview-table td {
  padding: 8px 10px;
  border-bottom: 1px solid var(--line, #e5e7eb);
  text-align: left;
}
.preview-table th { background: #f9fafb; color: #6b7280; font-weight: 600; }
.hours-input { width: 60px; }
.btn-sm { padding: 4px 8px; font-size: 0.75rem; }

.loading, .empty, .warn {
  padding: 24px;
  text-align: center;
  color: #6b7280;
}
.warn { background: #fef3c7; color: #92400e; border-top: 1px solid var(--line, #e5e7eb); }

.btn-primary, .btn-secondary, .btn-danger {
  border: none;
  border-radius: var(--ctl-radius, 6px);
  padding: 8px 16px;
  font-size: 0.85rem;
  cursor: pointer;
  transition: background 0.15s;
}
.btn-primary { background: #0d6efd; color: #fff; }
.btn-primary:hover:not(:disabled) { background: #0b5ed7; }
.btn-primary:disabled { opacity: 0.6; cursor: not-allowed; }
.btn-secondary { background: #fff; border: 1px solid var(--line-strong, #d1d5db); color: #374151; }
.btn-secondary:hover:not(:disabled) { background: #f3f4f6; }
.btn-secondary:disabled { opacity: 0.5; cursor: not-allowed; }
.btn-danger { background: #ef4444; color: #fff; }
.btn-danger:hover:not(:disabled) { background: #dc2626; }
.btn-wide { width: 100%; }
.badge {
  background: #dbeafe;
  color: #1d4ed8;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 0.75rem;
  font-weight: 500;
}
.error { background: #fee2e2; color: #991b1b; padding: 10px 12px; border-radius: var(--ctl-radius, 6px); margin-bottom: 16px; }
</style>