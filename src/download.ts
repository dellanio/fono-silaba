import { type Clinic, today } from './clinic'
import type { Report } from './reports'
import type { Receipt } from './billing'
import { RequestFailure } from './storage'
import { documentName } from './filenames'
export async function downloadFile(
  data: Clinic,
  revision: number | null,
  item?: Receipt | Report,
) {
  let blob: Blob
  if (revision !== null) {
    const path = item
      ? 'documents/' +
        ('number' in item ? 'receipt' : 'report') +
        '/' +
        encodeURIComponent(item.id)
      : 'export'
    const res = await fetch('/api/' + path, {
      headers: { 'X-Fono-Revision': String(revision) },
    })
    if (!res.ok)
      throw new RequestFailure(
        (await res.json()).error || 'Arquivo indisponível.',
        res.status,
      )
    blob = await res.blob()
  } else if (import.meta.env.MODE === 'portable' || import.meta.env.DEV) {
    const { offlineFile } = await import('./offline')
    blob = await offlineFile(data, item)
  } else {
    throw new Error('Entre no consultório para baixar documentos.')
  }
  const a = document.createElement('a')
  const url = URL.createObjectURL(blob)
  a.href = url
  a.download = item ? documentName(item) : 'Consultorio_' + today() + '.zip'
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}
