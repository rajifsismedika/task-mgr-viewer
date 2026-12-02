export type LedgerStatus = {
  status: string
  lastSuccessfulSyncAt?: string
  latestTaskSyncedAt?: string
  lastAttemptAt?: string
  sourceReachable?: boolean
  stale?: boolean
}

export const ledgerGet = (path: string) => fetch(path)

export const ledgerPost = (path: string, body?: unknown) => fetch(path, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body ?? {}),
})

export const ledgerTasks = async (products: string[] = []) => {
  const query = products.map(product => `product=${encodeURIComponent(product)}`).join('&')
  const response = await ledgerGet(`/api/ext/ledger/tasks${query ? `?${query}` : ''}`)
  if (!response.ok) throw new Error(`Local ledger unavailable (HTTP ${response.status})`)
  const payload = await response.json()
  return Array.isArray(payload) ? payload : (payload.data || payload.items || [])
}
