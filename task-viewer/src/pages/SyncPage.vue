<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useAuthStore } from '@/stores/auth'
import { ledgerGet, ledgerPost, type LedgerStatus } from '@/api/ledger'
import { tmGet } from '@/api/tm'

const auth = useAuthStore()
const status = ref<LedgerStatus | null>(null)
const syncing = ref(false)
const message = ref('')
const loading = ref(false)
const history = ref<any[]>([])
const products = ref<string[]>([])
const selectedProducts = ref<string[]>([])
const productQuery = ref('')
const filteredProducts = computed(() => {
  const query = productQuery.value.trim().toLowerCase()
  return query ? products.value.filter(product => product.toLowerCase().includes(query)) : products.value
})

const formatTime = (value?: string) => value ? new Date(value).toLocaleString() : 'never'

const loadProducts = async () => {
  const response = await tmGet('/api/v1/master/products')
  if (!response.ok) throw new Error(`Products unavailable (HTTP ${response.status})`)
  const payload = await response.json()
  products.value = (Array.isArray(payload) ? payload : (payload.items || payload.data || []))
    .map((item: any) => item.code || item.productCode || item.name).filter(Boolean).sort()
}

const loadStatus = async () => {
  const response = await ledgerGet('/api/ext/ledger/status')
  if (!response.ok) throw new Error(`Local ledger status unavailable (HTTP ${response.status})`)
  status.value = await response.json() as LedgerStatus
}

const loadHistory = async () => {
  const response = await ledgerGet('/api/ext/ledger/sync-history?limit=20')
  if (!response.ok) throw new Error(`Sync history unavailable (HTTP ${response.status})`)
  const payload = await response.json()
  history.value = payload.data || []
}

const sync = async () => {
  if (!auth.can('canManageTasks') || syncing.value) return
  if (!selectedProducts.value.length) {
    message.value = 'Select at least one product; sync all products is disabled.'
    return
  }
  syncing.value = true
  message.value = ''
  try {
    const response = await ledgerPost('/api/ext/ledger/sync', { products: selectedProducts.value })
    const payload = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(payload.error || `Sync failed (HTTP ${response.status})`)
    message.value = `Synced ${payload.recordsSeen || 0} tasks`
    await Promise.all([loadStatus(), loadHistory()])
  } catch (err: unknown) {
    message.value = err instanceof Error ? err.message : String(err)
  } finally {
    syncing.value = false
  }
}

onMounted(async () => {
  loading.value = true
  try {
    await Promise.all([loadStatus(), loadHistory(), loadProducts()])
  } catch (err: unknown) {
    message.value = err instanceof Error ? err.message : String(err)
  } finally { loading.value = false }
})
</script>

<template>
  <section class="sync-page">
    <div class="page-head">
      <div>
        <h1>Ledger Sync</h1>
        <p>Refresh the local task snapshot from the ledger source.</p>
      </div>
      <button class="primary" :disabled="syncing" @click="sync">{{ syncing ? 'Syncing…' : 'Sync Now' }}</button>
    </div>
    <div class="card">
      <label>Products to sync</label>
      <input v-model="productQuery" class="product-search" type="search" placeholder="Search products…" />
      <div class="product-picker">
        <label v-for="product in filteredProducts" :key="product" class="product-option">
          <input v-model="selectedProducts" type="checkbox" :value="product" />
          <span>{{ product }}</span>
        </label>
        <div v-if="!filteredProducts.length" class="hint">No matching products.</div>
      </div>
      <div class="selection-summary">{{ selectedProducts.length }} product(s) selected</div>
      <p class="hint">Select one or more products. Syncing all products is intentionally disabled.</p>
      <div v-if="loading">Loading ledger status…</div>
      <template v-else-if="status">
        <div class="status-row"><strong>Status</strong><span>{{ status.status }}</span></div>
        <div class="status-row"><strong>Last successful sync</strong><span>{{ formatTime(status.lastSuccessfulSyncAt) }}</span></div>
        <div class="status-row"><strong>Latest task synced</strong><span>{{ formatTime(status.latestTaskSyncedAt) }}</span></div>
        <div class="status-row"><strong>Source reachable</strong><span>{{ status.sourceReachable === false ? 'No' : 'Yes' }}</span></div>
      </template>
      <p v-if="message" class="message">{{ message }}</p>
    </div>
    <div class="card history-card">
      <h2>Sync history</h2>
      <div v-if="!history.length" class="hint">No sync runs yet.</div>
      <div v-for="run in history" :key="run.id" class="history-row">
        <div><strong>{{ formatTime(run.startedAt) }}</strong><span :class="run.status === 'SUCCESS' ? 'ok' : 'failed'">{{ run.status }}</span></div>
        <div class="history-meta">Products: {{ (run.products || []).join(', ') || '—' }} · Seen: {{ run.recordsSeen }} · Changed: {{ run.recordsChanged }}</div>
        <div v-if="run.errorMessage" class="history-error">{{ run.errorMessage }}</div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.sync-page { max-width: 900px; margin: 0 auto; }
.page-head { display: flex; justify-content: space-between; align-items: center; gap: 16px; margin-bottom: 16px; }
h1 { margin: 0 0 4px; font-size: 1.45rem; }
p { margin: 0; color: #6b7280; }
.card { padding: 18px; background: #fff; border: var(--card-border, 1px solid #e5e7eb); border-radius: var(--card-radius, 8px); box-shadow: var(--card-shadow, 0 1px 2px rgba(0,0,0,.04)); }
.status-row { display: flex; justify-content: space-between; gap: 20px; padding: 10px 0; border-bottom: 1px solid #f3f4f6; }
.status-row:last-of-type { border-bottom: 0; }
.primary { border: 0; border-radius: var(--ctl-radius, 6px); padding: 9px 14px; color: white; background: #0d6efd; cursor: pointer; }
.primary:disabled { opacity: .65; cursor: wait; }
.product-search { display: block; width: 100%; margin-top: 8px; padding: 9px 10px; border: 1px solid #d1d5db; border-radius: var(--ctl-radius, 6px); box-sizing: border-box; }
.product-picker { display: grid; grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 6px 10px; max-height: 280px; overflow-y: auto; margin-top: 8px; padding: 8px; border: 1px solid #e5e7eb; border-radius: var(--ctl-radius, 6px); }
.product-option { display: flex; align-items: center; gap: 8px; min-width: 0; padding: 6px 8px; border-radius: 5px; cursor: pointer; }
.product-option:hover { background: #f3f4f6; }
.product-option span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.selection-summary { margin-top: 8px; font-size: .9rem; font-weight: 600; color: #374151; }
.hint { margin-top: 6px; font-size: .9rem; }
.message { margin-top: 14px; color: #374151; }
.history-card { margin-top: 16px; }
h2 { margin: 0 0 10px; font-size: 1.05rem; }
.history-row { padding: 10px 0; border-bottom: 1px solid #f3f4f6; }
.history-row:last-child { border-bottom: 0; }
.history-row strong { margin-right: 10px; }
.history-meta { margin-top: 4px; color: #6b7280; font-size: .85rem; }
.ok { color: #15803d; font-size: .8rem; font-weight: 600; }
.failed { color: #b91c1c; font-size: .8rem; font-weight: 600; }
.history-error { margin-top: 4px; color: #b91c1c; font-size: .82rem; }
</style>
