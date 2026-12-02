<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { ledgerGet } from '@/api/ledger'
import { useRoute, useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'

const auth = useAuthStore()
const route = useRoute()
const router = useRouter()
const ledgerStatus = ref('checking')
const ledgerStatusLabel = ref('Checking TaskManager…')
let statusTimer: ReturnType<typeof setInterval> | undefined
const checkLedgerStatus = async () => {
  try {
    const res = await ledgerGet('/api/ext/ledger/status')
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const data = await res.json()
    ledgerStatus.value = data.sourceReachable ? 'online' : 'offline'
    ledgerStatusLabel.value = data.sourceReachable ? 'TaskManager online' : `TaskManager offline · snapshot ${data.lastSuccessfulSyncAt ? new Date(data.lastSuccessfulSyncAt).toLocaleString() : 'never'}`
  } catch {
    ledgerStatus.value = 'offline'
    ledgerStatusLabel.value = 'TaskManager unavailable'
  }
}
onMounted(() => { checkLedgerStatus(); statusTimer = setInterval(checkLedgerStatus, 60000) })
onUnmounted(() => { if (statusTimer) clearInterval(statusTimer) })

const current = computed(() => String(route.params.tab || route.name || ''))
const items = computed(() => {
  const base = [
    { tab: 'my', icon: '🏠', label: 'My', to: '/my' },
    { tab: 'tasks', icon: '📋', label: 'Tasks', to: '/tasks' },
    { tab: 'stats', icon: '📊', label: 'Stats', to: '/stats' },
    { tab: 'users', icon: '👥', label: 'Users', to: '/users' },
    { tab: 'worklog-ai', icon: '🤖', label: 'Worklog AI', to: '/worklog-ai' },
    { tab: 'leave', icon: '🌴', label: 'Cuti', to: '/leave' },
    ...(auth.can('canManageTasks') ? [{ tab: 'sync', icon: '🔄', label: 'Ledger Sync', to: '/sync' }] : []),
    { tab: 'ai', icon: '⚙', label: 'AI Setting', to: '/ai' },
  ]
  if (auth.can('canManageTasks')) {
    base.splice(5, 0, { tab: 'plan', icon: '🗓', label: 'Weekly Plan', to: '/plan' })
  }
  return base
})

const logout = async () => {
  await auth.logout()
  router.push('/login')
}
</script>

<template>
  <div class="shell">
    <header class="topbar">
      <nav class="top-menu" aria-label="Main navigation">
        <router-link
          v-for="it in items"
          :key="it.tab"
          :to="it.to"
          class="top-link"
          :class="{ active: current === it.tab }"
        >
          <span class="top-ico" aria-hidden="true">{{ it.icon }}</span>
          <span class="top-txt">{{ it.label }}</span>
        </router-link>
      </nav>
      <div class="top-foot">
        <div class="tm-status" :class="`tm-${ledgerStatus}`" :title="ledgerStatusLabel">● {{ auth.offline ? 'Offline login' : ledgerStatusLabel }}</div>
        <div class="top-user" :title="auth.user?.username">👤 {{ auth.user?.displayName || auth.user?.username }}</div>
        <button class="top-logout" @click="logout" title="Akhiri sesi aplikasi">⏻ Keluar</button>
      </div>
    </header>
    <main class="shell-main">
      <router-view />
    </main>
  </div>
</template>

<style scoped>
.shell {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 10px;
  min-height: 100vh;
  box-sizing: border-box;
}
.topbar {
  width: 100%;
  min-height: 48px;
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 4px 6px;
  background: #ffffff;
  border: 1px solid #dee2e6;
  border-radius: var(--card-radius, 8px);
  box-sizing: border-box;
}
.top-menu {
  display: flex;
  align-items: center;
  gap: 2px;
  min-width: 0;
  flex: 0 1 auto;
  overflow-x: auto;
}
.top-link {
  display: inline-flex;
  align-items: center;
  flex: 0 0 auto;
  padding: 7px 10px;
  border-radius: var(--ctl-radius, 6px);
  color: #0d6efd;
  text-decoration: none;
  font-size: 0.88rem;
  white-space: nowrap;
}
.top-link:hover { background: #e9f2ff; }
.top-link.active { background: #0d6efd; color: #ffffff; font-weight: 500; }
.top-ico {
  display: inline-block;
  width: 1.4em;
  margin-right: 5px;
  text-align: center;
  flex-shrink: 0;
}
.top-txt { white-space: nowrap; }
.top-foot {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 8px;
  padding-left: 8px;
  border-left: 1px solid var(--line, #e5e7eb);
}
.tm-status { max-width: 190px; font-size: 0.75rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tm-online { color: #15803d; }
.tm-offline { color: #b91c1c; }
.tm-checking { color: #a16207; }
.top-user {
  max-width: 160px;
  font-size: 0.82rem;
  color: #6b7280;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.top-logout {
  background: #ffffff;
  border: 1px solid var(--line, #e5e7eb);
  color: #374151;
  border-radius: var(--ctl-radius, 6px);
  padding: 7px 8px;
  font-size: 0.84rem;
  cursor: pointer;
  white-space: nowrap;
}
.top-logout:hover { background: #f3f4f6; }
.shell-main { flex: 1; min-width: 0; }

@media (max-width: 760px) {
  .shell { padding: 10px; gap: 10px; }
  .topbar { flex-wrap: nowrap; }
  .top-menu { flex: 1 1 auto; min-width: 0; }
  .top-foot { flex: 0 0 auto; border-left: 0; padding-left: 0; margin-left: 0; }
  .top-user { display: none; }
}
</style>
