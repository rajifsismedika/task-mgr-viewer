import { mkdir, readFile } from 'fs/promises'
import { spawn } from 'child_process'
import { join } from 'path'
import { fileURLToPath } from 'url'
import { config } from '../config.js'

const here = fileURLToPath(new URL('.', import.meta.url))
const script = join(here, 'generate_leave_documents.py')

export async function generateLeaveDocuments(data) {
  await mkdir(config.leaveStorageDir, { recursive: true })
  const output = join(config.leaveStorageDir, `leave-${data.id}.pdf`)
  const child = spawn(config.pythonBin, [script, config.leaveTemplatePath, output, JSON.stringify(data)], { stdio: ['ignore', 'pipe', 'pipe'] })
  let stderr = ''; child.stderr.on('data', b => { stderr += b })
  const code = await new Promise(resolve => child.on('close', resolve))
  if (code !== 0) throw new Error(stderr || 'Gagal membuat dokumen cuti')
  return output
}

export async function submitToDocuseal(pdfPath, data) {
  if (!config.docusealApiKey || !config.docusealApiBase) return null
  const pdf = (await readFile(pdfPath)).toString('base64')
  const response = await fetch(`${config.docusealApiBase}/submissions/pdf`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Auth-Token': config.docusealApiKey },
    body: JSON.stringify({ name: `Form Cuti SIM #${data.id}`, send_email: true, documents: [{ name: `Form Cuti SIM #${data.id}.pdf`, file: pdf }], submitters: [
      { name: data.employeeName, role: 'Karyawan Cuti', email: data.employeeEmail },
      { name: data.replacementName, role: 'Karyawan Pengganti', email: data.replacementEmail },
      { name: data.supervisorName, role: 'Atasan', email: data.supervisorEmail },
    ], order: 'preserved', external_id: `leave-${data.id}` }),
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) {
    const detail = body.message || body.error || `DocuSeal HTTP ${response.status}`
    if (response.status === 404 && /Pro Edition/i.test(detail)) {
      throw new Error('DocuSeal PDF submission membutuhkan Pro Edition. PDF lokal sudah dibuat, tetapi belum dikirim ke DocuSeal.')
    }
    throw new Error(detail)
  }
  return body
}
