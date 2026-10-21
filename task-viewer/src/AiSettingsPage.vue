<script setup>
import { ref, onMounted, watch } from 'vue'

const props = defineProps({
  username: { type: String, default: '' },
})

const DEFAULT_BASE = 'http://127.0.0.1:20128/v1'

const form = ref({ baseUrl: DEFAULT_BASE, apiKey: '', model: '' })
const showKey = ref(false)
const busy = ref(false)
const msg = ref('')
const models = ref([])

const storageKey = () => `task_ai_config_${props.username || 'anon'}`

const load = () => {
  form.value = { baseUrl: DEFAULT_BASE, apiKey: '', model: '' }
  models.value = []
  msg.value = ''
  try {
    const raw = JSON.parse(localStorage.getItem(storageKey()) || 'null')
    if (raw && typeof raw === 'object') form.value = { ...form.value, ...raw }
  } catch { /* corrupt entry — start from defaults */ }
}

const save = () => {
  localStorage.setItem(storageKey(), JSON.stringify({
    baseUrl: form.value.baseUrl.trim(),
    apiKey: form.value.apiKey.trim(),
    model: form.value.model.trim(),
  }))
  msg.value = `✓ Tersimpan untuk user "${props.username || 'anon'}" di browser ini`
}

const test = async () => {
  if (busy.value) return
  busy.value = true
  msg.value = ''
  models.value = []
  try {
    const res = await fetch('/api/ai-test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        config: {
          baseUrl: form.value.baseUrl.trim(),
          apiKey: form.value.apiKey.trim(),
          model: form.value.model.trim(),
        },
      }),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`)
    models.value = data.models || []
    msg.value = data.via === 'models'
      ? `✓ Terhubung — ${data.count} model tersedia di endpoint itu`
      : '✓ Terhubung (endpoint /models tidak tersedia, dicek lewat chat kecil)'
  } catch (e) {
    msg.value = e.message
  } finally {
    busy.value = false
  }
}

const pickModel = (m) => { form.value.model = m }

onMounted(load)
watch(() => props.username, load)
</script>

<template>
  <div class="page">
    <div class="page-header">
      <h2>AI Task Builder — Model Setting</h2>
      <span class="page-subtitle">disimpan per user di localStorage browser ini (kunci: task_ai_config_{{ username || 'anon' }})</span>
    </div>

    <div class="ai-card">
      <div class="ai-field">
        <label>Base URL <span class="ai-dim">OpenAI-compatible, diakhiri /v1</span></label>
        <input v-model="form.baseUrl" type="text" placeholder="http://127.0.0.1:20128/v1" class="ai-input" />
      </div>

      <div class="ai-field">
        <label>API Key</label>
        <span class="ai-key-row">
          <input v-model="form.apiKey" :type="showKey ? 'text' : 'password'" placeholder="sk-… / token router kamu" class="ai-input" autocomplete="off" />
          <button type="button" class="ai-mini-btn" @click="showKey = !showKey">{{ showKey ? 'Sembunyikan' : 'Tampilkan' }}</button>
        </span>
      </div>

      <div class="ai-field">
        <label>Model</label>
        <input v-model="form.model" type="text" placeholder="nama model di router itu, mis. qwen3-coder / gpt-5-mini" class="ai-input" />
        <div v-if="models.length" class="ai-models">
          <button v-for="m in models" :key="m" type="button" class="ai-model-chip"
                  :class="{ active: form.model === m }" @click="pickModel(m)">{{ m }}</button>
        </div>
      </div>

      <div class="ai-actions">
        <button type="button" class="ai-save-btn" @click="save">💾 Simpan</button>
        <button type="button" class="ai-test-btn" :disabled="busy" @click="test">{{ busy ? 'Menguji…' : '🔌 Test koneksi' }}</button>
        <span v-if="msg" class="ai-msg" :class="{ ok: msg.startsWith('✓'), err: !msg.startsWith('✓') }">{{ msg }}</span>
      </div>

      <div class="ai-help">
        <p><b>Pakainya:</b> tab <b>Tasks</b> → tombol <b>✨ AI Tasks</b> → tempel teks panjang → Generate → centang &amp; edit hasilnya → <b>Approve</b> baru task dibuat di TaskManager.</p>
        <p><b>Keamanan:</b> key tidak pernah masuk bundle frontend dan tidak pernah dikirim ke TaskManager. Frontend mengirim config ini ke <code>/api/ai-tasks</code> di proxy, dan proxy-lah yang memanggil model. Simpan key di browser ini saja.</p>
        <p><b>Catatan:</b> proxy jalan di mesin mana pun (lokal/VPS) — pastikan Base URL yang diisi bisa diakses dari mesin tempat proxy berjalan, bukan cuma dari browser kamu.</p>
      </div>
    </div>
  </div>
</template>

<style scoped>
.page { padding: 10px 0; }
.ai-card {
  max-width: 760px;
  background: white;
  border: 1px solid #e5e7eb;
  border-radius: 8px;
  padding: 18px;
}
.ai-field { margin-bottom: 14px; }
.ai-field label { display: block; font-size: 0.82rem; font-weight: 600; color: #374151; margin-bottom: 5px; }
.ai-dim { font-weight: 400; color: #9ca3af; }
.ai-input {
  width: 100%;
  padding: 7px 10px;
  border: 1px solid #d1d5db;
  border-radius: 4px;
  font-size: 0.88rem;
  box-sizing: border-box;
}
.ai-input:focus { outline: none; border-color: #3b82f6; box-shadow: 0 0 0 2px rgba(59,130,246,0.15); }
.ai-key-row { display: flex; gap: 8px; }
.ai-mini-btn {
  border: 1px solid #d1d5db; background: #f9fafb; border-radius: 4px;
  font-size: 0.75rem; padding: 0 10px; cursor: pointer; white-space: nowrap; color: #4b5563;
}
.ai-mini-btn:hover { border-color: #2563eb; color: #2563eb; }
.ai-models { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 7px; max-height: 140px; overflow-y: auto; }
.ai-model-chip {
  border: 1px solid #d1d5db; background: #f9fafb; border-radius: 999px;
  font-size: 0.72rem; padding: 3px 9px; cursor: pointer; font-family: monospace; color: #374151;
}
.ai-model-chip:hover { border-color: #2563eb; color: #2563eb; }
.ai-model-chip.active { background: #2563eb; border-color: #2563eb; color: white; }
.ai-actions { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin-top: 4px; }
.ai-save-btn, .ai-test-btn {
  padding: 7px 14px; border-radius: 4px; font-size: 0.85rem; font-weight: 500; cursor: pointer;
}
.ai-save-btn { background: #2563eb; border: 1px solid #2563eb; color: white; }
.ai-save-btn:hover { background: #1d4ed8; }
.ai-test-btn { background: white; border: 1px solid #d1d5db; color: #374151; }
.ai-test-btn:hover:not(:disabled) { border-color: #2563eb; color: #2563eb; }
.ai-test-btn:disabled { opacity: 0.6; cursor: wait; }
.ai-msg { font-size: 0.8rem; }
.ai-msg.ok { color: #16a34a; }
.ai-msg.err { color: #dc2626; word-break: break-word; }
.ai-help { margin-top: 16px; border-top: 1px dashed #e5e7eb; padding-top: 12px; font-size: 0.8rem; color: #6b7280; line-height: 1.55; }
.ai-help p { margin: 6px 0; }
.ai-help code { background: #f3f4f6; padding: 1px 4px; border-radius: 3px; }
</style>
