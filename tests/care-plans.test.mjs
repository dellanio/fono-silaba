import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createApi } from '../server/api.mjs'
import { openDatabase } from '../server/database.mjs'
import { addDays, example, today, uid, validateClinic } from '../src/clinic.ts'
import { makeCarePlan, plansFor, upcomingReviews } from '../src/carePlans.ts'

function input(child, days = 30) {
  return {
    childId: child.id,
    reviewOn: addDays(today(), days),
    priority: '  Conversar sobre a rotina da escola.  ',
    goals: [{ goalId: child.goals[0].id, strategy: '  Jogo de turnos.  ' }],
    family: 'Alternar as falas durante o jantar.',
    school: '',
    reflection: '',
  }
}

function append(data, fields) {
  const item = makeCarePlan(data, fields)
  const next = { ...data, carePlans: [...(data.carePlans ?? []), item] }
  validateClinic(next, data)
  return next
}

test('o plano preserva só os dados selecionados da criança, das metas e da profissional', () => {
  const data = example()
  validateClinic(data, data)
  const child = data.children[0]
  child.goals[0].criterion = 'Em três rodadas.'
  const request = input(child)
  request.goals.unshift({ goalId: child.goals[2].id, strategy: 'Desenhar.' })
  const saved = append(data, request)
  const [first] = plansFor(saved, child.id)
  assert.equal(first.version, 1)
  assert.equal(first.recordedOn, today())
  assert.equal(first.priority, request.priority.trim())
  assert.equal(first.schoolName, child.school)
  assert.equal(first.childName, child.name)
  assert.equal(first.professional, data.profile.name)
  assert.equal(first.office, data.profile.office)
  assert.equal(first.crfa, data.profile.crfa)
  assert.deepEqual(
    first.goals.map((g) => g.goalId),
    request.goals.map((g) => g.goalId),
  )
  const { id, name, area, criterion } = child.goals[0]
  assert.deepEqual(first.goals[1], {
    goalId: id,
    name,
    area,
    criterion,
    strategy: 'Jogo de turnos.',
  })
  const encoded = JSON.stringify(first)
  for (const hidden of [
    child.guardians[0].name,
    child.diagnosis,
    child.complaint,
    child.birth,
    child.goals[1].name,
  ])
    assert.equal(encoded.includes(hidden), false)
  assert.deepEqual(plansFor(data, child.id), [])
  assert.deepEqual(upcomingReviews(data), [])
})

test('exige ficha ativa, consentimento e pelo menos uma meta ativa da própria criança', () => {
  const data = example()
  const [child, other, , noConsent] = data.children
  const request = input(child)
  assert.throws(() => makeCarePlan(data, input(noConsent)), /consentimento/i)
  for (const fields of [
    { childId: 'inexistente' },
    { goals: [] },
    { goals: null },
    { goals: [null] },
    { goals: [...request.goals, ...request.goals] },
    { goals: input(other).goals },
  ])
    assert.throws(() => makeCarePlan(data, { ...request, ...fields }))
  for (const status of ['paused', 'achieved']) {
    child.goals[0].status = status
    assert.throws(() => makeCarePlan(data, request), /meta/i)
  }
  child.goals[0].status = 'active'
  for (const status of ['discharged', 'paused']) {
    child.status = status
    assert.throws(() => makeCarePlan(data, request), /ficha/i)
  }
  child.status = 'active'
  child.archivedAt = today()
  assert.throws(() => makeCarePlan(data, request), /ficha/i)
})

test('valida datas civis, limites de texto, prioridade, estratégia e balanço de revisão', () => {
  const data = example()
  const request = input(data.children[0])
  const strategy = (value) => [{ ...request.goals[0], strategy: value }]
  for (const fields of [
    { priority: '   ' },
    { priority: null },
    { priority: 'a'.repeat(601) },
    { school: 'a'.repeat(601) },
    { family: 'a'.repeat(601) },
    { goals: strategy('   ') },
    { goals: strategy('a'.repeat(501)) },
    { family: 'x\0y' },
    { reflection: 'Ainda sem versão anterior' },
    { reviewOn: today() },
    { reviewOn: addDays(today(), -1) },
    { reviewOn: '9999-02-30' },
    { reviewOn: '31/12/9999' },
  ])
    assert.throws(() => makeCarePlan(data, { ...request, ...fields }))
  const saved = append(data, {
    ...request,
    priority: 'a'.repeat(600),
    goals: strategy('a'.repeat(500)),
    family: 'a'.repeat(600),
    school: 'a'.repeat(600),
  })
  for (const reflection of [null, '   ', 'a'.repeat(801)])
    assert.throws(() => makeCarePlan(saved, { ...request, reflection }))
  append(saved, { ...request, reflection: 'a'.repeat(800) })
})

test('a revisão usa a ficha atual sem reescrever o histórico, mesmo após mudar as metas', () => {
  const data = example()
  data.appointments = []
  data.visits = []
  const [child, other] = data.children
  const first = append(data, input(child))
  const both = append(first, input(other))
  const edited = structuredClone(both)
  const changed = edited.children[0]
  changed.name = 'Outra identificação'
  changed.school = ''
  changed.goals[0].status = 'achieved'
  changed.goals[1].name = 'Segunda meta alterada'
  edited.profile.name = 'Novo perfil'
  validateClinic(edited, both)
  const updated = append(edited, {
    ...input(changed),
    goals: [{ goalId: changed.goals[1].id, strategy: 'Usar desenhos.' }],
    reflection: 'A meta anterior foi alcançada.',
  })
  const [current, old] = plansFor(updated, child.id)
  assert.equal(current.version, 2)
  assert.notEqual(current.id, old.id)
  assert.equal(current.childName, changed.name)
  assert.equal(current.professional, edited.profile.name)
  assert.equal(current.goals[0].name, changed.goals[1].name)
  assert.deepEqual(old, first.carePlans[0])
  assert.equal(plansFor(updated, other.id)[0].version, 1)
  const paused = structuredClone(updated)
  paused.children[0].status = 'paused'
  paused.children[0].consent = null
  validateClinic(paused, updated)
  validateClinic(paused, paused)
  assert.deepEqual(paused.carePlans, updated.carePlans)
})

test('a gravação só aceita acrescentar uma versão fiel à ficha e preserva a ordem no JSONB', () => {
  const data = example()
  const request = input(data.children[0])
  const saved = append(data, request)
  const next = append(saved, {
    ...request,
    reflection: 'Rever o tema da conversa.',
  })
  const reorderedKeys = JSON.parse(JSON.stringify(next), (_, v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).reverse())
      : v,
  )
  validateClinic(reorderedKeys, saved)
  validateClinic(reorderedKeys, next)
  for (const change of [
    (all) => {
      all[0].priority = 'Mudou'
    },
    (all) => {
      all.reverse()
    },
    (all) => {
      all[1].version = 4
    },
    (all) => {
      all[1].id = all[0].id
    },
    (all) => {
      all[1].recordedOn = addDays(today(), -1)
    },
    (all) => {
      all[1].recordedOn = addDays(today(), 1)
    },
    (all) => {
      all[1].professional = 'Outro'
    },
    (all) => {
      all[1].goals[0].name = 'Alterada'
    },
    (all) => {
      all[1].goals[0].criterion = 'Inventado'
    },
    (all) => {
      all[1].childName = 'Outra'
    },
    (all) => {
      all[1].notes = 'Incluir dados extras'
    },
  ]) {
    const bad = structuredClone(next)
    change(bad.carePlans)
    assert.throws(() => validateClinic(bad, saved))
  }
  for (const carePlans of [null, {}, [], undefined])
    assert.throws(() => validateClinic({ ...next, carePlans }, saved))
  assert.throws(() => validateClinic(next, data))
})

test('as revisões pendentes incluem atrasadas, hoje e os próximos sete dias em ordem, só da última versão ativa', () => {
  const data = example()
  const [a, b, c, d] = data.children
  d.consent = { guardianId: d.guardians[0].id, date: today(), method: 'Termo' }
  const day = addDays(today(), 3)
  let saved = append(data, input(a, 10))
  saved = append(saved, input(b, 3))
  saved = append(saved, input(c, 2))
  saved = append(saved, input(d, 11))
  const due = () => upcomingReviews(saved, day).map((p) => p.childId)
  assert.deepEqual(due(), [c.id, b.id, a.id])
  saved = append(saved, { ...input(c, 30), reflection: 'Revisão concluída.' })
  assert.deepEqual(due(), [b.id, a.id])
  b.consent = null
  assert.deepEqual(due(), [a.id])
  a.archivedAt = today()
  assert.deepEqual(due(), [])
  a.archivedAt = null
  a.status = 'paused'
  assert.deepEqual(due(), [])
})

test('a restauração valida os registros antigos mesmo quando consultados sem uma versão anterior', () => {
  const data = example()
  const request = input(data.children[0])
  const saved = append(data, request)
  const updated = append(saved, {
    ...request,
    reflection: 'Fechamento do ciclo.',
  })
  const [first, last] = updated.carePlans
  for (const patch of [
    { version: 3 },
    { id: first.id },
    { childId: 'sem-ficha' },
    { goals: [{ ...last.goals[0], area: null }] },
    { goals: [] },
    { recordedOn: addDays(today(), -1) },
    { reviewOn: '2027-02-29' },
    { reflection: '' },
    { professional: '' },
    { office: null },
  ]) {
    const invalid = { ...updated, carePlans: [first, { ...last, ...patch }] }
    assert.throws(() => validateClinic(invalid, invalid))
  }
  const historical = {
    ...updated,
    carePlans: [
      {
        ...first,
        recordedOn: addDays(today(), -25),
        reviewOn: addDays(today(), -4),
      },
      last,
    ],
  }
  validateClinic(historical, historical)
})

test('a conta local mantém o histórico após rejeitar alterações e exclusões do plano', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'fono-plano-'))
  const db = await openDatabase(directory)
  t.after(async () => {
    try {
      await db.close()
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })
  const api = createApi(db, Date.now)
  const data = example()
  const { cookie, result } = await api('register', null, {
    email: 'planos@example.invalid',
    profile: data.profile,
    password: uid(),
  })
  let revision = result.revision
  async function save(data) {
    const r = await api('data', cookie, { revision, opId: uid(), data })
    revision = r.result.revision
  }
  const request = input(data.children[0])
  const first = makeCarePlan(data, request)
  const saved = { ...data, carePlans: [first] }
  await save(saved)
  const next = makeCarePlan(saved, {
    ...request,
    reflection: 'Continuar o trabalho com a escola.',
  })
  for (const carePlans of [
    [],
    [{ ...first, family: 'Nova instrução.' }],
    [first, { ...next, crfa: 'Outro' }],
    [first, { ...next, recordedOn: addDays(today(), -1) }],
  ])
    await assert.rejects(save({ ...data, carePlans }), { status: 400 })
  const revised = { ...data, carePlans: [first, next] }
  await save(revised)
  const restored = (await api('me', cookie)).result.data
  assert.deepEqual(restored.carePlans, revised.carePlans)
  validateClinic(restored, restored)
})
