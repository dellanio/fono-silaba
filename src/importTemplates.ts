import { addDays, prettyDate, today, type Child } from './clinic.ts'
import { importColumns, historyColumns } from './importRecords.ts'

export function csvText(rows: string[][]) {
  return (
    '\uFEFF' +
    rows
      .map((row) =>
        row.map((value) => '"' + value.replaceAll('"', '""') + '"').join(';'),
      )
      .join('\r\n') +
    '\r\n'
  )
}

export function sampleRows(child?: Child): string[][] {
  const day = today()
  if (child) {
    const noteDay = addDays(day, -12)
    return [
      [...historyColumns],
      [
        child.name,
        prettyDate(child.birth),
        prettyDate(noteDay < child.birth ? day : noteDay),
        'Clara Neves',
        'Registro fictício de uma atividade anterior. A criança escolheu figuras para montar uma sequência.',
      ],
    ]
  }
  const first = {
    nome_crianca: 'Bruna Lima',
    nascimento: '16/02/2021',
    responsavel: 'Carla Lima',
    parentesco: 'Mãe',
    escola: 'Escola das Flores',
    queixa: 'Dificuldade para contar histórias.',
    fala_linguagem: 'Usa frases curtas durante as brincadeiras.',
    expectativa_familia: 'Contar o que aconteceu durante o dia.',
    area: 'Linguagem',
    autor_historico: 'Clara Neves',
  }
  const example = (values: Record<string, string>) =>
    importColumns.map((key) => values[key] ?? '')
  return [
    [...importColumns],
    example({
      ...first,
      meta: 'Organizar uma sequência',
      criterio: 'Ordenar três figuras.',
      data_historico: prettyDate(addDays(day, -21)),
      historico: 'Bruna organizou duas cenas com apoio de figuras.',
    }),
    example({
      ...first,
      meta: 'Narrar uma cena',
      data_historico: prettyDate(addDays(day, -14)),
      historico: 'Na roda de histórias, escolheu uma cena e contou o que viu.',
    }),
    example({
      nome_crianca: 'Davi Rocha',
      nascimento: '23/06/2020',
      responsavel: 'Daniel Rocha',
      parentesco: 'Pai',
      area: 'Pragmática',
      meta: 'Alternar turnos',
      data_historico: prettyDate(addDays(day, -7)),
      historico: 'Primeiro encontro fictício com a família.',
    }),
  ]
}

// Os modelos para download nunca levam os dados de uma ficha da conta.
export function templateRows(historyOnly: boolean) {
  return historyOnly ? [[...historyColumns]] : sampleRows()
}
