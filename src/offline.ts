import type { Clinic } from './clinic'
import type { OfficeDocument } from './filenames'
import { exportClinic, renderDocument } from './documents'
import regular from './fonts/Manrope-450.ttf?inline'
import bold from './fonts/Manrope-700.ttf?inline'

const fonts = {
  regular: regular.slice(regular.indexOf(',') + 1),
  bold: bold.slice(bold.indexOf(',') + 1),
}
export async function offlineFile(data: Clinic, item?: OfficeDocument) {
  const bytes = await (item
    ? renderDocument(item, fonts)
    : exportClinic(data, fonts))
  return new Blob([Uint8Array.from(bytes).buffer], {
    type: item ? 'application/pdf' : 'application/zip',
  })
}
