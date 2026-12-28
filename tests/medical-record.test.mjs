import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PDFDocument, decodePDFRawStream } from 'pdf-lib'
import fontkit from '@pdf-lib/fontkit'
import { fonts } from '../server/fonts.mjs'
import { pilotWithPlan, sampleDocuments } from '../src/fixtures.ts'
import { example, today, prettyDate } from '../src/clinic.ts'
import { renderMedicalRecord } from '../src/documents.ts'
import { revise } from '../src/session.ts'
import { issueSimulation, updateSimulation } from '../src/recipients.ts'

const font = fontkit.create(fonts.regular)
const encoded = (text) =>
  font
    .layout(text, { liga: false })
    .glyphs.map((g) => g.id.toString(16).toUpperCase().padStart(4, '0'))
    .join('')

async function inspect(clinic, child, links = []) {
  const bytes = await renderMedicalRecord(clinic, child.id, fonts, links)
  const pdf = await PDFDocument.load(bytes)
  const pages = pdf
    .getPages()
    .map((page) =>
      Buffer.from(
        decodePDFRawStream(page.node.Contents().lookup(0)).decode(),
      ).toString('ascii'),
    )
  const contains = (text) =>
    pages.some((content) => content.includes(encoded(text)))
  return { pdf, bytes, pages, contains }
}

test('o prontuário preserva cadastro, evolução, correções, PEI e relatórios da criança escolhida', async () => {
  const data = pilotWithPlan(),
    [child, other] = data.children
  child.guardians[0].phone = '11999999999'
  child.guardians[0].email = 'contato@example.invalid'
  child.notes = 'Informação clínica reservada'
  child.goals[2].criterion = 'Critério registrado'
  const imported = {
    id: 'registro',
    date: today(),
    importedOn: today(),
    author: 'Autoria original',
    text: 'Registro anterior',
  }
  data.importedHistory = [
    { ...imported, childId: child.id },
    { ...imported, id: 'outro', childId: other.id, text: 'IgnorarHistorico' },
  ]
  const { report } = sampleDocuments(data)
  report.conclusion = 'Conclusão emitida'
  report.content = {
    addressee: 'Diretora da escola',
    guidance: 'Orientação emitida',
    excerpts: [{ date: today(), text: 'Trecho revisado', field: 'activity' }],
  }
  data.reports = [
    report,
    {
      ...report,
      id: 'outro',
      childId: other.id,
      conclusion: 'IgnorarRelatorio',
    },
  ]
  const [plan] = data.carePlans
  data.carePlans.push(
    { ...plan, id: 'revisao', version: 2, reflection: 'Balanço registrado' },
    { ...plan, id: 'outro', childId: other.id, priority: 'IgnorarPlano' },
  )
  const visit = data.visits.find((v) => v.session.closed)
  visit.session.note.observation = 'Primeira observação'
  visit.session.author = { name: 'Autoria anterior', crfa: 'RegistroAntigo' }
  visit.session.rows[0] = [124, 3, 5]
  visit.session = revise(visit.session, 'Justificativa da correção')
  visit.session.note = {
    ...visit.session.note,
    observation: 'Segunda observação',
  }
  visit.session.rows = [[137, 3, 5], ...visit.session.rows.slice(1)]
  other.name = 'IgnorarCriança'
  data.visits.push({
    ...visit,
    id: 'outro',
    childId: other.id,
    session: {
      ...visit.session,
      note: { ...visit.session.note, observation: 'IgnorarSessão' },
    },
  })
  data.appointments.find((x) => x.childId === other.id).time = '21:35'
  data.billing.receipts[0].payer = 'IgnorarPagamento'
  const before = structuredClone(data)
  const { pdf, contains, pages } = await inspect(data, child)
  assert.deepEqual(data, before)
  assert.equal(pdf.getCreator(), 'Fono infantil 1.0')
  assert.match(pdf.getTitle(), /Prontuário.*Demonstração/)
  for (const s of [
    child.name,
    child.guardians[1].name,
    child.guardians[0].phone,
    child.guardians[0].email,
    'Prefere receber',
    child.notes,
    child.consent.method,
    prettyDate(child.birth),
    'Em avaliação',
    'Dificuldade para contar',
    'Usa frases curtas',
    child.goals[2].criterion,
    '09:00',
    'Ajudar Lia a contar',
    'Balanço registrado',
    'Registro anterior',
    'Autoria original',
    'Primeira observação',
    'Autoria anterior',
    'RegistroAntigo',
    'Justificativa da correção',
    '124',
    '132',
    '137',
    '145',
    'Rascunho',
    'Segunda observação',
    'Histórias com figuras',
    'Jogo de turnos',
    'A sacola surpresa',
    'Conclusão emitida',
    'Diretora da escola',
    'Orientação emitida',
    'Trecho revisado',
    'Sem apoio',
    'Com apoio',
    'Erros',
  ])
    assert.ok(contains(s), s)
  for (const s of [
    'Ignorar',
    '21:35',
    other.guardians[0].name,
    'Financeiro',
    'R$',
    'Pix',
  ])
    assert.ok(!contains(s), s)
  for (const [i, page] of pages.entries()) {
    for (const text of [
      'CONFIDENCIAL',
      'DEMONSTRAÇÃO',
      'Página ' + (i + 1) + ' de ' + pages.length,
    ])
      assert.ok(page.includes(encoded(text)), text)
  }
})

test('na atividade, preserva os retornos do servidor e do HTML sem copiar chaves, arquivos nem dados de outra ficha', async () => {
  const data = example(),
    child = data.children[0],
    visit = data.visits[0]
  const task = {
    title: 'Livro do dia',
    instructions: 'Abrir o livro',
    frequency: 'Aos sábados',
    summary: 'Resumo da atividade',
    media: {
      image: 'data:image/jpeg;base64,/9j/AAAA/9k=',
      description: 'Ilustração da história',
      audio: 'data:audio/mpeg;base64,SUQz',
    },
  }
  const now = Date.now()
  let family = issueSimulation(visit.family, task, child.guardians, now)
  family = updateSimulation(
    family,
    child.guardians[0].id,
    { kind: 'reply', comment: 'Retorno anterior' },
    now + 1,
  )
  family = issueSimulation(family, task, child.guardians.slice(1), now + 2)
  family = updateSimulation(
    family,
    child.guardians[1].id,
    { kind: 'reply', comment: 'Retorno local' },
    now + 3,
  )
  family.previous = [{ title: 'Tarefa antiga', comment: 'Retorno legado' }]
  family.activity.summary = 'Resumo não revisado'
  visit.family = family
  const link = {
    id: 'SigiloId',
    visitId: visit.id,
    token: 'SigiloToken',
    task: { ...task, title: 'Brincadeira enviada' },
    guardianName: 'Contato do servidor',
    created: now,
    expires: now + 86400000,
    revoked: true,
    response: 'Retorno do portal',
    respondedAt: now + 10,
    openedAt: now + 5,
  }
  const { contains } = await inspect(data, child, [
    link,
    { ...link, visitId: 'sem vinculo', response: 'Outro prontuário' },
  ])
  for (const s of [
    'Livro do dia',
    'Resumo da atividade',
    'Ilustração da história',
    'Áudio',
    'Retorno anterior',
    'Retorno local',
    'Retorno legado',
    'Brincadeira enviada',
    'Retorno do portal',
    'Contato do servidor',
  ])
    assert.ok(contains(s), s)
  for (const s of [
    'Sigilo',
    'Resumo não revisado',
    'Outro prontuário',
    'base64',
    '/9j/',
    'SUQz',
  ])
    assert.ok(!contains(s), s)
})

test('texto extenso, palavras longas e quebras de página não suprimem o fim das seções', async () => {
  const data = example(),
    child = data.children[0]
  child.name = 'W'.repeat(150)
  child.diagnosis = 'Observação.\n'.repeat(150) + 'FimDoDiagnóstico'
  child.guardians[0].name = 'W'.repeat(150)
  child.goals[0].criterion = 'W'.repeat(1700) + ' FimDoCritério'
  data.visits[0].session.note.next =
    'Outros passos.\n'.repeat(110) + 'FimDaNota'
  const { contains, pages } = await inspect(data, child)
  assert.ok(pages.length > 6)
  for (const s of [
    'FimDoDiagnóstico',
    'FimDoCritério',
    'FimDaNota',
    'A sacola surpresa',
  ])
    assert.ok(contains(s), s)
  for (const page of pages) {
    assert.ok(page.includes(encoded('Prontuário')))
    assert.ok(page.match(/ Tj/g).length > 7)
  }
})

test('uma ficha sem sessões é exportável e um identificador ausente não seleciona outra criança', async () => {
  const data = example(),
    child = data.children[3]
  assert.equal(child.consent, null)
  const { contains } = await inspect(data, child)
  assert.ok(contains(child.name))
  assert.ok(contains('Pendente'))
  assert.ok(!contains(data.children[0].name))
  await assert.rejects(
    renderMedicalRecord(data, 'inexistente', fonts),
    /criança|ficha/i,
  )
})

test('a tabela de tentativas acomoda metas antigas com muitas quebras de linha', async () => {
  const data = example()
  const visit = data.visits[0]
  const child = data.children.find((c) => c.id === visit.childId)
  visit.goals[0].name = 'Nomear' + '\n'.repeat(70) + 'objetos no teste'
  const { contains } = await inspect(data, child)
  assert.ok(contains('Nomear objetos no teste'))
})
