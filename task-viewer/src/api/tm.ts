// Proksi TaskMgr (fase 2 slice 2): semua panggilan API TM lewat /api/tm/*
// di server — GET pakai token layanan, POST pakai token pengguna sesi
// (audit = principal yang login). Browser tidak memegang token apa pun.
export const tmGet = (path: string) => fetch('/api/tm' + path)

export const tmPost = (path: string, body?: unknown) =>
  fetch('/api/tm' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body ?? {}),
  })

// Base URL web TaskManager untuk link "Open in TaskManager" (satu sumber).
export const TM_WEB_BASE = 'https://taskmanager.apps.sismedika.com'
export const tmTaskUrl = (taskId: string) => `${TM_WEB_BASE}/tasks/${encodeURIComponent(taskId)}`
