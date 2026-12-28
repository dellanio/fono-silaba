import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PDFDocument, decodePDFRawStream } from 'pdf-lib'
import fontkit from '@pdf-lib/fontkit'
import { sampleDocuments } from '../src/fixtures.ts'
import { renderReport } from '../src/documents.ts'
import { fonts } from '../server/fonts.mjs'
import { prettyDate } from '../src/clinic.ts'

const { report } = sampleDocuments()
const font = fontkit.create(fonts.regular)
// Os PDFs usam os IDs de glifo da Manrope, sem ligaduras e sem subconjuntos.
async function inspect(r) {
  const bytes = await renderReport(r, fonts)
  const pdf = await PDFDocument.load(bytes)
  const pages = pdf.getPages().map((page) => {
    const stream = page.node.Contents().lookup(0)
    return Buffer.from(decodePDFRawStream(stream).decode()).toString('ascii')
  })
  const includes = (word) => {
    const run = font
      .layout(word, { liga: false })
      .glyphs.map((g) => g.id.toString(16).toUpperCase().padStart(4, '0'))
      .join('')
    return pages.some((page) => page.includes(run))
  }
  return { pdf, bytes, includes, pages }
}
const content = {
  addressee: 'Destinatário fictício',
  guidance: 'Orientação escolhida',
  excerpts: ['activity', 'observation', 'guidance', 'next'].map((field, i) => ({
    date: report.sessions[i].date,
    visitId: String(i),
    field,
    text: 'Trecho' + i,
  })),
  // A camada de impressão não deve expor campos estranhos ao destinatário,
  // mesmo se um objeto inválido chegar ao renderizador.
  diagnosis: 'DadoClínico',
  school: 'EscolaModelo',
  guardian: { name: 'PessoaModelo', relation: 'Mãe' },
}
for (const recipient of ['Família', 'Escola', 'Médico']) {
  test('PDF para ' + recipient + ' respeita os campos do modelo', async () => {
    const r = { ...report, recipient, content }
    const { pdf, bytes, includes } = await inspect(r)
    assert.equal(pdf.getCreator(), 'Fono infantil 0.6')
    for (const word of [
      'Lia Martins',
      'Destinatário fictício',
      'Orientação escolhida',
      'Trecho0',
      '45%',
      'CRFa',
      'Assinatura',
      '153',
    ]) {
      assert.ok(includes(word), word)
    }
    assert.equal(includes('PessoaModelo'), recipient === 'Família')
    assert.equal(includes('EscolaModelo'), recipient === 'Escola')
    assert.equal(includes('DadoClínico'), recipient === 'Médico')
    assert.equal(includes(prettyDate(r.birth)), recipient !== 'Escola')
    assert.equal(includes('Trecho1'), recipient === 'Médico')
    assert.equal(includes('Trecho2'), recipient === 'Família')
    assert.equal(includes('Trecho3'), recipient === 'Médico')
    assert.deepEqual(await renderReport(structuredClone(r), fonts), bytes)
  })
}

test('as vias anteriores preservam o modelo sem campos personalizados', async () => {
  const { content: _, ...legacy } = report
  const { pdf, includes } = await inspect(legacy)
  assert.equal(pdf.getCreator(), 'Fono infantil 0.4')
  assert.equal(pdf.getTitle(), 'Relatório de evolução · Demonstração')
  assert.ok(includes('Acertos sem apoio por meta'))
})

test('o cabeçalho incorpora o logotipo da via ou recusa a imagem inválida', async () => {
  const logo =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
  const { pages } = await inspect({ ...report, content: { ...content, logo } })
  assert.ok(pages.every((page) => /\/Image-\d+ Do/.test(page)))
  for (const bad of [
    'data:image/png;base64,iVBORw0KGgoAAAAAAQ==',
    'data:image/jpeg;base64,/9j/',
  ]) {
    await assert.rejects(
      renderReport({ ...report, content: { ...content, logo: bad } }, fonts),
      /logotipo/i,
    )
  }
})

test('a paginação mantém a última anotação, a conclusão e a assinatura', async () => {
  const long = 'Texto longo. '.repeat(130)
  const r = {
    ...report,
    recipient: 'Médico',
    conclusion: long + 'FimConclusão',
    childName: 'Á'.repeat(150),
    goals: Array.from({ length: 21 }, () => ({
      ...report.goals[0],
      name: 'X'.repeat(150),
    })),
    absences: [{ date: report.start, status: 'Falta justificada' }],
    content: {
      ...content,
      diagnosis: long,
      guidance: long + 'FimConduta',
      excerpts: [{ ...content.excerpts[1], text: long + 'FimAnotação' }],
    },
  }
  const { pages, includes } = await inspect(r)
  assert.ok(pages.length >= 4)
  for (const item of [
    'FimConclusão',
    'FimAnotação',
    'FimConduta',
    'Assinatura',
    'Falta justificada',
    'Página ' + pages.length + ' de ' + pages.length,
  ]) {
    assert.ok(includes(item), item)
  }
})
