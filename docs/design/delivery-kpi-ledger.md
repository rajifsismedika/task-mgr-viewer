# Delivery & KPI Ledger

Status: Intended design — not implemented

Dokumen ini adalah referensi bersama untuk merencanakan, mencatat, dan mengevaluasi delivery tim developer. Dokumen ini menjadi dasar untuk plan implementasi, desain data, eksekusi fitur, dan pembahasan KPI bulanan, kuartalan, serta tahunan.

## 1. Tujuan

Membangun ledger lokal yang dapat menjawab secara konsisten:

- Apa yang direncanakan pada sprint mingguan?
- Apa yang ditambahkan setelah sprint dimulai, terutama bugfix?
- Siapa yang mengerjakan task, dan kapan ownership berpindah?
- Berapa banyak pekerjaan yang selesai dari sisi developer?
- Mengapa task terlihat sedikit tetapi memiliki kompleksitas atau dampak besar?
- Berapa banyak pekerjaan yang carry-over, dirework, atau berubah scope?
- Apa kewajiban belajar, mengajar, mentoring, dan dokumentasi setiap developer?
- Bagaimana seluruh fakta tersebut diringkas untuk laporan bulanan, kuartalan, dan tahunan?

TaskManager tetap menjadi source of truth untuk task dan mutation. Ledger ini adalah read model dan audit layer milik tim, sehingga histori dan snapshot tidak hilang ketika TaskManager down atau hanya menyimpan kondisi terakhir.

## 2. Prinsip desain

1. Jangan menghitung KPI dari current state saja. Gunakan snapshot dan event history.
2. Jangan memakai jumlah task sebagai KPI utama. Task count hanya konteks.
3. Bedakan planned work, unplanned work, reassignment, rework, dan carry-over.
4. Simpan estimasi awal dan kompleksitas aktual secara terpisah.
5. Jangan menebak alasan reassign atau waktu kejadian yang tidak diberikan sumber.
6. Data yang tidak tersedia harus diberi confidence/quality marker, bukan diperlakukan sebagai fakta presisi.
7. TaskManager down tidak boleh menghilangkan kemampuan membaca data dan membuat laporan dari data terakhir yang berhasil disinkronkan.
8. Mutation ke TaskManager harus fail-closed sampai outbox dan conflict handling benar-benar tersedia.
9. Learning dan teaching adalah planned work dengan deadline, evidence, reviewer, dan reminder; bukan catatan informal.
10. KPI individu harus dipakai dengan konteks complexity, impact, rework, support, dan growth work; bukan ranking berdasarkan throughput mentah.

## 3. Ruang lingkup

### In scope

- Sprint mingguan dan snapshot scope.
- Local read model task dan assignment.
- Assignment/ownership history.
- Status dan lifecycle event yang dapat diamati.
- Planned vs unplanned work.
- Complexity, impact, confidence, dan re-estimation.
- Carry-over, reassignment, scope expansion, dan rework.
- Monthly/quarterly/yearly reporting.
- Learning, teaching, mentoring, knowledge sharing, dan documentation obligations.
- Sync health, stale data, dan data quality.

### Out of scope untuk fase awal

- Menggantikan TaskManager sebagai sistem mutation utama.
- Mengukur kinerja QA secara penuh; tools ini fokus pada tim developer.
- Scoring otomatis yang menjadi satu-satunya dasar evaluasi individu.
- Menebak alasan reassignment atau QA return yang tidak ada di source.
- Menyamakan jam Odoo dengan complexity point.
- Offline mutation tanpa idempotency dan conflict resolution.

## 4. Istilah dan lifecycle developer

### Sprint

Periode planning mingguan. Scope awal harus dapat difinalkan/snapshot sehingga perubahan setelah sprint dimulai dapat dibedakan dari komitmen awal.

### Developer completion

Untuk tools developer, completion utama adalah task mencapai `DEV_DONE`. Status setelah itu dapat menunggu proses QA di tool lain. Status `IN_DEV` tidak otomatis berarti task sedang dikerjakan pertama kali karena task dapat kembali ke `IN_DEV` setelah QA.

### Work categories

- `PLANNED`: sudah masuk scope sprint saat snapshot dibuat.
- `UNPLANNED_BUGFIX`: masuk setelah sprint berjalan karena bugfix.
- `CAPACITY_FILL`: ditambahkan karena developer memiliki kapasitas kosong.
- `REASSIGNED`: ownership berpindah, bukan otomatis kegagalan planning.
- `CARRY_OVER`: belum selesai dan dibawa ke sprint berikutnya.
- `REWORK`: kembali dikerjakan setelah sebelumnya mencapai `DEV_DONE`, bila event yang tersedia mendukung deteksi.

## 5. Model data konseptual

Implementasi awal dapat memakai SQLite yang sudah digunakan Task Viewer. Tabel berikut adalah logical model, bukan migration final.

### 5.1 Sprint dan scope

```text
sprints
- id
- name
- start_at
- end_at
- status                 -- DRAFT / ACTIVE / FINALIZED / CLOSED
- created_by
- finalized_at
- created_at
```

```text
sprint_tasks
- sprint_id
- task_id
- initial_assignee_id
- initial_status
- planning_category      -- PLANNED / UNPLANNED_BUGFIX / CAPACITY_FILL
- initial_complexity
- initial_impact
- target_at
- added_at
- removed_at
- removal_reason
- source
```

Snapshot scope tidak boleh diubah tanpa histori. Jika ada perubahan, buat event atau catat perubahan scope dengan waktu dan alasan.

### 5.2 Task snapshot

```text
tasks_snapshot
- task_id
- title
- product_code
- module_code
- status
- priority
- severity
- current_assignee_id
- source_created_at
- source_updated_at
- synced_at
- raw_payload
```

`raw_payload` membantu rekonsiliasi ketika kontrak API berubah, tetapi field ter-normalisasi tetap menjadi dasar query laporan.

### 5.3 Assignment dan ownership

```text
task_ownership_periods
- id
- task_id
- assignee_id
- started_at
- ended_at
- source                 -- TM_HISTORY / CHANGE_DETECTION / LOCAL_ACTION
- confidence
```

```text
task_assignment_events
- id
- task_id
- from_assignee_id
- to_assignee_id
- changed_by
- occurred_at
- detected_at
- reason                 -- INITIAL_PLANNING / BUGFIX / CAPACITY_AVAILABLE /
                           SKILL_MATCH / BLOCKED / REBALANCING / UNKNOWN
- source
- confidence
```

Jika TaskManager tidak memberikan assignment history, perubahan antar-snapshot dicatat sebagai `CHANGE_DETECTION`; `detected_at` tidak boleh dipresentasikan sebagai waktu pasti perubahan.

### 5.4 Event dan assessment

```text
task_events
- id
- task_id
- event_type             -- CREATED / STATUS_CHANGED / ASSIGNEE_CHANGED /
                           PRIORITY_CHANGED / DUE_DATE_CHANGED /
                           DEV_DONE / REOPENED / OTHER
- from_value
- to_value
- actor_id
- source_occurred_at
- detected_at
- confidence
- deduplication_key
- raw_payload
```

```text
task_assessments
- id
- task_id
- phase                  -- PLANNING / IN_DEV / DEV_DONE / POST_REVIEW
- complexity             -- S / M / L / XL
- impact                 -- LOW / MEDIUM / HIGH / CROSS_MODULE
- confidence             -- LOW / MEDIUM / HIGH
- reason
- notes
- assessed_by
- assessed_at
```

Estimasi awal tidak boleh ditimpa. Jika task berubah dari `M` menjadi `XL`, simpan dua assessment dan alasan perubahan, misalnya `HIDDEN_DEPENDENCY`, `LEGACY_BEHAVIOR`, `DATA_MIGRATION`, `INTEGRATION_ISSUE`, atau `REQUIREMENT_CHANGE`.

### 5.5 Growth obligations

```text
growth_commitments
- id
- developer_id
- type                   -- LEARNING / TEACHING / MENTORING /
                           KNOWLEDGE_SHARING / DOCUMENTATION
- title
- description
- period_type            -- MONTHLY / QUARTERLY
- period_start
- period_end
- target_definition
- status                 -- PLANNED / IN_PROGRESS / COMPLETED /
                           DEFERRED / WAIVED / OVERDUE
- created_by
- created_at
- completed_at
```

```text
growth_evidence
- id
- commitment_id
- evidence_type
- url_or_reference
- notes
- submitted_by
- submitted_at
- reviewed_by
- reviewed_at
- review_status
```

Perubahan commitment harus memiliki histori: created, changed, started, evidence submitted, reviewed, completed, deferred, waived. `DEFERRED` wajib memiliki alasan dan periode pengganti.

### 5.6 Sync dan kualitas data

```text
sync_runs
- id
- started_at
- finished_at
- status                 -- SUCCESS / PARTIAL / FAILED
- records_seen
- records_changed
- error_message
- source_reachable
```

Setiap layar/report harus dapat menunjukkan `last_successful_sync_at`, status stale, dan batas waktu data yang dapat dipercaya.

## 6. Complexity dan impact

Nilai awal dibuat sederhana saat planning:

```text
S = 1 point
M = 3 points
L = 5 points
XL = 8 points
```

Mapping ini hanya alat agregasi workload, bukan nilai manusia. Laporan harus selalu menampilkan task dan konteksnya, bukan hanya total point.

Gunakan dua dimensi:

- Complexity: effort teknis, ketidakpastian, debugging difficulty.
- Impact: jumlah modul/produk terdampak, risiko regresi, user/proses terdampak, kebutuhan koordinasi.

Tiga angka harus dipisahkan:

- `planned_points`: nilai initial assessment pada sprint snapshot.
- `final_points`: assessment terakhir yang disepakati.
- `scope_expansion`: selisih final terhadap initial, dengan alasan.

Odoo timesheet adalah konteks effort, bukan pengganti complexity. Timesheet dapat dikorelasikan dengan points, tetapi tidak boleh otomatis mengubah jam menjadi KPI atau bobot.

## 7. KPI dan laporan

### 7.1 Planning reliability

- planned task count dan planned points
- planned completion rate ke `DEV_DONE`
- carry-over count dan points
- unplanned bugfix count dan points
- capacity-fill work
- scope added/removed setelah sprint dimulai
- scope expansion akibat re-estimation

### 7.2 Delivery

- completed task count dan final points
- median/average developer cycle time sampai `DEV_DONE`
- on-time developer completion
- overdue at developer completion
- WIP dan ownership period

### 7.3 Flow dan collaboration

- reassigned-in dan reassigned-out
- jumlah ownership period per task
- task yang dikerjakan lebih dari satu developer
- alasan reassignment jika tersedia
- blocked duration jika tersedia
- support/pairing/design review bila dicatat

### 7.4 Rework dan stability

- task `DEV_DONE` lalu kembali dikerjakan jika event mendukung
- reopen/rework count dan duration
- perubahan priority/due date
- QA-return signal dengan confidence yang jelas

Jangan menyimpulkan QA return hanya dari `IN_DEV`. Indikator terkuat adalah event seperti `IN_DEV → DEV_DONE → IN_DEV`; jika event tidak tersedia, laporan harus menyatakan `not measurable from source`.

### 7.5 Learning dan teaching

- commitment wajib per role dan periode
- completion rate
- overdue/deferred count
- evidence submitted dan reviewed
- mentoring/teaching sessions
- feedback atau impact bila tersedia

Developer dan Senior Developer boleh memiliki default expectation berbeda, tetapi target harus dapat dikonfigurasi dan memiliki kapasitas yang realistis. Growth work tidak boleh dianggap waktu gratis di luar delivery.

### 7.6 Bentuk laporan

Satu ledger harus dapat menghasilkan beberapa view tanpa mengubah data dasar:

- monthly report
- quarterly report
- yearly trend
- per developer
- per product/module
- per sprint
- planned vs unplanned
- workload dan capacity
- growth obligations

Contoh ringkasan per developer:

```text
Developer: <name>
Period: <period>

Planning:
- planned tasks / points
- unplanned bugfix tasks / points
- carry-over tasks / points

Delivery:
- completed to DEV_DONE
- final points delivered
- median cycle time
- reassigned in / out
- rework signal

Complexity:
- initial points
- final points
- scope expansion
- L/XL task count

Growth:
- learning completed / required
- teaching completed / required
- overdue/deferred
- evidence status

Context:
- Odoo hours, jika tersedia
- catatan impact/high-complexity
- data quality/staleness
```

## 8. Reminder dan operating rhythm

### Mingguan

- Finalize sprint scope.
- Catat initial assignee, complexity, impact, dan target.
- Review task tambahan sebagai `UNPLANNED_BUGFIX` atau `CAPACITY_FILL`.
- Catat alasan reassignment saat dilakukan melalui aplikasi.
- Review carry-over dan workload balancing.

### Bulanan

- Reminder obligation pada awal periode, H-14, H-7, H-3, dan overdue.
- Rajif review planned vs unplanned dan re-estimation.
- Developer mengisi evidence learning/teaching.
- Tutup atau defer commitment dengan alasan.
- Generate monthly report dari ledger.

### Kuartalan/tahunan

- Bekukan periode dan tandai koreksi sebagai adjustment, bukan edit diam-diam.
- Review tren delivery, scope expansion, rework, reassignment, dan growth.
- Gunakan hasil sebagai bahan evaluasi dengan konteks, bukan single score.

## 9. Roadmap implementasi

### Phase 1 — Durable read model

Acceptance criteria:

- Task dan current assignment tersimpan lokal.
- Sync dapat retry dan mencatat `sync_runs`.
- UI menunjukkan last successful sync dan stale warning.
- Filtering tersedia berdasarkan assignee, product, module, status, priority, creator, dan periode.
- Task tetap dapat dibaca saat upstream down.

### Phase 2 — Sprint ledger

Acceptance criteria:

- Sprint mingguan dapat dibuat dan difinalkan.
- Scope snapshot tidak hilang.
- Task tambahan diklasifikasikan planned/unplanned.
- Carry-over dan scope changes dapat dilaporkan.

### Phase 3 — Event, assignment, dan assessment history

Acceptance criteria:

- Assignment/ownership intervals tersimpan.
- Change detection menghasilkan event deduplicated.
- Initial dan final assessment tersimpan terpisah.
- Confidence dan source timestamp ditampilkan.

### Phase 4 — Growth obligations

Acceptance criteria:

- Template expectation per role.
- Commitment bulanan/kuartalan per developer.
- Reminder dashboard.
- Evidence dan review status.
- Deferred/waived history.

### Phase 5 — Reports

Acceptance criteria:

- Monthly, quarterly, yearly filters memakai ledger yang sama.
- Report per developer, team, sprint, product/module.
- Planned, unplanned, final complexity, delivery, rework, dan growth dapat dipisahkan.
- Export dapat dipakai untuk review manajer.

### Phase 6 — Controlled mutations (opsional)

Hanya dilakukan setelah read model stabil. Memerlukan outbox, idempotency key, retry policy, conflict handling, dan status confirmed/rejected. Jangan mengklaim local mutation berhasil sebelum TaskManager mengonfirmasinya.

## 10. Decision register

| # | Keputusan | Rationale |
|---|---|---|
| 1 | Sprint adalah periode mingguan | Sesuai kebiasaan planning tim saat ini. |
| 2 | Tidak membuat `/assigned-to-me` sebagai fondasi KPI | Filter assignee/flexible query lebih berguna untuk tim 7 orang dan lead. |
| 3 | TaskManager tetap source of truth untuk task mutation | Menghindari dua sistem yang sama-sama dianggap authoritative. |
| 4 | Local database menjadi durable read model dan history ledger | Membuat pembacaan dan analitik tetap tersedia saat upstream down. |
| 5 | `DEV_DONE` adalah developer completion boundary | QA memiliki tool sendiri; KPI developer tidak mengklaim delivery QA. |
| 6 | `IN_DEV` tidak dipakai sendirian untuk menyimpulkan pekerjaan aktif | Status dapat bertahan atau muncul kembali setelah QA return. |
| 7 | Task count bukan KPI utama | Kompleksitas, impact, rework, dan task size berbeda. |
| 8 | Initial dan final complexity disimpan terpisah | Kompleksitas sering baru diketahui saat eksekusi. |
| 9 | Learning/teaching adalah planned work dengan reminder dan evidence | Kewajiban harus terlihat dan tidak boleh hilang dari laporan. |
| 10 | Belum ada single automatic score | Skor tunggal berisiko mendorong perilaku yang salah dan tidak adil. |

## 11. Open questions sebelum implementasi laporan formal

| Pertanyaan | Default yang direkomendasikan |
|---|---|
| Kapan sprint scope difinalkan? | Awal minggu sebelum pekerjaan dianggap berjalan. |
| Siapa yang boleh mengubah scope snapshot? | Team lead; perubahan wajib meninggalkan event dan alasan. |
| Apakah size wajib untuk semua task? | Ya, S default untuk task kecil; L/XL wajib assessment lebih jelas. |
| Siapa menyetujui final complexity? | Developer pelaksana dan team lead, bila ada perubahan material. |
| Apakah KPI dipakai untuk evaluasi formal? | Perlakukan sebagai decision gate; jangan mengunci scoring sebelum 1–2 bulan data tervalidasi. |
| Bagaimana task tanpa history upstream diperlakukan? | Gunakan change detection dengan confidence rendah/terukur. |
| Bagaimana Odoo dihubungkan? | Reference/link task jika tersedia; tampilkan sebagai context, bukan bobot otomatis. |
| Berapa kewajiban Developer/Senior Developer? | Default configurable per role; final quota harus disepakati sebelum modul growth aktif. |

## 12. Discovery hasil pengecekan

Pengecekan dilakukan terhadap source code lokal dan endpoint production `https://taskmanager.apps.sismedika.com`.

### Fakta terverifikasi dari repository

- Weekly Plan frontend sudah menormalkan tanggal yang dipilih ke hari Senin.
- Weekly Plan saat ini membaca/menulis `/api/week-plan` dan backend masih menyimpan data di `week_plan_entries`.
- Task list saat ini mengambil data per product melalui pagination `pageSize=100` dan `page`, serta berhenti berdasarkan jumlah item/`total`.
- Field task yang terlihat dan relevan untuk discovery meliputi `taskID`, `status`, `assigneeUserID`, `preAssignedUserID`, `takenByUserID`, `reportedAt`, `takenAt`, `devDoneAt`, `qaTakenAt`, `qaDoneAt`, `qcDoneAt`, `updatedAt`, `parentTaskID`, product, dan title.
- Status yang digunakan UI developer meliputi `REPORTED`, `IN_DEV`, `DEV_DONE`, `QA_IN_PROGRESS`, `QA_DONE`, `QC_IN_PROGRESS`, `QC_DONE`, `HOLD`, dan `DELETED`.
- Aplikasi lokal sudah membedakan route extension dan proxy TaskManager; route ledger sudah ditempatkan sebelum catch-all proxy dan dilindungi session auth.

### Fakta terverifikasi dari endpoint production

- `GET /api/v1/auth/login` merespons `405` dengan `Allow: POST`; endpoint login tersedia sebagai POST.
- `GET /api/v1/master/products`, `GET /api/v1/master/users`, dan `GET /api/v1/tasks?pageSize=1&page=1` merespons `401` dengan error `missing bearer token`.
- Endpoint baru dapat dijangkau melalui HTTPS; pengecekan ini tidak mengirim credential atau melakukan mutation.
- Dokumentasi Swagger tersedia di `/swagger/index.html` dan spesifikasi publik tersedia di `/openapi.yaml`.
- OpenAPI mendokumentasikan `GET /api/v1/latest-tasks` dengan filter `updatedAfter` dan `updatedBefore`; ini memungkinkan incremental sync tanpa mengambil seluruh task setiap kali.
- `GET /api/v1/tasks` dan `/api/v1/latest-tasks` mendukung filter `status`, `product`, `module`, `type`, `severity`, `priority`, `complexity`, `tag`, `stage`, `assigneeUserID`, `onHold`, `includeArchived`, `search`, serta pagination `page`/`pageSize`.
- OpenAPI mendokumentasikan mutation assignment di `POST /api/v1/tasks/{id}/assignments`, tetapi tidak mendokumentasikan endpoint read-history atau assignment-history.
- OpenAPI mendokumentasikan discussion dan cached worklogs, tetapi tidak menunjukkan endpoint immutable lifecycle/audit history.
- Path dokumentasi umum `/swagger.json`, `/openapi.json`, `/api-docs`, `/docs`, dan `/api/v1/docs` merespons `404`; path canonical yang ditemukan adalah `/swagger/index.html` → `/openapi.yaml`.

### Hal yang belum dapat diverifikasi tanpa credential atau akses API yang sesuai

- Apakah tersedia endpoint task history/status history.
- Apakah assignment history, actor, dan alasan reassignment tersedia.
- Apakah `updatedAt` dapat dipakai untuk incremental sync.
- Apakah API mendukung `includeArchived`, filter tanggal, cursor, atau endpoint deleted/unassigned.
- Bentuk response lengkap, total pagination, dan batas rate/timeout production.
- Apakah ada endpoint resmi untuk sprint/plan di TaskManager.
- Mapping TaskManager task ID ke Odoo timesheet.

Kesimpulan discovery: Senin sudah dikunci sebagai awal sprint. Implementasi berikutnya sebaiknya memanfaatkan pagination task yang sudah terbukti ada, tetapi sync/history contract masih harus diuji dengan session/service token yang authorized sebelum KPI history dijanjikan presisi.

## 13. Definition of Done untuk desain ini

- Tim menyetujui definisi sprint, planned/unplanned, developer completion, dan carry-over.
- API TaskManager diaudit untuk history, timestamps, actor, dan pagination/incremental sync.
- Odoo linkage dan batas kualitas datanya diketahui.
- Schema logical model diterjemahkan menjadi migration dan repository contract.
- Minimal satu sprint direkam sebagai pilot.
- Report pilot direview bersama Rajif dan manajer.
- Formula KPI formal baru dikunci setelah pilot menunjukkan data yang masuk akal.
