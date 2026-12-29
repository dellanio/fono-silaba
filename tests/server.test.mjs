import test from 'node:test'
import { get } from 'node:http'
import {
  example as exampleClinic,
  addDays,
  updateVisit,
  openVisit,
} from '../src/clinic.ts'
import { record, finish } from '../src/session.ts'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { startLocal } from '../server/index.mjs'
import { asOwner } from '../server/database.mjs'

const example = {
  email: 'teste.a@example.invalid',
  password: 'senha de exemplo A',
  profile: {
    name: 'Nome fictício',
    profession: 'Fonoaudióloga',
    crfa: '1-12345',
    office: 'Teste',
    logo: '',
  },
}
const other = {
  email: 'teste.b@example.invalid',
  password: 'senha de exemplo B',
  profile: { ...example.profile, name: 'Outro exemplo' },
}
const data = (user, office, opId) => ({
  revision: user.revision,
  opId,
  data: { ...user.data, profile: { ...user.data.profile, office } },
})

test('servidor local e PostgreSQL', async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'fono-'))
  let now = Date.now()
  const settings = { directory, clock: () => now, port: 0 }
  let app = await startLocal(settings)
  t.after(async () => {
    await app.close()
    await rm(directory, { recursive: true, force: true })
  })
  const call = async (endpoint, body, cookie = '', headers = {}) => {
    const res = await fetch(app.url + '/api/' + endpoint, {
      method: body === undefined ? 'GET' : endpoint === 'data' ? 'PUT' : 'POST',
      headers: {
        'X-Fono': '1',
        Origin: app.url,
        'Content-Type': 'application/json',
        Cookie: cookie,
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const auth = res.headers.get('set-cookie') || ''
    assert.match(res.headers.get('cache-control'), /no-store/)
    const json = await res.json()
    if (!res.ok) assert.equal(typeof json.error, 'string')
    return { status: res.status, json, auth, cookie: auth.split(';')[0] }
  }
  const me = (cookie) => call('me', undefined, cookie)
  const save = (cookie, body) => call('data', body, cookie)
  await t.test(
    'exige autenticação e confere origem, cabeçalho e senha',
    async () => {
      assert.equal((await me()).status, 401)
      assert.equal(
        (await call('register', example, '', { Origin: 'http://localhost:1' }))
          .status,
        403,
      )
      assert.equal(
        (await call('register', example, '', { 'X-Fono': '' })).status,
        403,
      )
      assert.equal(
        (await call('register', { ...example, password: 'curta' })).status,
        400,
      )
      assert.equal(
        (await call('register', { ...example, email: 'sem-email' })).status,
        400,
      )
    },
  )
  await t.test('o host deve ser local e usar a porta do servidor', async () => {
    const withHost = (host) =>
      new Promise((resolve, reject) => {
        get(app.url + '/api/me', { headers: { Host: host } }, (res) => {
          res.resume()
          resolve(res.statusCode)
        }).on('error', reject)
      })
    const port = new URL(app.url).port
    assert.equal(await withHost('localhost:' + port), 401)
    assert.equal(await withHost('127.0.0.1:1'), 403)
    assert.equal(await withHost('consultorio.invalid:' + port), 403)
    assert.equal((await fetch(app.url + '/server/index.mjs')).status, 404)
    assert.equal((await fetch(app.url + '/data/PG_VERSION')).status, 404)
  })
  await t.test(
    'recusa segundo servidor na mesma porta antes de abrir o banco',
    async () => {
      await assert.rejects(
        startLocal({ ...settings, port: Number(new URL(app.url).port) }),
        { code: 'EADDRINUSE' },
      )
    },
  )
  const a = await call('register', example)
  const b = await call('register', other)
  assert.equal(a.status, 200, JSON.stringify(a.json))
  assert.equal(b.status, 200)
  await t.test(
    'cookie de sessão e cadastro não revelam credenciais',
    async () => {
      assert.match(a.auth, /HttpOnly/i)
      assert.match(a.auth, /SameSite=Strict/i)
      assert.notEqual(a.cookie, b.cookie)
      assert.deepEqual(Object.keys(a.json).sort(), [
        'data',
        'email',
        'revision',
      ])
      assert.equal(
        (
          await call('register', {
            ...example,
            email: example.email.toUpperCase(),
          })
        ).status,
        409,
      )
      assert.equal(
        (await call('login', { ...example, password: other.password })).status,
        401,
      )
      assert.equal((await me(a.cookie)).json.email, example.email)
      assert.equal((await me(b.cookie)).json.email, other.email)
    },
  )
  await t.test(
    'o papel de aplicação vê apenas a linha permitida pelo PostgreSQL',
    async () => {
      const {
        rows: [user],
      } = await app.db.query('SELECT id FROM accounts WHERE email=$1', [
        example.email,
      ])
      await app.db.transaction(async (tx) => {
        await asOwner(tx, user.id)
        const { rows } = await tx.query('SELECT owner FROM clinics')
        assert.deepEqual(rows, [{ owner: user.id }])
        const result = await tx.query(
          'UPDATE clinics SET revision=revision WHERE owner <> $1 RETURNING owner',
          [user.id],
        )
        assert.equal(result.rows.length, 0)
      })
      await assert.rejects(
        app.db.transaction(async (tx) => {
          await asOwner(tx, user.id)
          await tx.query('SELECT email FROM accounts')
        }),
        /permission denied/,
      )
      const {
        rows: [second],
      } = await app.db.query('SELECT id FROM accounts WHERE email=$1', [
        other.email,
      ])
      await assert.rejects(
        app.db.transaction(async (tx) => {
          await asOwner(tx, user.id)
          await tx.query(
            'INSERT INTO operations(owner,op_id,digest,revision) VALUES ($1,$2,$3,$4)',
            [second.id, 'op-privada', 'exemplo', b.json.revision],
          )
        }),
        /row-level security/,
      )
    },
  )
  const first = data(a.json, 'Consultório A', 'op-1')
  await t.test(
    'nenhuma aba de outra conta reaproveita a versão ou o cookie errado',
    async () => {
      assert.notEqual(a.json.revision, b.json.revision)
      assert.equal((await save(b.cookie, first)).status, 409)
      assert.equal((await save('', first)).status, 401)
      assert.deepEqual((await me(b.cookie)).json, b.json)
    },
  )
  await t.test('recusa dados malformados sem consumir a versão', async () => {
    assert.equal((await save(a.cookie, { ...first, data: {} })).status, 400)
    assert.equal((await save(a.cookie, { ...first, opId: '' })).status, 400)
    assert.equal(
      (await save(a.cookie, { ...first, data: 'a'.repeat(4 * 1024 * 1024) }))
        .status,
      413,
    )
    assert.deepEqual((await me(a.cookie)).json, a.json)
  })
  const [saved, retry] = await Promise.all([
    save(a.cookie, first),
    save(a.cookie, first),
  ])
  assert.equal(saved.status, 200)
  assert.deepEqual(saved.json, retry.json)
  assert.equal(retry.status, 200)
  await t.test(
    'reenvios concorrentes são idempotentes e alterações desatualizadas falham',
    async () => {
      assert.notEqual(saved.json.revision, first.revision)
      assert.equal(
        (await save(a.cookie, data(a.json, 'Alterado', 'op-1'))).status,
        409,
      )
      assert.equal(
        (await save(a.cookie, data(a.json, 'Alterado', 'op-2'))).status,
        409,
      )
      assert.equal(
        (await me(a.cookie)).json.data.profile.office,
        'Consultório A',
      )
      const next = data({ ...a.json, ...saved.json }, 'Consultório B', 'op-2')
      assert.equal((await save(a.cookie, next)).status, 200)
      assert.deepEqual((await save(a.cookie, first)).json, saved.json)
      assert.equal(
        (await me(a.cookie)).json.data.profile.office,
        'Consultório B',
      )
      assert.deepEqual((await me(b.cookie)).json, b.json)
    },
  )
  await t.test(
    'agenda, dois responsáveis, reposição e presença ficam na conta certa',
    async () => {
      const current = (await me(a.cookie)).json
      let revision = current.revision
      let office = exampleClinic(current.data.profile)
      const commit = async (opId) => {
        const saved = await save(a.cookie, { opId, revision, data: office })
        assert.equal(saved.status, 200, saved.json.error)
        revision = saved.json.revision
        office = (await me(a.cookie)).json.data
      }
      // A falta e sua reposição precisam ter ocorrido antes da confirmação.
      office.appointments[1].date = addDays(office.appointments[0].date, -2)
      await commit('carregar')
      const child = office.children[0]
      assert.equal(child.guardians.length, 2)
      const occurrences = office.appointments.filter(
        (slot) => slot.childId === child.id,
      )
      assert.equal(occurrences.length, 4)
      const slot = occurrences[1]
      const wrong = structuredClone(office)
      wrong.children[0].consent.guardianId = office.children[1].guardians[0].id
      assert.equal(
        (await save(a.cookie, { opId: 'invalido', revision, data: wrong }))
          .status,
        400,
      )
      const premature = structuredClone(office)
      premature.appointments.find((a) => a.id === occurrences[2].id).status =
        'present'
      const denied = await save(a.cookie, {
        opId: 'presenca-futura',
        revision,
        data: premature,
      })
      assert.equal(denied.status, 400)
      assert.match(denied.json.error, /dia do atendimento/)
      slot.status = 'justified'
      await commit('justificar')
      const replacement = {
        ...slot,
        id: 'extra',
        date: addDays(slot.date, 1),
        replacementFor: slot.id,
        status: 'scheduled',
      }
      office.appointments.push(replacement)
      await commit('remarcar')
      const original = () => office.appointments.find((v) => v.id === slot.id)
      assert.equal(original().status, 'justified')
      const v = openVisit(office, child.id, replacement.id)
      v.session = record(v.session, { goal: 0, category: 0, delta: 1 })
      office = updateVisit(office, v)
      await commit('contar')
      assert.equal(original().status, 'justified')
      const found = office.visits.find((x) => x.id === v.id)
      office = updateVisit(office, {
        ...found,
        session: finish(found.session, now),
      })
      await commit('finalizar')
      assert.equal(original().status, 'replaced')
      assert.equal(
        office.appointments.find((x) => x.id === replacement.id).status,
        'present',
      )
      assert.deepEqual((await me(b.cookie)).json, b.json)
    },
  )
  await t.test(
    'persistência após reiniciar, logout e vencimento das sessões',
    async () => {
      await app.close()
      app = await startLocal(settings)
      const login = await call('login', {
        email: example.email,
        password: example.password,
      })
      assert.equal(login.status, 200)
      assert.equal(login.json.data.profile.office, 'Consultório B')
      assert.equal(
        login.json.data.appointments.find((x) => x.id === 'extra').status,
        'present',
      )
      const logout = await call('logout', {}, login.cookie)
      assert.equal(logout.status, 200)
      assert.match(logout.auth, /Max-Age=0/i)
      assert.equal((await me(login.cookie)).status, 401)
      now += 8 * 3600 * 1000 + 1
      assert.equal((await me(b.cookie)).status, 401)
      assert.equal(
        (await save(b.cookie, data(b.json, 'Mudança', 'op-3'))).status,
        401,
      )
    },
  )
  await t.test(
    'limita tentativas de acesso e volta a aceitar após um minuto',
    async () => {
      const credentials = { email: example.email, password: 'curta' }
      for (let i = 0; i < 20; i++)
        assert.equal((await call('login', credentials)).status, 400)
      assert.equal((await call('login', credentials)).status, 429)
      now += 60_001
      assert.equal((await call('login', credentials)).status, 400)
    },
  )
})
