import fontkit from '@pdf-lib/fontkit'
import { PDFDocument, rgb } from 'pdf-lib'

type Fonts = { regular: Uint8Array | string; bold: Uint8Array | string }
type CopyInfo = {
  demo: boolean
  code: string
  name: string
  crfa: string
  date: string
}

const color = (hex: number) =>
  rgb((hex >> 16) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255)
const timeZone = 'America/Sao_Paulo'
const instant =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/

// A faixa identifica a cópia. A assinatura, quando houver, é aplicada depois.
export async function prepareSignaturePdf(
  source: Uint8Array,
  fonts: Fonts,
  info: CopyInfo,
): Promise<Uint8Array> {
  const when = new Date(info.date)
  if (
    !/^[0-9a-f]{12}$/i.test(info.code) ||
    !instant.test(info.date) ||
    !Number.isFinite(when.valueOf())
  ) {
    throw new Error('Confira o código e a data da cópia.')
  }
  const day = when.toLocaleDateString('pt-BR', { timeZone })
  const time = when.toLocaleTimeString('pt-BR', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })
  const label = info.demo
    ? 'Simulação • PDF sem assinatura digital'
    : 'Confira a assinatura no leitor de PDF'
  const details = `Preparo em ${day} às ${time} · Cópia ${info.code}`
  const ink = color(info.demo ? 0x864123 : 0x365b42)
  const tint = color(info.demo ? 0xfaebe3 : 0xe5ede2)
  const doc = await PDFDocument.load(source, { updateMetadata: false })
  doc.setModificationDate(when)
  doc.setSubject(`${label} · Cópia ${info.code}`)
  doc.registerFontkit(fontkit)
  const options = { subset: true, features: { liga: false } }
  const regular = await doc.embedFont(fonts.regular, {
    ...options,
    customName: 'ManropeCopyRegular',
  })
  const bold = await doc.embedFont(fonts.bold, {
    ...options,
    customName: 'ManropeCopyBold',
  })

  // documents.ts reserva os últimos 26 pt abaixo do aviso e da paginação.
  const band = { x: 42, y: 9, height: 16 }
  const text = { y: 14, size: 8.5, color: ink }
  const rightWidth = regular.widthOfTextAtSize(details, text.size)
  for (const page of doc.getPages()) {
    const width = page.getWidth()
    page.drawRectangle({ ...band, width: width - 84, color: tint })
    page.drawRectangle({ ...band, width: 2, color: ink })
    page.drawText(label, { ...text, x: 50, font: bold })
    page.drawText(details, {
      ...text,
      x: width - 50 - rightWidth,
      font: regular,
    })
  }
  return doc.save()
}
