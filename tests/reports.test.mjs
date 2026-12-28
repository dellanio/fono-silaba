import test from 'node:test'
import assert from 'node:assert/strict'
import {
  example,
  openVisit,
  createClinic,
  addDays,
  today,
} from '../src/clinic.ts'
import { makeReport, validateReports } from '../src/reports.ts'
import { createServer } from 'vite'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { finish, revise } from '../src/session.ts'

function clinic() {
  const data = example()
  data.appointments = []
  data.visits = []
  data.reports = []
  const [lia, caio] = data.children
  const date = '2026-12-01'
  const letter = 'Informação privada'
  lia.notes = letter
  lia.school = letter
  lia.guardians[0].email = letter
  data.profile.logo = letter
  function append(child, date, rows, time, closed = true) {
    const v = openVisit(data, child.id)
    v.date = date
    v.session.note.observation = letter
    v.session.rows = rows
    if (closed)
      v.session = finish(v.session, Date.parse(date + 'T' + time + '-03:00'))
    data.visits.push(v)
    return v
  }
  append(
    lia,
    '2026-12-05',
    [
      [5, 2, 1],
      [0, 0, 0],
      [0, 0, 0],
    ],
    '23:59',
  )
  append(
    caio,
    date,
    [
      [92, 2, 1],
      [10, 0, 0],
    ],
    '09:00',
  )
  append(
    lia,
    date,
    [
      [0, 1, 0],
      [1, 0, 1],
      [0, 0, 0],
    ],
    '08:30',
  )
  append(
    lia,
    '2026-12-06',
    [
      [2, 0, 0],
      [1, 0, 0],
      [0, 0, 0],
    ],
    '12:00',
  )
  append(
    lia,
    '2026-11-30',
    [
      [99, 1, 0],
      [0, 0, 0],
      [0, 1, 1],
    ],
    '18:00',
  )
  append(
    lia,
    '2026-12-03',
    [
      [11, 2, 1],
      [2, 0, 0],
      [3, 1, 0],
    ],
    '09:00',
    false,
  )
  for (const [i, status] of [
    'missed',
    'justified',
    'replaced',
    'cancelled',
    'present',
    'scheduled',
    'missed',
  ].entries()) {
    data.appointments.push({
      id: 'appt-' + i,
      childId: i === 6 ? caio.id : lia.id,
      date: '2026-12-02',
      time: '0' + i + ':00',
      duration: 45,
      status,
      replacementFor: null,
    })
  }
  return data
}

function fields(data) {
  return {
    childId: data.children[0].id,
    start: '2026-12-01',
    end: '2026-12-05',
    recipient: 'Família',
    conclusion: 'Acompanhar a próxima sessão.',
  }
}
test('considera somente a criança e as datas de atendimento, inclusive limites e fim de noite em São Paulo', () => {
  const data = clinic()
  const report = makeReport(data, fields(data))
  assert.deepEqual(report.sessions, [
    { date: '2026-12-01', attempts: 3 },
    { date: '2026-12-05', attempts: 8 },
  ])
  assert.deepEqual(report.absences, [
    { date: '2026-12-02', status: 'Falta' },
    { date: '2026-12-02', status: 'Falta justificada' },
    { date: '2026-12-02', status: 'Falta reposta' },
  ])
  const encoded = JSON.stringify(report)
  assert.doesNotMatch(
    encoded,
    /Informação privada|Caio|Telefone|logo|histórico|responsável/,
  )
  assert.equal(report.author.crfa, data.profile.crfa)
})
test('agrega por identificador, incluindo metas sem tentativa e respeitando a primeira e última medição', () => {
  const data = clinic()
  const [first, last, empty] = makeReport(data, fields(data)).goals
  assert.equal(first.id, data.children[0].goals[0].id)
  assert.deepEqual(first.counts, [5, 3, 1])
  assert.deepEqual(first.first, { date: '2026-12-01', counts: [0, 1, 0] })
  assert.deepEqual(first.last, { date: '2026-12-05', counts: [5, 2, 1] })
  assert.deepEqual(last.first, last.last)
  assert.equal(last.last.date, '2026-12-01')
  assert.deepEqual(empty.counts, [0, 0, 0])
  assert.equal(empty.first, null)
  assert.equal(empty.last, null)
})
test('o histórico preserva cada documento após correção, mudança de perfil ou evolução', () => {
  const data = clinic()
  const request = fields(data)
  const old = makeReport(data, request)
  const next = { ...data, reports: [old] }
  validateReports(next, data)
  const before = structuredClone(old)
  const changed = structuredClone(next)
  changed.visits[0].session.rows[0][0]++
  changed.profile.name = 'Outra identificação'
  const newer = makeReport(changed, {
    ...request,
    conclusion: 'Versão revista.',
  })
  assert.equal(newer.version, 2)
  assert.equal(
    makeReport(changed, { ...request, recipient: 'Escola' }).version,
    1,
  )
  const saved = { ...changed, reports: [old, newer] }
  validateReports(saved, changed)
  validateReports(saved, saved)
  assert.deepEqual(saved.reports[0], before)
  assert.notDeepEqual(newer.goals[0], before.goals[0])
  assert.throws(() => validateReports(next, saved))
  const tampered = structuredClone(saved)
  tampered.reports[0].version++
  assert.throws(() => validateReports(tampered, saved))
})
test('recusa alterações da contagem, identidade e metadados extras no relatório novo', () => {
  const data = clinic()
  const original = makeReport(data, fields(data))
  for (const edit of [
    (r) => {
      r.author.name = 'Outra pessoa'
    },
    (r) => {
      r.sessions[0].attempts++
    },
    (r) => {
      r.goals[0].counts[1]++
    },
    (r) => {
      r.annotation = 'dado extra'
    },
    (r) => {
      r.version = 3
    },
    (r) => {
      r.recipient = 'Outro'
    },
    (r) => {
      r.id = ''
    },
    (r) => {
      r.conclusion = '   '
    },
    (r) => {
      r.issued = '2026-02-30'
    },
  ]) {
    const r = structuredClone(original)
    edit(r)
    assert.throws(() => validateReports({ ...data, reports: [r] }, data))
  }
})
test('exige período válido, destinatário, criança, conclusão e pelo menos uma sessão finalizada', () => {
  const data = clinic()
  for (const patch of [
    { start: '2026-02-30' },
    { end: '2026-11-30' },
    { recipient: 'Médica' },
    { childId: 'x' },
    { conclusion: ' ' },
    { start: '2026-12-03', end: '2026-12-03' },
  ]) {
    assert.throws(() => makeReport(data, { ...fields(data), ...patch }))
  }
})

test('uma meta repetida pelo nome mantém o próprio histórico e a ordem segue o horário de atendimento', () => {
  const data = clinic()
  const r = data.visits[0]
  const first = data.visits[2]
  first.goals[0].name = first.goals[1].name
  r.goals[0].name = first.goals[1].name
  r.date = first.date
  r.appointmentId = 'earlier'
  data.appointments.push({
    id: 'earlier',
    date: r.date,
    childId: r.childId,
    time: '07:00',
    status: 'present',
  })
  const out = makeReport(data, fields(data))
  assert.equal(out.goals[0].name, out.goals[1].name)
  assert.notEqual(out.goals[0].id, out.goals[1].id)
  assert.deepEqual(out.goals[0].first.counts, [5, 2, 1])
  assert.deepEqual(out.goals[0].last.counts, [0, 1, 0])
})

test('a prévia exige revisão explícita e mostra o percentual ponderado e os estados vazios', async (t) => {
  const server = await createServer({
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
    appType: 'custom',
  })
  t.after(() => server.close())
  const { default: Reports } = await server.ssrLoadModule('/src/Reports.tsx')
  const d = clinic()
  const render = (data, childId = null) =>
    renderToStaticMarkup(createElement(Reports, { data, childId, busy: false }))
  d.visits[0].date = today()
  d.visits[2].date = addDays(today(), -1)
  d.visits[3].date = d.visits[4].date = addDays(today(), -110)
  const page = render(d)
  assert.match(page, /56%/)
  assert.match(page, /Sem tentativas/)
  assert.match(page, /Revisei a conclusão e o destinatário/)
  assert.match(
    page,
    /<button[^>]*disabled=""[^>]*>(?:(?!<\/button>).)*Emitir versão/s,
  )
  assert.doesNotMatch(page, /Informação privada/)
  assert.match(render(d, d.children[3].id), /Sem sessões finalizadas/)
  assert.match(render(createClinic(d.profile)), /Nenhuma criança cadastrada/)
})

test('corrigir o texto da primeira sessão avulsa do dia não inverte as medições no relatório', () => {
  const data = clinic()
  const fieldsToday = { ...fields(data), end: '2026-12-01' }
  const morning = data.visits.find(
    (v) => v.date === fieldsToday.end && v.childId === fieldsToday.childId,
  )
  const later = openVisit({ ...data, visits: [] }, fieldsToday.childId)
  later.date = morning.date
  later.session.rows[0] = [6, 2, 0]
  later.session = finish(
    later.session,
    Date.parse(later.date + 'T10:00:00-03:00'),
  )
  data.visits.push(later)
  const initial = makeReport(data, fieldsToday)
  assert.deepEqual(initial.goals[0].first.counts, [0, 1, 0])
  assert.deepEqual(initial.goals[0].last.counts, [6, 2, 0])
  const editing = revise(morning.session, 'Ortografia')
  editing.note = { ...editing.note, observation: 'Texto corrigido' }
  morning.session = finish(
    editing,
    Date.parse(morning.date + 'T12:40:00-03:00'),
  )
  const corrected = makeReport(data, fieldsToday)
  assert.deepEqual(corrected.sessions, initial.sessions)
  assert.deepEqual(corrected.goals, initial.goals)
})
