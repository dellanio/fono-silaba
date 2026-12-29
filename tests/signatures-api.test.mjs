import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { strFromU8, unzipSync } from 'fflate'
import { startLocal } from '../server/index.mjs'
import { withTestCertificate } from '../scripts/sampleSignature.mjs'
import { pilotWithRecords, sampleDocuments } from '../src/fixtures.ts'

const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')

test('assinatura de documentos no servidor local', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'fono-assinaturas-'))
  const profile = pilotWithRecords().profile
  const email = 'assinaturas@example.invalid'
  const credentials = { email, password: randomUUID(), profile }
  let app
  t.after(async () => {
    try {
      await app?.close()
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })

  async function request(endpoint, body, cookie, status = 200, headers = {}) {
    const res = await fetch(app.url + '/api/' + endpoint, {
      method: !body ? 'GET' : endpoint === 'data' ? 'PUT' : 'POST',
      headers: {
        Origin: app.url,
        Cookie: cookie || '',
        'Content-Type': 'application/json',
        'X-Fono': '1',
        ...headers,
      },
      body: body && JSON.stringify(body),
    })
    assert.match(res.headers.get('cache-control'), /no-store/)
    const result = await res.json()
    assert.equal(
      res.status,
      status,
      endpoint + ' • ' + (result.error || res.status),
    )
    if (!res.ok) assert.equal(typeof result.error, 'string')
    if (res.headers.has('set-cookie'))
      result.cookie = res.headers.get('set-cookie').split(';')[0]
    return result
  }

  async function archive({ cookie, revision }) {
    const res = await fetch(app.url + '/api/export', {
      headers: { Cookie: cookie, 'X-Fono-Revision': String(revision) },
    })
    assert.equal(res.status, 200)
    assert.match(res.headers.get('cache-control'), /no-store/)
    return unzipSync(new Uint8Array(await res.arrayBuffer()))
  }

  await withTestCertificate(profile.name, async ({ path, password }) => {
    let now = Date.now()
    const settings = { port: 0, directory, clock: () => now }
    app = await startLocal({
      ...settings,
      signing: { FONO_SIGNING_ACCOUNT: email, FONO_SIGNING_P12: path },
    })
    const owner = await request('register', credentials)
    const second = await request('login', credentials)
    const other = await request('register', {
      ...credentials,
      email: 'outra@example.invalid',
    })
    const data = pilotWithRecords(profile)
    const { report, receipt } = sampleDocuments(data)
    data.reports = [report]
    const visit = data.visits[1]
    visit.family.activity = data.visits[0].family.activity
    const ids = {
      report: report.id,
      receipt: receipt.id,
      'care-plan': data.carePlans[0].id,
      record: report.childId,
    }
    async function save(account, data) {
      const saved = await request(
        'data',
        { data, opId: randomUUID(), revision: account.revision },
        account.cookie,
      )
      account.revision = saved.revision
    }
    await save(owner, data)
    const review = (kind, account = owner, status) =>
      request(
        'signatures/review',
        { kind, id: ids[kind], revision: account.revision },
        account.cookie,
        status,
      )
    const approval = ({ ticket, previewDigest }) => ({
      ticket,
      previewDigest,
      reviewed: true,
      revision: owner.revision,
      password,
    })
    const confirm = (body, status, account = owner) =>
      request('signatures/confirm', body, account.cookie, status)
    const download = async (id, account = owner) => {
      const result = await request(
        'signatures/download',
        { id, revision: account.revision },
        account.cookie,
      )
      return Buffer.from(result.pdf, 'base64')
    }

    await t.test(
      'as três operações exigem sessão, origem local e cabeçalho de proteção',
      async () => {
        for (const action of ['review', 'confirm', 'download']) {
          const endpoint = 'signatures/' + action
          await request(endpoint, {}, '', 401)
          await request(endpoint, {}, owner.cookie, 403, {
            Origin: 'https://outra.example.invalid',
          })
          await request(endpoint, {}, owner.cookie, 403, { 'X-Fono': '' })
        }
        await review('report', other, 404)
        // Mesmo documento e perfil, mas a conta não é a habilitada no servidor.
        await save(other, data)
        const denied = await review('report', other)
        assert.match(denied.problem, /certificado A1 indisponível/i)
        assert.ok(!denied.ticket && !denied.previewPdf)
      },
    )

    await t.test(
      'o pedido expira e uma alteração clínica exige nova conferência',
      async () => {
        const expired = await review('report')
        now = expired.expires
        await confirm(approval(expired), 409)
        const old = approval(await review('report'))
        data.profile.office = 'Consultório de teste'
        await save(owner, data)
        await confirm(old, 409)
        await request(
          'signatures/review',
          { kind: 'report', id: ids.report, revision: old.revision },
          owner.cookie,
          409,
        )
        second.revision = owner.revision
      },
    )

    await t.test(
      'a resposta da família invalida a prévia do prontuário sem mudar a revisão clínica',
      async () => {
        const { token } = await request(
          'family/create',
          { visitId: visit.id, revision: owner.revision },
          owner.cookie,
        )
        const before = await review('record')
        await request('portal/reply', {
          token,
          comment: 'Fizemos a atividade em casa.',
        })
        const current = await request('me', undefined, owner.cookie)
        assert.equal(current.revision, owner.revision)
        await confirm(approval(before), 409)
        assert.notEqual(
          (await review('record')).sourceDigest,
          before.sourceDigest,
        )
      },
    )

    const copies = new Map()
    for (const [kind, documentId] of Object.entries(ids)) {
      await t.test(
        'a via preserva a prévia conferida e não admite duplicação · ' + kind,
        async () => {
          const preview = await review(kind)
          assert.deepEqual(preview.history, [])
          assert.ok(preview.ticket, preview.problem)
          assert.equal(
            digest(Buffer.from(preview.previewPdf, 'base64')),
            preview.previewDigest,
          )
          const body = approval(preview)
          let duplicate
          if (kind === 'report') {
            await confirm({ ...body, reviewed: false }, 400)
            await confirm({ ...body, previewDigest: 'outro' }, 409)
            await confirm(body, 409, second)
            await confirm(body, 409, other)
            const wrong = await confirm({ ...body, password: 'invalida' }, 400)
            assert.match(wrong.error, /senha/i)
            assert.ok(!wrong.error.includes(path))
            duplicate = approval(await review(kind, second))
          }
          const copy = await confirm(body)
          assert.equal(copy.kind, kind)
          assert.equal(copy.documentId, documentId)
          assert.equal(copy.sourceDigest, preview.sourceDigest)
          assert.equal(copy.code, preview.code)
          assert.equal(copy.certificate, profile.name)
          assert.match(copy.fingerprint, /^[a-f0-9]{64}$/)
          await confirm(body, 409)
          if (duplicate) await confirm(duplicate, 409, second)
          const again = await review(kind)
          assert.deepEqual(again.history, [copy])
          assert.equal(again.current, copy.id)
          assert.ok(!again.ticket && !again.previewPdf)
          const bytes = await download(copy.id)
          assert.equal(bytes.subarray(0, 5).toString(), '%PDF-')
          assert.ok(bytes.includes('/ETSI.CAdES.detached'))
          assert.equal(digest(bytes), copy.digest)
          copies.set(copy.id, { copy, bytes })
        },
      )
    }

    await t.test(
      'a outra conta não vê histórico, arquivo ou assinatura na exportação',
      async () => {
        const [id] = copies.keys()
        await request(
          'signatures/download',
          { id, revision: other.revision },
          other.cookie,
          404,
        )
        assert.deepEqual((await review('report', other)).history, [])
        const files = await archive(other)
        assert.ok(
          !Object.keys(files).some((file) => file.startsWith('assinados/')),
        )
      },
    )

    await t.test(
      'reiniciar sem certificado mantém os PDFs assinados e o ZIP byte a byte',
      async () => {
        await app.close()
        app = await startLocal({ ...settings, signing: {} })
        const otherChild = data.children[1].id
        const missing = await request(
          'signatures/review',
          { kind: 'record', id: otherChild, revision: owner.revision },
          owner.cookie,
        )
        assert.match(missing.problem, /certificado A1 indisponível/i)
        assert.ok(!missing.ticket && !missing.previewPdf)
        const files = await archive(owner)
        const index = JSON.parse(strFromU8(files['assinados/indice.json']))
        assert.equal(index.length, 4)
        assert.equal(copies.size, 4)
        assert.deepEqual(JSON.parse(strFromU8(files['consultorio.json'])), data)
        for (const [id, { copy, bytes }] of copies) {
          assert.equal((await review(copy.kind)).current, id)
          assert.ok(bytes.equals(await download(id)))
          const entry = index.find((item) => item.id === id)
          assert.deepEqual(entry, { ...copy, file: copy.code + '.pdf' })
          assert.ok(bytes.equals(files['assinados/' + entry.file]))
        }
      },
    )
  })
})
