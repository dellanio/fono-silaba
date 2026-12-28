import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  addDays,
  createClinic,
  example,
  openVisit,
  prettyDate,
  saveChildRecord,
  today,
  uid,
  validateClinic,
} from '../src/clinic.ts'
import {
  applyImport,
  historyColumns,
  importColumns,
  previewImport,
} from '../src/importRecords.ts'
import { createApi } from '../server/api.mjs'
import { openDatabase } from '../server/database.mjs'

const row = (line, ...cells) => ({ line, cells })
const person = {
  nome_crianca: 'Érica Dias',
  nascimento: '29/02/2020',
  responsavel: 'Nina Dias',
  parentesco: 'Mãe',
}
const note = {
  data_historico: '11/10/2024',
  autor_historico: 'Autora fictícia',
  historico: 'Primeiro registro.\nContinuação do texto.',
}
function table(columns, ...entries) {
  return [
    row(1, ...columns),
    ...entries.map((entry, i) =>
      row(2 + i, ...columns.map((key) => entry[key] ?? '')),
    ),
  ]
}
const newRows = (...entries) => table(importColumns, ...entries)
const historyRows = (...entries) => table(historyColumns, ...entries)
const empty = () => createClinic(example().profile)
const imported = () => {
  const data = empty()
  return applyImport(data, previewImport(data, newRows({ ...person, ...note })))
}

test('prévia reúne fichas, metas e notas sem abrir sessão, lançar cobrança ou inferir consentimento', () => {
  const data = example()
  const before = structuredClone(data)
  const full = {
    ...person,
    escola: 'Jardim das Flores',
    queixa: 'Queixa de exemplo',
    diagnostico: 'Hipótese fictícia',
    observacoes: 'Uso interno',
    whatsapp: '(11) 99999-1111',
    email: 'nina@example.invalid',
    gestacao_parto: '01',
    desenvolvimento_motor: '02',
    fala_linguagem: '03',
    audicao: '04',
    alimentacao: '05',
    sono: '06',
    vida_escolar: '07',
    historico_familiar: '08',
    expectativa_familia: '09',
  }
  const rows = newRows(
    {
      ...full,
      ...note,
      meta: 'Descrever uma cena',
      area: 'Linguagem',
      criterio: 'Duas cenas',
    },
    { ...person, nome_crianca: 'Outra criança' },
    {
      ...full,
      nascimento: '2020-02-29',
      meta: 'Nomear figuras',
      area: 'Linguagem',
      data_historico: '2024-10-12',
      historico: 'Outro registro.',
    },
  )
  const preview = previewImport(data, rows)
  assert.deepEqual(preview.issues, [])
  assert.deepEqual(data, before)
  assert.equal(preview.children.length, 2)
  const [child] = preview.children
  assert.equal(child.name, person.nome_crianca)
  assert.equal(child.birth, '2020-02-29')
  assert.equal(child.consent, null)
  assert.equal(child.primaryGuardianId, child.guardians[0].id)
  assert.equal(child.guardians[0].phone, full.whatsapp)
  assert.equal(child.diagnosis, full.diagnostico)
  assert.deepEqual(child.history, {
    birth: '01',
    motor: '02',
    speech: '03',
    hearing: '04',
    eating: '05',
    sleep: '06',
    school: '07',
    family: '08',
    expectation: '09',
  })
  assert.deepEqual(
    child.goals.map((g) => g.name),
    ['Descrever uma cena', 'Nomear figuras'],
  )
  assert.equal(child.goals[0].criterion, 'Duas cenas')
  assert.equal(preview.history.length, 2)
  assert.ok(
    preview.history.every(
      (h) => h.childId === child.id && h.importedOn === today(),
    ),
  )
  assert.equal(preview.history[0].text, note.historico)
  assert.equal(preview.history[1].author, '')
  const next = applyImport(data, preview)
  validateClinic(next, data)
  validateClinic(next, next)
  assert.equal(next.children.length, data.children.length + 2)
  assert.deepEqual(next.importedHistory, preview.history)
  assert.deepEqual(next.visits, before.visits)
  assert.deepEqual(next.appointments, before.appointments)
  assert.equal(next.billing, undefined)
  assert.throws(() => openVisit(next, child.id), /consentimento/)
  assert.deepEqual(data, before)
})

test('cabeçalhos aceitam acentos, ordem variável e ausência de células finais opcionais', () => {
  const data = empty()
  const preview = previewImport(data, [
    row(
      1,
      'PARentesco',
      'Nome criança',
      'Nascimento',
      'Responsável',
      'Diagnóstico',
    ),
    row(7, 'Pai', 'Caio Silva', '01/01/2020', 'Fábio Silva'),
  ])
  assert.deepEqual(preview.issues, [])
  assert.equal(preview.children[0].guardians[0].name, 'Fábio Silva')
  assert.equal(preview.children[0].diagnosis, '')
})

test('arquivos vazios, colunas extras, desconhecidas, repetidas ou ausentes bloqueiam a gravação', () => {
  const data = empty()
  for (const rows of [
    [],
    table(importColumns),
    [...table(importColumns), row(3, '', ' ')],
    table(['nome_crianca', 'nascimento', 'responsavel'], person),
    table([...importColumns, 'responsável'], person),
    table([...importColumns, 'consentimento'], person),
    table([...importColumns, '__proto__'], person),
    table([...importColumns, ''], person),
    [
      row(1, ...importColumns),
      row(2, ...importColumns.map((k) => person[k] ?? ''), 'fora da tabela'),
    ],
    newRows(...Array(1001).fill(person)),
  ]) {
    const preview = previewImport(data, rows)
    assert.ok(preview.issues.length)
    assert.throws(() => applyImport(data, preview))
  }
})

test('a prévia identifica a linha física de cada problema e impede a importação parcial', () => {
  const data = empty(),
    tomorrow = addDays(today(), 1)
  const bad = [
    { nome_crianca: ' ' },
    { nascimento: '31/02/2024' },
    { nascimento: '2023-02-29' },
    { nascimento: tomorrow },
    { responsavel: '' },
    { parentesco: '' },
    { whatsapp: 'não é um número' },
    { email: 'sem-arroba' },
    { meta: 'Falar' },
    { area: 'Linguagem' },
    { criterio: 'Sem meta' },
    { data_historico: note.data_historico },
    { autor_historico: 'Alguém' },
    { historico: 'Sem data' },
    { ...note, data_historico: '2019-01-01' },
    { ...note, data_historico: tomorrow },
    { ...note, data_historico: '11/30/2024' },
    { ...note, historico: 'x'.repeat(4001) },
    { audicao: 'x'.repeat(1801) },
    { escola: 'x'.repeat(151) },
    { queixa: 'ruim\0' },
  ]
  const rows = newRows(
    person,
    ...bad.map((patch, i) => ({
      ...person,
      nome_crianca: 'Outra ' + i,
      ...patch,
    })),
  )
  rows.forEach((r, i) => (r.line = i * 3 + 1))
  const preview = previewImport(data, rows)
  assert.deepEqual(
    [...new Set(preview.issues.map((i) => i.line))],
    rows.slice(2).map((r) => r.line),
  )
  assert.throws(() => applyImport(data, preview))
  assert.equal(data.children.length, 0)
})

test('cadastros conflitantes, linhas redundantes e notas repetidas não se sobrepõem', () => {
  const data = empty()
  const meta = { meta: 'Falar', area: 'Linguagem' }
  for (const [a, b] of [
    [person, person],
    [person, { ...person, ...meta, escola: 'Outra escola' }],
    [person, { ...person, ...note, responsavel: 'Outro contato' }],
    [
      { ...person, ...meta },
      { ...person, ...meta },
    ],
    [
      { ...person, ...meta },
      { ...person, ...meta, criterio: 'Outro critério' },
    ],
    [
      { ...person, ...note },
      {
        ...person,
        ...note,
        historico: note.historico.toUpperCase().replace('\n', ' '),
      },
    ],
  ]) {
    const preview = previewImport(data, newRows(a, b))
    assert.equal(preview.issues[0].line, 3)
    assert.throws(() => applyImport(data, preview))
  }
  const next = imported()
  const archived = saveChildRecord(next, {
    ...next.children[0],
    archivedAt: today(),
  })
  for (const d of [next, archived]) {
    const dup = previewImport(
      d,
      newRows({
        ...person,
        nome_crianca: '  ERICA   DIAS ',
        nascimento: '2020-02-29',
      }),
    )
    assert.equal(dup.issues[0].line, 2)
    assert.throws(() => applyImport(d, dup))
  }
})

test('a importação na ficha aceita apenas a identidade correspondente e notas novas', () => {
  const data = imported(),
    child = data.children[0]
  const entry = { ...person, ...note, historico: 'Histórico adicional' }
  const preview = previewImport(data, historyRows(entry), child.id)
  assert.deepEqual(preview.issues, [])
  assert.equal(preview.children.length, 0)
  const next = applyImport(data, preview)
  assert.deepEqual(next.children, data.children)
  assert.equal(next.importedHistory.length, 2)
  assert.equal(next.importedHistory[1].childId, child.id)
  assert.throws(() => applyImport(next, preview))
  for (const rows of [
    newRows(entry),
    historyRows(person),
    historyRows({ ...entry, nascimento: '01/03/2020' }),
    historyRows({ ...entry, nome_crianca: 'Outra' }),
    historyRows({ ...entry, historico: note.historico }),
    historyRows(entry, entry),
    table(['data_historico', 'historico'], entry),
  ])
    assert.ok(previewImport(data, rows, child.id).issues.length)
  const archived = saveChildRecord(data, { ...child, archivedAt: today() })
  assert.ok(previewImport(archived, historyRows(entry), child.id).issues.length)
  assert.ok(
    previewImport(data, historyRows(entry), 'inexistente').issues.length,
  )
  assert.throws(() => applyImport(archived, preview))
  const edited = saveChildRecord(data, { ...child, name: 'Nome alterado' })
  assert.throws(() => applyImport(edited, preview))
})

test('a gravação revisa duplicatas e o orçamento da operação mesmo após uma prévia válida', () => {
  const data = empty(),
    rows = newRows({ ...person, ...note })
  const preview = previewImport(data, rows)
  assert.throws(() => applyImport(imported(), preview))
  const oversized = { ...data, padding: 'ç'.repeat(2 * 1024 * 1024) }
  assert.throws(() => applyImport(oversized, preview), /espaço|limite/i)
  assert.ok(previewImport(oversized, rows).issues.length)
  const forged = structuredClone(preview)
  const child = forged.children[0]
  child.consent = {
    guardianId: child.primaryGuardianId,
    date: today(),
    method: 'Autorização injetada',
  }
  assert.throws(() => applyImport(data, forged))
})

test('o histórico importado é permanente e validado nas gravações e restaurações de dados', () => {
  const old = example()
  validateClinic(old, old)
  const data = imported(),
    child = data.children[0],
    note = data.importedHistory[0]
  const changed = saveChildRecord(data, {
    ...child,
    name: 'Nome atualizado',
    notes: 'Observação nova',
  })
  validateClinic(changed, data)
  assert.deepEqual(changed.importedHistory, data.importedHistory)
  const archived = saveChildRecord(changed, {
    ...changed.children[0],
    archivedAt: today(),
  })
  validateClinic(archived, changed)
  validateClinic(archived, archived)
  for (const importedHistory of [
    [{ ...note, text: 'Alteração' }],
    [],
    undefined,
    null,
    [note, note],
    [
      note,
      {
        ...note,
        id: uid(),
        date: addDays(note.date, 1),
        importedOn: addDays(today(), -1),
      },
    ],
  ])
    assert.throws(() => validateClinic({ ...data, importedHistory }, data))
  for (const patch of [
    { id: '' },
    { childId: 'não existe' },
    { date: '2024-02-30' },
    { date: '2018-10-01' },
    { text: ' ' },
    { text: 'x'.repeat(4001) },
    { author: null },
    { author: 'x'.repeat(151) },
    { importedOn: addDays(today(), 1) },
    { importedOn: '2023-02-05' },
    { token: 'injetado' },
  ]) {
    const invalid = { ...data, importedHistory: [{ ...note, ...patch }] }
    assert.throws(() => validateClinic(invalid, invalid))
  }
  const forbidden = {
    ...archived,
    importedHistory: [note, { ...note, id: uid(), text: 'Nota nova' }],
  }
  assert.throws(() => validateClinic(forbidden, archived))
})

test('o servidor conserva anotações e bloqueia alteração, exclusão e duplicação em lote', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'fono-importacao-'))
  const db = await openDatabase(directory)
  t.after(async () => {
    try {
      await db.close()
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })
  const api = createApi(db, Date.now)
  const { cookie, result } = await api('register', null, {
    email: 'importacao@example.invalid',
    password: uid(),
    profile: example().profile,
  })
  let revision = result.revision
  const save = async (data) => {
    const r = await api('data', cookie, { revision, opId: uid(), data })
    revision = r.result.revision
  }
  const data = imported(),
    [item] = data.importedHistory
  await save(data)
  for (const importedHistory of [
    [],
    [{ ...item, author: 'sobrescrever' }],
    [item, { ...item, id: uid() }],
    [
      item,
      {
        ...item,
        id: uid(),
        date: prettyDate(today()),
        text: 'Data fora do formato interno',
      },
    ],
  ])
    await assert.rejects(save({ ...data, importedHistory }), { status: 400 })
  const active = (await api('me', cookie)).result.data
  assert.deepEqual(active, data)
  const next = applyImport(
    active,
    previewImport(
      active,
      historyRows({ ...person, ...note, historico: 'Nova nota' }),
      active.children[0].id,
    ),
  )
  await save(next)
  assert.deepEqual((await api('me', cookie)).result.data, next)
})

test('o limite de 1.000 linhas reúne metas sem duplicar a criança nem confundir nomes parecidos', () => {
  const rows = newRows(
    ...Array.from({ length: 1000 }, (_, i) => ({
      ...person,
      area: 'Linguagem',
      meta: 'Nome da meta ' + i,
    })),
  )
  const data = empty()
  const preview = previewImport(data, rows)
  assert.deepEqual(preview.issues, [])
  assert.equal(preview.children.length, 1)
  assert.equal(preview.children[0].goals.length, 1000)
  assert.equal(preview.children[0].goals[999].name, 'Nome da meta 999')
})

test('campos de linha única ficam legíveis e as anotações preservam os parágrafos', () => {
  const preview = previewImport(
    empty(),
    newRows({
      ...person,
      ...note,
      nome_crianca: 'Érica\nDias',
      responsavel: 'Nina\r\n Dias',
      meta: 'Nomear\n\nfiguras',
      area: 'Linguagem\toral',
    }),
  )
  assert.deepEqual(preview.issues, [])
  const child = preview.children[0]
  assert.equal(child.name, person.nome_crianca)
  assert.equal(child.guardians[0].name, person.responsavel)
  assert.equal(child.goals[0].name, 'Nomear figuras')
  assert.equal(child.goals[0].area, 'Linguagem oral')
  assert.equal(preview.history[0].text, note.historico)
})
