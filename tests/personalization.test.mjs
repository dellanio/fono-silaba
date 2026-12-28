import test from 'node:test'
import assert from 'node:assert/strict'
import { pilot } from '../src/fixtures.ts'
import { today, addDays } from '../src/clinic.ts'
import {
  makeReport,
  validateReports,
  recipients,
  reportChoices,
} from '../src/reports.ts'

function setup() {
  const d = pilot(),
    c = d.children[0],
    end = today()
  c.diagnosis = 'Hipótese de teste'
  c.school = 'Escola Horizonte'
  c.primaryGuardianId = c.guardians[1].id
  c.guardians[1].notes = 'Privado'
  c.guardians[1].phone = 'Privado'
  c.notes = 'Privado'
  c.history = { school: 'Privado' }
  const v = d.visits.filter((v) => v.childId === c.id && v.session.closed)
  for (const [i, item] of v.entries())
    item.session.note = {
      activity: 'Brincadeira ' + i,
      observation: 'Resposta ' + i,
      guidance: 'Recado ' + i,
      next: 'Plano ' + i,
    }
  const scope = { childId: c.id, start: addDays(end, -89), end }
  const make = (recipient, options) =>
    makeReport(d, { ...scope, recipient, options, conclusion: 'Conferido.' })
  const pick = (i, field) => ({ visitId: v[i].id, field })
  return { d, c, v, make, pick, scope }
}
test('os três modelos omitem informações privadas e opcionais por padrão', () => {
  const { make, c } = setup()
  for (const to of recipients) {
    const r = make(to, {})
    assert.deepEqual(r.content, { addressee: '', guidance: '', excerpts: [] })
    assert.equal(r.birth, to === 'Escola' ? '' : c.birth)
    assert.doesNotMatch(
      JSON.stringify(r),
      /Hipótese de teste|Privado|Horizonte|Recado|Brincadeira|Plano|Resposta|João Martins/,
    )
  }
})
test('cada público recebe apenas os campos permitidos e as seleções na ordem das sessões', () => {
  const { d, c, make, pick } = setup()
  const family = make('Família', {
    includeGuardian: true,
    addressee: '  Casa  ',
    excerpts: [pick(7, 'guidance'), pick(0, 'activity')],
  })
  assert.deepEqual(family.content.guardian, {
    name: c.guardians[1].name,
    relation: c.guardians[1].relation,
  })
  assert.equal(family.content.addressee, 'Casa')
  assert.deepEqual(
    family.content.excerpts.map((e) => e.text),
    ['Brincadeira 0', 'Recado 7'],
  )
  const school = make('Escola', {
    includeSchool: true,
    excerpts: [pick(2, 'activity')],
    guidance: '  Apoio em sala.  ',
  })
  assert.equal(school.content.school, c.school)
  assert.equal(school.content.guidance, 'Apoio em sala.')
  const medical = make('Médico', {
    includeDiagnosis: true,
    excerpts: [pick(0, 'observation'), pick(1, 'next')],
  })
  assert.equal(medical.content.diagnosis, c.diagnosis)
  for (const report of [family, school, medical]) {
    assert.doesNotMatch(JSON.stringify(report), /Privado/)
    validateReports({ ...d, reports: [report] }, d)
  }
})
test('recusa combinações indevidas, duplicações, sessões abertas ou de fora do período e campos longos', () => {
  const { d, v, c, make, pick, scope } = setup()
  for (const [target, bad] of [
    ['Família', { includeDiagnosis: true }],
    ['Médico', { includeSchool: true }],
    ['Escola', { includeGuardian: true }],
    ['Família', { excerpts: [pick(0, 'observation')] }],
    ['Escola', { excerpts: [pick(0, 'guidance')] }],
    ['Médico', { excerpts: [pick(0, 'guidance')] }],
    ['Família', { excerpts: [pick(1, 'activity'), pick(1, 'activity')] }],
    [
      'Família',
      {
        excerpts: [
          {
            visitId: d.visits.find((i) => !i.session.closed).id,
            field: 'activity',
          },
        ],
      },
    ],
    ['Médico', { includeLogo: true }],
    ['Família', { addressee: 'A'.repeat(151) }],
    ['Família', { guidance: 'a'.repeat(1801) }],
  ])
    assert.throws(() => make(target, bad))
  v[0].date = addDays(scope.start, -1)
  v[1].childId = d.children[1].id
  v[2].session.note.activity = '   '
  for (const i of [0, 1, 2])
    assert.throws(() => make('Escola', { excerpts: [pick(i, 'activity')] }))
  assert.ok(
    reportChoices(d, scope, 'Escola').every(
      (e) =>
        e.field === 'activity' &&
        !v.slice(0, 3).some((x) => x.id === e.visitId),
    ),
  )
  c.diagnosis = '   '
  assert.throws(() => make('Médico', { includeDiagnosis: true }))
})
test('a validação reconstrói o documento e o acervo não muda com a ficha', () => {
  const { d, c, v, make, pick } = setup()
  const original = make('Médico', {
    includeDiagnosis: true,
    excerpts: [pick(0, 'activity')],
  })
  for (const change of [
    (r) => (r.content.diagnosis = 'Alterado'),
    (r) => (r.content.excerpts[0].text = 'Assunto de outra sessão'),
    (r) => (r.content.excerpts[0].date = today()),
    (r) => (r.content.excerpts[0].field = 'guidance'),
    (r) => (r.content.contact = c.guardians[0]),
    (r) => (r.recipient = 'Escola'),
    (r) => (r.content.school = 'Escola privada'),
    (r) => (r.content.addressee = 3),
  ]) {
    const copy = structuredClone(original)
    change(copy)
    assert.throws(() => validateReports({ ...d, reports: [copy] }, d))
  }
  const previous = structuredClone({ ...d, reports: [original] })
  c.diagnosis = 'Nova hipótese'
  v[0].session.note.activity = 'Outro texto'
  d.reports = [original]
  const revised = make('Médico', {
    includeDiagnosis: true,
    excerpts: [pick(0, 'activity')],
  })
  assert.equal(revised.version, 2)
  assert.equal(revised.content.diagnosis, 'Nova hipótese')
  assert.equal(original.content.excerpts[0].text, 'Brincadeira 0')
  validateReports({ ...d, reports: [original, revised] }, previous)
})
