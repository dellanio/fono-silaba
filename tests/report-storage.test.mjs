import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { unzipSync } from 'fflate'
import { createApi } from '../server/api.mjs'
import { openDatabase } from '../server/database.mjs'
import { fonts } from '../server/fonts.mjs'
import { addDays, today, uid } from '../src/clinic.ts'
import { pilot } from '../src/fixtures.ts'
import { makeReport, reportChoices, recipients } from '../src/reports.ts'
import { exportClinic, renderReport } from '../src/documents.ts'

test('a conta recusa um logo ilegível, preserva as três vias após mudar a ficha e exporta os modelos', async (t) => {
  const path = await mkdtemp(join(tmpdir(), 'fono-vias-'))
  const db = await openDatabase(path)
  t.after(async () => {
    try {
      await db.close()
    } finally {
      await rm(path, { recursive: true, force: true })
    }
  })
  const api = createApi(db, Date.now)
  const data = pilot()
  const { cookie, result } = await api('register', null, {
    email: 'relatorios@example.invalid',
    profile: data.profile,
    password: uid(),
  })
  let revision = result.revision
  async function save(value) {
    const r = await api('data', cookie, { revision, opId: uid(), data: value })
    revision = r.result.revision
  }
  await save(data)
  const scope = {
    childId: data.children[0].id,
    start: addDays(today(), -89),
    end: today(),
  }
  const issue = (recipient) =>
    makeReport(data, {
      ...scope,
      recipient,
      conclusion: 'Conclusão de teste',
      options: {
        includeGuardian: recipient === 'Família',
        includeSchool: recipient === 'Escola',
        includeDiagnosis: recipient === 'Médico',
        includeLogo: true,
        excerpts: [reportChoices(data, scope, recipient).at(-1)],
      },
    })
  data.profile.logo = 'data:image/png;base64,iVBORw0KGgoAAAAAAQ=='
  await assert.rejects(
    save({ ...data, reports: [issue('Médico')] }),
    /logotipo/,
  )
  data.profile.logo =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
  data.reports = []
  const original = []
  for (const recipient of recipients) {
    const doc = issue(recipient)
    const altered = structuredClone(doc)
    altered.content.excerpts[0].text = 'Trecho incorreto'
    await assert.rejects(
      save({ ...data, reports: [...data.reports, altered] }),
      { status: 400 },
    )
    data.reports.push(doc)
    await save(data)
    original.push(await renderReport(doc, fonts))
  }
  data.profile.logo = ''
  data.children[0].school = 'Outra escola'
  data.children[0].diagnosis = 'Outro registro'
  data.children[0].primaryGuardianId = data.children[0].guardians[1].id
  await save(data)
  const restored = (await api('me', cookie)).result.data
  const unpacked = unzipSync(await exportClinic(restored, fonts))
  for (const [i, name] of ['Familia', 'Escola', 'Medico'].entries()) {
    const filename = Object.keys(unpacked).find((path) =>
      path.includes('Relatorio_' + name + '_'),
    )
    assert.ok(filename)
    assert.deepEqual(unpacked[filename], original[i])
  }
})
