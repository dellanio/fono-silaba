import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { unzipSync } from 'fflate'
import { PDFDocument, decodePDFRawStream } from 'pdf-lib'
import fontkit from '@pdf-lib/fontkit'
import { startLocal } from '../server/index.mjs'
import { fonts } from '../server/fonts.mjs'
import { addDays, example, prettyDate, today } from '../src/clinic.ts'
import { renderCarePlan } from '../src/documents.ts'
import { documentName } from '../src/filenames.ts'
import { makeCarePlan } from '../src/carePlans.ts'

const font = fontkit.create(fonts.regular)
const data = example()
data.visits = []
const child = data.children[0]
child.goals[0].criterion = 'Nomear três brinquedos.'
const input = {
  childId: child.id,
  reviewOn: addDays(today(), 42),
  priority: 'Conversar sobre a rotina.',
  goals: [
    { goalId: child.goals[0].id, strategy: 'Brincar de adivinhar o objeto.' },
    {
      goalId: child.goals[1].id,
      strategy: 'Descrever uma ilustração do livro.',
    },
  ],
  family: 'Escolher uma foto para conversar em casa.',
  school: 'Contar um episódio do recreio.',
  reflection: '',
}
const first = makeCarePlan(data, input)
const next = makeCarePlan(
  { ...data, carePlans: [first] },
  { ...input, reflection: 'Lia descreveu a brincadeira favorita.' },
)

async function inspect(plan) {
  const bytes = await renderCarePlan(plan, fonts)
  const pdf = await PDFDocument.load(bytes)
  const pages = pdf
    .getPages()
    .map((page) =>
      Buffer.from(
        decodePDFRawStream(page.node.Contents().lookup(0)).decode(),
      ).toString('ascii'),
    )
  const contains = (text) => {
    const glyphs = font
      .layout(text, { liga: false })
      .glyphs.map((g) => g.id.toString(16).toUpperCase().padStart(4, '0'))
      .join('')
    return pages.some((page) => page.includes(glyphs))
  }
  return { pdf, bytes, contains }
}

test('PDF do plano usa a identificação e as orientações da versão selecionada', async () => {
  const { pdf, contains, bytes } = await inspect({
    ...next,
    diagnosis: 'DadoRestrito',
  })
  assert.equal(pdf.getCreator(), 'Fono infantil 0.9')
  assert.equal(pdf.getPageCount(), 1)
  assert.ok(pdf.getTitle().includes('Demonstração'))
  for (const field of [
    'PEI',
    'Versão 2',
    next.childName,
    next.schoolName,
    next.professional,
    next.office,
    prettyDate(next.recordedOn),
    prettyDate(next.reviewOn),
    next.priority,
    next.goals[0].name,
    next.goals[0].area,
    next.goals[0].criterion,
    next.goals[1].strategy,
    next.reflection,
    next.family,
    next.school,
    'Sem valor clínico',
  ])
    assert.ok(contains(field), field)
  for (const field of ['DadoRestrito', 'Assinatura', child.guardians[0].name])
    assert.ok(!contains(field), field)
  assert.deepEqual(await renderCarePlan(structuredClone(next), fonts), bytes)
  const minimal = await inspect({
    ...first,
    family: '',
    school: '',
    schoolName: '',
  })
  for (const field of [
    next.reflection,
    next.family,
    next.school,
    next.schoolName,
    'Balanço',
    'Para a família',
    'Para a escola',
  ])
    assert.ok(!minimal.contains(field), field)
})

test('o plano preserva critérios extensos e o fim das orientações na última página', async () => {
  const { pdf, contains } = await inspect({
    ...next,
    childName: 'Á'.repeat(150),
    schoolName: 'W'.repeat(150),
    professional: 'A'.repeat(150),
    reflection: 'Mudanças recentes. '.repeat(40) + 'FimBalanço',
    goals: Array.from({ length: 5 }, (_, i) => ({
      ...next.goals[0],
      name: 'B'.repeat(150),
      area: 'Linguagem '.repeat(15),
      criterion: 'Observar.\n'.repeat(140) + 'FimCritério' + i,
      strategy: 'Jogo de cartas. '.repeat(30) + 'FimEstratégia' + i,
    })),
    school: 'História curta. '.repeat(34) + 'FimEscola',
  })
  const n = pdf.getPageCount()
  assert.ok(n >= 5)
  for (const word of [
    'FimBalanço',
    'FimCritério4',
    'FimEstratégia4',
    'FimEscola',
    'Página ' + n + ' de ' + n,
  ])
    assert.ok(contains(word), word)
})

test('a API protege o plano por conta e revisão e inclui cada versão no ZIP', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'fono-pei-'))
  let app
  t.after(async () => {
    try {
      await app?.close()
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })
  app = await startLocal({ port: 0, directory })
  const request = (path, cookie = '', payload, revision) =>
    fetch(app.url + '/api/' + path, {
      method: !payload ? 'GET' : path === 'register' ? 'POST' : 'PUT',
      headers: {
        Origin: app.url,
        Cookie: cookie,
        'X-Fono': '1',
        'Content-Type': 'application/json',
        ...(revision === undefined
          ? {}
          : { 'X-Fono-Revision': String(revision) }),
      },
      body: payload && JSON.stringify(payload),
    })
  const register = async () => {
    const res = await request('register', '', {
      email: randomUUID() + '@example.invalid',
      password: randomUUID(),
      profile: data.profile,
    })
    assert.equal(res.status, 200)
    return {
      cookie: res.headers.get('set-cookie').split(';')[0],
      revision: (await res.json()).revision,
    }
  }
  const owner = await register()
  const other = await register()
  const save = async (revision, data) => {
    const res = await request('data', owner.cookie, {
      revision,
      opId: randomUUID(),
      data,
    })
    const saved = await res.json()
    assert.equal(res.status, 200, saved.error)
    return saved.revision
  }
  const current = await save(owner.revision, data)
  const issued = await save(current, { ...data, carePlans: [first] })
  const path = 'documents/care-plan/' + first.id
  for (const [cookie, revision, status] of [
    ['', undefined, 401],
    [other.cookie, undefined, 404],
    [owner.cookie, current, 409],
  ]) {
    const res = await request(path, cookie, undefined, revision)
    assert.equal(res.status, status)
    assert.match(res.headers.get('content-type'), /application\/json/)
    assert.ok(!(await res.text()).includes(first.childName))
  }
  const download = await request(path, owner.cookie, undefined, issued)
  assert.equal(download.status, 200)
  assert.match(download.headers.get('cache-control'), /no-store/)
  assert.match(download.headers.get('content-type'), /application\/pdf/)
  assert.match(documentName(first), /^PEI_\d{4}-\d{2}-\d{2}_v1_\w{8}\.pdf$/)
  assert.ok(
    download.headers.get('content-disposition').includes(documentName(first)),
  )
  const bytes = new Uint8Array(await download.arrayBuffer())
  assert.deepEqual(bytes, await renderCarePlan(first, fonts))
  const latest = await save(issued, { ...data, carePlans: [first, next] })
  const zip = await request('export', owner.cookie, undefined, latest)
  assert.equal(zip.status, 200)
  const files = unzipSync(new Uint8Array(await zip.arrayBuffer()))
  assert.deepEqual(files['planos/1_' + documentName(first)], bytes)
  assert.deepEqual(
    files['planos/2_' + documentName(next)],
    await renderCarePlan(next, fonts),
  )
})
