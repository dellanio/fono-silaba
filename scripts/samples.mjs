import { templateRows, csvText } from '../src/importTemplates.ts'
import { workbook } from '../src/tabular.ts'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fonts } from '../server/fonts.mjs'
import { pilotWithRecords, sampleDocuments } from '../src/fixtures.ts'
import { makeReport, reportChoices } from '../src/reports.ts'
import {
  renderReport,
  renderReceipt,
  renderCarePlan,
  renderMedicalRecord,
} from '../src/documents.ts'

const output = process.argv[2] || 'dist/exemplos'
const clinic = pilotWithRecords()
const { report, receipt } = sampleDocuments(clinic)
const scope = { childId: report.childId, start: report.start, end: report.end }
const examples = [
  {
    filename: 'Relatorio_Familia_0.6.pdf',
    recipient: 'Família',
    conclusion:
      'Na primeira sessão, Lia nomeou 2 de 9 objetos sem ajuda. Na última, nomeou 5 de 8. Também usou frases curtas ao descrever as imagens de uma história.',
    options: {
      addressee: 'a família de Lia',
      includeGuardian: true,
      guidance:
        'Escolham duas cenas de um livro. Lia conta o que aconteceu primeiro e outra pessoa conta a cena seguinte. Depois, troquem de vez.',
    },
    fields: ['activity', 'guidance'],
  },
  {
    filename: 'Relatorio_Escola_0.6.pdf',
    recipient: 'Escola',
    conclusion:
      'Lia alternou turnos ao escolher peças de um jogo e usou frases curtas para descrever imagens. Na última sessão formou frases sem apoio em 4 de 8 tentativas.',
    options: {
      addressee: 'a equipe pedagógica',
      includeSchool: true,
      guidance:
        'Na roda de histórias, cada criança escolhe uma figura e conta uma cena. Combinem a ordem das falas e reservem a vez de Lia para que ela possa descrever a imagem escolhida.',
    },
    fields: ['activity', 'activity'],
  },
  {
    filename: 'Relatorio_Medico_0.6.pdf',
    recipient: 'Médico',
    conclusion:
      'Na nomeação, Lia passou de 2 acertos sem apoio em 9 tentativas para 5 em 8. Na formação de frases, houve 17 acertos sem apoio em 51 tentativas no período.',
    options: {
      addressee: 'a equipe de pediatria',
      includeDiagnosis: true,
      guidance:
        'Comparar a formação de frases na descrição de imagens e na brincadeira com objetos. Registrar separadamente as respostas com e sem apoio.',
    },
    fields: ['observation', 'observation'],
  },
]
await mkdir(output, { recursive: true })
for (const { filename, recipient, conclusion, options, fields } of examples) {
  const choices = reportChoices(clinic, scope, recipient)
  const excerpts = fields.map((field, i) => {
    const { visitId } = choices
      .filter((e) => e.field === field)
      .at(i - fields.length)
    return { visitId, field }
  })
  const item = makeReport(clinic, {
    ...scope,
    recipient,
    conclusion,
    options: { ...options, excerpts },
  })
  await writeFile(path.join(output, filename), await renderReport(item, fonts))
}
await writeFile(
  path.join(output, 'Recibo_Exemplo.pdf'),
  await renderReceipt(receipt, fonts),
)

await writeFile(
  path.join(output, 'Plano_Individual_0.9.pdf'),
  await renderCarePlan(clinic.carePlans[0], fonts),
)

await writeFile(
  path.join(output, 'Prontuario_Exemplo_1.0.pdf'),
  await renderMedicalRecord(
    { ...clinic, reports: [report] },
    clinic.children[0].id,
    fonts,
  ),
)

for (const history of [false, true]) {
  const name = 'Modelo_' + (history ? 'Historico' : 'Fichas') + '_1.0'
  const rows = templateRows(history)
  await writeFile(path.join(output, name + '.csv'), csvText(rows))
  await writeFile(path.join(output, name + '.xlsx'), workbook(rows))
}
