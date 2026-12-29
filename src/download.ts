import { type Clinic, today } from './clinic'
import { RequestFailure } from './storage'
import { documentKind, documentName, type DocumentRequest } from './filenames'
export async function downloadFile(
  data: Clinic,
  revision: number | null,
  item?: DocumentRequest,
) {
  let blob: Blob
  if (revision !== null) {
    const path = item
      ? 'documents/' + documentKind(item) + '/' + encodeURIComponent(item.id)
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
  saveBlob(blob, item ? documentName(item) : 'Consultorio_' + today() + '.zip')
}

export function saveBlob(
  blob: Blob,
  name: string,
  parent: HTMLElement = document.body,
) {
  const a = document.createElement('a')
  const url = URL.createObjectURL(blob)
  a.href = url
  a.download = name
  parent.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}
