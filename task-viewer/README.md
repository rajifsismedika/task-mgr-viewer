# Task Tree Viewer

A lightweight Vue 3 application built to recursively visualize and filter machine-to-machine task data from the Sismedika Task Manager API (`https://taskmanager.minipc.sismedika.biz.id/`).

## Features

- **Recursive Tree Visualization**: Renders tasks and their children in a nested tree view using `parentTaskID`.
- **Status Filtering**: Multi-select toggle filters for all lifecycle states (`REPORTED`, `IN_DEV`, `DEV_DONE`, `QA_IN_PROGRESS`, `QA_DONE`, `QC_IN_PROGRESS`, `QC_DONE`).
- **Product Filtering**: Dynamically extracts unique `productCode` values from the loaded payload for scoped filtering.
- **Persistent Preferences**: Filters are saved to `localStorage` and automatically restored across page reloads.
- **Deep Linking**: Task IDs directly link to the corresponding issue in the Task Manager platform.
- **Assignments**: Displays an indicator when a task is assigned or taken (`assigneeUserID`, `preAssignedUserID`, or `takenByUserID`).
- **Pagination Support**: Automatically loops and fetches all task pages up to the system's hard cap (`pageSize=100`) until `total` is reached.
- **CORS Bypass Proxy**: Includes a lightweight Express proxy to handle API requests locally and bypass browser CORS restrictions.

## Tech Stack

- Vue 3 (Composition API, `<script setup>`)
- Vite
- Express (for local CORS proxying)
- `http-proxy-middleware`

## Setup & Running Locally

The app uses `npm-run-all` to spin up both the Vite dev server and the Express proxy simultaneously.

1. **Install dependencies**:
   ```bash
   bun install
   ```

2. **Start the environment**:
   ```bash
   bun run dev
   ```

3. **Access the application**:
   - The UI will be available at: http://localhost:5176/
   - The proxy will run silently on: http://localhost:3001/

## Architecture Notes

### CORS Strategy
The Sismedika API does not allow cross-origin requests directly from web browsers running on `localhost`. To bypass this, the Vue application makes its network calls to the local proxy (`http://localhost:3001/api/...`), which then transparently streams the requests to the live `taskmanager.minipc.sismedika.biz.id` server, appending the necessary `Access-Control-Allow-Origin: *` headers upon return.

### State & Authentication
Authentication relies on the REST-client JWT flow against `/api/v1/auth/login`. Once received, the token is held in `localStorage` under the key `task_token` to persist active sessions.

### Data Model Handling
The dataset is loaded linearly and transformed locally via a computed property. The application maps every loaded task by its `id` / `taskID` and subsequently routes any task possessing a `parentTaskID` into the `children` array of its designated root task. Rendering evaluates depth infinitely via a single reactive loop.

## AI Agent / Contribution Guide

If you are an AI assistant opening this repository to make modifications:

1. **Frontend (`src/App.vue`)**
   - The UI is a single-file component (Vue 3 Composition API).
   - The task list array comes from `fetchTasks()`. It automatically paginates up to the `total` reported by the API.
   - The recursive tree hierarchy logic is located in the `taskTree` computed property.
   - Filtering (Product/Status) is applied directly inside `taskTree` before the roots are returned.
   - Authentication tokens (`task_token`) and filter preferences (`task_hidden_statuses`, `task_selected_product`) are saved in `localStorage`.

2. **Proxy (`proxy.js`)**
   - We use `http-proxy-middleware` strictly as a pass-through layer to strip/bypass CORS.
   - The proxy receives requests at `/api/v1/...` and sends them verbatim to `https://taskmanager.minipc.sismedika.biz.id/api/v1/...`.
   - **Do not parse JSON bodies** (e.g., `app.use(express.json())`) before the proxy middleware. The proxy handles the raw stream automatically; parsing it early breaks the proxy's body forwarding.

3. **Scripts (`package.json`)**
   - Use `bun run dev` to start both the Vite frontend (`:5176`) and the proxy (`:3001`) simultaneously via `npm-run-all`.

## AI Task Builder (tempel teks panjang → task)

Fitur untuk mengubah satu teks panjang (meeting note, spek, chat, thread tiket)
menjadi draft task, direview dulu, baru dibuat di TaskManager.

**Alurnya**

1. Tab **⚙ AI** (halaman baru `src/AiSettingsPage.vue`): isi *Base URL*
   (OpenAI-compatible, diakhiri `/v1`), *API Key*, *Model* → **Simpan**.
   Config disimpan per user di localStorage, kunci
   `task_ai_config_<username>`.
2. Tab **Tasks** → tombol **✨ AI Tasks** (khusus rajif, sejajar ＋ New Task) →
   pilih **kandidat product** (multi-select; kosongkan = semua product) →
   tempel teks → **Generate** (atau pakai tab **Manual** untuk Gemini web:
   copy prompt → paste JSON hasilnya).
3. Frontend mengirim `{ text, config, products }` ke **`POST /api/ai-tasks`**
   di proxy (`products` = kandidat terpilih saja); proxy-lah yang memanggil
   `POST <baseUrl>/chat/completions` (key tidak pernah masuk bundle dan tidak
   pernah sampai ke TaskMgr).
4. Hasilnya muncul sebagai daftar draft: boleh dicentang, diedit judul /
   deskripsi / priority / severity / type, plus **dropdown Product per baris**
   (AI hanya memilih dari kandidat; kalau tidak yakin dikosongkan → pilih
   manual) dan **dropdown Module per baris** (terisi otomatis dari product,
   module aktif pertama milik product tsb — `MasterProduct` tidak punya
   `defaultModuleCode` — dan bisa dipilih ulang sebelum Approve).
5. **Approve & Create** → tiap baris yang dicentang di-`POST /api/v1/tasks`
   memakai token actor (👤 bar). Gagal per baris ditampilkan verbatim dan
   tidak membatalkan baris lain; setelah selesai, daftar task ikut direfresh.

**Batasan yang dijaga server-side (`proxy.js`)**

- Priority di-clamp ke `URGENT/HIGH/NORMAL/LOW` (memang tidak ada MEDIUM);
  severity/type yang tidak dikenal dibuang; `productCode` hanya diterima kalau
  ada di daftar product yang dikirim klien.
- Respons model diparsing longgar (code fence/prosa di sekitar JSON ditangani),
  maksimal 15 task, teks 20–60.000 karakter, timeout 120 detik.
- `GET /models` dipakai untuk tombol *Test koneksi*; kalau endpoint itu tidak
  ada, proxy jatuh ke chat kecil 1 token.
- Route `/api/ai-*` harus tetap berada **di atas** middleware proxy catch-all.

**Verifikasi**

```bash
bun run build                                  # compile Vue (wajib)
bun test                                       # test harness yang sudah ada
bun ~/.hermes/cache/scratch/test_ai_proxy.mjs  # uji /api/ai-tasks + /api/ai-test dengan stub model (15 assert)
```

Catatan: jalur create-as-actor sengaja tidak diuji otomatis ke TaskMgr
produksi. Kalau proxy dijalankan di VPS, isi Base URL yang bisa diakses dari
VPS itu, bukan dari browser.