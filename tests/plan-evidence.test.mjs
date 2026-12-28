import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'
import { planEvidence } from '../src/planEvidence.ts'

const plan = {
  childId: 'lia',
  recordedOn: '2026-05-01',
  goals: [
    { goalId: 'a', name: 'Nomear objetos' },
    { goalId: 'b', name: 'Alternar turnos' },
    { goalId: 'c', name: 'Formar frases' },
  ],
}
const end = '2026-05-31'

function visit(date, row) {
  return {
    childId: 'lia',
    date,
    goals: [{ id: 'b' }, { id: 'a' }],
    session: {
      closed: Date.parse(date + 'T10:00:00-03:00'),
      versions: [],
      rows: [[0, 0, 0], row],
    },
  }
}

function sample() {
  return {
    appointments: [],
    children: [
      { id: 'lia', goals: [{ id: 'a', name: 'Nova descrição' }, { id: 'c' }] },
    ],
    visits: [
      visit(end, [5, 2, 1]),
      visit('2026-04-30', [10, 0, 0]),
      visit('2026-06-01', [10, 0, 0]),
      visit('2026-05-10', [0, 0, 0]),
      visit(plan.recordedOn, [2, 4, 3]),
      { ...visit(end, [10, 0, 0]), childId: 'outra' },
      { ...visit(end, [10, 0, 0]), session: { closed: null } },
    ],
  }
}

test('o período é inclusivo e considera o identificador e a ordem das metas do plano', () => {
  const data = sample()
  const rows = planEvidence(data, plan, end)
  assert.deepEqual(
    rows.map((r) => r.name),
    plan.goals.map((g) => g.name),
  )
  assert.deepEqual(rows[0].result, {
    sessions: 2,
    attempts: 17,
    independent: 7,
    supported: 6,
    errors: 4,
    change: { first: 22, last: 63, delta: 41 },
  })
  assert.equal(rows[1].result, null)
  assert.equal(rows[2].result, null)
})

test('só compara sessões com tentativas e mantém uma sessão apenas com erros', () => {
  const data = sample()
  data.visits = [visit(end, [0, 0, 4])]
  const [one] = planEvidence(data, plan, end)
  assert.equal(one.result.errors, 4)
  assert.equal(one.result.change, null)
  data.visits.push(visit(plan.recordedOn, [3, 1, 0]))
  assert.deepEqual(planEvidence(data, plan, end)[0].result.change, {
    first: 75,
    last: 0,
    delta: -75,
  })
})

let server, PlanEvidence
before(async () => {
  server = await createServer({
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
    appType: 'custom',
  })
  PlanEvidence = (await server.ssrLoadModule('/src/PlanEvidence.tsx')).default
})
after(() => server.close())
const render = (data) =>
  renderToStaticMarkup(createElement(PlanEvidence, { data, plan, end }))

test('a revisão mostra contagens em texto, datas e mudança em pontos percentuais', () => {
  const html = render(sample())
  assert.match(html, /<h3/)
  assert.match(html, /01\/05\/2026/)
  assert.match(html, /31\/05\/2026/)
  assert.match(html, /17 tentativas/)
  assert.match(html, /2 sessões/)
  assert.match(
    html,
    /22% para 63% \(\+41 <abbr title="pontos percentuais">p\.p\./,
  )
  assert.match(html, /7<\/b> sem apoio/)
  assert.match(html, /6<\/b> com apoio/)
  assert.match(html, /4<\/b> erros/)
  assert.match(html, /<summary>/)
  assert.doesNotMatch(html, /Nova descrição|NaN|Infinity/)
})

test('ausência de dados não vira zero nem comparação entre sessões', () => {
  const data = sample()
  data.visits = []
  const html = render(data)
  assert.match(html, /Nenhuma tentativa/)
  assert.doesNotMatch(html, /0%|p\.p\.|NaN|Infinity/)
  data.visits = [visit(end, [0, 0, 1])]
  const single = render(data)
  assert.match(single, /1 tentativa em 1 sessão/)
  assert.match(single, /1<\/b> erro/)
  assert.doesNotMatch(single, /p\.p\.|NaN|Infinity/)
})
