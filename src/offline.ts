import type { Clinic } from './clinic'
import type { DocumentRequest } from './filenames'
import { exportClinic, renderDocument, renderMedicalRecord } from './documents'
import regular from './fonts/Manrope-450.ttf?inline'
import bold from './fonts/Manrope-700.ttf?inline'

const fonts = {
  regular: regular.slice(regular.indexOf(',') + 1),
  bold: bold.slice(bold.indexOf(',') + 1),
}
export async function offlineFile(data: Clinic, item?: DocumentRequest) {
  const bytes = await (item
    ? 'kind' in item
      ? renderMedicalRecord(data, item.id, fonts)
      : renderDocument(item, fonts)
    : exportClinic(data, fonts))
  return new Blob([Uint8Array.from(bytes).buffer], {
    type: item ? 'application/pdf' : 'application/zip',
  })
}

export async function simulatePdf(
  source: Blob,
  info: { code: string; name: string; crfa: string; date: string },
) {
  const { prepareSignaturePdf } = await import('./signaturePage')
  const bytes = await prepareSignaturePdf(
    new Uint8Array(await source.arrayBuffer()),
    fonts,
    { ...info, demo: true },
  )
  return new Blob([Uint8Array.from(bytes).buffer], { type: 'application/pdf' })
}
