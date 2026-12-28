import {
  example,
  openVisit,
  updateVisit,
  uid,
  addDays,
  today,
  type Profile,
  type Clinic,
} from './clinic.ts'
import { makeCarePlan } from './carePlans.ts'
import { finish } from './session.ts'
import { addPlan, issueReceipt, ledger, pay } from './billing.ts'
import { makeReport } from './reports.ts'
import type { Counts } from './domain.ts'

// Apenas o exemplo explícito tem sessões passadas. Contas vazias não recebem lançamentos.
export function pilot(profile?: Profile): Clinic {
  let d = example(profile)
  const c = d.children[0],
    end = today(),
    start = addDays(end, -56)
  c.consent = {
    guardianId: c.guardians[0].id,
    date: start,
    method: 'Termo fictício',
  }
  d = addPlan(d, {
    childId: c.id,
    kind: 'package',
    start,
    end: '',
    units: 10,
    cents: 120000,
  })
  const planId = ledger(d).plans[0].id
  d = pay(d, {
    planId,
    payer: c.guardians[0].name,
    method: 'Pix',
    date: start,
    cpf: '',
    cents: 60000,
  })
  d = issueReceipt(d, ledger(d).payments[0].id)
  const rows: Counts[][] = [
    [
      [2, 4, 3],
      [1, 2, 2],
      [0, 1, 2],
    ],
    [
      [2, 3, 2],
      [1, 3, 2],
      [1, 2, 2],
    ],
    [
      [3, 3, 2],
      [2, 3, 2],
      [1, 1, 1],
    ],
    [
      [4, 4, 2],
      [1, 3, 1],
      [1, 2, 1],
    ],
    [
      [4, 2, 2],
      [3, 3, 2],
      [2, 2, 1],
    ],
    [
      [5, 2, 2],
      [2, 2, 1],
      [1, 2, 1],
    ],
    [
      [6, 2, 2],
      [3, 2, 2],
      [2, 1, 2],
    ],
    [
      [5, 2, 1],
      [4, 2, 2],
      [2, 1, 1],
    ],
  ]
  for (const [i, counts] of rows.entries()) {
    const v = openVisit(d, c.id)
    v.date = addDays(start, 7 * i)
    v.session.rows = counts
    v.session.note.activity = [
      'Histórias com figuras',
      'Brincadeira com objetos',
      'Jogo de turnos',
      'Sequência de imagens',
    ][i % 4]
    v.session.note.observation = [
      'Lia apontou figuras e nomeou alguns dos objetos da história.',
      'Lia pediu a vez durante a brincadeira com os objetos.',
      'Lia alternou os turnos ao escolher as peças do jogo.',
      'Lia usou frases curtas para descrever as imagens.',
    ][i % 4]
    v.session.note.guidance = [
      'Escolher uma figura do livro e conversar sobre ela.',
      'Repetir a brincadeira em casa com os objetos escolhidos por Lia.',
      'Combinar de quem é a vez antes de pegar a próxima peça.',
      'Organizar duas imagens e contar o que aconteceu primeiro.',
    ][i % 4]
    v.session.note.next =
      'Retomar a atividade com novas figuras e registrar as tentativas por meta.'
    v.session = finish(v.session, Date.parse(v.date + 'T09:45:00-03:00'))
    d = updateVisit(d, v, planId)
  }
  return d
}
// No HTML, o ciclo acompanha as oito sessões de demonstração. Na conta, a
// inclusão é uma gravação nova e segue a data de registro do servidor.
export function pilotWithPlan(profile?: Profile): Clinic {
  const data = pilot(profile)
  const child = data.children[0]
  const day = today()
  const plan = makeCarePlan(
    data,
    {
      childId: child.id,
      reviewOn: addDays(day, 3),
      priority:
        'Ajudar Lia a contar uma cena do dia usando os nomes dos objetos e frases curtas.',
      goals: [
        {
          goalId: child.goals[0].id,
          strategy:
            'Lia escolhe uma figura da história e diz o nome do objeto antes de virar a página.',
        },
        {
          goalId: child.goals[1].id,
          strategy:
            'Organizar duas cenas em sequência e convidar Lia a contar o que aconteceu em cada uma.',
        },
      ],
      family:
        'Na volta da escola, escolham um momento do dia para contar um ao outro.',
      school:
        'Na roda de histórias, reservar a vez de Lia para escolher e descrever uma figura.',
      reflection: '',
    },
    profile ? day : addDays(day, -56),
  )
  return { ...data, carePlans: [plan] }
}

export function pilotWithRecords(profile?: Profile): Clinic {
  const data = pilotWithPlan(profile)
  return {
    ...data,
    importedHistory: [
      {
        id: uid(),
        childId: data.children[0].id,
        date: addDays(today(), -63),
        author: 'Marina Alves',
        text: 'Primeiro encontro com a família. Lia escolheu um livro de figuras e contou uma cena da história com a mãe.',
        importedOn: today(),
      },
    ],
  }
}

export function sampleDocuments(d = pilot()) {
  const end = today()
  const report = makeReport(d, {
    childId: d.children[0].id,
    start: addDays(end, -89),
    end,
    recipient: 'Família',
    conclusion:
      'Lia nomeou objetos sem apoio em cinco das oito tentativas da última sessão. Na primeira, foram dois acertos em nove tentativas. Na próxima sessão, vamos observar como ela forma frases e alterna os turnos durante a brincadeira.',
  })
  return { report, receipt: ledger(d).receipts[0] }
}
