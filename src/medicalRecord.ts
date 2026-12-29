import { historyLabels as histories } from './historyLabels.ts'
import {
  childStatus,
  prettyDate,
  primaryGuardian,
  type Clinic,
  type Visit,
} from './clinic.ts'
import type { Activity, Counts } from './domain.ts'
import type { FamilyLink } from './portal.ts'
import { simulatedLinks, type PastAccess } from './recipients.ts'
import { noteLabels, reportTemplates, type NoteField } from './reports.ts'
import { orderByDate, statusName } from './scheduling.ts'

type Field = [label: string, value?: string]
type Measure = { name: string; counts: Counts }
export type RecordEntry = {
  heading: string
  fields: Field[]
  measures?: Measure[]
}
export type RecordSection = { title: string; entries: RecordEntry[] }

const status = {
  active: 'Ativa',
  paused: 'Pausada',
  discharged: 'Alta',
  achieved: 'Alcançada',
}
const dateTime = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  dateStyle: 'short',
  timeStyle: 'short',
})
function stamp(value?: number | null) {
  if (value == null) return ''
  return Number.isFinite(new Date(value).valueOf())
    ? dateTime.format(value)
    : 'Horário indisponível'
}
const join = (...values: (string | undefined)[]) =>
  values.filter((v) => v?.trim()).join(' · ')
const onDate = (a: { date: string }, b: { date: string }) =>
  a.date.localeCompare(b.date)
const goalLabel = (goal: { name: string; area: string }) =>
  join(goal.name, goal.area)
const countsText = (row: Counts) =>
  row[0] +
  ' sem apoio, ' +
  row[1] +
  ' com apoio, ' +
  row[2] +
  (row[2] === 1 ? ' erro' : ' erros')

function taskFields(task: Activity, approvedSummary?: string): Field[] {
  return [
    ['Atividade', task.title],
    ['Instruções', task.instructions],
    ['Frequência', task.frequency],
    ['Resumo aprovado', approvedSummary],
    ['Imagem', task.media?.description],
    [
      'Áudio',
      task.media?.audio
        ? 'Orientação gravada. O arquivo fica fora do PDF.'
        : '',
    ],
  ]
}

function accessFields(item: Omit<PastAccess, 'title'>): Field[] {
  return [
    ['Responsável', item.guardianName ?? 'Contato não registrado'],
    [
      'Acesso',
      join(
        item.revoked ? 'Revogado' : '',
        'Validade até ' + stamp(item.expires),
      ),
    ],
    ['Primeira abertura', stamp(item.openedAt)],
    [
      'Retorno',
      item.response === null
        ? 'Sem confirmação'
        : join(stamp(item.respondedAt), 'Atividade confirmada', item.response),
    ],
  ]
}

function familyEntries(
  visit: Visit,
  label: string,
  links: FamilyLink[],
): RecordEntry[] {
  const f = visit.family
  const entries: RecordEntry[] = []
  const current = taskFields(f.activity)
  if (current.some(([, value]) => value?.trim()))
    entries.push({ heading: label + ' · Atividade da ficha', fields: current })
  const sent = [...links, ...simulatedLinks(f, visit.id, '', '', '')].sort(
    (a, b) => a.created - b.created,
  )
  for (const link of sent) {
    entries.push({
      heading: label + ' · Atividade compartilhada',
      fields: [
        ['Criação', stamp(link.created)],
        ...taskFields(link.task, link.task.summary),
        ...accessFields(link),
      ],
    })
  }
  for (const item of f.archive ?? [])
    entries.push({
      heading: label + ' · Acesso anterior',
      fields: [['Atividade', item.title], ...accessFields(item)],
    })
  for (const previous of f.previous)
    entries.push({
      heading: label + ' · Retorno anterior',
      fields: [
        ['Atividade', previous.title],
        ['Retorno', previous.comment || 'Atividade confirmada'],
      ],
    })
  return entries
}

// Montar cada seção por campos explícitos. Os acessos da família só entram
// após vincular a visita à criança escolhida. IDs, mídia e cobranças ficam fora.
export function medicalRecord(
  data: Clinic,
  childId: string,
  links: FamilyLink[],
) {
  const child = data.children.find((c) => c.id === childId)
  if (!child) throw Error('Escolha uma ficha de criança cadastrada.')
  const belongs = (item: { childId: string }) => item.childId === childId
  const visits = data.visits.filter(belongs).sort(onDate)
  const visitLinks = new Map(visits.map((v) => [v.id, [] as FamilyLink[]]))
  for (const link of links) visitLinks.get(link.visitId)?.push(link)
  const appointments = data.appointments.filter(belongs).sort(orderByDate)
  const slots = new Map(appointments.map((a) => [a.id, a]))
  const guardian = primaryGuardian(child)
  const consent = child.consent
  const professional = data.profile
  const sections: RecordSection[] = []
  function section(title: string, entries: RecordEntry[]) {
    if (entries.length) sections.push({ title, entries })
  }
  section('Cadastro e responsáveis', [
    {
      heading: '',
      fields: [
        ['Consultório', professional.office],
        [
          'Profissional',
          join(
            professional.name,
            professional.profession,
            'CRFa ' + professional.crfa,
          ),
        ],
        ['Cadastro', child.createdAt && prettyDate(child.createdAt)],
        [
          'Situação',
          join(
            status[childStatus(child)],
            child.archivedAt
              ? 'Arquivada em ' + prettyDate(child.archivedAt)
              : '',
          ),
        ],
        ['Escola', child.school],
        ['Queixa principal', child.complaint],
        ['Diagnóstico ou hipótese', child.diagnosis],
        ['Observações internas', child.notes],
        [
          'Consentimento',
          consent
            ? join(
                prettyDate(consent.date),
                child.guardians.find((g) => g.id === consent.guardianId)?.name,
                consent.method,
              )
            : 'Pendente',
        ],
      ],
    },
    ...child.guardians.map(
      (g, i): RecordEntry => ({
        heading:
          'Responsável ' +
          (i + 1) +
          (g.id === guardian.id ? ' · Principal' : ''),
        fields: [
          ['Nome', join(g.name, g.relation)],
          ['Telefone', g.phone],
          ['E-mail', g.email],
          ['Observações privadas', g.notes],
        ],
      }),
    ),
  ])
  const history = Object.entries(histories).flatMap(([k, label]): Field[] =>
    child.history[k]?.trim() ? [[label, child.history[k]]] : [],
  )
  if (history.length) section('Anamnese', [{ heading: '', fields: history }])
  section(
    'Histórico importado',
    (data.importedHistory ?? [])
      .filter(belongs)
      .sort(onDate)
      .map((h) => ({
        heading: prettyDate(h.date) + ' · Registro externo',
        fields: [
          ['Autoria original', h.author],
          ['Importação', prettyDate(h.importedOn)],
          ['Registro', h.text],
        ],
      })),
  )
  section(
    'Metas da ficha',
    child.goals.map((g, i) => ({
      heading: '',
      fields: [
        ['Meta ' + (i + 1), join(goalLabel(g), status[g.status])],
        ['Critério', g.criterion],
      ],
    })),
  )
  section(
    'Planos individuais',
    (data.carePlans ?? []).filter(belongs).map((plan) => ({
      heading:
        'Versão ' +
        plan.version +
        ' · ' +
        prettyDate(plan.recordedOn) +
        ' · Revisão prevista em ' +
        prettyDate(plan.reviewOn),
      fields: [
        ['Criança e escola', join(plan.childName, plan.schoolName)],
        [
          'Profissional',
          join(plan.professional, 'CRFa ' + plan.crfa, plan.office),
        ],
        ['Balanço', plan.reflection],
        ['Prioridade', plan.priority],
        ...plan.goals.flatMap((g, i): Field[] => [
          ['Meta ' + (i + 1), goalLabel(g)],
          ['Critério', g.criterion],
          ['Estratégia', g.strategy],
        ]),
        ['Família', plan.family],
        ['Escola', plan.school],
      ],
    })),
  )
  if (appointments.length)
    section('Agenda e frequência', [
      {
        heading: '',
        fields: appointments.map((a) => {
          const from = slots.get(a.replacementFor ?? '')
          return [
            prettyDate(a.date),
            join(
              a.time,
              a.duration + ' min',
              statusName[a.status],
              a.providerName ?? '',
              from
                ? 'Reposição de ' + prettyDate(from.date) + ' às ' + from.time
                : '',
            ),
          ]
        }),
      },
    ])
  const evolutions: RecordEntry[] = []
  const family: RecordEntry[] = []
  for (const [i, v] of visits.entries()) {
    const slot = slots.get(v.appointmentId ?? '')
    const label = join(
      'Sessão ' + (i + 1),
      prettyDate(v.date) + (slot ? ' às ' + slot.time : ''),
    )
    const versions = [...v.session.versions, v.session]
    for (const [index, version] of versions.entries()) {
      const author = version.author
      const fields: Field[] = [
        ['Finalização', stamp(version.closed)],
        [
          'Profissional',
          author
            ? join(author.name, 'CRFa ' + author.crfa)
            : version.closed
              ? 'Autoria não registrada'
              : '',
        ],
        ['Motivo da correção', 'reason' in version ? version.reason : ''],
        ...Object.entries(noteLabels).map(
          ([key, name]): Field => [name, version.note[key as NoteField]],
        ),
      ]
      // Manter critérios anteriores à edição da ficha sem duplicar os atuais.
      if (!index)
        for (const [j, goal] of v.goals.entries()) {
          const active = child.goals.find((g) => g.id === goal.id)
          if (
            active?.area !== goal.area ||
            active?.criterion !== goal.criterion ||
            active?.name !== goal.name
          )
            fields.push([
              'Meta ' + (j + 1) + ' na sessão',
              join(goalLabel(goal), goal.criterion),
            ])
        }
      evolutions.push({
        heading: join(
          label,
          versions.length > 1 ? 'Versão ' + (index + 1) : '',
          !version.closed
            ? 'Rascunho'
            : index < versions.length - 1
              ? 'Anterior'
              : 'Finalizada',
        ),
        fields,
        measures: v.goals.map((g, j) => ({
          name: g.name,
          counts: version.rows[j],
        })),
      })
    }
    family.push(...familyEntries(v, label, visitLinks.get(v.id)!))
  }
  section('Sessões e evoluções', evolutions)
  section('Atividades e retornos da família', family)
  section(
    'Relatórios emitidos',
    (data.reports ?? []).filter(belongs).map((r) => {
      const c = r.content
      const fields: Field[] = [
        ['Período', prettyDate(r.start) + ' a ' + prettyDate(r.end)],
        ['Criança', join(r.childName, r.birth && prettyDate(r.birth))],
        [
          'Profissional',
          join(
            r.author.name,
            r.author.profession,
            'CRFa ' + r.author.crfa,
            r.author.office,
          ),
        ],
        ['Destinatário', c?.addressee],
        [
          'Responsável',
          c?.guardian && join(c.guardian.name, c.guardian.relation),
        ],
        ['Escola', c?.school],
        ['Hipótese', c?.diagnosis],
        [
          'Sessões',
          r.sessions
            .map(
              (s) =>
                prettyDate(s.date) +
                ' — ' +
                s.attempts +
                (s.attempts === 1 ? ' tentativa' : ' tentativas'),
            )
            .join(' · '),
        ],
        [
          'Ausências',
          r.absences
            .map((s) => prettyDate(s.date) + ' — ' + s.status)
            .join(' · '),
        ],
        ...r.goals.flatMap((goal): Field[] => {
          if (!goal.first || !goal.last) return []
          const point = (p: NonNullable<typeof goal.first>) =>
            prettyDate(p.date) + ' — ' + countsText(p.counts)
          return [
            [
              'Primeira e última medida',
              join(goal.name, point(goal.first), point(goal.last)),
            ],
          ]
        }),
        ...(c?.excerpts ?? []).map(
          (e) =>
            [noteLabels[e.field], join(prettyDate(e.date), e.text)] as Field,
        ),
        ['Conclusão', r.conclusion],
        [reportTemplates[r.recipient].guidance, c?.guidance],
      ]
      return {
        heading: join(
          r.recipient,
          'Versão ' + r.version,
          'Emitido em ' + prettyDate(r.issued),
        ),
        fields,
        measures: r.goals,
      }
    }),
  )
  return {
    child,
    sections,
    visits: visits.length,
    closed: visits.filter((v) => v.session.closed !== null).length,
  }
}
