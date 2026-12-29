import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startLocal } from '../server/index.mjs'
import { example, updateVisit, saveChildRecord } from '../src/clinic.ts'
import { sampleCounts, countTotal, prepareCounts } from '../src/counts.ts'
import { record } from '../src/session.ts'
import { createCountStore } from '../src/countStore.ts'
import { createCountJournal } from '../src/countJournal.ts'
import { changesQueue, RequestFailure } from '../src/storage.ts'

test('contagem individual com duas sessões de login e perda de conexão', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'fono-contagem-'))
  let app = await startLocal({ directory, port: 0 })
  t.after(async () => {
    await app.close()
    await rm(directory, { recursive: true, force: true })
  })
  async function call(path, who, body, status = 200) {
    const res = await fetch(app.url + '/api/' + path, {
      method: !body ? 'GET' : path === 'data' ? 'PUT' : 'POST',
      headers: {
        Origin: app.url,
        'X-Fono': '1',
        Cookie: who?.cookie || '',
        'Content-Type': 'application/json',
      },
      body: body && JSON.stringify(body),
    })
    const obj = await res.json()
    assert.equal(res.status, status, path + ' ' + (obj.error || res.status))
    assert.match(res.headers.get('cache-control'), /no-store/)
    if (res.headers.has('set-cookie'))
      obj.cookie = res.headers.get('set-cookie').split(';')[0]
    return obj
  }
  const original = example()
  const login = { email: 'contagem@example.invalid', password: randomUUID() }
  const a = await call('register', null, {
    ...login,
    profile: original.profile,
  })
  const b = await call('login', null, login)
  const other = await call('register', null, {
    email: 'outra@example.invalid',
    password: randomUUID(),
    profile: original.profile,
  })
  const access = (user) => call('counts/access', user, { email: user.email })
  const me = () => call('me', a)
  const save = (user, data, revision, status) =>
    call(
      'data',
      user,
      { email: user.email, revision, data, opId: randomUUID() },
      status,
    )
  const saved = await save(a, original, a.revision)
  const key = await access(a)
  const draft = sampleCounts(original)
  const recover = (user, copy, revision, status = 200) =>
    call(
      'counts/recover',
      user,
      { email: user.email, scope: key.scope, draft: copy, revision },
      status,
    )
  await t.test(
    'a chave temporária exige conta correta e fica fora do cadastro e do histórico',
    async () => {
      await call('counts/access', null, { email: a.email }, 401)
      await call('counts/access', other, { email: a.email }, 401)
      assert.deepEqual(await access(b), key)
      assert.notEqual((await access(other)).secret, key.secret)
      assert.equal(Buffer.from(key.secret, 'base64').length, 32)
      assert.ok(!JSON.stringify(await me()).includes(key.secret))
      await recover(other, draft, other.revision, 409)
      await call(
        'data',
        other,
        {
          email: a.email,
          data: original,
          revision: other.revision,
          opId: randomUUID(),
        },
        401,
      )
      assert.equal((await call('me', other)).data.visits.length, 0)
    },
  )
  await t.test(
    'recuperação revisada mantém a anotação feita em outra aba e recusa uma gravação antiga',
    async () => {
      const v = original.visits[0]
      const withNote = updateVisit(original, {
        ...v,
        session: {
          ...v.session,
          note: { ...v.session.note, observation: 'Nota nova' },
        },
      })
      const revised = await save(b, withNote, saved.revision)
      await recover(a, draft, saved.revision, 409)
      await recover(
        a,
        { ...draft, latest: { ...draft.latest, note: 'outro texto' } },
        revised.revision,
        409,
      )
      await recover(a, draft, revised.revision)
      const latest = await me(),
        session = latest.data.visits[0].session
      assert.equal(session.note.observation, 'Nota nova')
      assert.equal(countTotal(session.rows), 20)
      assert.equal(session.closed, null)
      await recover(a, draft, revised.revision, 409)
      await recover(a, draft, latest.revision, 409)
      const events = await call('audit/list', a, {
        email: a.email,
        area: 'clinic',
      })
      assert.equal(
        events.rows.filter((e) => e.kind === 'countRecovered').length,
        1,
      )
      assert.ok(
        !JSON.stringify(events).includes('Nota nova') &&
          !JSON.stringify(events).includes(key.secret),
      )
    },
  )
  await t.test(
    '20 toques em 3 metas, confirmação perdida e reenvio sem duplicar',
    async () => {
      const initial = await me()
      let current = initial.data,
        attempts = 0
      const entries = []
      const queue = changesQueue(
        initial.revision,
        async (op) => {
          entries.push(op)
          const r = await call('data', a, { ...op, email: a.email })
          if (!attempts++) throw new RequestFailure('Sem resposta', 0)
          return r
        },
        () => {},
      )
      for (let i = 0; i < 20; i++) {
        const v = current.visits[0]
        current = updateVisit(current, {
          ...v,
          session: record(v.session, {
            goal: i % 3,
            category: i % 3,
            delta: 1,
          }),
        })
        queue.add(current, v.id)
      }
      await queue.flush()
      await queue.retry()
      assert.equal(queue.pending, false)
      assert.equal(entries.length, 3)
      assert.deepEqual(entries[0], entries[1])
      await app.close()
      app = await startLocal({ directory, port: 0 })
      assert.deepEqual(await access(a), key)
      const loaded = await me()
      assert.deepEqual(loaded.data, current)
      assert.equal(countTotal(loaded.data.visits[0].session.rows), 40)
    },
  )
  await t.test(
    'servidor parado, 20 toques e nova aba no mesmo navegador recuperam somente a contagem',
    async () => {
      const initial = await me()
      const store = new Map()
      const storage = {
        get length() {
          return store.size
        },
        key: (i) => [...store.keys()][i],
        setItem: (k, v) => store.set(k, v),
        getItem: (k) => store.get(k) ?? null,
        removeItem: (k) => store.delete(k),
      }
      const journal = createCountJournal(() => {})
      journal.connect(await createCountStore(storage, await access(a)))
      const queue = changesQueue(
        initial.revision,
        async (op) => {
          journal.begin(op.data)
          try {
            const response = await call('data', a, { ...op, email: a.email })
            journal.confirm(op.data)
            return response
          } catch (e) {
            if (e instanceof TypeError)
              throw new RequestFailure('Servidor parado', 0)
            throw e
          }
        },
        () => {},
      )
      await app.close()
      let current = initial.data
      for (let i = 0; i < 20; i++) {
        const v = current.visits[0]
        const after = {
          ...v,
          session: record(v.session, { goal: i % 3, category: 2, delta: 1 }),
        }
        journal.capture(v, after)
        current = updateVisit(current, after)
        queue.add(current, v.id)
      }
      await queue.flush()
      await journal.settled()
      assert.ok(queue.pending)
      assert.equal(store.size, 1)
      app = await startLocal({ directory, port: 0 })
      const second = await createCountStore(storage, await access(b))
      const [entry] = await second.list()
      const clinic = await me()
      assert.equal(countTotal(clinic.data.visits[0].session.rows), 40)
      await recover(b, entry.draft, clinic.revision)
      assert.ok(second.remove(entry))
      assert.equal(store.size, 0)
      const after = await me()
      assert.deepEqual(after.data, current)
      assert.equal(countTotal(after.data.visits[0].session.rows), 60)
      await recover(b, entry.draft, after.revision, 409)
    },
  )
  await t.test(
    'mudança nas tentativas e retirada de consentimento impedem recuperação',
    async () => {
      const initial = await me()
      const current = initial.data,
        v = current.visits[0]
      const changed = prepareCounts(original.visits[0], {
        ...v,
        session: record(v.session, { goal: 1, category: 0, delta: 1 }),
      })
      await recover(a, changed, initial.revision, 409)
      const revoked = saveChildRecord(current, {
        ...current.children[0],
        consent: null,
      })
      const r = await save(b, revoked, initial.revision)
      await recover(a, sampleCounts(current), r.revision, 409)
      assert.deepEqual((await me()).data, revoked)
    },
  )
})
