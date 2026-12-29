import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startLocal } from '../server/index.mjs'
import { asOwner } from '../server/database.mjs'
import { example, saveChildRecord, today } from '../src/clinic.ts'
import { pageSize } from '../src/audit.ts'

test('auditoria do consultório no servidor local', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'auditoria-fono-'))
  let now = Date.parse('2026-12-30T02:59:59Z')
  const start = () => startLocal({ directory, port: 0, clock: () => now })
  let app = await start()
  t.after(async () => {
    await app.close()
    await rm(directory, { recursive: true, force: true })
  })
  async function call(path, user, body, status = 200) {
    const res = await fetch(app.url + '/api/' + path, {
      method: !body ? 'GET' : path === 'data' ? 'PUT' : 'POST',
      headers: {
        Origin: app.url,
        Cookie: user?.cookie || '',
        'X-Fono': '1',
        'Content-Type': 'application/json',
        ...(user?.revision ? { 'X-Fono-Revision': String(user.revision) } : {}),
      },
      body: body && JSON.stringify(body),
    })
    const result = res.headers.get('content-type').includes('json')
      ? await res.json()
      : await res.arrayBuffer()
    assert.equal(res.status, status, path + ' ' + (result.error || res.status))
    assert.match(res.headers.get('cache-control'), /no-store/)
    if (res.headers.has('set-cookie'))
      result.cookie = res.headers.get('set-cookie').split(';')[0]
    return result
  }
  const profile = example().profile
  const register = (name) =>
    call('register', null, {
      email: name + '@example.invalid',
      password: randomUUID(),
      profile: { ...profile, name },
    })
  const owner = await register('Titular'),
    other = await register('Colega')
  const audit = (user, opts = {}, status = 200) =>
    call('audit/list', user, { email: user.email, ...opts }, status)
  const first = example(profile),
    child = first.children[0],
    v = first.visits[0]
  const initial = { revision: owner.revision, opId: 'inicial', data: first }
  async function save(data) {
    const response = await call('data', owner, {
      revision: owner.revision,
      opId: randomUUID(),
      data,
    })
    owner.revision = response.revision
  }
  const latest = async () => Object.assign(owner, await call('me', owner))
  await t.test(
    'a agenda de outra conta não dá acesso à auditoria e o cliente não cria eventos',
    async () => {
      await call('audit/list', null, {}, 401)
      await audit(other, { email: owner.email }, 401)
      await audit(other, { officeId: 'own' }, 400)
      await audit(owner, { role: 'admin' }, 400)
      await audit(owner, { start: '2026-02-30' }, 400)
      await audit(owner, { start: '2026-02-04', end: '2026-01-17' }, 400)
      await audit(owner, { kind: 'consentRemoved' }, 400)
      await call('file-ready', owner, { event: { kind: 'login' } }, 404)
      assert.deepEqual(
        (await audit(owner)).rows.map((e) => e.kind),
        ['registered'],
      )
      assert.equal((await audit(other)).total, 1)
    },
  )
  await t.test(
    'a gravação é transacional, não duplica ao repetir a operação e ignora conflitos',
    async () => {
      const saved = await call('data', owner, initial)
      owner.revision = saved.revision
      const total = (await audit(owner)).total
      assert.deepEqual(await call('data', owner, initial), saved)
      await call('data', owner, { ...initial, opId: 'ja-mudou' }, 409)
      assert.equal((await audit(owner)).total, total)
      assert.equal(
        (await audit(owner, { area: 'consent', childId: child.id })).total,
        1,
      )
      assert.equal((await audit(other)).total, 1)
      assert.equal(
        (await audit(owner, { start: '2026-12-29', end: '2026-12-29' })).total,
        total,
      )
      now += 1000
      assert.equal((await audit(owner, { start: '2026-12-30' })).total, 0)
    },
  )
  await t.test(
    'registra a abertura única do link, o retorno e a revogação por retirada do consentimento',
    async () => {
      const {
        issued: [link],
      } = await call('family/create', owner, {
        revision: owner.revision,
        visitId: v.id,
        guardianIds: [child.guardians[0].id],
      })
      const { token } = link
      for (let i = 0; i < 2; i++) await call('portal/view', null, { token })
      await call('portal/reply', null, {
        token,
        comment: 'observação reservada',
      })
      await save(saveChildRecord(first, { ...child, consent: null }))
      await call('portal/view', null, { token }, 404)
      const family = await audit(owner, { area: 'family', childId: child.id })
      assert.deepEqual(
        family.rows.map((e) => [e.kind, e.role]),
        [
          ['linkRevoked', 'owner'],
          ['reply', 'family'],
          ['linkOpened', 'family'],
          ['linkCreated', 'owner'],
        ],
      )
      assert.ok(
        family.rows.every(
          (e) => e.ref === link.id && e.recipient === child.guardians[0].name,
        ),
      )
      const named = await call('audit/export', owner, {
        email: owner.email,
        area: 'family',
        through: family.through,
        includeNames: true,
      })
      assert.ok(!named.csv.includes(child.guardians[0].name))
      assert.equal(
        (
          await audit(owner, {
            start: '2026-12-30',
            end: '2026-12-30',
            role: 'family',
          })
        ).total,
        2,
      )
      assert.equal(
        (await audit(owner, { area: 'consent' })).rows[0].kind,
        'consentRemoved',
      )
      const raw = JSON.stringify(
        (await app.db.query('SELECT * FROM audit_events')).rows,
      )
      for (const text of [
        token,
        child.name,
        owner.email,
        child.guardians[0].name,
        'observação reservada',
        v.family.activity.title,
      ])
        assert.ok(!raw.includes(text))
      await save(first)
    },
  )
  await t.test(
    'a pessoa convidada é identificada pelo vínculo e a verificação periódica não cria leitura clínica',
    async () => {
      const team = (u, act, opts) =>
        call('team/' + act, u, { revision: u.revision, ...opts })
      const { code } = await team(owner, 'invite', {
        email: other.email,
        role: 'professional',
      })
      await team(other, 'accept', { code })
      const {
        offices: [{ id }],
      } = await team(other, 'list', {})
      const book = await team(owner, 'apply', {
        officeId: 'own',
        boardRevision: owner.revision,
        command: {
          kind: 'book',
          childId: child.id,
          providerId: id,
          weeks: 1,
          date: today(),
          time: '12:00',
          duration: 45,
        },
      })
      owner.revision = book.revision
      const appointment = book.board.slots.find((s) => s.providerId === id)
      const args = { officeId: id, slotId: appointment.id }
      assert.deepEqual(await team(other, 'check', args), { canAttend: true })
      await team(other, 'board', args)
      await team(other, 'check', args)
      const opened = await audit(owner, {
        role: 'professional',
        area: 'clinic',
      })
      assert.equal(opened.total, 1)
      assert.equal(opened.rows[0].actor, 'Colega')
      assert.equal(opened.rows[0].kind, 'opened')
      assert.equal((await audit(other, { childId: child.id })).total, 0)
      await team(owner, 'revoke', { id })
      assert.equal((await audit(owner)).rows[0].target, 'Colega')
      await call(
        'team/check',
        other,
        { ...args, revision: other.revision },
        403,
      )
      assert.deepEqual(
        (await audit(owner, { area: 'access' })).rows
          .slice(0, 3)
          .map((e) => e.kind),
        ['revoked', 'accepted', 'invite'],
      )
      assert.ok(!JSON.stringify(await audit(owner)).includes(code))
      assert.equal(
        (await audit(owner, { role: 'professional' })).rows[0].actor,
        'Colega',
      )
    },
  )
  await t.test(
    'arquivos inexistentes não entram no histórico e o prontuário preparado entra',
    async () => {
      await call('documents/record/ausente', owner, null, 404)
      assert.equal((await audit(owner, { area: 'documents' })).total, 0)
      await call('documents/record/' + child.id, owner)
      assert.equal(
        (await audit(owner, { area: 'documents' })).rows[0].kind,
        'recordPdf',
      )
    },
  )
  await t.test(
    'a resposta direta registra primeiro a abertura do destinatário e ignora uma tentativa inválida',
    async () => {
      const {
        issued: [{ token }],
      } = await call('family/create', owner, {
        revision: owner.revision,
        visitId: v.id,
        guardianIds: [child.guardians[0].id],
      })
      const previous = await audit(owner, { role: 'family' })
      await call('portal/reply', null, { token, comment: 'a'.repeat(301) }, 400)
      assert.equal(
        (await audit(owner, { role: 'family' })).total,
        previous.total,
      )
      await call('portal/reply', null, {
        token,
        comment: 'Atividade concluída',
      })
      const confirmed = await audit(owner, { role: 'family' })
      assert.equal(confirmed.total, previous.total + 2)
      assert.deepEqual(
        confirmed.rows.slice(0, 2).map((e) => e.kind),
        ['reply', 'linkOpened'],
      )
    },
  )
  await t.test(
    'paginação e CSV mantêm o mesmo recorte com novas gravações na outra aba',
    async () => {
      const { data } = await latest()
      const scheduled = Array.from({ length: pageSize + 1 }, (_, i) => ({
        ...data.appointments[0],
        id: randomUUID(),
        date: '2037-01-' + String((i % 28) + 1).padStart(2, '0'),
        time: i < 28 ? '10:00' : '11:00',
      }))
      await save({
        ...data,
        appointments: [...data.appointments, ...scheduled],
      })
      const one = await audit(owner)
      assert.equal(one.rows.length, pageSize)
      const filter = { through: one.through, email: owner.email }
      const { csv } = await call('audit/export', owner, filter)
      assert.equal(csv.trim().split('\n').length, one.total + 1)
      assert.ok(!csv.includes('Lia') && !csv.includes('Colega'))
      const named = await call('audit/export', owner, {
        ...filter,
        childId: child.id,
        includeNames: true,
      })
      assert.ok(named.csv.includes('Lia') && !named.csv.includes('Caio'))
      const two = await audit(owner, { ...filter, before: one.rows.at(-1).seq })
      assert.equal(two.total, one.total)
      assert.ok(two.rows[0].seq < one.rows.at(-1).seq)
      const refreshed = await audit(owner)
      assert.equal(refreshed.total, one.total + 2)
      assert.deepEqual(
        refreshed.rows.slice(0, 2).map((r) => r.kind),
        ['auditExportNamed', 'auditExport'],
      )
    },
  )
  await t.test(
    'as regras do banco limitam leitura por titular e impedem alterações ou exclusões',
    async () => {
      const {
        rows: [a],
      } = await app.db.query('SELECT id FROM accounts WHERE email=$1', [
        other.email,
      ])
      await app.db.transaction(async (tx) => {
        await asOwner(tx, a.id)
        const { rows } = await tx.query('SELECT owner FROM audit_events')
        assert.ok(rows.length > 0 && rows.every((r) => r.owner === a.id))
        for (const role of ['fono_portal', 'fono_team_reader']) {
          const {
            rows: [priv],
          } = await tx.query(
            "SELECT has_table_privilege($1,'audit_events','SELECT') AS view, has_table_privilege($1,'audit_events','INSERT') AS add",
            [role],
          )
          assert.deepEqual(priv, { view: false, add: false })
        }
      })
      for (const sql of [
        'DELETE FROM audit_events',
        "UPDATE audit_events SET kind='login'",
      ])
        await assert.rejects(
          app.db.transaction(async (tx) => {
            await asOwner(tx, a.id)
            await tx.query(sql)
          }),
          /permission denied/,
        )
    },
  )
  await t.test(
    'reiniciar mantém o histórico e sair registra a ação na conta correta',
    async () => {
      const before = await audit(owner)
      await app.close()
      app = await start()
      assert.deepEqual(await audit(owner), before)
      await call('logout', owner, {})
      await audit(owner, {}, 401)
      const {
        rows: [last],
      } = await app.db.query(
        'SELECT kind FROM audit_events ORDER BY seq DESC LIMIT 1',
      )
      assert.equal(last.kind, 'logout')
    },
  )
})
