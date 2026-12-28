import { test } from 'node:test'
import assert from 'node:assert/strict'
import { example, saveChildRecord, validateClinic } from '../src/clinic.ts'
import { publicActivity } from '../src/portal.ts'
import {
  issueSimulation,
  simulatedLinks,
  updateSimulation,
  visitFeedback,
  activeAccesses,
} from '../src/recipients.ts'

const start = Date.UTC(2026, 11, 28, 12)
function setup() {
  const d = example()
  const v = d.visits[0],
    c = d.children[0]
  v.family = issueSimulation(v.family, v.family.activity, c.guardians, start)
  return { d, v, c }
}
function links(v) {
  return simulatedLinks(v.family, v.id, 'Lia', 'Marina', 'Fonoaudióloga')
}

test('a simulação compartilha a mesma atividade com dois acessos independentes, sem revelar contatos', () => {
  const { d, v, c } = setup()
  const [a, b] = links(v)
  assert.deepEqual(a.task, b.task)
  assert.notEqual(a.id, b.id)
  assert.equal(a.guardianName, c.guardians[0].name)
  assert.equal(b.openedAt, null)
  v.family = updateSimulation(v.family, b.id, { kind: 'open' }, start + 1)
  v.family = updateSimulation(v.family, b.id, { kind: 'open' }, start + 2)
  v.family = updateSimulation(
    v.family,
    b.id,
    { kind: 'reply', comment: 'Em dupla!' },
    start + 3,
  )
  const [ana, joao] = links(v)
  assert.equal(ana.openedAt, null)
  assert.equal(ana.response, null)
  assert.equal(joao.openedAt, start + 1)
  assert.equal(joao.respondedAt, start + 3)
  assert.equal(publicActivity(joao).confirmed, true)
  assert.equal(publicActivity(ana).confirmed, false)
  assert.doesNotMatch(
    JSON.stringify(publicActivity(joao)),
    /João Martins|Ana Martins|guardian|Em dupla|openedAt|respondedAt/,
  )
  assert.doesNotThrow(() => validateClinic(d))
  assert.equal(visitFeedback(v, [])[0].guardianName, b.guardianName)
  v.family = updateSimulation(v.family, b.id, { kind: 'revoke' }, start + 4)
  assert.deepEqual(
    activeAccesses(links(v), v.id, start + 5).map((l) => l.id),
    [a.id],
  )
  assert.equal(
    updateSimulation(
      v.family,
      b.id,
      { kind: 'reply', comment: 'tarde' },
      start + 5,
    ),
    v.family,
  )
  assert.equal(
    updateSimulation(v.family, a.id, { kind: 'open' }, v.family.expires),
    v.family,
  )
  assert.equal(activeAccesses(links(v), v.id, v.family.expires).length, 0)
  assert.equal(visitFeedback(v, [])[0].comment, 'Em dupla!')
})

test('nova emissão conserva histórico sem duplicar o conteúdo e começa sem aberturas', () => {
  const { v, c, d } = setup()
  const [a, b] = links(v)
  v.family = updateSimulation(
    v.family,
    a.id,
    { kind: 'reply', comment: '' },
    start + 1,
  )
  v.family = updateSimulation(v.family, b.id, { kind: 'open' }, start + 2)
  v.family = issueSimulation(
    v.family,
    { ...v.family.activity, title: 'Novo texto' },
    c.guardians.slice(1),
    v.family.expires + 1,
  )
  assert.equal(v.family.archive.length, 2)
  assert.equal(v.family.archive[1].openedAt, start + 2)
  assert.ok(!JSON.stringify(v.family.archive).includes('instructions'))
  assert.equal(links(v).length, 1)
  assert.equal(links(v)[0].openedAt, null)
  assert.equal(visitFeedback(v, [])[0].title, a.task.title)
  assert.doesNotThrow(() => validateClinic(d))
})

test('retirada de consentimento e remoção de um responsável cancelam os acessos correspondentes', () => {
  const { d, c, v } = setup()
  const [a, b] = links(v)
  const original = structuredClone(d)
  const edited = saveChildRecord(d, {
    ...c,
    guardians: c.guardians.slice(0, 1),
  })
  validateClinic(edited, d)
  assert.deepEqual(
    activeAccesses(links(edited.visits[0]), v.id, start + 1).map((l) => l.id),
    [a.id],
  )
  assert.equal(links(edited.visits[0]).find((l) => l.id === b.id).revoked, true)
  const withdrawn = saveChildRecord(d, { ...c, consent: null })
  validateClinic(withdrawn, d)
  const restored = saveChildRecord(withdrawn, c)
  validateClinic(restored, withdrawn)
  assert.ok(links(restored.visits[0]).every((l) => l.revoked))
  assert.deepEqual(d, original)
})

test('a validação rejeita contatos de outra ficha, aberturas após a validade e destinatários duplicados', () => {
  for (const tamper of [
    (r, d) => (r[0].guardianId = d.children[1].guardians[0].id),
    (r, d) => (r[0].openedAt = d.visits[0].family.expires),
    (r) => r.push(r[0]),
    (r) => (r[0].task = { title: 'Não substituir o conteúdo revisado' }),
    (r) => (r.length = 0),
    (r) => (r[0].response = 'sem registro'),
  ]) {
    const { d, v } = setup()
    tamper(v.family.recipients, d)
    assert.throws(() => validateClinic(d))
  }
})

test('a capacidade do piloto bloqueia a adição sem impedir a remoção de anexos', async () => {
  const { checkMediaSpace } = await import('../src/storage.ts')
  const data = example()
  const over = {
    ...data,
    activityTemplates: Array.from({ length: 30 }, () => ({
      media: { image: 'a'.repeat(145000) },
    })),
  }
  assert.throws(() => checkMediaSpace(data, over), /espaço disponível/)
  assert.doesNotThrow(() => checkMediaSpace(over, data))
  assert.doesNotThrow(() =>
    checkMediaSpace(data, {
      ...data,
      activityTemplates: over.activityTemplates.slice(0, 1),
    }),
  )
})
