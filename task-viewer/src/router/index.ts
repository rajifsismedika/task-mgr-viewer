import { createRouter, createWebHashHistory } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import LoginPage from '@/pages/LoginPage.vue'
import AppLayout from '@/layouts/AppLayout.vue'
import MyPage from '@/pages/MyPage.vue'
import WorklogAiPage from '@/pages/WorklogAiPage.vue'
import SyncPage from '@/pages/SyncPage.vue'
import LeavePage from '@/pages/LeavePage.vue'
import App from '@/App.vue'

// Hash mode: tanpa ubah server config (catch-all proxy TM menangkap path
// apa pun yang bukan /api — deep-link via hash aman).
// Slice 3: URL per halaman (/#/tasks, /#/my, /#/stats, …) + deep-link
// /#/tasks/:id membuka detail modal.
export const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/login', name: 'login', component: LoginPage },
    {
      path: '/',
      component: AppLayout,
      meta: { requiresAuth: true },
      children: [
        { path: '', redirect: '/tasks' },
        { path: 'my', name: 'my', component: MyPage },
        { path: 'worklog-ai', name: 'worklog-ai', component: WorklogAiPage },
        { path: 'sync', name: 'sync', component: SyncPage, meta: { requiresCanManageTasks: true } },
        { path: 'leave', name: 'leave', component: LeavePage },
        {
          path: ':tab(tasks|stats|users|plan|ai)/:id?',
          name: 'app',
          component: App,
        },
      ],
    },
    { path: '/:pathMatch(.*)*', redirect: '/tasks' },
  ],
})

router.beforeEach(async (to) => {
  const auth = useAuthStore()
  if (to.name === 'login') {
    await auth.restore()
    return auth.user ? '/tasks' : true // sudah login → langsung ke app
  }
  await auth.restore() // sekali per load; 401 → user null
  if (!auth.user) {
    return { name: 'login', query: { redirect: to.fullPath === '/' ? undefined : to.fullPath } }
  }
  // Weekly Plan hanya untuk lead (gate rajif lama → permission TM)
  if ((to.params.tab === 'plan' || to.name === 'sync') && !auth.can('canManageTasks')) return '/tasks'
  return true
})
