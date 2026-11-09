import './assets/main.css'

import { createApp } from 'vue'
import { createPinia } from 'pinia'
import Root from './Root.vue'
import { router } from './router'

// Root HARUS shell router-view — App.vue adalah route component, bukan root
// (kalau App yang di-mount langsung, LoginPage tak pernah tampil walau guard
// sudah redirect).
const app = createApp(Root)
app.use(createPinia())
app.use(router)

// Tunggu navigasi pertama (guard restore sesi dulu) sebelum render —
// pengguna belum login tidak pernah melihat app.
router.isReady().then(() => app.mount('#app'))
