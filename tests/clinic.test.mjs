import test from 'node:test'
import assert from 'node:assert/strict'
import {
  example,
  createClinic,
  validateClinic,
  openVisit,
  updateVisit,
  visitSeries,
  today,
  age,
} from '../src/clinic.ts'
import { record, finish, revise } from '../src/session.ts'
test('semente separa quatro crianças e as tentativas de Lia', () => {
  const data = example()
  validateClinic(data, createClinic(data.profile))
  assert.equal(data.children.length, 4)
  assert.equal(data.children[0].guardians.length, 2)
  assert.equal(
    data.appointments.filter((x) => x.childId === data.children[0].id).length,
    4,
  )
  assert.equal(age(data.children[0].birth), '5 anos')
  assert.equal(data.appointments.filter((x) => x.date === today()).length, 4)
  assert.equal(
    data.visits[0].session.rows.flat().reduce((a, b) => a + b),
    19,
  )
})
test('consentimento deve apontar para um responsável da ficha, mesmo na API', () => {
  const d = example(),
    child = d.children[1],
    tampered = structuredClone(d)
  tampered.children[1].consent.guardianId = d.children[0].guardians[0].id
  assert.throws(() => validateClinic(tampered, d), /consentimento/i)
  const v = openVisit(d, child.id)
  child.consent = null
  assert.throws(() => openVisit(d, child.id), /consentimento/i)
  assert.throws(
    () => validateClinic({ ...d, visits: [...d.visits, v] }, d),
    /consentimento/i,
  )
  assert.throws(
    () =>
      openVisit(
        d,
        d.children[0].id,
        d.appointments.find((a) => a.childId === child.id).id,
      ),
    /horário/,
  )
})
test('a sessão inicia zerada só com metas ativas e conserva seu retrato', () => {
  const d = example(),
    child = d.children[0]
  child.goals[0].status = 'paused'
  child.goals[1].status = 'achieved'
  const v = openVisit(d, child.id)
  assert.deepEqual(v.session.rows, [[0, 0, 0]])
  assert.equal(v.goals[0].id, child.goals[2].id)
  child.goals[2].name = 'Alterada'
  assert.notEqual(v.goals[0].name, child.goals[2].name)
  assert.equal(v.family.activity.instructions, '')
  assert.deepEqual(visitSeries(d, v, 0), [])
})
test('encerrar confirma presença e correções mantêm o histórico', () => {
  const d = example(),
    v = d.visits[0]
  const closed = {
    ...v,
    session: finish(
      record(v.session, { goal: 0, category: 0, delta: 1 }),
      Date.now(),
    ),
  }
  const next = updateVisit(d, closed)
  validateClinic(next, d)
  assert.equal(
    next.appointments.find((a) => a.id === v.appointmentId).status,
    'present',
  )
  assert.deepEqual(
    visitSeries(next, openVisit(next, v.childId), 0).map((p) => p.rate),
    [70],
  )
  const changed = structuredClone(next)
  changed.visits[0].session.note.next = 'modificado'
  assert.throws(() => validateClinic(changed, next))
  const correction = updateVisit(next, {
    ...closed,
    session: revise(next.visits[0].session, 'Revisão necessária'),
  })
  validateClinic(correction, next)
  assert.equal(correction.visits[0].session.versions.length, 1)
  assert.throws(() => validateClinic({ ...next, visits: [] }, next))
})
test('recusa valores inválidos e mudança de criança após a abertura', () => {
  const d = example(),
    incorrect = structuredClone(d)
  incorrect.visits[0].session.rows[0][0] = -1
  assert.throws(() => validateClinic(incorrect, d))
  assert.throws(() =>
    validateClinic(
      { ...d, visits: [{ ...d.visits[0], childId: d.children[1].id }] },
      d,
    ),
  )
  assert.throws(() =>
    validateClinic(
      {
        ...d,
        profile: { ...d.profile, logo: 'https://externo.invalid/imagem' },
      },
      d,
    ),
  )
})

test('autoria do fechamento permanece após alterar cadastro e corrigir evolução', () => {
  const d = example(),
    v = d.visits[0]
  const closed = updateVisit(d, {
    ...v,
    session: finish(v.session, Date.now()),
  })
  const next = { ...closed, profile: { ...d.profile, name: 'Nome novo' } }
  validateClinic(next, closed)
  const r = updateVisit(next, {
    ...v,
    session: revise(next.visits[0].session, 'Ajustar referência'),
  })
  validateClinic(r, next)
  const original = r.visits[0].session.versions[0]
  assert.deepEqual(original.author, {
    name: d.profile.name,
    crfa: d.profile.crfa,
  })
  original.author = { name: 'Nome novo', crfa: d.profile.crfa }
  assert.throws(() => validateClinic(r, next))
})
