import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { strFromU8, unzipSync } from 'fflate'
import { asOwner } from '../server/database.mjs'
import { startLocal } from '../server/index.mjs'
import { example, openVisit, updateVisit } from '../src/clinic.ts'
import { documentName } from '../src/filenames.ts'
import { finish, record, revise } from '../src/session.ts'
import {
  addPlan,
  pay,
  issueReceipt,
  remaining,
  uncovered,
  allocate,
} from '../src/billing.ts'
import { makeReport } from '../src/reports.ts'

async function account(url, tag) {
  let cookie = ''
  async function request(path, method, body) {
    const response = await fetch(url + '/api/' + path, {
      method,
      headers: {
        Origin: url,
        'X-Fono': '1',
        'Content-Type': 'application/json',
        Cookie: cookie,
      },
      body: body && JSON.stringify(body),
    })
    if (response.headers.has('set-cookie'))
      cookie = response.headers.get('set-cookie').split(';')[0]
    return { status: response.status, body: await response.json() }
  }
  const user = await request('register', 'POST', {
    email: 'documentos.' + tag + '@example.invalid',
    password: randomUUID(),
    profile: {
      name: 'Profissional ' + tag,
      crfa: 'Exemplo ' + tag,
      profession: 'Fonoaudióloga',
      office: 'Clínica ' + tag,
      logo: '',
    },
  })
  assert.equal(user.status, 200, user.body.error)
  const read = async () => {
    const result = await request('me', 'GET')
    assert.equal(result.status, 200, result.body.error)
    return result.body
  }
  const put = (body) => request('data', 'PUT', body)
  const save = async ({ revision }, data, opId) => {
    const result = await put({ revision, data, opId })
    assert.equal(result.status, 200, result.body.error)
    const latest = await read()
    assert.equal(latest.revision, result.body.revision)
    return latest
  }

  const office = example(user.body.data.profile)
  const initial = await save(
    user.body,
    addPlan(office, {
      kind: 'package',
      childId: office.children[0].id,
      start: office.visits[0].date,
      end: '',
      units: 2,
      cents: 20000,
    }),
    'pacote',
  )
  const file = async (path, { withLogin = true, revision } = {}) => {
    const headers = withLogin ? { Cookie: cookie } : {}
    if (revision !== undefined) headers['X-Fono-Revision'] = String(revision)
    const response = await fetch(url + '/api/' + path, { headers })
    return {
      status: response.status,
      type: response.headers.get('content-type'),
      cache: response.headers.get('cache-control'),
      bytes: Buffer.from(await response.arrayBuffer()),
    }
  }
  const download = (kind, id, withLogin) =>
    file('documents/' + kind + '/' + id, { withLogin })
  const archive = (options) => file('export', options)
  return { initial, read, put, save, download, archive, file }
}

function assertPdf(file) {
  assert.equal(file.status, 200)
  assert.match(file.type, /^application\/pdf\b/i)
  assert.match(file.cache, /no-store/)
  assert.equal(file.bytes.subarray(0, 5).toString(), '%PDF-')
  assert.match(file.bytes.subarray(-80).toString(), /%%EOF\s*$/)
}

function report(data, conclusion) {
  const { childId, date } = data.visits[0]
  const current = makeReport(data, {
    childId,
    start: date,
    end: date,
    recipient: 'Escola',
    conclusion,
  })
  return { ...data, reports: [...(data.reports ?? []), current] }
}

function receipt(data, cents) {
  const next = pay(data, {
    planId: data.billing.plans[0].id,
    cents,
    date: data.visits[0].date,
    payer: data.children[0].guardians[0].name,
    cpf: '',
    method: 'Pix',
  })
  return issueReceipt(next, next.billing.payments.at(-1).id)
}

test('documentos e pacotes por conta na API local', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'fono-docs-'))
  let app
  t.after(async () => {
    try {
      await app?.close()
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })
  app = await startLocal({ port: 0, directory })
  const a = await account(app.url, 'a')
  const b = await account(app.url, 'b')
  const { initial } = a
  const visit = initial.data.visits[0]
  const plan = initial.data.billing.plans[0]
  await t.test(
    'o prontuário completo exige conta e revisão atual da titular',
    async () => {
      const path = 'documents/record/' + visit.childId
      const options = { revision: initial.revision }
      assert.equal((await a.file(path, { withLogin: false })).status, 401)
      assert.equal((await a.file(path)).status, 409)
      assert.equal(
        (await a.file(path, { revision: initial.revision + 1 })).status,
        409,
      )
      assert.equal(
        (await b.file(path, { revision: b.initial.revision })).status,
        404,
      )
      assertPdf(await a.file(path, options))
    },
  )
  const close = {
    revision: initial.revision,
    opId: 'fechar',
    data: updateVisit(
      initial.data,
      {
        ...visit,
        session: finish(visit.session, Date.now()),
      },
      plan.id,
    ),
  }

  await t.test(
    'dois envios do fechamento confirmam a presença e uma única baixa',
    async () => {
      assert.equal(remaining(initial.data.billing, plan), 2)
      const [first, replay] = await Promise.all([a.put(close), a.put(close)])
      assert.equal(first.status, 200, first.body.error)
      assert.deepEqual(replay, first)
      const { data, revision } = await a.read()
      assert.equal(revision, first.body.revision)
      assert.equal(
        data.appointments.find((x) => x.id === visit.appointmentId).status,
        'present',
      )
      assert.deepEqual(data.billing.allocations, [
        { visitId: visit.id, planId: plan.id },
      ])
      assert.equal(remaining(data.billing, plan), 1)
    },
  )

  let originalPdf
  await t.test(
    'corrigir a evolução preserva o primeiro relatório, sem consumir outra sessão',
    async () => {
      const closed = await a.read()
      assert.equal(closed.data.billing.payments.length, 0)
      const first = await a.save(
        closed,
        report(closed.data, 'Primeira conclusão revisada.'),
        'relatorio-1',
      )
      const original = first.data.reports[0]
      assert.equal(original.version, 1)
      originalPdf = await a.download('report', original.id)
      const active = first.data.visits[0]
      const editing = await a.save(
        first,
        updateVisit(first.data, {
          ...active,
          session: revise(active.session, 'Incluir a tentativa final'),
        }),
        'corrigir',
      )
      const open = editing.data.visits[0]
      const session = record(open.session, { goal: 0, category: 0, delta: 1 })
      const corrected = await a.save(
        editing,
        updateVisit(editing.data, {
          ...open,
          session: finish(session, Date.now()),
        }),
        'refechar',
      )
      const next = await a.save(
        corrected,
        report(corrected.data, 'Conclusão após correção.'),
        'relatorio-2',
      )
      const [before, after] = next.data.reports
      assert.deepEqual(before, original)
      assert.equal(after.version, 2)
      assert.equal(before.sessions[0].attempts, 19)
      assert.equal(after.sessions[0].attempts, 20)
      assert.equal(next.data.billing.allocations.length, 1)
      assert.equal(remaining(next.data.billing, plan), 1)
      assert.deepEqual(await b.read(), b.initial)
    },
  )

  await t.test(
    'pagamentos concorrentes disputam o mesmo número sem duplicar recebimentos',
    async () => {
      const { data, revision } = await a.read()
      const amounts = [5000, 15000]
      const operations = amounts.map((cents) => ({
        data: receipt(data, cents),
        revision,
        opId: 'pagamento-' + cents,
      }))
      const results = await Promise.all(operations.map(a.put))
      assert.deepEqual(results.map((x) => x.status).sort(), [200, 409])
      const winner = results.findIndex((x) => x.status === 200)
      const latest = await a.read()
      const { receipts, payments } = latest.data.billing
      assert.equal(receipts.length, 1)
      assert.equal(payments.length, 1)
      assert.equal(receipts[0].number, 1)
      assert.equal(receipts[0].cents, amounts[winner])
      assert.equal(receipts[0].paymentId, payments[0].id)
      const retry = await a.save(
        latest,
        receipt(latest.data, amounts[1 - winner]),
        'novo-pagamento',
      )
      assert.deepEqual(
        retry.data.billing.receipts.map((r) => r.number),
        [1, 2],
      )
      assert.equal(
        retry.data.billing.payments.reduce((sum, p) => sum + p.cents, 0),
        plan.cents,
      )
      assert.deepEqual(await a.put(operations[winner]), results[winner])
      assert.deepEqual(await a.read(), retry)

      // Outra conta pode usar o mesmo identificador de operação e a sua própria sequência.
      assert.equal((await b.put(operations[winner])).status, 409)
      const other = await b.save(
        b.initial,
        receipt(b.initial.data, 8000),
        operations[winner].opId,
      )
      assert.deepEqual(
        other.data.billing.receipts.map((r) => r.number),
        [1],
      )
      assert.equal(
        other.data.billing.receipts[0].author.name,
        b.initial.data.profile.name,
      )
      assert.equal(other.data.billing.receipts[0].cents, 8000)
      assert.equal(other.data.reports?.length ?? 0, 0)
      assert.deepEqual(await a.read(), retry)
    },
  )

  for (const kind of ['report', 'receipt']) {
    const label = kind === 'report' ? 'relatório' : 'recibo'
    await t.test(
      'PDF de ' + label + ' disponível apenas para a conta titular',
      async () => {
        const { data } = await a.read()
        const id = (kind === 'report' ? data.reports : data.billing.receipts)[0]
          .id
        const missing = randomUUID().replaceAll('-', '')
        for (const [request, expected] of [
          [() => a.download(kind, id, false), 401],
          [() => b.download(kind, id), 404],
          [() => a.download(kind, missing), 404],
        ]) {
          const response = await request()
          assert.equal(response.status, expected)
          assert.doesNotMatch(response.type ?? '', /^application\/pdf\b/i)
          assert.equal(response.bytes.includes('Lia Martins'), false)
        }
        assertPdf(await a.download(kind, id))
      },
    )
  }

  await t.test(
    'segunda via do relatório é idêntica após corrigir a evolução',
    async () => {
      const { data } = await a.read()
      const [first, second] = data.reports
      assertPdf(originalPdf)
      const copy = await a.download('report', first.id)
      const updated = await a.download('report', second.id)
      assertPdf(copy)
      assertPdf(updated)
      assert.ok(copy.bytes.equals(originalPdf.bytes))
      assert.ok(!updated.bytes.equals(originalPdf.bytes))
    },
  )

  await t.test(
    'alterar a identificação profissional não muda o PDF do recibo emitido',
    async () => {
      const previous = await b.read()
      const id = previous.data.billing.receipts[0].id
      const first = await b.download('receipt', id)
      assertPdf(first)
      await b.save(
        previous,
        {
          ...previous.data,
          profile: {
            ...previous.data.profile,
            name: 'Nome de teste atualizado',
          },
        },
        'atualizar-perfil',
      )
      const copy = await b.download('receipt', id)
      assertPdf(copy)
      assert.ok(copy.bytes.equals(first.bytes))
    },
  )

  await t.test(
    'sem saldo, a sessão avulsa permanece pendente até a conciliação',
    async () => {
      async function attend(previous, selectedPlan) {
        const next = openVisit(previous.data, visit.childId)
        const session = record(next.session, { goal: 0, category: 1, delta: 1 })
        return a.save(
          previous,
          updateVisit(
            previous.data,
            {
              ...next,
              session: finish(session, Date.now()),
            },
            selectedPlan,
          ),
          next.id,
        )
      }
      const full = await attend(await a.read(), plan.id)
      assert.equal(remaining(full.data.billing, plan), 0)
      const pending = await attend(full)
      const extra = pending.data.visits.at(-1)
      assert.deepEqual(uncovered(pending.data), [extra])
      const invalid = structuredClone(pending.data)
      invalid.billing.allocations.push({ visitId: extra.id, planId: plan.id })
      assert.equal(
        (
          await a.put({
            data: invalid,
            revision: pending.revision,
            opId: 'sem-saldo',
          })
        ).status,
        400,
      )
      assert.deepEqual(await a.read(), pending)
      const single = addPlan(pending.data, {
        kind: 'single',
        childId: visit.childId,
        start: extra.date,
        end: extra.date,
        units: 1,
        cents: 11000,
      })
      const linked = await a.save(
        pending,
        allocate(single, extra.id, single.billing.plans.at(-1).id),
        'avulsa',
      )
      assert.deepEqual(uncovered(linked.data), [])
      assert.equal(remaining(linked.data.billing, plan), 0)
      assert.deepEqual(linked.data.reports, full.data.reports)
    },
  )

  await t.test(
    'o servidor preserva recibos, relatórios e vínculos já gravados',
    async () => {
      const current = await a.read()
      const cases = [
        (d) => {
          const altered = report(d, 'Terceira versão.')
          altered.reports.at(-1).sessions[0].attempts += 1
          d.reports = altered.reports
        },
        (d) => {
          d.reports[0].conclusion = 'Modificada'
        },
        (d) => {
          d.reports.pop()
        },
        (d) => {
          d.billing.receipts[1].number = 1
        },
        (d) => {
          d.billing.receipts[0].payer = 'Outro nome'
        },
        (d) => {
          d.billing.allocations.push({ ...d.billing.allocations[0] })
        },
        (d) => {
          d.billing.allocations = []
        },
      ]
      for (const [i, modify] of cases.entries()) {
        const data = structuredClone(current.data)
        modify(data)
        const result = await a.put({
          data,
          revision: current.revision,
          opId: 'invalido-' + i,
        })
        assert.equal(result.status, 400, 'Alteração indevida no caso ' + i)
      }
      assert.deepEqual(await a.read(), current)
    },
  )

  await t.test(
    'o banco aceita dados de 0.3 e recusa duplicações mesmo em gravações diretas',
    async () => {
      const current = await a.read()
      const {
        rows: [owner],
      } = await app.db.query('SELECT id FROM accounts WHERE email=$1', [
        current.email,
      ])
      const tryWrite = (data) =>
        app.db.transaction(async (tx) => {
          await asOwner(tx, owner.id)
          const { rows } = await tx.query(
            'UPDATE clinics SET payload=$1::jsonb WHERE owner=$2 RETURNING owner',
            [JSON.stringify(data), owner.id],
          )
          assert.deepEqual(rows, [{ owner: owner.id }])
          await tx.rollback()
        })
      const legacy = structuredClone(current.data)
      delete legacy.billing
      delete legacy.reports
      await tryWrite(legacy)
      const invalid = [
        ({ receipts }) => {
          receipts[1].number = 1
        },
        ({ receipts }) => {
          receipts[1].number = 3
        },
        ({ receipts }) => {
          receipts.reverse()
        },
        ({ receipts }) => {
          receipts[1].paymentId = receipts[0].paymentId
        },
        ({ allocations }) => {
          allocations.at(-1).visitId = allocations[0].visitId
        },
      ]
      for (const modify of invalid) {
        const data = structuredClone(current.data)
        modify(data.billing)
        await assert.rejects(tryWrite(data), {
          code: '23514',
          constraint: 'clinics_billing_integrity',
        })
      }
      assert.deepEqual(await a.read(), current)
    },
  )

  await t.test(
    'exportação exige login e bloqueia uma revisão divergente',
    async () => {
      for (const [options, expected] of [
        [{ withLogin: false }, 401],
        [{ revision: initial.revision }, 409],
        [{ revision: (await b.read()).revision }, 409],
      ]) {
        const response = await a.archive(options)
        assert.equal(response.status, expected)
        assert.match(response.type, /^application\/json\b/i)
        assert.equal(response.bytes.includes('Lia Martins'), false)
      }
    },
  )

  await t.test(
    'o ZIP contém apenas os dados e PDFs da conta autenticada, sem credenciais',
    async () => {
      for (const client of [a, b]) {
        const { data, revision } = await client.read()
        const response = await client.archive(client === a ? { revision } : {})
        assert.equal(response.status, 200)
        assert.match(response.type, /^application\/zip\b/i)
        assert.match(response.cache, /no-store/)
        const files = unzipSync(response.bytes)
        const snapshot = strFromU8(files['consultorio.json'])
        assert.ok(
          !/fono_session|"(?:password|salt|verifier|digest|access_tokens|token|cookie)"\s*:/i.test(
            snapshot,
          ),
        )
        assert.deepEqual(JSON.parse(snapshot), data)
        const documents = [
          ...(data.reports ?? []).map((r, i) => [
            'report',
            r.id,
            'relatorios/' + (i + 1) + '_' + documentName(r),
          ]),
          ...data.billing.receipts.map((r) => [
            'receipt',
            r.id,
            'recibos/' + documentName(r),
          ]),
        ]
        const expected = [
          'consultorio.json',
          ...documents.map(([, , path]) => path),
        ]
        assert.deepEqual(Object.keys(files).sort(), expected.sort())
        for (const [kind, id, path] of documents) {
          const issued = await client.download(kind, id)
          assertPdf(issued)
          assert.ok(issued.bytes.equals(files[path]), path)
        }
      }
    },
  )
})
