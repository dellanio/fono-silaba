import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pilot, sampleDocuments } from '../src/fixtures.ts'
import {
  createClinic,
  validateClinic,
  updateVisit,
  example,
} from '../src/clinic.ts'
import { finish, revise } from '../src/session.ts'
import { remaining, uncovered } from '../src/billing.ts'

test('a conta 0.3 permanece válida e o exemplo 0.4 tem oito sessões sem alterar a sessão aberta', () => {
  const legacy = example()
  validateClinic(legacy, legacy)
  const d = pilot()
  validateClinic(d, createClinic(d.profile))
  assert.equal(d.visits.filter((v) => v.session.closed).length, 8)
  assert.equal(d.visits.filter((v) => !v.session.closed).length, 1)
  assert.deepEqual(
    d.visits.find((v) => !v.session.closed).session.rows,
    legacy.visits[0].session.rows,
  )
  assert.equal(uncovered(d).length, 0)
  const { report, receipt } = sampleDocuments(d)
  assert.equal(report.sessions.length, 8)
  assert.equal(receipt.number, 1)
  assert.equal(receipt.cents, 60000)
})
test('presença e baixa no mesmo salvamento, correção e repetição sem consumir saldo adicional', () => {
  const d = pilot()
  const v = d.visits.find((v) => !v.session.closed),
    plan = d.billing.plans[0]
  const balance = (office) => remaining(office.billing, plan)
  assert.equal(balance(d), 2)
  const closed = updateVisit(
    d,
    { ...v, session: finish(v.session, Date.now()) },
    plan.id,
  )
  validateClinic(closed, d)
  assert.equal(balance(closed), 1)
  assert.equal(
    closed.appointments.find((a) => a.id === v.appointmentId).status,
    'present',
  )
  const saved = closed.visits.find((x) => x.id === v.id)
  const replay = updateVisit(closed, saved, plan.id)
  validateClinic(replay, closed)
  assert.equal(balance(replay), 1)
  const revising = updateVisit(replay, {
    ...saved,
    session: revise(saved.session, 'Ajuste de contagem'),
  })
  validateClinic(revising, replay)
  const corrected = revising.visits.find((x) => x.id === v.id)
  const again = updateVisit(
    revising,
    { ...corrected, session: finish(corrected.session, Date.now()) },
    plan.id,
  )
  validateClinic(again, revising)
  assert.equal(balance(again), 1)
  const deferred = updateVisit(
    d,
    { ...v, session: finish(v.session, Date.now()) },
    '',
  )
  validateClinic(deferred, d)
  assert.equal(balance(deferred), 2)
  assert.deepEqual(
    uncovered(deferred).map((x) => x.id),
    [v.id],
  )
})
