import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { pilotWithRecords, sampleDocuments } from '../src/fixtures.ts'
import { today, validateClinic } from '../src/clinic.ts'
import { recordEntries, matchingEntries } from '../src/recordTimeline.ts'
import { previewImport, applyImport } from '../src/importRecords.ts'
import { sampleRows, csvText, templateRows } from '../src/importTemplates.ts'
import { readTable, workbook } from '../src/tabular.ts'
import { DOMParser } from '@xmldom/xmldom'

let server, Children, RecordPage, ImportPage, ImportReview
before(async () => {
  server = await createServer({
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
    appType: 'custom',
  })
  Children = (await server.ssrLoadModule('/src/Children.tsx')).default
  RecordPage = (await server.ssrLoadModule('/src/RecordPage.tsx')).default
  const imports = await server.ssrLoadModule('/src/ImportPage.tsx')
  ImportPage = imports.default
  ImportReview = imports.ImportReview
})
after(() => server?.close())
const render = (C, props) => renderToStaticMarkup(createElement(C, props))
const noop = () => {}

test('a lista e a ficha distinguem importar, abrir prontuário e baixar a cópia interna', () => {
  const data = pilotWithRecords(),
    child = data.children[0]
  assert.ok(
    render(Children, { data, openImport: noop }).includes('Importar fichas'),
  )
  assert.ok(
    render(Children, { data, childId: child.id, openRecord: noop }).includes(
      'Prontuário',
    ),
  )
  const page = render(RecordPage, { data, child })
  assert.ok(page.includes('Importar histórico'))
  assert.ok(page.includes('Prontuário em PDF'))
  assert.ok(page.includes('Lia Martins'))
  assert.ok(!page.includes('Caio Ramos'))
  assert.ok(!page.includes('R$'))
  child.archivedAt = today()
  const old = render(RecordPage, { data, child })
  assert.ok(!old.includes('Importar histórico'))
  assert.ok(old.includes('Prontuário em PDF'))
})

test('linha do tempo por criança, datas, rascunhos, devolutivas e busca sem acentos', () => {
  const data = pilotWithRecords(),
    [child, other] = data.children
  const { report } = sampleDocuments(data)
  data.reports = [report]
  data.importedHistory.push({
    ...data.importedHistory[0],
    childId: other.id,
    id: 'segundo',
    text: 'Texto exclusivo de outro paciente',
  })
  const links = [
    {
      visitId: data.visits[0].id,
      task: { title: 'Pescaria' },
      response: 'Nós conseguimos!',
    },
  ]
  const items = recordEntries(data, child.id, links)
  assert.ok(items.every((item, i) => !i || items[i - 1].date >= item.date))
  assert.equal(matchingEntries(items, 'session', '').length, 9)
  assert.equal(matchingEntries(items, 'imported', '').length, 1)
  assert.equal(matchingEntries(items, 'plan', '').length, 1)
  assert.equal(matchingEntries(items, 'report', '').length, 1)
  assert.equal(matchingEntries(items, 'all', 'nos conseguimos').length, 1)
  assert.equal(matchingEntries(items, 'all', 'rascunho').length, 1)
  assert.equal(matchingEntries(items, 'all', 'outro paciente').length, 0)
  assert.equal(matchingEntries(items, 'imported', 'familia').length, 1)
  assert.equal(matchingEntries(items, 'session', 'primeiro encontro').length, 0)
})

test('o modelo de histórico para download inclui só o cabeçalho, sem campos de cadastro ou dados da ficha', () => {
  assert.deepEqual(templateRows(true), [
    [
      'nome_crianca',
      'nascimento',
      'data_historico',
      'autor_historico',
      'historico',
    ],
  ])
})

test('os modelos importam as mesmas fichas e anotações por CSV e XLSX', async (t) => {
  globalThis.DOMParser = DOMParser
  t.after(() => delete globalThis.DOMParser)
  const data = pilotWithRecords(),
    child = data.children[0]
  const requests = [
    ['novas', sampleRows(), undefined],
    ['existente', sampleRows(child), child.id],
  ]
  for (const [mode, rows, target] of requests) {
    const csv = await readTable(new File([csvText(rows)], mode + '.csv'))
    const xlsx = await readTable(new File([workbook(rows)], mode + '.xlsx'))
    for (const table of [csv, xlsx]) {
      const preview = previewImport(data, table, target)
      assert.deepEqual(preview.issues, [])
      assert.equal(preview.children.length, target ? 0 : 2)
      assert.ok(preview.history.length > 0)
      const next = applyImport(data, preview)
      validateClinic(next, data)
      assert.deepEqual(next.visits, data.visits)
      assert.deepEqual(next.billing, data.billing)
      assert.ok(previewImport(next, table, target).issues.length)
      const body = render(ImportReview, {
        data,
        preview,
        target: target ? child : undefined,
      })
      assert.match(body, /Conferi/)
    }
  }
})

test('a revisão de uma planilha inválida mostra as linhas e bloqueia a confirmação', () => {
  const data = pilotWithRecords(),
    child = data.children[0]
  const mode = render(ImportPage, { data, target: child })
  assert.match(mode, /Importar histórico/)
  assert.match(mode, /Lia Martins/)
  assert.match(mode, /XLSX/)
  assert.match(mode, /CSV/)
  const preview = {
    issues: [{ line: 4, message: 'Data inválida.' }],
    children: [],
    history: [],
  }
  const invalid = render(ImportReview, { data, preview })
  assert.match(invalid, /Linha 4/)
  assert.doesNotMatch(invalid, /Conferi|Confirmar importação/)
})
