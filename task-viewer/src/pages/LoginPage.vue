<script setup lang="ts">
import { ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'

const auth = useAuthStore()
const route = useRoute()
const router = useRouter()

const username = ref('')
const password = ref('')

const submit = async () => {
  if (!username.value.trim() || !password.value) return
  const ok = await auth.login(username.value.trim(), password.value)
  if (ok) {
    const redirect = typeof route.query.redirect === 'string' ? route.query.redirect : '/'
    router.replace(redirect || '/')
  }
}
</script>

<template>
  <div class="login-wrap">
    <form class="login-card" @submit.prevent="submit">
      <h1 class="login-title">Task Tree Viewer</h1>
      <p class="login-sub">Masuk dengan akun Task Manager kamu.</p>

      <label class="login-label">Username</label>
      <input v-model="username" type="text" class="login-input" autocomplete="username"
             placeholder="username TaskMgr" :disabled="auth.busy" autofocus />

      <label class="login-label">Password</label>
      <input v-model="password" type="password" class="login-input" autocomplete="current-password"
             placeholder="password" :disabled="auth.busy" @keydown.enter="submit" />

      <button type="submit" class="login-btn" :disabled="auth.busy || !username.trim() || !password">
        {{ auth.busy ? 'Masuk…' : 'Login' }}
      </button>

      <p v-if="auth.error" class="login-error">{{ auth.error }}</p>
    </form>
  </div>
</template>

<style scoped>
.login-wrap {
  min-height: calc(100vh - 40px);
  display: flex;
  align-items: center;
  justify-content: center;
}
.login-card {
  width: min(360px, 92vw);
  background: #fff;
  border: var(--card-border, 1px solid #e5e7eb);
  border-radius: var(--card-radius, 8px);
  padding: 28px 26px;
  box-shadow: 0 4px 18px rgba(0, 0, 0, 0.06);
}
.login-title { margin: 0 0 4px; font-size: 1.25rem; }
.login-sub { margin: 0 0 18px; font-size: 0.85rem; color: #6b7280; }
.login-label { display: block; font-size: 0.78rem; font-weight: 600; color: #374151; margin: 12px 0 4px; }
.login-input {
  width: 100%;
  box-sizing: border-box;
  padding: 9px 10px;
  border: 1px solid #d1d5db;
  border-radius: 6px;
  font-size: 0.9rem;
}
.login-input:focus { outline: 2px solid #93c5fd; border-color: #60a5fa; }
.login-btn {
  width: 100%;
  margin-top: 18px;
  padding: 10px;
  border: 0;
  border-radius: 6px;
  background: #2563eb;
  color: #fff;
  font-size: 0.92rem;
  font-weight: 600;
  cursor: pointer;
}
.login-btn:hover:not(:disabled) { background: #1d4ed8; }
.login-btn:disabled { opacity: 0.55; cursor: default; }
.login-error {
  margin: 12px 0 0;
  font-size: 0.8rem;
  color: #b91c1c;
  text-align: center;
}
</style>
