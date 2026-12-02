# Task-Viewer → Team App Refactor Plan — Overview

Status: **fase 0+1 selesai & terverifikasi live (2026-10-29)**; fase 2 berjalan.
Progress:
- Fase 0: ✅ semua kerja ter-commit (e8306dd dst) · ✅ nol password di source · ⬜ **rotasi password rajif di TM (manual — masih ada di git history)**
- Fase 1: ✅ server/ split + sessions + /api/session + requireAuth + worklog via cookie · ✅ systemd active · ✅ deploy.sh --rollback diuji live (1,6 dtk) · ✅ backup cron (retensi 14 hari) · ✅ POST /api/session live (200 + cookie HttpOnly)
- Fase 2 slice 1 (2026-10-29): ✅ TS gradual (tsconfig + vue-tsc lulus, typescript@5.9) + Pinia + vue-router hash + `src/api/session.ts` + auth store + LoginPage + route guard + session chip di header · ter-deploy (release 20261029-085726). Belum: api/tm.ts di-balik sesi, hapus actor bar/token localStorage, stores lain, /my, sidebar.
- Fase 2 slice 2 (2026-10-29, release 20261029-095712): ✅ proxy `/api/tm/*` (GET=token layanan server-side, POST=token pengguna sesi → audit = principal login; whitelist path) · ✅ **nol token di localStorage** (`task_token`/`task_actor`/`user_credentials`/`user-login` lenyap dari bundle) · ✅ actor bar dihapus — identitas = sesi login · ✅ worklog tanpa kredensial (cookie TM dari sesi) · ✅ gate `rajif` → `auth.can('canManageTasks')` (assign/AI/create/plan/sprint/sub-task) · ✅ `/api/service-token` dihapus (404). Verifikasi live: products+tasks via /api/tm 200, tanpa sesi 401, path non-whitelist 404, headless render login page.
- Fase 2 slice 3 (2026-10-29, release 20261029-102758): ✅ sidebar shell `layouts/AppLayout.vue` (menu difilter permission, kartu user + logout di bawah) menggantikan header/nav-tabs · ✅ URL per halaman: `/#/tasks|stats|users|plan|ai` (activePage = segmen route) + redirect `/` → `/tasks` + guard `#/plan` non-lead → `/tasks` · ✅ deep-link dua arah `/#/tasks/:id` buka modal (URL sinkron saat buka/tutup) · ✅ halaman `/#/my`: semua task assigned ke user (fetch per product via /api/tm) + kolom Plan minggu ini. Verifikasi CDP terotentikasi (cookie sesi diinjeksi): tasks page + sidebar lengkap, /my menampilkan task asli, deep-link modal terbuka; fresh tanpa cookie → login page (nav/sidebar nol). Belum: fase 3 (dekomposisi App.vue per halaman, WorklogPage, notifikasi assign/review).
- Layout standardisasi (2026-10-29, release 20261029-112303): token design di `src/assets/main.css` (`--card-radius:8px`, `--ctl-radius:6px`, `--line:#e5e7eb`, `--card-border`, `--card-shadow`) · sidebar jadi kartu terpisah (radius/border/shadow sama dengan konten, shell padding+gap 16px, brand1 baris, ikon menu dikunci 1 sumbu) · semua card (container/filters/modal/stat cards/uid-table/login/ai) seragam 8px + border #e5e7eb · semua kontrol (input/tombol) seragam 6px (mass-replace 4→6 di App/Users/Ai) · MyPage jadi satu card (head+table seumbu, ID nowrap, Plan center, kolom Blocker conditional, badge status pill netral kontras aman). Verifikasi screenshot CDP: sidebar & radius konsisten, /my seumbu.
Dokumen ini awalnya draft review; tidak ada kode yang diubah oleh dokumen ini.

Referensi desain KPI dan ledger delivery: [`docs/design/delivery-kpi-ledger.md`](design/delivery-kpi-ledger.md).

## 1. Visi & kenapa sekarang

Task-viewer berubah peran: dari **viewer pribadi rajif** menjadi **aplikasi kerja tim** — halaman login, navigasi proper (sidebar + URL), identitas per pengguna, dan fondasi untuk mengembangkan fitur tim (AI task, backlog, pencatatan KPI developer).

Pertumbuhan terakhir (quick actions, create-task, download-all, AI proposal) menambah ~1.000 baris ke `App.vue` yang kini 2.875 baris, dengan dua insiden yang memperlihatkan punggungnya mulai rapuh:

- **Kontrak backend berganti diam-diam** (`/assignments` strict-decode mulai menolak `actorUserID`) — request production gagal sebelum ada yang sadar; swagger doc di server juga stale.
- **Bug Vue boolean-attribute** menonaktifkan tombol Take/Dev Done selama satu deploy — di file 2.875 baris tanpa tipe, tidak ada peringatan.

## 2. Arsitektur peran — keputusan inti

**Menumpang apa yang sudah ada, membangun hanya yang baru:**

| Lapis | Sumber | Keterangan |
|---|---|---|
| **Auth / identitas** | TaskMgr (dipinjam) | Login page menerima username+password akun TaskMgr; proxy yang login ke TM, user tak pernah pegang token. Role/permissions dari `/auth/me` TM. Tidak ada user store paralel — TM = sumber kebenaran identitas. |
| **Data & action task** | TaskMgr API (dipinjam) | List/get/create, take, dev-done, assign, note, status, discussion, master data, worklog — semua lewat API TM seperti sekarang. Read list pakai token service (visibility tim penuh), mutasi pakai token user sendiri (audit benar) — perilaku terbukti hari ini, terpusat di server. |
| **Fitur tambahan & action baru** | **Backend kita sendiri** | Week-plan, tag sprint/blocker, user-name mapping, AI, dan semua fitur tim berikutnya (AI backlog, log KPI developer): endpoint `/api/ext/*` di server kita + tabel SQLite kita. TM tidak perlu diubah untuk satu pun dari ini. |

Konvensi namespace: **semua endpoint ekstensi baru WAJIB di bawah `/api/ext/`** (catch-all proxy ke TM tetap di bawah; ekstensi di-mount sebelumnya). Route lama (`/api/week-plan`, `/api/task-tags`, `/api/user-names`, `/api/worklog`, `/api/ai-*`, `/api/session`) dipertahankan agar tak memutus app yang berjalan — migrasi path bertahap, boleh nolong.

## 3. Kondisi saat ini (fakta)

| Aset | Kondisi | Masalah untuk jadi aplikasi tim |
|---|---|---|
| `src/App.vue` | 2.875 baris, semua fitur dalam satu file | Tak bisa tumbuh; edit bentrok; tanpa tipe |
| Auth | 2 lapis informal: token service rajif hardcoded untuk baca + login actor tersimpan di localStorage (password plaintext!) | Tidak ada login page, tidak ada sesi, identitas campur |
| Navigasi | Tab Tasks/Stats/Users/Plan di header | Tanpa URL, tanpa deep-link, tanpa guard role |
| `proxy.js` | 345 baris, 4 tanggung jawab campur | Sulit diuji; sesi & ekstensi harusnya di modul sendiri |
| State | ~14 key localStorage dibaca dari mana mana | Token/identitas tak boleh di localStorage |
| Test | 2 file, logika di-copy dari App.vue | Drift tanpa gagal |
| Deploy | rsync + pkill/nohup dance | Tanpa rollback, log tak terpusat |
| Data lokal | SQLite: user_names (60), tag sprint/blocker, week-plan | Tanpa backup; belum ada tabel sesi/ekstensi |
| Worklog | Scrape session+CSRF ke web UI TaskMgr | Brittle — isolasi, jangan tambah pola serupa |

## 4. End-state: aplikasi tim

Satu deployable (VPS Oracle :3004), Bun + Vue + Vite:

```
Login page (akun TM) ──→ App shell (sidebar) ──→ Pages
                                        ├── /my            "Hari Ini" — default setelah login
                                        ├── /tasks         Tasks (fitur existing, penuh)
                                        ├── /ai            AI: tambah task + backlog (roadmap F1–F2)
                                        ├── /log           Log aktivitas developer / KPI (roadmap F3–F4)
                                        ├── /stats         Stats
                                        ├── /plan          Weekly Plan
                                        └── /settings      Users mapping, AI config, dst.
```

(/team progress page = opsional, menyusul setelah log KPI ada — data yang sama bisa memberi makan halaman itu.)

### 4.1 Login & sesi (server-side, menumpang TM)

- `/login`: username + password → `POST /api/session`. Proxy login ke TM (`/api/v1/auth/login`), simpan di tabel `sessions` SQLite: token user, user object, permissions, cookie+CSRF TM (untuk worklog — password tidak pernah disimpan), plus token service dari env (`TM_SERVICE_USER/PASSWORD`).
- Cookie sesi httpOnly + SameSite → **token tak pernah menyentuh localStorage**. Expired → redirect `/login`.
- Menu & route guard dari permissions TM (`canManageTasks`, `isAdminOrLead`) + gate "rajif" lama → permission helper terpusat.
- Worklog pakai cookie TM dari sesi (lebih stabil daripada kirim password tiap request).

### 4.2 Navigasi & layout

- **Sidebar kiri** (collapse di mobile): menu per role, user info + logout di bawah, badge "new build" pindah ke sidebar.
- **URL bermakna**: deep-link `https://…/tasks/MelawaiProduct-BUG-123` buka task detail langsung — enak di-share.
- `/my` (halaman default): task assigned ke user + plan minggu ini — menyembuhkan "app ini rajif-centric".

### 4.3 Struktur kode target

```
task-viewer/
├── server/
│   ├── index.js               # composition: sessions + ext routes + catch-all proxy TM
│   ├── config.js              # TM_BASE, PORT, DB_PATH, TM_SERVICE_* dari env
│   ├── db.js                  # SQLite WAL: sessions + ext tables + meta lama
│   ├── auth.js                # /api/session, /api/logout, requireAuth middleware
│   └── routes/
│       ├── ext/               # KONVENSI: semua endpoint ekstensi baru di sini
│       │   ├── week-plan.js   # (migrasi dari /api/week-plan, bertahap)
│       │   ├── meta.js        # user-names, task-tags
│       │   ├── ai.js          # ai-test, ai-tasks, ai-backlog (F2)
│       │   ├── log.js         # activity log developer (F3–F4)
│       │   └── team.js        # (opsional, menyusul)
│       └── worklog.js         # scrape TM via cookie sesi (known-fragile, isolasi)
├── src/
│   ├── api/                   # types.ts (generated dari doc.json), tm.ts, ext.ts, session.ts
│   ├── stores/                # auth, tasks, filters, masters, meta, log (Pinia; persisted = filter saja)
│   ├── router/                # routes + guards
│   ├── layouts/               # AppLayout (sidebar), AuthLayout (login)
│   ├── pages/                 # LoginPage, MyPage, TasksPage, AiPage, LogPage, StatsPage, PlanPage, SettingsPage
│   ├── components/
│   │   ├── tasks/             # TaskTable, FilterBar, QuickActions, WorklogForm
│   │   ├── modals/            # TaskDetailModal, CreateTaskModal, AiTaskModal
│   │   └── shared/            # SearchablePicker (sekali, 3 pemakai), TsvExporter
│   └── utils/                 # dates, permissions (can() helper)
├── scripts/                   # gen-types.sh, check-contract.mjs
└── tests/                     # vitest — import logika asli, bukan copy
```

### 4.4 Keputusan teknis

| Keputusan | Pilihan | Alasan |
|---|---|---|
| Identitas & task API | Menumpang TaskMgr | Sumber kebenaran tunggal; nol sync; tim sudah punya akun |
| Fitur tambahan | Backend ekstensi sendiri (`/api/ext/*` + SQLite) | TM tak perlu diubah; iterasi cepat; isolasi risiko |
| Sesi | Server-side SQLite + httpOnly cookie | Token tak di localStorage; logout benar-benar menghapus |
| Baca vs tulis | Token service (env) untuk list; token user untuk mutasi | Perilaku terbukti, terpusat & terdokumentasi |
| Bahasa | TypeScript gradual | Tangkap drift kontrak & kelas bug `''`-boolean |
| State | Pinia (+ persisted hanya filter) | Satu rumah untuk state |
| Routing | vue-router + guards | Deep-link, role gate |
| API types | Generated dari doc.json | Kontrak TM = data, bukan tulisan tangan |
| Test | Vitest | Native Vite, bisa test store/component |
| Deploy | systemd + deploy.sh (releases + symlink + rollback) | Ganti pkill/nohup dance |
| DB | SQLite WAL + cron backup (retensi 14 hari) + tabel sessions | Skala tim kecil, nol operasi |
| Nama app | Boleh rename nanti (kosmetik) | Jangan ganggu deploy path saat refactor |

Screens/journey: semua layar hari ini tetap (Tasks, detail modal, Create, AI, Stats, Users, Plan, AI Settings) + baru: Login, `/my`, sidebar shell. Fitur lama identik; yang berubah punggungnya.

## 5. Build order refactor (fase 0–4)

Tiap fase berdiri sendiri dan berakhir deployable — tool tim tidak boleh lama rusak.

| Fase | Isi | Verifikasi | Estimasi (min ↔ recom) |
|---|---|---|---|
| **0. Amunisi** | Commit kerja AI yang menggantung; **rotasi password rajif** (ada di git history); kredensial service → env VPS | `grep -r` password lama kosong; working tree bersih | 2 ↔ 4 jam |
| **1. Server + sesi** | Split `server/` + konvensi `/api/ext/`; config env; tabel sessions; `/api/session`+`/logout`+`requireAuth` (per-route, catch-all TM dibiarkan); worklog pakai cookie sesi; systemd unit; deploy.sh + rollback; backup cron | `curl POST /api/session` → sesi jalan; `deploy.sh --rollback` <1 menit; app lama tetap jalan | 5 ↔ 9 jam |
| **2. App shell + fondasi** | TS + Pinia + router + generated types + api layer (`tm.ts` via sesi, `ext.ts`); LoginPage + AppLayout sidebar + guards + permission helper; stores dari App.vue tanpa ubah perilaku; `/my` page sederhana | `vue-tsc` lulus; login → redirect; halaman lama via URL; nol token di localStorage | 10 ↔ 18 jam |
| **3. Dekomposisi halaman** | App.vue → TasksPage + components; SearchablePicker & TsvExporter shared; `can()` ganti semua `username === 'rajif'`; test copy → import + vitest | App.vue < 150 baris; nol duplikasi; `bun run test` lulus | 8 ↔ 14 jam |
| **4. Guardrails** | GitHub Actions: typecheck + test + build per push; `check-contract.mjs` (diff doc.json vs pinned expectations) | CI merah saat kontrak TM drift | 2 ↔ 4 jam |

Total refactor: **min ≈ 27 ↔ recom ≈ 49 jam**. Backend-first: fase 1 kecil, risiko rendah, menghapus pitfall deploy — begitu deploy andal, fase 2–3 (file besar) bisa rilis berkali-kali dengan aman.

## 6. Roadmap fitur setelah refactor (prioritas terkonfirmasi)

Urutan yang diprioritaskan: **AI tambah task → AI buat backlog → pencatatan per developer untuk KPI**. Semua di layer ekstensi (`/api/ext/*`), tidak menyentuh TM.

### F1. AI tambah task (perluasan fitur AI existing)

- **Sekarang**: paste teks panjang → proxy AI → proposal daftar task → ceklis → create. Config AI di localStorage per-user.
- **Diteruskan**: (a) input pendek (1–2 kalimat) → 1 task langsung, tanpa modal proposal; (b) routing product/module lebih cerdas (AI pilih dari master data + defaultModuleCode; user tinggal konfirmasi); (c) AI config pindah dari localStorage ke `/api/ext/ai` per-user di server (aman, sinkron antar device); (d) dup-check: cek judul mirip via `/api/v1/search/tasks` sebelum create, tampilkan peringatan.
- Estimasi: 4 ↔ 8 jam.

### F2. AI buat backlog

- **Goal**: dari satu sumber (meeting notes panjang, thread chat, spec, daftar keluhan user) → draft backlog terstruktur untuk satu product/module: epics/themes → daftar task, bukan sekadar list datar.
- **Sketsa**: halaman `/ai` tab Backlog — pilih product/module → tempel sumber → AI generate (prompt terpisah dari F1: output berhirarki, saran typeCode/priority per task, saran urutan) → kurasi inline (edit/hapus/merge) → bulk create (task utama dulu, lalu sub-task dengan parentTaskID — hati constraint: sub-task tak boleh bersarang).
- **Dedupe**: sebelum create, cek tiap judul ke `/api/v1/search/tasks` (API TM sudah ada) + tampilkan kandidat mirip.
- Estimasi: 8 ↔ 14 jam.

### F3. Log aktivitas developer (dasar KPI)

- **Goal**: tiap developer mencatat aktivitas non-task yang selama ini tak terlihat: **dokumentasi yang dibuat, self-training yang dilakukan, sharing knowledge (session/onboarding/review), dan tipe lain yang menyusul**. Data ini yang nanti ditarik jadi report KPI.
- **Backend ekstensi** `/api/ext/log` + tabel `activity_log`: id, user (dari sesi — bukan input manual), type (`documentation | training | sharing | other`), title, description, date, duration_hours (opsional), link (opsional, mis. URL dokumen/video), created_at. CRUD + list per user + list semua (untuk lead).
- **Halaman `/log`**: form cepat (type, judul, tanggal default hari ini, link) + daftar milik sendiri (editable/hapus); view lead: semua anggota, filter per periode/type.
- Catatan: identitas dari sesi — tak bisa mencatat atas nama orang lain (audit rapi untuk KPI).
- Estimasi: 6 ↔ 10 jam.

### F4. Report KPI

- **Goal**: tarik data log (F3) + sinyal task TM → report per periode per developer.
- **Sketsa**: pilih periode (bulan/minggu) + anggota → ringkasan per type (berapa sesi dokumentasi, jam training, jumlah sharing) + detail baris; export TSV/XLSX. Sinyal task dari TM (task dev-done/QC-done pada periode, via list tasks + tanggal) sebagai kolom pelengkap — sumber kebenaran tetap TM untuk hal yang memang TM catat.
- Sinergi: export ini bisa langsung mengisi workbook performance review yang sudah ada (kebiasaan kerja: review KPI dari plan + timesheet).
- Estimasi: 5 ↔ 10 jam.

Backlog setelah F4 (belum dijanjikan, urut kemungkinan): halaman `/team` (progress tim dari data log + week-plan + task TM), notifikasi SSE, rename app.

**Prompts eksekusi tiap fitur** ditulis saat fondasi (fase 0–4) selesai — bentuknya mengikuti pola paste-ready prompt yang sama, dengan spek di atas sebagai input.

## 7. First slice (jalankan dulu)

Fase 0+1 — kecil, nol perubahan perilaku UI (login page baru datang di fase 2; selama itu app lama tetap dipakai):

1. Commit kerja AI yang menggantung (3 modified + 1 untracked) sebagai satu commit "feat: AI task proposal + settings".
2. Rotasi password rajif di TaskMgr.
3. Split `server/` + env config + tabel sessions + `/api/session`+`/logout`+`requireAuth` per-route (catch-all TM dibiarkan tanpa auth agar app lama tetap jalan).
4. Worklog: cookie+CSRF TM disimpan di sesi saat login; `/api/worklog` pakai cookie sesi — password berhenti dikirim tiap request.
5. VPS: `.env`, systemd unit, deploy.sh (+`--rollback`), cron backup SQLite.
6. Deploy via jalur baru, verifikasi semua halaman app lama tetap jalan.

Acceptance: (a) nol password di source/repo; (b) `systemctl status task-viewer` active; (c) `deploy.sh --rollback` berfungsi; (d) backup harian bertambah; (e) `curl -X POST /api/session` dengan kredensial valid menghasilkan sesi.

### Paste-ready prompt — First Slice (fase 0+1)

> Kerjakan first-slice refactor task-viewer (repo task-mgr-mgr, app task-viewer/, Vue3+Vite+Bun, proxy bun+express, deploy Oracle VPS `oracle` user ubuntu path /home/ubuntu/task-viewer port 3004). Baca docs/refactor-plan.md bagian 7. Konsep arsitektur: auth & task API menumpang TaskMgr (dipinjam), fitur tambahan = backend ekstensi sendiri di bawah /api/ext/*. Urutan: (1) commit semua working-tree changes yang menggantung (fitur AI: proxy.js, src/App.vue, README.md, src/AiSettingsPage.vue) satu commit "feat: AI task proposal + settings" tanpa mengubah isinya. (2) Tambah route POST /api/session: terima {username,password}, login ke $TM_BASE/api/v1/auth/login, simpan di tabel sessions SQLite baru (id, user JSON, permissions JSON, token, tokenExpiresAt, taskmgrCookie, taskmgrCsrf, createdAt) dengan cookie httpOnly SameSite=Lax; GET /api/session (user aktif), POST /api/logout (hapus baris); middleware requireAuth dipasang per-route kecuali catch-all proxy TM (app lama harus tetap jalan tanpa login). (3) Simpan Set-Cookie TM (taskmgn_session/csrf) di sesi; refactor /api/worklog terima {taskId,description,date,hours} tanpa username/password, ambil cookie dari sesi aktif (pertahankan fallback body lama sementara). (4) Split proxy.js → server/: index.js, config.js (TM_BASE, PORT, DB_PATH, TM_SERVICE_USER, TM_SERVICE_PASSWORD dari env), db.js (WAL + CREATE TABLE sessions), routes/ext/week-plan.js, routes/ext/meta.js (user-names+task-tags), routes/ext/ai.js, routes/worklog.js — path API lama dipertahankan, perilaku identik; catch-all proxy TM di paling bawah. (5) VPS: .env (TM_BASE + kredensial service), systemd unit task-viewer.service (EnvironmentFile=.env, Restart=always, ExecStart bun server/index.js), matikan nohup lama, enable+start. (6) deploy.sh: build lokal → rsync --delete --exclude data/ --exclude .env ke releases/<ts>/ → symlink current → systemctl restart → health check; --rollback balik ke release sebelumnya. (7) cron backup harian sqlite3 .backup retensi 14 hari. (8) Verifikasi semua halaman app lama tetap jalan + login session flow via curl. Commit per langkah, push origin/main, deploy final :3004, verifikasi live. Password rajif lama hanya via env di VPS, jangan ditulis di source.

### Paste-ready prompt — Fase 2 (app shell + login page)

> Bangun app shell task-viewer (baca docs/refactor-plan.md bagian 4): (1) TS gradual + pinia + vue-router + vitest + openapi-typescript; generate src/api/types.ts dari doc.json (scripts/gen-types.sh). (2) src/api/session.ts + auth store: login via POST /api/session, restore via GET /api/session saat reload, logout; route guard: belum login → /login. (3) LoginPage (AuthLayout) + AppLayout sidebar: menu /my /tasks /ai /log /stats /plan /settings (item /log dan /team boleh disembunyikan sampai fiturnya ada), user info + logout di bawah, new-build badge di sidebar; menu difilter permissions TM (canManageTasks, isAdminOrLead; gate rajif lama → permission helper). (4) Semua fetch TM lewat api/tm.ts di-balik sesi (server pegang token); ekstensi lewat api/ext.ts; hapus token rajif hardcoded dan actor bar dari UI. (5) /my page: task assigned ke user + plan minggu ini. (6) Filters/tasks/masters/meta pindah ke Pinia stores tanpa ubah perilaku; deep-link /tasks/:id buka detail modal. Acceptance: vue-tsc lulus, bun test, build, semua fitur lama identik via login sendiri, nol token di localStorage.

## 8. Risiko & mitigasi

| Risiko | Mitigasi |
|---|---|
| Visibility per-user TM berbeda dari token service | Model dual-token mempertahankan perilaku terbukti: baca list pakai token service; keputusan baca per-user = keputusan terpisah nanti |
| Tool tim rusak saat refactor | Tiap fase berakhir deployable; fase besar (2,3) rilis terpisah |
| Password lama di git history | Rotasi di TM membuatnya mati; repo private |
| Worklog scrape patah | Terisolasi + sekarang pakai sesi (lebih stabil) |
| Kontrak TM drift lagi | check-contract.mjs fase 4; sementara manual tiap rilis |
| Fitur ekstensi tumbuh tanpa aturan | Konvensi `/api/ext/*` + modul per fitur di server/routes/ext/ |
| Log KPI kehilangan kepercayaan (dicatat asal) | Identitas dari sesi (tak bisa atas nama orang lain); field minimal + link bukti opsional; review lead di view /log |

Smoke checklist tiap rilis: **headless render test** (Chrome `--dump-dom` profile bersih — load `/` = login page tampil & nav-tabs tasks nol; tanpa ini bug root-component tanpa router-view lolos) → login → /my → tasks load → filter → detail → Take → Dev Done → Assign → Note → New Task → Sub-task → Download All → Export → Worklog (via sesi) → AI → Stats → Users → Plan → logout → login ulang → reload tab lain (sesi persist).

## 9. Di luar scope

- Mengubah backend TaskMgr (kontrak mengikat apa adanya; swagger stale = issue backend, laporkan ke pemiliknya)
- User system paralel (register/reset password sendiri) — identitas tetap menumpang TM
- Fitur baru selama fase 0–4 berjalan, kecuali perbaikan produksi (kecuali `/my` yang kecil dan menandai arah)
- SSO/LDAP, multi-tenant, notifikasi WhatsApp (backlog)
