import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'
import { example } from '../src/clinic.ts'
import { demoHistory, auditCsv } from '../src/audit.ts'

let server, Timeline, Page
before(async () => {
  server = await createServer({
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
    appType: 'custom',
  })
  const mod = await server.ssrLoadModule('/src/AuditPage.tsx')
  Timeline = mod.Timeline
  Page = mod.default
})
after(() => server?.close())

test('a linha do tempo agrupa por dia local, distingue o acesso por link e protege os nomes', () => {
  const at = Date.parse('2026-12-30T03:00:00Z')
  const rows = [
    {
      seq: 3,
      at,
      role: 'owner',
      kind: 'revoked',
      actor: 'Titular',
      target: '<Colega>',
    },
    { seq: 2, at: at - 1, role: 'family', kind: 'linkOpened', childId: '1' },
    { seq: 1, at: at - 10, role: 'owner', kind: 'linkCreated', childId: '1' },
  ]
  const html = renderToStaticMarkup(
    createElement(Timeline, {
      rows,
      names: new Map([['1', '<Criança>']]),
      filter: () => {},
    }),
  )
  assert.equal(html.match(/<h3>/g).length, 2)
  assert.match(html, /23:59:59/)
  assert.match(html, /Não há confirmação/)
  assert.match(html, /&lt;Colega&gt;/)
  assert.match(html, /&lt;Criança&gt;/)
  assert.match(html, /Filtrar por esta criança/)
  assert.doesNotMatch(html, /<Criança>|<Colega>/)
})
test('ao abrir a partir do prontuário só a criança escolhida inicia selecionada', () => {
  const data = example(),
    childId = data.children[1].id
  const html = renderToStaticMarkup(
    createElement(Page, {
      data,
      origin: 'Prontuário',
      childId,
      email: '',
      preview: demoHistory(data),
    }),
  )
  assert.match(html, new RegExp('value="' + childId + '" selected'))
  assert.match(html, /Simulação nesta aba/)
  assert.match(html, /Horário de São Paulo/)
  assert.doesNotMatch(html, /Baixar CSV/)
})
test('a simulação identifica o CSV e a restauração retira eventos da experiência anterior', () => {
  const data = example()
  const preview = demoHistory(data),
    initialCount = preview.rows.length
  preview.change(data, {
    ...data,
    profile: { ...data.profile, name: 'Nome de teste' },
  })
  assert.equal(preview.rows[0].actor, 'Nome de teste')
  const csv = auditCsv(preview.rows, new Map(), false, true)
  assert.match(csv, /Simulação/)
  assert.doesNotMatch(csv, /Nome de teste/)
  preview.reset(example())
  assert.equal(preview.rows.length, initialCount)
  assert.ok(preview.rows.every((e) => e.actor !== 'Nome de teste'))
})
