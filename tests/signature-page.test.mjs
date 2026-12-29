import test from 'node:test'
import assert from 'node:assert/strict'
import { PDFDocument, PDFName, decodePDFRawStream } from 'pdf-lib'
import { fonts } from '../server/fonts.mjs'
import { pilotWithRecords, sampleDocuments } from '../src/fixtures.ts'
import { renderDocument, renderMedicalRecord } from '../src/documents.ts'
import { prepareSignaturePdf } from '../src/signaturePage.ts'

const data = pilotWithRecords()
const { report, receipt } = sampleDocuments(data)
const info = {
  code: '0123ABCD9876',
  date: '2026-12-29T01:18:10.000Z',
  demo: false,
  name: data.profile.name,
  crfa: data.profile.crfa,
}

function readStream(stream) {
  return Buffer.from(decodePDFRawStream(stream).decode()).toString('ascii')
}

function contents(page) {
  const streams = page.node.Contents()
  return streams.asArray().map((_, index) => readStream(streams.lookup(index)))
}

// Lê o texto pesquisável da faixa pelo mapa Unicode incorporado no próprio PDF.
function footerText(page) {
  const resources = page.node.Resources().lookup(PDFName.of('Font'))
  const stream = contents(page).at(-1)
  const runs = stream.matchAll(/\/(\S+) [\d.]+ Tf.*?<([0-9A-F]+)> Tj/gs)
  return Array.from(runs, ([, name, text]) => {
    const font = resources.lookup(PDFName.of(name))
    const unicode = readStream(font.lookup(PDFName.of('ToUnicode')))
    const chars = new Map()
    for (const [, id, value] of unicode.matchAll(/<(\w{4})> <(\w{4})>/g)) {
      chars.set(id, String.fromCharCode(parseInt(value, 16)))
    }
    return text.replace(/.{4}/g, (id) => chars.get(id))
  })
}

const details = 'Preparo em 28/12/2026 às 22:18 · Cópia ' + info.code

test('a faixa preserva o texto emitido, o aviso e as dimensões em todas as páginas', async () => {
  const record = await renderMedicalRecord(data, data.children[0].id, fonts)
  for (const source of [
    record,
    await renderDocument(data.carePlans[0], fonts),
    await renderDocument(report, fonts),
    await renderDocument(receipt, fonts),
  ]) {
    const before = await PDFDocument.load(source)
    const prepared = await prepareSignaturePdf(source, fonts, info)
    const after = await PDFDocument.load(prepared, { updateMetadata: false })
    if (source === record) assert.ok(after.getPageCount() > 1)
    assert.equal(after.getPageCount(), before.getPageCount())
    assert.equal(after.getTitle(), before.getTitle())
    assert.deepEqual(after.getCreationDate(), before.getCreationDate())
    assert.deepEqual(after.getModificationDate(), new Date(info.date))
    assert.equal(after.getForm().getFields().length, 0)
    for (const [i, page] of after.getPages().entries()) {
      const original = before.getPage(i)
      assert.deepEqual(page.getSize(), original.getSize())
      const streams = contents(page)
      for (const body of contents(original)) assert.ok(streams.includes(body))
      assert.deepEqual(footerText(page), [
        'Confira a assinatura no leitor de PDF',
        details,
      ])
    }
  }
})

test('a cópia simulada é identificada e determinística mesmo com as fontes em base64', async () => {
  const source = await renderDocument(receipt, fonts)
  const demo = { ...info, demo: true }
  const bytes = await prepareSignaturePdf(source, fonts, demo)
  const browserFonts = {
    regular: fonts.regular.toString('base64'),
    bold: fonts.bold.toString('base64'),
  }
  const replay = await prepareSignaturePdf(source, browserFonts, demo)
  assert.ok(Buffer.from(bytes).equals(replay))
  const doc = await PDFDocument.load(bytes, { updateMetadata: false })
  assert.deepEqual(footerText(doc.getPage(0)), [
    'Simulação • PDF sem assinatura digital',
    details,
  ])
  assert.match(doc.getSubject(), /PDF sem assinatura digital/)
})

test('uma data sem fuso ou código inválido não gera uma via de conferência', async () => {
  const source = await renderDocument(receipt, fonts)
  for (const invalid of [
    { code: 'teste' },
    { date: '2026-12-28T00:00:00' },
    { date: 'não é uma data' },
  ]) {
    await assert.rejects(
      prepareSignaturePdf(source, fonts, { ...info, ...invalid }),
      /código|data/i,
    )
  }
})
