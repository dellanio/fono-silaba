import test from 'node:test'
import assert from 'node:assert/strict'
import { example, today, addDays, validateClinic } from '../src/clinic.ts'
import {
  asTime,
  planSync,
  acceptIncoming,
  busyTimes,
} from '../src/calendarSync.ts'
import { changesQueue } from '../src/storage.ts'
import { makeSimulation } from '../src/calendarDemo.ts'

const day = today()
const event = (slot, id = '12345') => ({
  ...asTime(slot),
  id,
  etag: '"v1"',
  cancelled: false,
  unsafe: false,
  transparent: false,
})
const linked = (a) => ({
  appointmentId: a.id,
  eventId: '12345',
  label: 'Ocupado',
})
function scenario() {
  const data = example()
  const a = data.appointments[1]
  data.appointments = [data.appointments[0], a]
  return {
    data,
    a,
    plan: (remote, label = 'Ocupado') =>
      planSync(data, [linked(a)], remote, day, label),
  }
}

test('considera hoje e mais 29 dias, omite dados clínicos e não reserva eventos livres', () => {
  const { data, a } = scenario()
  data.appointments = [-1, 0, 29, 30].map((n) => ({
    ...a,
    date: addDays(day, n),
    id: 's' + n,
  }))
  const plan = planSync(
    data,
    [],
    [{ ...event(data.appointments[1]), transparent: true }],
    day,
    'Ocupado',
  )
  assert.deepEqual(
    plan.rows.map((r) => r.appointmentId),
    ['s0', 's29'],
  )
  assert.deepEqual(plan.busy, [])
  assert.ok(!JSON.stringify(plan).includes(data.children[0].name))
  assert.deepEqual(Object.keys(plan.rows[0].local).sort(), [
    'date',
    'duration',
    'time',
  ])
})

test('recorta dias inteiros e eventos que atravessam a meia-noite e une intervalos', () => {
  const slots = [
    { date: addDays(day, -1), time: '23:30', duration: 90 },
    { date: day, time: '00:30', duration: 120 },
    { date: addDays(day, 28), time: '00:00', duration: 3 * 1440 },
  ].map((s, i) => event(s, String(i)))
  assert.deepEqual(busyTimes(slots, day), [
    { date: day, time: '00:00', duration: 150 },
    { date: addDays(day, 28), time: '00:00', duration: 1440 },
    { date: addDays(day, 29), time: '00:00', duration: 1440 },
  ])
})

test('remarcação transfere o vínculo sem apagar histórico ou duplicar na próxima conferência', () => {
  const { data, a, plan } = scenario()
  const moved = event({ ...a, time: '16:00' })
  const before = structuredClone(data)
  const rows = plan([moved]).rows
  assert.equal(rows.at(-1).action, 'move')
  const next = acceptIncoming(data, [linked(a)], rows, () => 'novo')
  assert.deepEqual(data, before)
  assert.equal(next.appointments[1].status, 'cancelled')
  assert.equal(next.appointments[2].time, '16:00')
  assert.equal(next.appointments[2].childId, a.childId)
  const after = { ...data, appointments: next.appointments }
  validateClinic(after, data)
  assert.equal(
    planSync(after, next.bindings, [moved], day, 'Ocupado').unchanged,
    1,
  )
  assert.equal(next.bindings[0].appointmentId, 'novo')
})

test('a conferência identifica sessão iniciada, choque local ou externo, convidados e mudanças dos dois lados', () => {
  const { data, a, plan } = scenario()
  const original = data.appointments[0]
  const visited = planSync(
    data,
    [linked(original)],
    [event({ ...original, time: '12:30' })],
    day,
    'Ocupado',
  )
  assert.match(visited.rows[0].reason, /sessão vinculada/)
  const sameDay = event(original)
  assert.equal(plan([sameDay]).rows.at(-1).action, 'conflict')
  for (const remote of [
    [{ ...event(a), unsafe: true }],
    [{ ...event(a), transparent: true }],
    [event({ ...a, date: addDays(day, 40) })],
    [event(a), event(a, '99999')],
  ])
    assert.equal(plan(remote).rows.at(-1).action, 'conflict')
  a.status = 'cancelled'
  assert.equal(
    plan([event({ ...a, time: '18:15' })]).rows.at(-1).action,
    'conflict',
  )
  assert.equal(plan([event(a)]).rows.at(-1).action, 'remove')
})

test('cancelamento confirmado só altera o horário vinculado e preserva sessão, financeiro e ficha', () => {
  const { data, a, plan } = scenario()
  const { rows } = plan([{ id: '12345', cancelled: true }])
  assert.equal(rows.at(-1).action, 'cancel')
  const { appointments, bindings } = acceptIncoming(data, [linked(a)], rows)
  assert.equal(appointments[1].status, 'cancelled')
  assert.deepEqual(appointments[0], data.appointments[0])
  assert.deepEqual(bindings, [])
  validateClinic({ ...data, appointments }, data)
})

test('mudança de título é explícita e eventos pendentes podem ser retomados', () => {
  const { data, a, plan } = scenario()
  assert.equal(plan([event(a)]).unchanged, 1)
  assert.equal(plan([event(a)], 'Atendimento').rows.at(-1).action, 'update')
  const reconcile = (remote) =>
    planSync(data, [{ ...linked(a), pending: true }], remote, day, 'Ocupado')
  assert.equal(reconcile([]).rows.at(-1).action, 'send')
  assert.equal(reconcile([event(a)]).rows.at(-1).action, 'update')
})

test('a simulação permite ida, volta, cancelamento e desconexão sem rede', () => {
  let data = example()
  const demo = makeSimulation()
  const save = (appointments) => {
    const next = { ...data, appointments }
    validateClinic(next, data)
    data = next
  }
  assert.ok(demo.connect().connected)
  const review = () => demo.review(data, 'Ocupado').preview
  const initial = review()
  assert.ok(initial.rows.some((r) => r.action === 'send'))
  const first = demo.apply(data, initial.ticket, save)
  assert.equal(first.busy[0].time, '12:30')
  assert.throws(() => demo.apply(data, initial.ticket, save))
  assert.equal(review().rows.length, 0)
  for (const action of ['move', 'cancel']) {
    demo.simulate(data)
    const preview = review()
    assert.ok(preview.rows.some((row) => row.action === action))
    demo.apply(data, preview.ticket, save)
    assert.equal(review().rows.length, 0)
  }
  assert.equal(demo.disconnect().connected, false)
  assert.deepEqual(demo.connect().busy, [])
  assert.equal(review().rows.length, 0)
})

test('a fila adota a revisão sincronizada e recusa interferir em um salvamento pendente', async () => {
  const queue = changesQueue(
    4,
    async (op) => ({ revision: op.revision + 1 }),
    () => {},
  )
  queue.adopt(4, 7)
  assert.equal(queue.revision, 7)
  assert.throws(() => queue.adopt(4, 8))
  queue.add(example())
  assert.throws(() => queue.adopt(7, 9))
  await queue.flush()
  assert.equal(queue.revision, 8)
})

test('um horário remoto deslocado e não aceito continua ocupado, mesmo com a origem fora da janela', () => {
  const { data, a, plan } = scenario()
  const move = event({ ...a, date: day, time: '17:45' })
  const original = data.appointments[0]
  const occupied = planSync(data, [linked(original)], [move], day, 'Ocupado')
  assert.equal(occupied.rows[0].action, 'conflict')
  assert.deepEqual(occupied.busy, [asTime(move)])
  a.date = addDays(day, -1)
  assert.deepEqual(plan([move]).busy, [asTime(move)])
  a.date = addDays(day, 1)
  assert.deepEqual(plan([move]).busy, [])
})

test('uma única conferência pode remarcar e mudar o título genérico', () => {
  const { data, a, plan } = scenario()
  const move = event({ ...a, time: '17:45' })
  const result = plan([move], 'Atendimento')
  const row = result.rows.find((r) => r.appointmentId === a.id)
  assert.equal(row.action, 'move')
  assert.equal(row.newLabel, 'Atendimento')
  const next = acceptIncoming(data, [linked(a)], result.rows)
  assert.equal(next.bindings[0].label, 'Atendimento')
  assert.equal(
    planSync(
      { ...data, appointments: next.appointments },
      next.bindings,
      [move],
      day,
      'Atendimento',
    ).unchanged,
    1,
  )
})
