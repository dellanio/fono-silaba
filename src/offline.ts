import type { Clinic } from './clinic'
import type { Report } from './reports'
import type { Receipt } from './billing'
import { exportClinic, renderReceipt, renderReport } from './documents'
import regular from './fonts/Manrope-450.ttf?inline'
import bold from './fonts/Manrope-700.ttf?inline'

const fonts = {
  regular: regular.slice(regular.indexOf(',') + 1),
  bold: bold.slice(bold.indexOf(',') + 1),
}
export async function offlineFile(data: Clinic, item?: Receipt | Report) {
  const bytes = await (!item
    ? exportClinic(data, fonts)
    : 'number' in item
      ? renderReceipt(item, fonts)
      : renderReport(item, fonts))
  return new Blob([Uint8Array.from(bytes).buffer], {
    type: item ? 'application/pdf' : 'application/zip',
  })
}
