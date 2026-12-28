import type { Report } from './reports.ts'
import type { Receipt } from './billing.ts'

export const receiptNumber = (id: number) => String(id).padStart(4, '0')

export function documentName(item: Report | Receipt) {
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
