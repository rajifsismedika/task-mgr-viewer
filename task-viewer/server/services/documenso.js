import { readFile } from 'fs/promises'
import { config } from '../config.js'

const authHeaders = () => ({ Authorization: config.documensoApiToken })

export async function submitToDocumenso(pdfPath, data) {
  if (!config.documensoApiToken) return null
  const form = new FormData()
  const payload = {
    type: 'DOCUMENT', title: `Form Cuti SIM #${data.id}`, externalId: `leave-${data.id}`,
    recipients: [
      { email: data.employeeEmail, name: data.employeeName, role: 'SIGNER', signingOrder: 1, fields: [
        { identifier: 0, type: 'SIGNATURE', page: 1, positionX: 12, positionY: 82, width: 25, height: 6 },
      ] },
      { email: data.replacementEmail, name: data.replacementName, role: 'SIGNER', signingOrder: 2, fields: [
        { identifier: 0, type: 'SIGNATURE', page: 2, positionX: 38, positionY: 82, width: 25, height: 6 },
      ] },
    ], meta: { signingOrder: 'SEQUENTIAL', subject: `Tanda tangan Form Cuti #${data.id}`, message: 'Mohon tandatangani dokumen cuti.' },
  }
  form.append('payload', JSON.stringify(payload))
  form.append('files', new Blob([await readFile(pdfPath)], { type: 'application/pdf' }), `form-cuti-${data.id}.pdf`)
  const created = await fetch(`${config.documensoApiBase}/envelope/create`, { method: 'POST', headers: authHeaders(), body: form })
  const body = await created.json().catch(() => ({}))
  if (!created.ok) throw new Error(body.message || body.error || `Documenso create HTTP ${created.status}`)
  const envelopeId = body.id || body.envelopeId || body.documentId
  if (!envelopeId) throw new Error('Documenso tidak mengembalikan envelope ID')
  const distributed = await fetch(`${config.documensoApiBase}/envelope/distribute`, { method: 'POST', headers: { ...authHeaders(), 'Content-Type': 'application/json' }, body: JSON.stringify({ envelopeId }) })
  const sent = await distributed.json().catch(() => ({}))
  if (!distributed.ok) throw new Error(sent.message || sent.error || `Documenso distribute HTTP ${distributed.status}`)
  return { ...sent, id: envelopeId, url: `${config.documensoApiBase.replace(/\/api\/v2$/, '')}/envelope/${envelopeId}` }
}
