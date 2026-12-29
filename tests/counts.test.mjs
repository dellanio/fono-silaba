import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  example,
  openVisit,
  updateVisit,
  saveChildRecord,
} from '../src/clinic.ts'
import { record, undo, finish } from '../src/session.ts'
import {
  prepareCounts,
  reviewCounts,
  sampleCounts,
  countTotal,
} from '../src/counts.ts'
import { createCountStore, countLifetime } from '../src/countStore.ts'
import { changesQueue, RequestFailure } from '../src/storage.ts'
import { randomBytes } from 'node:crypto'

function tap(visit, goal = 0) {
  return {
    ...visit,
    session: record(visit.session, { goal, category: 0, delta: 1 }),
  }
}
const data = example(),
  original = data.visits[0],
  next = tap(original)
const draft = prepareCounts(original, next)
const key = () => ({
  scope: randomBytes(16).toString('hex'),
  secret: randomBytes(32).toString('base64'),
})
function memory() {
  const entries = new Map()
  return {
    get length() {
      return entries.size
    },
    key(i) {
      return [...entries.keys()][i]
    },
    getItem(k) {
      return entries.get(k) ?? null
    },
    setItem(k, v) {
      entries.set(k, v)
    },
    removeItem(k) {
      entries.delete(k)
    },
    entries,
  }
}

test('a simulação de 19 para 20 mantém a contagem por meta, desfazer e notas atuais', () => {
  const copy = sampleCounts(data)
  const withNote = updateVisit(data, {
    ...original,
    session: {
      ...original.session,
      note: { ...original.session.note, observation: 'Observação atualizada' },
    },
  })
  const result = reviewCounts(withNote, copy)
  assert.equal(result.state, 'ready')
  assert.equal(countTotal(result.visit.session.rows), 20)
  assert.deepEqual(undo(result.visit.session).rows, original.session.rows)
  assert.equal(result.visit.session.note.observation, 'Observação atualizada')
  assert.equal(countTotal(original.session.rows), 19)
  assert.equal(reviewCounts(updateVisit(data, next), copy).state, 'same')
  assert.doesNotMatch(
    JSON.stringify(copy),
    /Lia|Martins|Nomear|sacola|activity|note|author|family|profile/,
  )
})
test('recria sessão nova sem confirmar presença, cobrar ou finalizar', () => {
  const child = data.children[1],
    slot = data.appointments.find((a) => a.childId === child.id)
  const newVisit = openVisit(data, child.id, slot.id)
  const first = prepareCounts(null, tap(newVisit))
  const r = reviewCounts(data, first)
  assert.equal(r.state, 'ready')
  assert.equal(r.visit.id, newVisit.id)
  const resolved = updateVisit(data, r.visit)
  assert.deepEqual(resolved.appointments, data.appointments)
  assert.deepEqual(resolved.billing, data.billing)
  assert.equal(r.visit.session.closed, null)
  assert.equal(
    reviewCounts(updateVisit(data, tap({ ...newVisit, id: 'outra' })), first)
      .state,
    'blocked',
  )
  assert.equal(
    reviewCounts(
      {
        ...data,
        appointments: data.appointments.map((a) =>
          a === slot ? { ...a, providerId: 'colega' } : a,
        ),
      },
      first,
    ).state,
    'blocked',
  )
})
test('não reabre evolução, não troca autoria e não sobrescreve outra contagem', () => {
  const changed = updateVisit(data, tap(original, 1))
  assert.equal(reviewCounts(changed, draft).state, 'changed')
  const closed = updateVisit(data, {
    ...original,
    session: finish(original.session, Date.now()),
  })
  assert.equal(reviewCounts(closed, draft).state, 'blocked')
  const revoked = saveChildRecord(data, { ...data.children[0], consent: null })
  assert.equal(reviewCounts(revoked, draft).state, 'blocked')
  for (const altered of [
    { goals: ['bad'] },
    { date: '2020-01-01' },
    { versions: 2 },
    { childId: data.children[1].id },
    { latest: { ...draft.latest, rows: [[-1, 1, 2]] } },
    { latest: { ...draft.latest, note: {} } },
    null,
  ]) {
    assert.equal(
      reviewCounts(data, altered ? { ...draft, ...altered } : null).state,
      'blocked',
    )
  }
})
test('uma resposta perdida admite só a base ou o envio em trânsito e evita a soma duplicada', () => {
  const last = tap(next, 2)
  const d = prepareCounts(original, last, next)
  assert.equal(reviewCounts(data, d).state, 'ready')
  const resumed = reviewCounts(updateVisit(data, next), d)
  assert.equal(resumed.state, 'ready')
  assert.deepEqual(resumed.visit.session.rows, last.session.rows)
  assert.equal(reviewCounts(updateVisit(data, last), d).state, 'same')
})
test('cópias cifradas sobrevivem à reabertura, separam contas e expiram após 24 horas', async () => {
  const store = memory(),
    credentials = key()
  let now = 10000
  const open = (c = credentials) => createCountStore(store, c, () => now)
  const a = await open()
  const item = await a.save('a', draft)
  const raw = JSON.stringify([...store.entries])
  for (const s of [
    original.id,
    original.childId,
    credentials.secret,
    'rows',
    'latest',
    'Lia',
    'observation',
  ])
    assert.ok(!raw.includes(s))
  assert.deepEqual(
    (await (await open()).list()).map((x) => x.draft),
    [draft],
  )
  assert.deepEqual(await (await open(key())).list(), [])
  assert.equal(a.current(item), true)
  await a.save('a', prepareCounts(original, tap(next)))
  assert.equal(a.current(item), false)
  assert.equal(a.remove(item), false)
  assert.equal((await a.list()).length, 1)
  now += countLifetime
  assert.equal((await a.list()).length, 0)
  assert.equal(store.length, 0)
})
test('um registro corrompido não substitui o original nem impede a leitura dos demais', async () => {
  const store = memory(),
    access = await createCountStore(store, key())
  const item = await access.save('a', draft)
  await access.save('b', draft)
  store.setItem(item.key, 'dados inválidos')
  const rows = await access.list()
  assert.equal(rows.length, 2)
  assert.equal(rows.filter((r) => r.draft === null).length, 1)
  assert.equal(rows.filter((r) => r.draft !== null).length, 1)
})
test('fila preserva o envio inicial e reúne apenas toques consecutivos da mesma sessão', async () => {
  let online = false
  const writes = [],
    statuses = []
  const queue = changesQueue(
    11,
    async (op) => {
      writes.push(op)
      if (!online) throw new RequestFailure('Sem conexão', 0)
      return { revision: op.revision + 1 }
    },
    (s) => statuses.push(s),
  )
  queue.add({ i: 0 }, 'a')
  await queue.flush()
  for (let i = 1; i <= 20; i++) queue.add({ i }, 'a')
  queue.add({ i: 21 }, 'b')
  queue.add({ i: 22 })
  queue.add({ i: 23 }, 'a')
  assert.equal(statuses.at(-1).retryable, true)
  online = true
  await queue.retry()
  assert.deepEqual(
    writes.map((o) => o.data.i),
    [0, 0, 20, 21, 22, 23],
  )
  assert.deepEqual(writes[0], writes[1])
  assert.equal(queue.revision, 16)
  assert.equal(queue.pending, false)
})
test('conflito, credencial vencida e validação recusada ficam fora do reenvio automático', async () => {
  for (const code of [400, 401, 403, 409, 413]) {
    let last
    const queue = changesQueue(
      1,
      async () => {
        throw new RequestFailure('falha', code)
      },
      (s) => (last = s),
    )
    queue.add({})
    await queue.flush()
    assert.equal(last.retryable, false)
  }
})

import { createCountJournal } from '../src/countJournal.ts'
test('o rascunho da aba preserva o último toque enquanto chega a confirmação do primeiro', async () => {
  const storage = memory(),
    credentials = key(),
    access = await createCountStore(storage, credentials)
  const statuses = []
  const journal = createCountJournal((s) => statuses.push(s))
  journal.capture(original, next)
  journal.connect(access)
  const first = updateVisit(data, next)
  journal.begin(first)
  const last = tap(next, 2)
  journal.capture(next, last)
  await journal.settled()
  assert.equal(statuses.at(-1), 'saved')
  const other = await createCountStore(storage, credentials)
  const copy = (await other.list())[0].draft
  assert.equal(reviewCounts(first, copy).state, 'ready')
  assert.equal(reviewCounts(data, copy).state, 'ready')
  journal.confirm(first)
  await journal.settled()
  const after = (await other.list())[0]
  assert.equal(reviewCounts(first, after.draft).state, 'ready')
  const second = updateVisit(first, last)
  journal.begin(second)
  journal.confirm(second)
  assert.equal(statuses.at(-1), 'ready')
  assert.equal(storage.length, 0)
})
test('um retorno do servidor mais rápido que a gravação local não deixa cópias órfãs', async () => {
  const storage = memory(),
    access = await createCountStore(storage, key())
  const journal = createCountJournal(() => {})
  journal.connect(access)
  const first = updateVisit(data, next)
  journal.capture(original, next)
  journal.begin(first)
  journal.confirm(first)
  await new Promise((resolve) => setTimeout(resolve, 12))
  assert.equal(storage.length, 0)
})
test('sem espaço no navegador o aviso não impede confirmar a operação no servidor', async () => {
  const storage = memory()
  storage.setItem = () => {
    throw Error('Sem espaço')
  }
  const access = await createCountStore(storage, key())
  let state
  const journal = createCountJournal((s) => (state = s))
  journal.connect(access)
  journal.capture(original, next)
  await journal.settled()
  assert.equal(state, 'unavailable')
  journal.confirm(updateVisit(data, next))
  assert.equal(state, 'ready')
})

test('o intervalo de reenvio avança por falha de rede, sem reiniciar por toque', async () => {
  let status,
    offline = true
  const queue = changesQueue(
    1,
    async (op) => {
      if (offline) throw new RequestFailure('Sem rede', 0)
      return { revision: op.revision + 1 }
    },
    (value) => (status = value),
  )
  queue.add({ n: 1 }, 'a')
  await queue.flush()
  assert.equal(status.attempts, 1)
  queue.add({ n: 2 }, 'a')
  assert.equal(status.attempts, 1)
  await queue.retry()
  assert.equal(status.attempts, 2)
  offline = false
  await queue.retry()
  assert.equal(status.attempts, 0)
  assert.equal(status.retryable, false)
})
