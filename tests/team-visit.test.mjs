import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'
import { fresh, record, finish } from '../src/session.ts'
import { pilotWithRecords } from '../src/fixtures.ts'
import { today } from '../src/clinic.ts'
let server, TeamVisit, copyText
before(async () => {
  server = await createServer({
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
    appType: 'custom',
  })
  const mod = await server.ssrLoadModule('/src/TeamVisit.tsx')
  TeamVisit = mod.default
  copyText = mod.sessionCopy
})
after(() => server?.close())

const goals = pilotWithRecords().children[0].goals.slice(0, 3)
const empty = { ...fresh(true), rows: goals.map(() => [0, 0, 0]) }
const draft = [0, 1, 2].reduce(
  (s, category) => record(s, { goal: 0, category, delta: 1 }),
  empty,
)
draft.note = {
  activity: 'Jogo de memória',
  observation: 'Alternou turnos',
  guidance: 'Ler em dupla',
  next: 'Contar a história',
}
const slot = {
  id: 'a',
  providerId: 'ana',
  providerName: 'Ana Dias',
  childId: 'lia',
  childName: 'Lia Martins',
  childActive: true,
  date: today(),
  time: '09:00',
  duration: 45,
  status: 'scheduled',
  replacementFor: null,
  linked: false,
  canAttend: true,
  visit: 'none',
}
function page(session, busy = false, takeover = false) {
  const current = {
    ...slot,
    visit: session.closed ? 'closed' : session.log.length ? 'draft' : 'none',
    clinical: { session, goals },
  }
  return renderToStaticMarkup(
    createElement(TeamVisit, {
      slot: current,
      takeover,
      busy,
      run: async () => {},
      close: () => {},
    }),
  )
}

test('sessão vazia permite contar tentativas por meta, sem registrar um percentual fictício', () => {
  const view = page(empty)
  assert.match(view, /<dialog/)
  assert.match(view, /Lia Martins/)
  assert.ok(!view.includes('0%'))
  for (const g of goals) {
    for (const label of ['Sem apoio', 'Com apoio', 'Erro']) {
      assert.ok(view.includes(label + ' · ' + g.name))
    }
  }
  assert.match(view, /disabled=""[^>]*>[^]*Revisar/)
  assert.equal(view.match(/<textarea/g)?.length, 4)
  assert.doesNotMatch(view, /Financeiro|WhatsApp|Emissão de recibo/)
})
test('retomar preserva as respostas, a contagem e os campos de evolução', () => {
  const view = page(draft)
  assert.match(view, /33% sem apoio/)
  assert.match(view, /3 tentativas/)
  assert.match(view, /Desfazer/)
  for (const value of Object.values(draft.note)) assert.ok(view.includes(value))
  assert.match(view, /Salvar rascunho/)
  assert.match(view, /Revisar/)
  assert.doesNotMatch(view, /Confirmar e finalizar/)
})
test('a sessão encerrada identifica a profissional e exibe somente leitura', () => {
  const view = page({
    ...finish(draft, Date.now()),
    author: { name: 'Ana Dias', crfa: 'Teste 12' },
  })
  assert.match(view, /Ana Dias/)
  assert.match(view, /Teste 12/)
  assert.match(view, /33% sem apoio/)
  assert.match(view, /Alternou turnos/)
  assert.doesNotMatch(
    view,
    /<textarea|Salvar rascunho|Desfazer|Revisar|Confirmar e finalizar/,
  )
})
test('as anotações para recuperação do conflito preservam os dados clínicos sem expor nomes pessoais', () => {
  const copy = copyText(goals, draft)
  for (const value of Object.values(draft.note)) assert.ok(copy.includes(value))
  assert.ok(copy.includes(goals[0].name))
  assert.match(copy, /33%/)
  assert.doesNotMatch(copy, /Ana Dias|Lia Martins/)
})
test('a gravação impede comandos concorrentes e o fechamento por botão', () => {
  const view = page(draft, true)
  for (const control of view.match(/<(?:button|textarea)\b[^>]*>/g))
    assert.match(control, /disabled/)
})

test('um horário sem acesso não abre o diálogo de atendimento', () => {
  const denied = {
    ...slot,
    canAttend: false,
    clinical: { goals, session: draft },
  }
  assert.equal(
    renderToStaticMarkup(createElement(TeamVisit, { slot: denied })),
    '',
  )
  assert.equal(renderToStaticMarkup(createElement(TeamVisit, { slot })), '')
})

test('a titular vê a distinção entre o horário original e a autoria da conclusão', () => {
  const view = page(draft, false, true)
  assert.match(view, /Horário de Ana Dias/)
  assert.match(view, /A evolução ficará em seu nome/)
  assert.doesNotMatch(page(draft), /saiu da equipe/)
})
