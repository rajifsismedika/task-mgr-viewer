<script setup>
import { ref, onMounted, computed } from 'vue'
import { useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import { tmGet } from '@/api/tm'

// /my (fase 2 slice 3): task assigned ke user yang login (server-side
// assigneeUserID) + pre-assigned dari subset REPORTED + kolom plan minggu ini.
const auth = useAuthStore()
const router = useRouter()

const loading = ref(false)
const error = ref('')
const mine = ref([])
const weekEntries = ref({})

const localDate = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const mondayOf = value => {
  const d = new Date(`${value}T12:00:00`)
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7))
  return localDate(d)
}
const activeWeek = mondayOf(localDate(new Date()))

const effectiveStatus = t => (t.isDeleted ? 'DELETED' : t.isOnHold ? 'HOLD' : t.status)
const inPlan = computed(() => Object.keys(weekEntries.value))
// Kolom Blocker hanya dirender kalau ada isinya — jangan buang lebar tabel.
const anyBlocker = computed(() => mine.value.some(t => t.blockerReason || t.blocker))

// Ambil semua halaman untuk satu query; halaman berikutnya di-paralel.
const fetchAll = async (qs) => {
  const first = await tmGet(`/api/v1/tasks?${qs}&pageSize=100&page=1`)
  if (!first.ok) throw new Error(`tasks HTTP ${first.status}`)
  const d = await first.json()
  const total = d.total || (d.items || []).length
  const pages = Math.min(Math.ceil(total / 100), 20)
  if (pages === 1) return d.items || []
  const rest = await Promise.all(
    Array.from({ length: pages - 1 }, (_, i) =>
      tmGet(`/api/v1/tasks?${qs}&pageSize=100&page=${i + 2}`)
        .then(r => (r.ok ? r.json() : { items: [] }))),
  )
  return [...(d.items || []), ...rest.flatMap(x => x.items || [])]
}

const load = async () => {
  loading.value = true
  error.value = ''
  try {
    const uid = auth.user?.id
    if (!uid) throw new Error('no session')
    // Query 1: server-side filter assigneeUserID (effective assignee —
    // termasuk takenBy). Query 2: subset status=REPORTED untuk menemukan
    // task PRE-ASSIGNED ke saya yang belum diambil — TM tak punya filter
    // preAssignedUserID (diabaikan), jadi jangan scan semua 3.400 task.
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
    mine.value = out

    const wr = await fetch(`/api/week-plan?week=${activeWeek}`)
    if (wr.ok) {
      const raw = await wr.json()
      weekEntries.value = raw || {}
    }
  } catch (err) {
    error.value = err.message || String(err)
  } finally {
    loading.value = false
  }
}

const openTask = id => router.push(`/tasks/${id}`)

onMounted(load)
</script>

<template>
  <div class="container my-page">
    <div class="my-card">
      <div class="my-card-head">
        <h2>My</h2>
        <span class="my-sub">task assigned ke kamu · plan minggu ini ({{ activeWeek }})</span>
        <button class="my-refresh" @click="load" :disabled="loading">{{ loading ? 'Memuat…' : '↻ Refresh' }}</button>
      </div>

      <div v-if="error" class="error">Error: {{ error }}</div>
      <div v-if="loading && !mine.length" class="my-blank">Memuat task kamu…</div>

      <table v-if="mine.length" class="task-table my-table">
        <thead>
          <tr>
            <th>ID</th>
            <th>Status</th>
            <th>Plan</th>
            <th>Product</th>
            <th>Title</th>
            <th v-if="anyBlocker">Blocker</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="t in mine" :key="t.taskID || t.id">
            <td class="my-id">
              <a class="task-id" href="#" @click.prevent="openTask(t.taskID || t.id)">{{ t.taskID || t.id }}</a>
            </td>
            <td><span class="my-status">{{ effectiveStatus(t) }}</span></td>
            <td class="my-plan">
              <span v-if="weekEntries[t.taskID || t.id]" class="planned-pill">Planned</span>
              <span v-else class="modal-dim">—</span>
            </td>
            <td class="mono">{{ t.productCode || '' }}</td>
            <td>{{ t.title }}</td>
            <td v-if="anyBlocker" class="my-blocker">{{ t.blockerReason || t.blocker || '' }}</td>
          </tr>
        </tbody>
      </table>
      <div v-else-if="!loading" class="my-blank">Tidak ada task assigned ke kamu.</div>
    </div>
  </div>
</template>

<style scoped>
/* Satu card (token: radius 8 + border #e5e7eb) berisi head + tabel —
   sumbu kiri judul, sel, dan divider sama semua. */
.my-card {
  background: #ffffff;
  border: var(--card-border, 1px solid #e5e7eb);
  border-radius: var(--card-radius, 8px);
  overflow: hidden;
}
.my-card-head {
  display: flex;
  align-items: baseline;
  gap: 10px;
  padding: 14px 16px;
  border-bottom: 1px solid var(--line, #e5e7eb);
}
.my-card-head h2 { margin: 0; font-size: 1.05rem; }
.my-sub { color: #6b7280; font-size: 0.85rem; flex: 1; }
.my-refresh { font-size: 0.8rem; padding: 5px 10px; }
.my-table { width: 100%; border-collapse: collapse; }
/* Sumbu & ritme sel seragam dengan padding head (16px). */
.my-table th,
.my-table td { padding: 8px 16px; }
/* ID jangan wrap — tinggi baris seragam. */
.my-id { white-space: nowrap; }
.my-plan { text-align: center; }
.my-table th:nth-child(3) { text-align: center; }
.my-blocker { max-width: 240px; font-size: 0.82rem; color: #b91c1c; }
/* Badge status sendiri: kontras aman (pill netral), bukan .badge global. */
.my-status {
  display: inline-block;
  background: #f3f4f6;
  color: #374151;
  border: 1px solid #e5e7eb;
  border-radius: 999px;
  padding: 2px 10px;
  font-size: 0.72rem;
  font-weight: 600;
  white-space: nowrap;
}
.my-blank { padding: 28px 16px; color: #9ca3af; font-size: 0.9rem; text-align: center; }
.error { margin: 12px 16px; }
</style>
