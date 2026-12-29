import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  access,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createApi } from '../server/api.mjs'
import { openDatabase } from '../server/database.mjs'
import { pilot, sampleDocuments } from '../src/fixtures.ts'
import { withTestCertificate } from '../scripts/sampleSignature.mjs'
import { createBackup, restoreBackup } from '../scripts/backup.mjs'

test('cópia local e restauração isolada de todo o servidor', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'fono-backup-'))
  const original = join(root, 'data')
  const backup = join(root, 'teste-01')
  const copy = join(root, 'restaurado-01')
  const login = {
    email: 'teste@example.invalid',
    password: 'senha fictícia apenas para teste',
  }
  const record = pilot()
  record.reports = [sampleDocuments(record).report]
  const visitId = record.visits.find((v) => !v.session.closed).id
  let db
  t.after(async () => {
    if (db && !db.closed) await db.close()
    await rm(root, { recursive: true, force: true })
  })
  db = await openDatabase(original)
  await t.test(
    'com o banco em uso, recusa a cópia e não abre destino',
    async () => {
      await assert.rejects(createBackup(original, backup), /em uso/)
      await assert.rejects(access(backup), { code: 'ENOENT' })
    },
  )
  const api = createApi(db, Date.now)
  const { cookie, result: account } = await api('register', null, {
    ...login,
    profile: record.profile,
  })
  const {
    result: { revision },
  } = await api('data', cookie, {
    data: record,
    revision: account.revision,
    opId: 'cadastro',
  })
  const {
    result: { token },
  } = await api('family/create', cookie, { visitId, revision })
  await api('portal/reply', null, { token, comment: 'Concluído em família' })
  const accessKey = (await api('counts/access', cookie, { email: login.email }))
    .result
  const signed = await withTestCertificate(
    record.profile.name,
    async ({ path, password }) => {
      const service = createApi(
        db,
        Date.now,
        {},
        {
          FONO_SIGNING_ACCOUNT: login.email,
          FONO_SIGNING_P12: path,
        },
      )
      const {
        result: { ticket, previewDigest },
      } = await service('signatures/review', cookie, {
        kind: 'report',
        id: record.reports[0].id,
        revision,
      })
      const {
        result: { id },
      } = await service('signatures/confirm', cookie, {
        ticket,
        previewDigest,
        password,
        revision,
        reviewed: true,
      })
      const {
        result: { pdf },
      } = await service('signatures/download', cookie, { id, revision })
      return { id, pdf }
    },
  )
  await db.exec(`INSERT INTO google_calendars(owner,subject,credential,busy,synced_at)
    SELECT id,'calendario','teste','[{}]',1000 FROM accounts`)
  const history = await db.query('SELECT * FROM audit_events ORDER BY seq')
  assert.deepEqual(
    history.rows.filter((e) => e.actor_role === 'family').map((e) => e.kind),
    ['reply'],
  )
  assert.ok(history.rows.some((e) => e.kind === 'signed'))
  assert.ok(history.rows.some((e) => e.kind === 'signedPdf'))
  await db.close()
  const control = join(original, 'global', 'pg_control')
  const sourceBefore = await readFile(control)
  await t.test(
    'impede cópia dentro da própria origem e reutilização de destino',
    async () => {
      await assert.rejects(
        createBackup(original, join(original, 'invalida')),
        /origem/,
      )
      await createBackup(original, backup)
      await assert.rejects(createBackup(original, backup), /já existe/)
      await assert.rejects(restoreBackup(backup, original), /já existe/)
      await assert.rejects(
        restoreBackup(backup, join(original, 'base', 'outra')),
        /banco existente/,
      )
      await assert.rejects(
        restoreBackup(backup, join(backup, 'outra')),
        /origem/,
      )
      const empty = join(root, 'existente')
      await mkdir(empty)
      await assert.rejects(restoreBackup(backup, empty), /já existe/)
    },
  )
  await t.test(
    'restauração preserva conta, dados, revisão e comentário mas encerra os acessos antigos',
    async () => {
      await restoreBackup(backup, copy)
      assert.deepEqual(await readFile(control), sourceBefore)
      db = await openDatabase(copy)
      const recovered = await db.query(
        'SELECT * FROM audit_events ORDER BY seq',
      )
      assert.deepEqual(
        recovered.rows.slice(0, history.rows.length),
        history.rows,
      )
      assert.deepEqual(
        recovered.rows
          .slice(history.rows.length)
          .map((e) => [e.kind, e.actor_role]),
        [
          ['linkRevoked', 'system'],
          ['restored', 'system'],
        ],
      )
      const restored = createApi(db, Date.now)
      const calendars = await db.query(
        'SELECT credential,busy,synced_at FROM google_calendars',
      )
      assert.deepEqual(calendars.rows, [
        { credential: null, busy: [], synced_at: null },
      ])
      await assert.rejects(restored('me', cookie, null), { status: 401 })
      await assert.rejects(restored('portal/view', null, { token }), {
        status: 404,
      })
      const logged = await restored('login', null, login)
      const newKey = (
        await restored('counts/access', logged.cookie, { email: login.email })
      ).result
      assert.notEqual(newKey.scope, accessKey.scope)
      const restoredFile = await restored(
        'signatures/download',
        logged.cookie,
        { id: signed.id, revision },
      )
      assert.ok(restoredFile.result.pdf === signed.pdf)
      assert.deepEqual(logged.result.data, record)
      assert.equal(logged.result.revision, revision)
      const {
        result: { links },
      } = await restored('family/list', logged.cookie, { revision })
      assert.equal(links.length, 1)
      assert.equal(links[0].revoked, true)
      assert.equal(links[0].response, 'Concluído em família')
      await db.close()
    },
  )
  await t.test('uma cópia alterada é recusada antes da abertura', async () => {
    await writeFile(join(backup, 'banco', 'PG_VERSION'), '999\n')
    const rejected = join(root, 'invalida')
    await assert.rejects(restoreBackup(backup, rejected), /integridade/)
    await assert.rejects(access(rejected), { code: 'ENOENT' })
  })
  await t.test(
    'a origem preserva a sessão profissional e o link de teste',
    async () => {
      db = await openDatabase(original)
      const unchanged = createApi(db, Date.now)
      assert.deepEqual(
        (await unchanged('me', cookie, null)).result.data,
        record,
      )
      assert.equal(
        (await unchanged('portal/view', null, { token })).result.confirmed,
        true,
      )
    },
  )
})
