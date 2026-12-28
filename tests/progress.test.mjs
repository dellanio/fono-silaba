import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'
import { addDays, prettyDate, today } from '../src/clinic.ts'
import { pilot } from '../src/fixtures.ts'
import { goalHistory, orderedVisits, inPeriod } from '../src/progress.ts'

test('cada percentual usa todas as tentativas da sessão e o intervalo inclui as duas datas', () => {
  const data = pilot()
  const child = data.children[0]
  const { points } = goalHistory(data, child)[0]
  assert.equal(points.length, 8)
  assert.deepEqual(
    points.map((p) => p.independent),
    [22, 29, 38, 40, 50, 56, 60, 63],
  )
  assert.deepEqual(
    points.map((p) => p.supported),
    [44, 43, 38, 40, 25, 22, 20, 25],
  )
  assert.equal(points.at(-1).attempts, 8)
  assert.equal(points.at(-1).errors, 1)
  assert.deepEqual(
    inPeriod(points, points[2].date, points[4].date),
    points.slice(2, 5),
  )
  assert.equal(inPeriod(points, addDays(today(), -29), today()).length, 4)
  assert.deepEqual(inPeriod(points, today(), today()), [])
})

test('o identificador liga a meta renomeada à linha original e isola homônimos e outras crianças', () => {
  const data = pilot()
  const child = data.children[0]
  const [first, other] = child.goals
  first.name = other.name
  first.status = 'achieved'
  const oldest = data.visits.find((v) => v.date === addDays(today(), -56))
  const foreign = structuredClone(oldest)
  foreign.childId = 'outra-crianca'
  data.visits.push(foreign)
  oldest.goals.reverse()
  oldest.session.rows.reverse()
  const series = goalHistory(data, child)
  assert.equal(series[0].id, first.id)
  assert.equal(series[0].name, other.name)
  assert.equal(series[0].points.length, 8)
  assert.equal(series[0].points[0].independent, 22)
  assert.equal(series[1].points[0].independent, 20)
  child.goals.shift()
  assert.equal(
    goalHistory(data, child).find((g) => g.id === first.id).points.length,
    8,
  )
})

test('uma correção conserva a posição pelo primeiro fechamento e a agenda tem precedência', () => {
  const at = (h) => Date.parse('2026-10-04T' + h + ':00-03:00')
  const visit = (id, time, appointmentId = null) => ({
    id,
    date: '2026-10-04',
    appointmentId,
    session: { closed: time ? at(time) : null, versions: [] },
  })
  const corrected = visit('corrigida', '17:00')
  corrected.session.versions.push({ closed: at('10:30') })
  const visits = [
    corrected,
    visit('avulsa', '11:00'),
    visit('aberta', null),
    visit('agendada', '15:00', 'horario'),
  ]
  const ordered = orderedVisits(visits, [{ id: 'horario', time: '09:30' }])
  assert.deepEqual(
    ordered.map((v) => v.id),
    ['agendada', 'corrigida', 'avulsa'],
  )
  assert.equal(visits[0], corrected)
})

test('linhas vazias e sessões em revisão não viram pontos de 0%, mas erros contam', () => {
  const data = pilot()
  const [closed, revising] = data.visits.filter((v) => v.session.closed)
  revising.session.versions.push({ closed: revising.session.closed })
  revising.session.closed = null
  data.visits = [closed, revising]
  closed.session.rows = [
    [0, 0, 0],
    [0, 0, 5],
    [0, 5, 0],
  ]
  const [empty, errors, supported] = goalHistory(data, data.children[0])
  assert.deepEqual(empty.points, [])
  assert.equal(errors.points.length, 1)
  assert.equal(errors.points[0].errors, 5)
  assert.equal(errors.points[0].independent, 0)
  assert.equal(supported.points[0].supported, 100)
})

let compiler, GoalProgress, showSession
before(async () => {
  compiler = await createServer({
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
    appType: 'custom',
  })
  const view = await compiler.ssrLoadModule('/src/GoalProgress.tsx')
  GoalProgress = view.default
  showSession = view.showSession
})
after(() => compiler.close())
const render = (data) =>
  renderToStaticMarkup(
    createElement(GoalProgress, { data, child: data.children[0] }),
  )

test('a ficha sem metas ou sem medições orienta a profissional sem desenhar dados', () => {
  const data = pilot()
  data.visits = []
  assert.match(render(data), /Nenhuma tentativa/)
  data.children[0].goals = []
  const page = render(data)
  assert.match(page, /Nenhuma meta/)
  assert.doesNotMatch(page, /polyline|NaN|Infinity/)
})

test('o gráfico oferece controles de sessão e tabela, incluindo no espaço reduzido do celular', () => {
  const data = pilot()
  const page = render(data)
  assert.match(page, /Ver tabela/)
  assert.match(page, /<table><caption>Nomear objetos/)
  assert.equal(page.match(/scope="row"/g).length, 8)
  assert.match(page, /role="radiogroup"/)
  assert.match(
    page.match(/<input[^>]+checked=""[^>]*>/)?.[0] ?? '',
    /aria-label="Sessão 8, [^"]+63% sem apoio, 25% com apoio, 1 erro em 8 tentativas"/,
  )
  assert.match(page, /Meta/)
  assert.match(page, /Período/)
  assert.match(page, /Sem apoio/)
  assert.match(page, /Com apoio/)
  assert.equal(page.match(/type="radio"/g).length, 8)
  assert.equal(page.match(/<polyline/g).length, 2)
  assert.ok(page.includes(prettyDate(addDays(today(), -7))))
  assert.match(page, /63%/)
  assert.match(page, /25%/)
  assert.doesNotMatch(page, /NaN|Infinity/)
  data.visits = data.visits.filter((v) => v.session.closed).slice(0, 1)
  const single = render(data)
  assert.equal(single.match(/type="radio"/g).length, 1)
  assert.doesNotMatch(single, /polyline|NaN|Infinity/)
})

test('a rolagem acompanha a sessão selecionada em uma tela estreita sem mexer em colunas já visíveis', () => {
  const area = { scrollWidth: 432, clientWidth: 240, scrollLeft: 0 }
  showSession(area, 7, 8)
  assert.equal(area.scrollLeft, 192)
  showSession(area, 4, 8)
  assert.equal(area.scrollLeft, 192)
  showSession(area, 2, 8)
  assert.equal(area.scrollLeft, 108)
  showSession(area, 0, 8)
  assert.equal(area.scrollLeft, 0)
  area.clientWidth = area.scrollWidth
  showSession(area, 7, 8)
  assert.equal(area.scrollLeft, 0)
})
