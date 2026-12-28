import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  addDays,
  archiveBlocker,
  canAttend,
  childStatus,
  createClinic,
  example,
  openVisit,
  primaryGuardian,
  saveChildRecord,
  today,
  uid,
  updateVisit,
  validateClinic,
} from '../src/clinic.ts'
import { makeReport } from '../src/reports.ts'
import { finish } from '../src/session.ts'
import { setAttendance, validateSchedule } from '../src/scheduling.ts'
import { createApi } from '../server/api.mjs'
import { openDatabase } from '../server/database.mjs'

function completed() {
  const d = example()
  const visit = d.visits[0]
  d.appointments = d.appointments.filter((a) => a.id === visit.appointmentId)
  return updateVisit(d, {
    ...visit,
    session: finish(visit.session, Date.now()),
  })
}

test('legado 0.5 conserva o primeiro responsável, sem inferir data de cadastro', () => {
  const d = example()
  for (const child of d.children) {
    delete child.primaryGuardianId
    delete child.status
    delete child.archivedAt
    delete child.createdAt
    delete child.diagnosis
    for (const g of child.guardians) delete g.notes
  }
  const c = d.children[0]
  validateClinic(d, d)
  assert.equal(canAttend(c), true)
  assert.equal(childStatus(c), 'active')
  assert.equal(primaryGuardian(c), c.guardians[0])
  const updated = saveChildRecord(d, { ...c, diagnosis: 'Em avaliação' })
  validateClinic(updated, d)
  assert.equal(updated.children[0].createdAt, undefined)
  assert.equal(updated.children[0].primaryGuardianId, c.guardians[0].id)
  assert.equal(c.primaryGuardianId, undefined)
  const first = saveChildRecord(createClinic(d.profile), c)
  assert.equal(first.children[0].createdAt, today())
  assert.equal(first.children[0].status, 'active')
  validateClinic(first)
})

test('responsável principal e pessoa que consentiu podem ser diferentes', () => {
  const d = example()
  const c = d.children[0]
  const second = c.guardians[1]
  const next = saveChildRecord(d, { ...c, primaryGuardianId: second.id })
  validateClinic(next, d)
  assert.equal(primaryGuardian(next.children[0]), second)
  assert.equal(next.children[0].consent.guardianId, c.guardians[0].id)
  assert.throws(
    () =>
      validateClinic(
        saveChildRecord(next, {
          ...next.children[0],
          guardians: [c.guardians[0]],
        }),
        next,
      ),
    /principal/,
  )
})

test('valida vínculo, situação, datas e tamanho dos campos privados', () => {
  const d = completed()
  const c = d.children[0]
  const copy = (changes) => ({
    ...d,
    children: [{ ...c, ...changes }, ...d.children.slice(1)],
  })
  const notes = (value) => [{ ...c.guardians[0], notes: value }, c.guardians[1]]
  validateClinic(
    copy({ diagnosis: 'a'.repeat(2000), guardians: notes('a'.repeat(500)) }),
    d,
  )
  for (const changes of [
    { primaryGuardianId: d.children[1].guardians[0].id },
    { primaryGuardianId: null },
    { diagnosis: 'a'.repeat(2001) },
    { diagnosis: 123 },
    { guardians: notes('a'.repeat(501)) },
    { guardians: notes(true) },
    { status: 'on-hold' },
    { status: null },
    { archivedAt: addDays(today(), 1) },
    { archivedAt: addDays(c.createdAt, -1) },
    { archivedAt: '2025-02-30' },
    { createdAt: addDays(c.createdAt, 1) },
    { createdAt: undefined },
  ])
    assert.throws(() => validateClinic(copy(changes), d))
})

test('pendências impedem a pausa, a alta e o arquivamento até a resolução', () => {
  const d = example()
  const c = d.children[0]
  const b = d.children[1]
  assert.match(archiveBlocker(d, c), /sessão/)
  assert.match(archiveBlocker(d, b), /agenda/i)
  const present = {
    ...d,
    appointments: setAttendance(
      d.appointments,
      d.appointments.find((a) => a.childId === b.id).id,
      'present',
    ),
  }
  assert.match(archiveBlocker(present, b), /evolução/)
  for (const changes of [
    { status: 'paused' },
    { status: 'discharged' },
    { archivedAt: today() },
  ]) {
    for (const [data, child] of [
      [d, c],
      [d, b],
      [present, b],
    ]) {
      assert.throws(
        () =>
          validateClinic(saveChildRecord(data, { ...child, ...changes }), data),
        /sessão|agenda|evolução/i,
      )
    }
  }
})

test('inatividade preserva o histórico, impede agenda e visita, permite reativação', () => {
  const d = completed()
  const c = d.children[0]
  const extra = {
    ...d.appointments[0],
    id: uid(),
    time: '08:00',
    status: 'scheduled',
  }
  const draft = openVisit(d, c.id)
  assert.equal(archiveBlocker(d, c), '')
  for (const changes of [
    { status: 'paused' },
    { status: 'discharged' },
    { archivedAt: today() },
  ]) {
    const next = saveChildRecord(d, { ...c, ...changes })
    const child = next.children[0]
    validateClinic(next, d)
    validateClinic(next, next)
    assert.equal(canAttend(child), false)
    assert.equal(next.visits[0], d.visits[0])
    assert.throws(() => openVisit(next, c.id), /reative/i)
    assert.throws(() => validateClinic(updateVisit(next, draft), next))
    assert.throws(() =>
      validateClinic({ ...next, children: next.children.slice(1) }, next),
    )
    assert.throws(
      () => validateSchedule([extra], next.children, [], []),
      /reative/i,
    )
    const active = saveChildRecord(next, {
      ...child,
      status: 'active',
      archivedAt: null,
    })
    validateClinic(active, next)
    assert.equal(canAttend(active.children[0]), true)
    assert.equal(openVisit(active, c.id).childId, c.id)
  }
})

test('ficha com alta permanece consultável e emite relatórios mesmo arquivada', () => {
  const data = completed()
  const discharged = saveChildRecord(data, {
    ...data.children[0],
    status: 'discharged',
  })
  const archived = saveChildRecord(discharged, {
    ...discharged.children[0],
    archivedAt: today(),
  })
  validateClinic(discharged, data)
  validateClinic(archived, discharged)
  const c = archived.children[0]
  const report = makeReport(archived, {
    childId: c.id,
    start: today(),
    end: today(),
    recipient: 'Família',
    conclusion: 'Registro fictício da última sessão.',
    options: { includeGuardian: true },
  })
  const issued = { ...archived, reports: [report] }
  validateClinic(issued, archived)
  assert.equal(report.sessions[0].attempts, 19)
  assert.equal(report.content.guardian.name, primaryGuardian(c).name)
  const restored = saveChildRecord(issued, { ...c, archivedAt: null })
  validateClinic(restored, issued)
  assert.equal(childStatus(restored.children[0]), 'discharged')
  assert.equal(canAttend(restored.children[0]), false)
  assert.equal(restored.reports[0], report)
})

test('ao inativar ou retirar consentimento, simulação preserva a resposta e revoga o acesso', () => {
  const d = completed()
  const c = d.children[0]
  const f = d.visits[0].family
  f.shared = { ...f.activity }
  f.expires = Date.now() + 60000
  f.response = 'Fizemos em casa'
  for (const changes of [
    { consent: null },
    { status: 'paused' },
    { status: 'discharged' },
    { archivedAt: today() },
  ]) {
    const next = saveChildRecord(d, { ...c, ...changes })
    validateClinic(next, d)
    const family = next.visits[0].family
    assert.equal(family.revoked, true)
    assert.equal(f.revoked, false)
    assert.equal(family.response, f.response)
    const on = saveChildRecord(next, c)
    validateClinic(on, next)
    assert.equal(on.visits[0].family.revoked, true)
    assert.throws(() => validateClinic({ ...next, visits: d.visits }, next))
  }
})

test('servidor bloqueia cadastro inválido, revoga links e mantém respostas após reativação', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'fono-cadastro-'))
  const db = await openDatabase(dir)
  t.after(async () => {
    try {
      await db.close()
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
  const api = createApi(db, Date.now)
  const initial = example()
  const reg = await api('register', null, {
    email: 'cadastro@example.invalid',
    password: uid(),
    profile: initial.profile,
  })
  const { cookie } = reg
  let { revision } = reg.result
  const save = async (data) => {
    const response = await api('data', cookie, { revision, opId: uid(), data })
    revision = response.result.revision
  }
  const bad = structuredClone(initial)
  bad.children[0].primaryGuardianId = initial.children[1].guardians[0].id
  await assert.rejects(save(bad), { status: 400 })
  await save(initial)
  const visit = initial.visits[0]
  const c = initial.children[0]
  const closed = updateVisit(initial, {
    ...visit,
    session: finish(visit.session, Date.now()),
  })
  const cleared = {
    ...closed,
    appointments: closed.appointments.map((a) =>
      a.childId === c.id && a.status === 'scheduled'
        ? { ...a, status: 'cancelled' }
        : a,
    ),
  }
  await save(cleared)
  const create = () =>
    api('family/create', cookie, { revision, visitId: visit.id })
  for (const changes of [
    { status: 'paused' },
    { status: 'discharged' },
    { archivedAt: today() },
  ]) {
    const {
      result: { token, id },
    } = await create()
    await api('portal/reply', null, { token, comment: 'Fizemos juntos' })
    const inactive = saveChildRecord(cleared, { ...c, ...changes })
    await save(inactive)
    await assert.rejects(create(), { status: 400 })
    await assert.rejects(api('portal/view', null, { token }), { status: 404 })
    await assert.rejects(
      api('portal/reply', null, { token, comment: 'Alterar' }),
      { status: 404 },
    )
    await save(cleared)
    await assert.rejects(api('portal/view', null, { token }), { status: 404 })
    const { result } = await api('export', cookie)
    const row = result.links.find((link) => link.id === id)
    assert.equal(row.revoked, true)
    assert.equal(row.response, 'Fizemos juntos')
  }
})
