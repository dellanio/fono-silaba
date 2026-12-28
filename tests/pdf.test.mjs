import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PDFDocument } from 'pdf-lib'
import { unzipSync } from 'fflate'
import { pilot, sampleDocuments } from '../src/fixtures.ts'
import { renderReport, renderReceipt, exportClinic } from '../src/documents.ts'
import { fonts } from '../server/fonts.mjs'
const d = pilot(),
  { report, receipt } = sampleDocuments(d)
test('os dois PDFs de exemplo cabem em uma página A4 e as segundas vias são idênticas', async () => {
  for (const [render, item] of [
    [renderReport, report],
    [renderReceipt, receipt],
  ]) {
    const bytes = await render(item, fonts)
    const pdf = await PDFDocument.load(bytes)
    assert.equal(pdf.getPageCount(), 1)
    assert.equal(pdf.getTitle().includes('Demonstração'), true)
    assert.deepEqual(await render(structuredClone(item), fonts), bytes)
  }
})
test('nomes, metas e conclusões longas geram continuação paginada', async () => {
  const long = {
    ...report,
    childName: 'Á'.repeat(150),
    goals: Array.from({ length: 26 }, () => ({
      ...report.goals[0],
      name: 'Descrição '.repeat(15),
    })),
    conclusion: 'Atenção à criança. '.repeat(88),
  }
  const pdf = await PDFDocument.load(await renderReport(long, fonts))
  assert.ok(pdf.getPageCount() > 2)
})
test('o ZIP inclui dados do consultório e um PDF por documento emitido', async () => {
  const files = unzipSync(
    await exportClinic({ ...d, reports: [report] }, fonts),
  )
  assert.equal(Object.keys(files).filter((k) => k.endsWith('.pdf')).length, 2)
  const snapshot = JSON.parse(
    new TextDecoder().decode(files['consultorio.json']),
  )
  assert.deepEqual(snapshot.reports, [report])
  assert.deepEqual(snapshot.billing.receipts, [receipt])
  assert.equal(snapshot.password, undefined)
})
