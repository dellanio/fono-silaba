import { test } from 'node:test'
import assert from 'node:assert/strict'
import { example, saveChildRecord, updateVisit } from '../src/clinic.ts'
import { record, finish, revise } from '../src/session.ts'
import {
  clinicEvents,
  auditCsv,
  auditDay,
  matchesAudit,
  demoHistory,
} from '../src/audit.ts'
import { createTeamDemo } from '../src/teamDemo.ts'

test('a retirada de consentimento e a edição de dados não reproduzem conteúdo privado', () => {
  const data = example(),
    patient = data.children[0]
  const next = saveChildRecord(data, {
    ...patient,
    consent: null,
    notes: 'Não compartilhar',
  })
  const events = clinicEvents(data, next)
  assert.deepEqual(
    new Set(events.map((e) => e.kind)),
    new Set(['consentRemoved', 'childUpdated']),
  )
  assert.ok(events.every((e) => e.childId === patient.id))
  assert.doesNotMatch(JSON.stringify(events), /compartilhar|Lia|Marina|Martins/)
  assert.deepEqual(clinicEvents(data, structuredClone(data)), [])
})
test('contagem, finalização e correção deixam eventos separados sem texto da sessão', () => {
  const d = example(),
    v = d.visits[0]
  const counted = updateVisit(d, {
    ...v,
    session: record(v.session, { goal: 0, category: 0, delta: 1 }),
  })
  const closed = updateVisit(counted, {
    ...v,
    session: finish(counted.visits[0].session, Date.now()),
  })
  const corrected = updateVisit(closed, {
    ...v,
    session: revise(closed.visits[0].session, 'Texto privado'),
  })
  assert.deepEqual(
    clinicEvents(d, counted).map((e) => e.kind),
    ['draft'],
  )
  assert.ok(clinicEvents(counted, closed).some((e) => e.kind === 'closed'))
  assert.deepEqual(
    clinicEvents(closed, corrected).map((e) => e.kind),
    ['correction'],
  )
  assert.ok(
    !JSON.stringify(clinicEvents(closed, corrected)).includes('privado'),
  )
})
test('o intervalo inclui o dia inteiro em São Paulo e combina área, papel e criança', () => {
  const row = {
    at: Date.parse('2026-12-30T02:59:59.999Z'),
    kind: 'linkOpened',
    role: 'family',
    childId: 'a',
  }
  const f = {
    start: '2026-12-29',
    end: '2026-12-29',
    area: 'family',
    role: 'family',
    childId: 'a',
  }
  assert.equal(auditDay(row.at), '2026-12-29')
  assert.ok(matchesAudit(row, f))
  assert.ok(!matchesAudit({ ...row, at: row.at + 1 }, f))
  for (const k of ['area', 'role', 'childId'])
    assert.ok(!matchesAudit(row, { ...f, [k]: 'different' }))
})
test('o CSV omite nomes por padrão e trata fórmulas, aspas e quebras de linha', () => {
  const row = {
    seq: 1,
    at: Date.now(),
    role: 'professional',
    kind: 'opened',
    actor: '  =SOMA(1)',
    childId: 'abc',
    ref: 'xyz',
  }
  const names = new Map([['abc', '@Teste; "B"\nA']])
  const minimal = auditCsv([row], names, false)
  assert.ok(!/SOMA|Teste|abc|xyz/.test(minimal))
  const csv = auditCsv([row], names, true)
  assert.match(csv, /'\s*=SOMA/)
  assert.match(csv, /'@Teste; ""B"" A/)
  assert.equal(csv.trim().split('\n').length, 2)
})
test('a demonstração acompanha a agenda, distingue a consulta da verificação periódica e registra quem abriu', () => {
  const d = example(),
    history = demoHistory(d),
    demo = createTeamDemo(d, history.add)
  const officeId = demo
    .request('list', {})
    .offices.find((x) => x.role === 'professional').id
  const slotId = demo
    .request('board', { officeId })
    .board.slots.find((s) => s.canAttend).id
  const before = history.rows.length
  demo.request('board', { officeId, slotId })
  assert.equal(history.rows.length, before + 1)
  assert.equal(history.rows[0].kind, 'opened')
  assert.equal(history.rows[0].actor, 'Beatriz Lima')
  assert.equal(history.rows[0].role, 'professional')
})
