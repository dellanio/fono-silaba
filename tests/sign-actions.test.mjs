import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'
import { pilotWithRecords, sampleDocuments } from '../src/fixtures.ts'
import { prettyDate, today } from '../src/clinic.ts'
import { makeReport, recipients } from '../src/reports.ts'

let server, Reports, ReportArchive, CarePlanView, Finance, RecordPage
before(async () => {
  server = await createServer({
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
    appType: 'custom',
  })
  const reports = await server.ssrLoadModule('/src/Reports.tsx')
  Reports = reports.default
  ReportArchive = reports.ReportArchive
  CarePlanView = (await server.ssrLoadModule('/src/CarePlanView.tsx')).default
  Finance = (await server.ssrLoadModule('/src/Finance.tsx')).default
  RecordPage = (await server.ssrLoadModule('/src/RecordPage.tsx')).default
})
after(() => server?.close())

function sample() {
  const data = pilotWithRecords()
  const child = data.children[0]
  const { report } = sampleDocuments(data)
  return { data, child, childId: child.id, reports: [report], sign: () => {} }
}

const render = (component, props) =>
  renderToStaticMarkup(createElement(component, props))
const buttons = (html) =>
  html.match(/<button [^>]*\bsign-action\b[^>]*>/g) ?? []

test('o rascunho não pode ser assinado, cada relatório emitido identifica destino, versão e período', () => {
  const props = sample()
  const [report] = props.reports
  props.data.reports = props.reports
  for (const recipient of recipients) {
    props.reports.push(makeReport(props.data, { ...report, recipient }))
  }
  assert.equal(buttons(render(Reports, props)).length, 0)
  const page = render(ReportArchive, props)
  const actions = buttons(page)
  assert.equal(actions.length, props.reports.length)
  assert.equal(page.match(/Baixar PDF/g)?.length, actions.length)
  props.reports.forEach(({ recipient, version, start, end }, index) => {
    assert.ok(
      actions[index].includes(
        `Assinatura do relatório · ${recipient} · versão ${version} · ${prettyDate(start)} a ${prettyDate(end)}`,
      ),
    )
  })
})

test('o plano mostra a versão em exibição e a ficha sem plano não oferece assinatura', () => {
  const props = sample()
  const [plan] = props.data.carePlans
  props.data.carePlans.push({ ...plan, id: 'outro-plano', version: 2 })
  const page = render(CarePlanView, props)
  assert.ok(page.includes('Baixar PDF'))
  assert.equal(buttons(page).length, 1)
  assert.match(buttons(page)[0], /Assinatura do plano individual · versão 2/)
  props.data.carePlans = []
  assert.equal(buttons(render(CarePlanView, props)).length, 0)
})

test('o pagamento só recebe a opção de assinatura após a emissão do recibo', () => {
  const props = sample()
  const page = render(Finance, props)
  assert.ok(page.includes('Recibo 0001 · PDF'))
  assert.match(buttons(page)[0], /Assinatura do recibo 0001/)
  props.data.billing.receipts = []
  const pending = render(Finance, props)
  assert.ok(pending.includes('Emitir recibo'))
  assert.equal(buttons(pending).length, 0)
})

test('a página de prontuário permite assinar a cópia completa sem abrir o diálogo de download', () => {
  const props = sample()
  props.child.archivedAt = today()
  const page = render(RecordPage, props)
  assert.ok(!page.includes('<dialog'))
  assert.ok(page.includes('Prontuário em PDF'))
  assert.match(buttons(page)[0], /Assinatura do prontuário completo/)
})

test('as quatro ações indicam abertura de diálogo, respeitam o bloqueio e são opcionais', () => {
  const props = sample()
  for (const component of [ReportArchive, CarePlanView, Finance, RecordPage]) {
    const enabled = buttons(render(component, props))
    assert.equal(enabled.length, 1)
    assert.match(enabled[0], /aria-haspopup="dialog"/)
    assert.doesNotMatch(enabled[0], /disabled/)
    const blocked = buttons(render(component, { ...props, busy: true }))
    assert.match(blocked[0], /disabled/)
    assert.equal(
      buttons(render(component, { ...props, sign: undefined })).length,
      0,
    )
  }
})
