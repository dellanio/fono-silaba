import test from 'node:test'
import assert from 'node:assert/strict'
import { addDays, example, today } from '../src/clinic.ts'
import { pilotWithRecords } from '../src/fixtures.ts'
import { validateSchedule } from '../src/scheduling.ts'
import { acceptIncoming, asTime, planSync } from '../src/calendarSync.ts'
import { createTeamDemo } from '../src/teamDemo.ts'
import { applyTeamCommand, teamBoard, TeamDenied } from '../src/team.ts'
import { record } from '../src/session.ts'

const day = today()
const data = example()
const [lia, caio, alice] = data.children
const professional = { providerId: 'prof-a', providerName: 'Profissional A' }
const other = { providerId: 'prof-b', providerName: 'Profissional B' }
const first = {
  id: 'a',
  childId: lia.id,
  date: day,
  time: '09:00',
  duration: 90,
  status: 'scheduled',
  replacementFor: null,
  ...professional,
}
const middle = {
  ...first,
  ...other,
  id: 'b',
  childId: caio.id,
  time: '09:15',
  duration: 20,
}
const last = {
  ...first,
  id: 'c',
  childId: alice.id,
  time: '10:00',
  duration: 30,
}
const valid = (slots, previous = []) =>
  validateSchedule(slots, data.children, [], previous)

test('encontra conflito por profissional e por criança mesmo com outro atendimento intercalado', () => {
  valid([first, middle, { ...last, ...other }])
  assert.throws(() => valid([last, middle, first]), /Conflito/)
  assert.throws(
    () => valid([middle, first, { ...last, ...other, childId: lia.id }]),
    /Conflito/,
  )
  valid([first, middle, { ...last, time: '10:30' }])
  valid([first, middle, { ...last, ...other, childId: lia.id, time: '10:30' }])
  valid([first, middle, { ...last, date: addDays(day, 1) }])
  valid([{ ...first, status: 'cancelled' }, middle, last], [first])
})

test('vínculo e identificação do profissional são estáveis inclusive nas reposições', () => {
  assert.throws(() => valid([{ ...first, ...other }], [first]))
  assert.throws(() =>
    valid([{ ...first, providerName: 'Outro nome' }], [first]),
  )
  const absence = { ...first, status: 'justified' }
  const replacement = {
    ...first,
    id: 'repor',
    date: addDays(day, 1),
    replacementFor: first.id,
  }
  valid([absence, replacement], [absence])
  assert.throws(
    () => valid([absence, { ...replacement, ...other }], [absence]),
    /reposição/,
  )
})

const personal = { ...data.appointments[0], time: '14:00' }
const office = { ...data, visits: [], appointments: [first, middle, personal] }
const link = (slot) => ({
  appointmentId: slot.id,
  eventId: 'google',
  label: 'Ocupado',
})
const event = (slot) => ({
  ...asTime(slot),
  id: 'google',
  etag: 'v1',
  cancelled: false,
  unsafe: false,
  transparent: false,
})

test('o Google Agenda só propõe enviar horários da titular e não altera horários da equipe', () => {
  const plan = planSync(office, [], [], day, 'Ocupado')
  assert.deepEqual(plan, {
    rows: [
      { appointmentId: personal.id, action: 'send', local: asTime(personal) },
    ],
    busy: [],
    unchanged: 0,
  })
  const teamOnly = { ...office, appointments: [first, middle] }
  const oldLink = [link(first)]
  const review = planSync(teamOnly, oldLink, [event(first)], day, 'Ocupado')
  assert.deepEqual(review, { rows: [], unchanged: 0, busy: [asTime(first)] })
  for (const action of ['cancel', 'move']) {
    const requested = {
      action,
      appointmentId: first.id,
      local: asTime(first),
      remote: asTime(personal),
    }
    assert.throws(() => acceptIncoming(teamOnly, oldLink, [requested]))
  }
})

test('uma remarcação do Google pode coincidir com outro profissional, mas nunca para a mesma criança', () => {
  const bindings = [link(personal)]
  const incoming = (remote) =>
    planSync(office, bindings, [event(remote)], day, 'Ocupado')
  const collision = incoming(first)
  assert.equal(collision.rows.length, 1)
  assert.equal(collision.rows[0].action, 'conflict')
  assert.deepEqual(
    acceptIncoming(office, bindings, collision.rows).appointments,
    office.appointments,
  )
  const parallel = { ...personal, time: '12:00' }
  const colleague = { ...middle, time: '12:00' }
  const shared = { ...office, appointments: [first, colleague, personal] }
  const { rows } = planSync(shared, bindings, [event(parallel)], day, 'Ocupado')
  assert.equal(rows.length, 1)
  assert.equal(rows[0].action, 'move')
  const applied = acceptIncoming(shared, bindings, rows, () => 'novo')
  assert.deepEqual(applied.appointments, [
    first,
    colleague,
    { ...personal, status: 'cancelled' },
    { ...parallel, id: 'novo' },
  ])
  assert.throws(
    () =>
      acceptIncoming(shared, bindings, [{ ...rows[0], remote: asTime(first) }]),
    /Conflito/,
  )
})

function scenario() {
  const original = pilotWithRecords()
  const snapshot = structuredClone(original)
  const { request } = createTeamDemo(original)
  const list = () => request('list', {})
  const board = (officeId = 'own', slotId) =>
    request('board', { officeId, slotId }).board
  const apply = (officeId, command, boardRevision = board(officeId).revision) =>
    request('apply', { officeId, command, boardRevision }).board
  const idFor = (role) => list().offices.find((item) => item.role === role).id
  return {
    original,
    snapshot,
    request,
    list,
    board,
    apply,
    pro: idFor('professional'),
    desk: idFor('reception'),
  }
}

test('a prévia alterna perfis e registra tentativas na cópia, sem alterar o exemplo pessoal', () => {
  const { original, snapshot, board, apply, pro, desk } = scenario()
  const ownerBoard = board()
  assert.equal(ownerBoard.role, 'owner')
  const simultaneous = ownerBoard.slots.filter(
    (a) => a.date === day && a.time === '09:00',
  )
  assert.deepEqual(
    new Set(simultaneous.map((a) => a.providerId)),
    new Set(['own', pro]),
  )
  const reception = board(desk)
  assert.equal(reception.role, 'reception')
  assert.ok(reception.slots.every((a) => !a.canAttend && !a.clinical))
  const clinician = board(pro)
  assert.equal(clinician.role, 'professional')
  assert.ok(clinician.slots.every((a) => a.providerId === pro))
  assert.ok(clinician.slots.every((a) => !a.clinical))
  const open = clinician.slots.find((a) => a.canAttend)
  const current = board(pro, open.id)
  assert.equal(current.slots.filter((a) => a.clinical).length, 1)
  const slot = current.slots.find((a) => a.id === open.id)
  const session = record(slot.clinical.session, {
    goal: 0,
    category: 1,
    delta: 1,
  })
  const command = { kind: 'session', id: slot.id, session, finish: true }
  assert.throws(() => apply(desk, command))
  const updated = apply(pro, command)
  assert.ok(updated.slots.every((a) => !a.clinical))
  const finished = board(pro, slot.id).slots.find((a) => a.id === slot.id)
  assert.equal(finished.visit, 'closed')
  assert.deepEqual(finished.clinical.session.rows[0], [0, 1, 0])
  assert.equal(board().slots.find((a) => a.id === slot.id).status, 'present')
  assert.throws(() => apply(desk, command, reception.revision), /Atualize/)
  assert.deepEqual(original, snapshot)
})

test('a recepção consegue agendar na prévia, mas a sessão sem consentimento fica bloqueada', () => {
  const { original, snapshot, board, apply, pro, desk } = scenario()
  const child = original.children.find((c) => !c.consent)
  const book = {
    kind: 'book',
    providerId: pro,
    childId: child.id,
    date: day,
    time: '12:00',
    duration: 45,
    weeks: 2,
  }
  apply(desk, book)
  const slots = board(pro).slots.filter((a) => a.childId === child.id)
  assert.equal(slots.length, 2)
  assert.ok(slots.every((a) => !a.canAttend && !a.clinical))
  assert.throws(() =>
    apply(pro, {
      kind: 'session',
      id: slots[0].id,
      session: {},
      finish: false,
    }),
  )
  assert.deepEqual(original, snapshot)
})

test('convites da prévia só funcionam na própria demonstração, uma única vez e até o vencimento', (t) => {
  const { request, list, board } = scenario()
  const invite = { email: 'convite@example.invalid', role: 'professional' }
  const { code } = request('invite', invite)
  assert.throws(() => request('invite', invite))
  assert.throws(() => scenario().request('accept', { code }))
  request('accept', { code })
  assert.throws(() => request('accept', { code }))
  const member = list().members.find((m) => m.email === invite.email)
  assert.equal(board(member.id).role, invite.role)
  request('revoke', { id: member.id })
  assert.throws(() => board(member.id))
  assert.ok(!list().offices.some((item) => item.id === member.id))
  const next = request('invite', invite)
  t.mock.method(Date, 'now', () => next.expires)
  assert.throws(() => request('accept', { code: next.code }))
  assert.ok(
    list().members.some(
      (m) => m.email === invite.email && m.status === 'expired',
    ),
  )
  assert.notEqual(request('invite', invite).code, next.code)
})

const member = (id, name, role = 'professional') => ({
  id,
  name,
  email: id + '@example.invalid',
  crfa: 'Exemplo ' + id,
  role,
  status: 'active',
  expires: 0,
})
const proA = member(first.providerId, first.providerName)
const proB = member(middle.providerId, middle.providerName)
const reception = member('recepcao', 'Recepção', 'reception')
const all = [proA, proB, reception]

for (const draft of [false, true]) {
  const state = draft ? 'rascunho' : 'presença sem sessão'
  test(
    'a titular resolve ' +
      state +
      ' de profissional com vínculo revogado e assume a autoria',
    () => {
      const board = teamBoard(office, all, proA, 1, first.id)
      const [source] = board.slots
      const attempt = record(source.clinical.session, {
        goal: 0,
        category: 1,
        delta: 1,
      })
      const before = draft
        ? applyTeamCommand(office, all, proA, {
            kind: 'session',
            id: source.id,
            session: attempt,
            finish: false,
          })
        : applyTeamCommand(office, all, reception, {
            kind: 'status',
            id: source.id,
            status: 'present',
          })
      const revoked = [{ ...proA, status: 'revoked' }, proB, reception]
      const slotFor = (actor) =>
        teamBoard(before, revoked, actor, 2, source.id).slots.find(
          (a) => a.id === source.id,
        )
      assert.equal(slotFor(proB), undefined)
      assert.equal(slotFor(reception).canAttend, false)
      assert.ok(!slotFor(reception).clinical)
      const pending = slotFor(null)
      assert.equal(pending.canAttend, true)
      assert.equal(pending.visit, draft ? 'draft' : 'none')
      const session = record(pending.clinical.session, {
        goal: 0,
        category: 0,
        delta: 1,
      })
      const command = { kind: 'session', id: source.id, session, finish: true }
      for (const actor of [proA, proB, reception])
        assert.throws(
          () => applyTeamCommand(before, revoked, actor, command),
          TeamDenied,
        )
      const next = applyTeamCommand(before, revoked, null, command)
      const visits = next.visits.filter((v) => v.appointmentId === source.id)
      assert.equal(visits.length, 1)
      const [visit] = visits
      assert.ok(visit.session.closed)
      assert.deepEqual(visit.session.rows[0], [1, draft ? 1 : 0, 0])
      assert.deepEqual(visit.session.author, {
        name: office.profile.name,
        crfa: office.profile.crfa,
      })
      const updated = next.appointments.find((a) => a.id === source.id)
      assert.equal(updated.status, 'present')
      assert.equal(updated.providerId, proA.id)
      assert.throws(() => applyTeamCommand(next, revoked, null, command))
    },
  )
}

test('a equipe não confirma presença em data futura', () => {
  const future = {
    ...office,
    appointments: [{ ...first, date: addDays(day, 1) }],
  }
  for (const actor of [null, reception, proA]) {
    assert.throws(() =>
      applyTeamCommand(future, all, actor, {
        kind: 'status',
        id: first.id,
        status: 'present',
      }),
    )
  }
})

test('uma reposição avulsa exige a criança e o profissional da falta e baixa a falta ao confirmar presença', () => {
  const absence = applyTeamCommand(office, all, reception, {
    kind: 'status',
    id: first.id,
    status: 'justified',
  })
  const book = {
    kind: 'book',
    replacementFor: first.id,
    childId: first.childId,
    providerId: proA.id,
    date: day,
    time: '12:00',
    duration: 45,
    weeks: 1,
  }
  for (const invalid of [
    { providerId: proB.id },
    { childId: alice.id },
    { weeks: 2 },
  ]) {
    assert.throws(() =>
      applyTeamCommand(absence, all, reception, { ...book, ...invalid }),
    )
  }
  const booked = applyTeamCommand(absence, all, reception, book)
  const replacement = booked.appointments.at(-1)
  assert.equal(replacement.replacementFor, first.id)
  assert.equal(
    booked.appointments.find((a) => a.id === first.id).status,
    'justified',
  )
  assert.throws(() =>
    applyTeamCommand(booked, all, reception, { ...book, time: '13:00' }),
  )
  const done = applyTeamCommand(booked, all, proA, {
    kind: 'status',
    id: replacement.id,
    status: 'present',
  })
  assert.equal(
    done.appointments.find((a) => a.id === first.id).status,
    'replaced',
  )
  assert.equal(
    done.appointments.find((a) => a.id === replacement.id).status,
    'present',
  )
})
