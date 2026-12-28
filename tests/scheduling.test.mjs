import assert from 'node:assert/strict'
import test from 'node:test'
import {
  firstMonday,
  repeatBooking,
  setAttendance,
  validateSchedule,
} from '../src/scheduling.ts'

const children = [
  { id: 'lia', birth: '2021-08-01' },
  { id: 'bia', birth: '2022-05-01' },
]
const slot = {
  id: 'a',
  childId: 'lia',
  date: '2026-12-27',
  time: '09:00',
  duration: 45,
  status: 'scheduled',
  replacementFor: null,
}
const absence = { ...slot, status: 'justified' }
const makeup = { ...slot, id: 'b', date: '2026-12-28', replacementFor: 'a' }
const check = (slots, previous = [], visits = []) =>
  validateSchedule(slots, children, visits, previous)

test('quatro semanas atravessam o ano sem deslocar domingo e hora local', () => {
  let n = 0
  const repeated = repeatBooking(slot, 4, () => 'horario' + ++n)
  assert.equal(firstMonday(slot.date), '2026-12-21')
  assert.equal(firstMonday('2026-12-28'), '2026-12-28')
  assert.deepEqual(
    repeated.map((x) => x.date),
    ['2026-12-27', '2027-01-03', '2027-01-10', '2027-01-17'],
  )
  assert.equal(new Set(repeated.map((x) => x.id)).size, 4)
  assert(repeated.every((x) => x.time === '09:00'))
  check(repeated)
  assert.throws(() => repeatBooking(makeup, 2, () => 'x'))
  assert.throws(() => repeatBooking(slot, 0, () => 'x'))
})

test('colisões atingem a série inteira e dois horários consecutivos são aceitos', () => {
  const adjacent = { ...slot, id: 'b', childId: 'bia', time: '09:45' }
  check([slot, adjacent])
  assert.throws(() => check([{ ...adjacent, time: '09:44' }, slot]), /Conflito/)
  assert.throws(() => check([slot, { ...adjacent, time: '08:30' }]), /Conflito/)
  const cancelled = { ...slot, status: 'cancelled' }
  check([cancelled, { ...adjacent, time: '09:00' }], [slot])
  assert.throws(() => check([slot], [cancelled]))
})

test('a agenda recusa data, vínculo e duração inválidos, apagar ou trocar dados históricos', () => {
  for (const bad of [
    { date: '2027-02-29' },
    { date: '2019-01-01' },
    { time: '23:30' },
    { time: '13:60' },
    { time: '9:00' },
    { duration: 0 },
    { duration: 2.3 },
    { childId: 'x' },
    { status: 'present' },
    { status: 'other' },
    { id: '' },
    { id: 'a'.repeat(65) },
    { replacementFor: 'x' },
  ])
    assert.throws(() => check([{ ...slot, ...bad }]))
  assert.throws(() => check([], [slot]))
  assert.throws(() => check([slot, slot]))
  assert.throws(() => check([{ ...slot, childId: 'bia' }], [slot]))
  assert.throws(() => check([{ ...slot, date: makeup.date }], [slot]))
})

test('somente uma reposição posterior por falta justificada e da mesma criança', () => {
  check([absence], [slot])
  check([absence, makeup], [absence])
  assert.throws(() => check([slot, makeup], [slot]))
  assert.throws(() =>
    check([absence, { ...makeup, childId: 'bia' }], [absence]),
  )
  assert.throws(() =>
    check([absence, { ...makeup, date: slot.date }], [absence]),
  )
  const other = { ...makeup, id: 'c', time: '12:00' }
  assert.throws(() => check([absence, makeup, other], [absence, makeup]))
  const cancelled = setAttendance([absence, makeup], 'b', 'cancelled')
  check([...cancelled, other], [absence, makeup])
})

test('a presença na reposição baixa a falta original uma vez e preserva o vínculo', () => {
  const old = [absence, makeup]
  const done = setAttendance(old, makeup.id, 'present')
  assert.deepEqual(
    done.map((x) => x.status),
    ['replaced', 'present'],
  )
  assert.equal(old[0].status, 'justified')
  check(done, old)
  check(done, done)
  assert.throws(() => check([absence, done[1]], old))
  assert.throws(() => check([done[0], makeup], old))
  assert.throws(() => check([{ ...slot, status: 'replaced' }], [slot]))
})

test('visita vinculada bloqueia falta, cancelamento e alterações incompatíveis', () => {
  const visit = {
    appointmentId: 'a',
    childId: 'lia',
    date: slot.date,
    session: { closed: null, versions: [] },
  }
  const present = { ...slot, status: 'present' }
  const closed = { ...visit, session: { ...visit.session, closed: 123 } }
  check([slot], [slot], [visit])
  check([present], [slot])
  check([present], [slot], [closed])
  assert.throws(() => check([slot], [slot], [closed]))
  assert.throws(() => check([absence], [slot], [visit]))
  assert.throws(() => check([slot], [slot], [{ ...visit, childId: 'bia' }]))
  assert.throws(() =>
    check([slot], [slot], [{ ...visit, appointmentId: 'outra' }]),
  )
  assert.throws(() => check([slot], [slot], [visit, visit]))
})

test('concluir a sessão da reposição confirma presença sem alterar os outros atendimentos', async () => {
  const { example, openVisit, updateVisit, validateClinic, uid } = await import(
    '../src/clinic.ts'
  )
  const { record, finish } = await import('../src/session.ts')
  const data = example()
  const original = data.appointments.find((a) => a.time === '10:00')
  const absent = {
    ...data,
    appointments: setAttendance(data.appointments, original.id, 'justified'),
  }
  validateClinic(absent, data)
  const extra = {
    ...original,
    id: uid(),
    time: '11:00',
    replacementFor: original.id,
  }
  const booked = { ...absent, appointments: [...absent.appointments, extra] }
  validateClinic(booked, absent)
  const visit = openVisit(booked, extra.childId, extra.id)
  const draft = updateVisit(booked, visit)
  validateClinic(draft, booked)
  assert.equal(
    draft.appointments.find((s) => s.id === original.id).status,
    'justified',
  )
  const done = updateVisit(draft, {
    ...visit,
    session: finish(
      record(visit.session, { goal: 0, category: 0, delta: 1 }),
      Date.now(),
    ),
  })
  validateClinic(done, draft)
  assert.equal(
    done.appointments.find((a) => a.id === original.id).status,
    'replaced',
  )
  assert.equal(
    done.appointments.find((a) => a.id === extra.id).status,
    'present',
  )
  assert.deepEqual(
    done.appointments.filter((a) => ![extra.id, original.id].includes(a.id)),
    data.appointments.filter((a) => a.id !== original.id),
  )
  validateClinic(done, done)
})
test('a sugestão de início evita conflitos nas quatro semanas e respeita cancelamentos', async () => {
  const { suggestTime } = await import('../src/scheduling.ts')
  const otherWeek = { ...slot, date: '2027-01-03', time: '08:00' }
  assert.equal(suggestTime([slot, otherWeek], slot.date, 45, 4), '10:00')
  assert.equal(suggestTime([slot, otherWeek], slot.date, 45, 1), '08:00')
  assert.equal(
    suggestTime([{ ...slot, status: 'cancelled' }], slot.date, 45, 1),
    '09:00',
  )
  assert.equal(suggestTime([], slot.date, 45, 1, '14:30'), '14:30')
})
