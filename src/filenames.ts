import { today } from './clinic.ts'
import type { Report } from './reports.ts'
import type { Receipt } from './billing.ts'
import type { CarePlan } from './carePlans.ts'

export type OfficeDocument = Report | Receipt | CarePlan

export type DocumentRequest = OfficeDocument | { kind: 'record'; id: string }

export function documentKind(item: DocumentRequest) {
  if ('kind' in item) return 'record'
  if ('number' in item) return 'receipt'
  if ('recordedOn' in item) return 'care-plan'
  return 'report'
}

export const receiptNumber = (id: number) => String(id).padStart(4, '0')

export function documentName(item: DocumentRequest) {
  if ('kind' in item) {
    const suffix = /^[0-9a-f]{32}$/.test(item.id)
      ? '_' + item.id.slice(0, 8)
      : ''
    return 'Prontuario_' + today() + suffix + '.pdf'
  }
  if ('recordedOn' in item)
    return `PEI_${item.recordedOn}_v${item.version}_${item.id.slice(0, 8)}.pdf`
  return 'number' in item
    ? 'Recibo_' + receiptNumber(item.number) + '.pdf'
    : 'Relatorio_' +
        (item.content
          ? item.recipient.normalize('NFD').replace(/[\u0300-\u036f]/g, '') +
            '_'
          : '') +
        item.start +
        '_' +
        item.end +
        '_v' +
        item.version +
        '_' +
        item.id.slice(0, 8) +
        '.pdf'
}
