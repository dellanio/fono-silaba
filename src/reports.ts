import {
  primaryGuardian,
  today,
  uid,
  type Clinic,
  type Visit,
} from './clinic.ts'
import { total, type Counts } from './domain.ts'
import { orderByDate } from './scheduling.ts'

export const recipients = ['Família', 'Escola', 'Médico'] as const
export type Recipient = (typeof recipients)[number]
export const noteLabels = {
  activity: 'Atividade realizada',
  observation: 'Resposta da criança',
  guidance: 'Orientação à família',
  next: 'Próxima sessão',
}
export type NoteField = keyof typeof noteLabels
type Selection = { visitId: string; field: NoteField }
export type Excerpt = Selection & { date: string; text: string }
export type ReportOptions = {
  addressee?: string
  guidance?: string
  includeGuardian?: boolean
  includeSchool?: boolean
  includeDiagnosis?: boolean
  includeLogo?: boolean
  excerpts?: Selection[]
}
export type ReportContent = {
  addressee: string
  guidance: string
  guardian?: { name: string; relation: string }
  school?: string
  diagnosis?: string
  logo?: string
  excerpts: Excerpt[]
}
type Template = {
  title: string
  conclusion: string
  guidance: string
  excerpts: string
  description: string
  address: string
  placeholder: string
  fields: NoteField[]
}
export const reportTemplates: Record<Recipient, Template> = {
  Família: {
    title: 'Acompanhamento em família',
    conclusion: 'Como foi o período',
    guidance: 'Para fazer em casa',
    excerpts: 'Atividades e orientações',
    description:
      'Explique o que a criança praticou e combine uma atividade para casa.',
    address: 'Para quem da família?',
    placeholder: 'Descreva uma brincadeira já combinada com a família.',
    fields: ['activity', 'guidance'],
  },
  Escola: {
    title: 'Acompanhamento escolar',
    conclusion: 'Participação e comunicação',
    guidance: 'Estratégias em sala',
    excerpts: 'Atividades realizadas',
    description:
      'Relacione as atividades à participação em sala. O PDF omite a data de nascimento.',
    address: 'Professor ou equipe',
    placeholder: 'Que apoio a equipe pode oferecer durante a rotina escolar?',
    fields: ['activity'],
  },
  Médico: {
    title: 'Evolução fonoaudiológica',
    conclusion: 'Síntese da evolução',
    guidance: 'Plano de acompanhamento',
    excerpts: 'Evoluções selecionadas',
    description:
      'Resuma as respostas observadas e indique os próximos passos do acompanhamento.',
    address: 'Profissional ou serviço',
    placeholder: 'Descreva o plano acordado e os pontos para discussão.',
    fields: ['activity', 'observation', 'next'],
  },
}
type Measurement = { date: string; counts: Counts }
type ReportGoal = {
  id: string
  name: string
  counts: Counts
  first: Measurement | null
  last: Measurement | null
}
type Scope = { childId: string; start: string; end: string }
type Fields = Scope & {
  recipient: (typeof recipients)[number]
  conclusion: string
}
export type Report = Fields & {
  content?: ReportContent
  id: string
  childName: string
  birth: string
  issued: string
  version: number
  author: { name: string; profession: string; office: string; crfa: string }
  sessions: { date: string; attempts: number }[]
  absences: { date: string; status: string }[]
  goals: ReportGoal[]
}

const absenceLabel = {
  missed: 'Falta',
  justified: 'Falta justificada',
  replaced: 'Falta reposta',
}
function isDate(day: string) {
  return (
    typeof day === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(day) &&
    Number.isFinite(Date.parse(day)) &&
    new Date(day).toISOString().slice(0, 10) === day
  )
}
function includedVisits(data: Clinic, { childId, start, end }: Scope) {
  if (!isDate(start) || !isDate(end) || start > end)
    throw Error('Confira as datas de início e fim do período.')
  const child = data.children.find((c) => c.id === childId)
  if (!child) throw Error('Escolha uma criança cadastrada.')
  // A data do atendimento já é um dia civil de São Paulo. O horário de
  // fechamento só ordena sessões avulsas do mesmo dia.
  const inPeriod = (x: { childId: string; date: string }) =>
    x.childId === childId && x.date >= start && x.date <= end
  const slots = data.appointments.filter(inPeriod).sort(orderByDate)
  const time = new Map(slots.map((a) => [a.id, a.time]))
  const hour = new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })
  // Uma correção posterior não altera o horário da primeira finalização.
  const originalClose = (v: Visit) =>
    v.session.versions[0]?.closed ?? v.session.closed!
  const clock = (v: Visit) =>
    time.get(v.appointmentId ?? '') ?? hour.format(originalClose(v))
  const visits = data.visits
    .filter((v) => inPeriod(v) && v.session.closed !== null)
    .sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        clock(a).localeCompare(clock(b)) ||
        originalClose(a) - originalClose(b),
    )
  return { visits, child, slots }
}
export function reportPeriod(data: Clinic, scope: Scope) {
  const { visits, child, slots } = includedVisits(data, scope)
  const byGoal = new Map<string, ReportGoal>()
  const sessions = visits.map((v) => {
    let attempts = 0
    v.goals.forEach((g, index) => {
      let goal = byGoal.get(g.id)
      if (!goal) {
        goal = {
          id: g.id,
          name: g.name,
          counts: [0, 0, 0],
          first: null,
          last: null,
        }
        byGoal.set(g.id, goal)
      }
      goal.name = g.name
      const row = v.session.rows[index]
      if (!total(row)) return
      const point: Measurement = { date: v.date, counts: [...row] }
      goal.first ??= point
      goal.last = point
      row.forEach((n, i) => {
        goal!.counts[i] += n
      })
      attempts += total(row)
    })
    return { date: v.date, attempts }
  })
  const absences = slots.flatMap((a) =>
    Object.hasOwn(absenceLabel, a.status)
      ? [
          {
            date: a.date,
            status: absenceLabel[a.status as keyof typeof absenceLabel],
          },
        ]
      : [],
  )
  const { name, profession, crfa, office } = data.profile
  return {
    childName: child.name,
    birth: child.birth,
    author: { name, profession, office, crfa },
    sessions,
    absences,
    goals: [...byGoal.values()],
  }
}

export function nextVersion(
  reports: Report[],
  scope: Scope,
  recipient: Report['recipient'],
) {
  return (
    reports.filter(
      (r) =>
        r.childId === scope.childId &&
        r.start === scope.start &&
        r.end === scope.end &&
        r.recipient === recipient,
    ).length + 1
  )
}
export function reportChoices(
  data: Clinic,
  scope: Scope,
  recipient: Recipient,
): Excerpt[] {
  const { visits } = includedVisits(data, scope)
  return visits.flatMap((v) =>
    reportTemplates[recipient].fields.flatMap((field) => {
      const text = v.session.note[field].trim()
      return text ? [{ visitId: v.id, date: v.date, field, text }] : []
    }),
  )
}

function textField(s: string | undefined, max: number) {
  if (s === undefined) return ''
  if (typeof s !== 'string' || s.length > max)
    throw Error('Confira o destinatário e o tamanho dos textos.')
  return s.trim()
}

// Reconstrói uma lista fechada de campos. Nunca copiar objetos da ficha para o PDF.
export function reportLogo(logo: string) {
  return /^data:image\/(png;base64,iVBORw0KGgo|jpeg;base64,\/9j\/)/.test(logo)
}
function selectedContent(
  data: Clinic,
  scope: Scope,
  to: Recipient,
  options: ReportOptions,
) {
  const child = data.children.find((c) => c.id === scope.childId)!
  const invalid = 'Revise os dados selecionados para este destinatário.'
  const {
    includeGuardian,
    includeSchool,
    includeDiagnosis,
    includeLogo,
    excerpts = [],
  } = options
  if (
    [includeGuardian, includeSchool, includeDiagnosis, includeLogo].some(
      (flag) => flag !== undefined && typeof flag !== 'boolean',
    ) ||
    !Array.isArray(excerpts)
  )
    throw Error(invalid)
  const wanted = new Set(
    excerpts.map(({ visitId, field }) => JSON.stringify([visitId, field])),
  )
  const selected = reportChoices(data, scope, to).filter((entry) =>
    wanted.has(JSON.stringify([entry.visitId, entry.field])),
  )
  if (selected.length !== excerpts.length)
    throw Error('Confira os trechos selecionados e o período.')
  const result: ReportContent = {
    addressee: textField(options.addressee, 150),
    guidance: textField(options.guidance, 1800),
    excerpts: selected,
  }
  if (includeGuardian) {
    if (to !== 'Família') throw Error(invalid)
    const { name, relation } = primaryGuardian(child)
    result.guardian = { name, relation }
  }
  if (includeSchool) {
    if (to !== 'Escola' || !child.school.trim()) throw Error(invalid)
    result.school = child.school.trim()
  }
  if (includeDiagnosis) {
    if (to !== 'Médico' || !child.diagnosis?.trim()) throw Error(invalid)
    result.diagnosis = child.diagnosis.trim()
  }
  if (includeLogo) {
    const logo = data.profile.logo
    if (!reportLogo(logo))
      throw Error('Escolha um logotipo PNG ou JPEG válido no perfil.')
    result.logo = logo
  }
  return result
}
export function reportOptions(content?: ReportContent): ReportOptions {
  if (!content) return {}
  return {
    addressee: content.addressee,
    guidance: content.guidance,
    includeGuardian: !!content.guardian,
    includeSchool: !!content.school,
    includeDiagnosis: !!content.diagnosis,
    includeLogo: !!content.logo,
    excerpts: content.excerpts.map(({ visitId, field }) => ({
      visitId,
      field,
    })),
  }
}
function snapshot(
  data: Clinic,
  { childId, start, end, recipient, conclusion }: Fields,
  id: string,
  issued: string,
  options?: ReportOptions,
): Report {
  if (
    typeof conclusion !== 'string' ||
    !conclusion.trim() ||
    conclusion.length > 1800
  )
    throw Error('Revise a conclusão, com até 1.800 caracteres.')
  if (!recipients.includes(recipient))
    throw Error('Escolha o destinatário do relatório.')
  const period = reportPeriod(data, { childId, start, end })
  if (!period.sessions.length)
    throw Error('Escolha um período com sessões finalizadas.')
  const scope = { childId, start, end }
  const personalized = options !== undefined || recipient === 'Escola'
  return {
    id,
    childId,
    start,
    end,
    recipient,
    issued,
    version: nextVersion(
      data.reports ?? [],
      { childId, start, end },
      recipient,
    ),
    conclusion: conclusion.trim(),
    ...period,
    ...(personalized
      ? {
          birth: recipient === 'Escola' ? '' : period.birth,
          content: selectedContent(data, scope, recipient, options ?? {}),
        }
      : {}),
  }
}
export function makeReport(
  data: Clinic,
  fields: Fields & { options?: ReportOptions },
): Report {
  return snapshot(data, fields, uid(), today(), fields.options)
}

// Comparação estrutural independente da ordem das propriedades após ler JSONB.
function same(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (
    !a ||
    !b ||
    typeof a !== 'object' ||
    typeof b !== 'object' ||
    Array.isArray(a) !== Array.isArray(b)
  )
    return false
  return (
    Object.keys(a).length === Object.keys(b).length &&
    Object.keys(a).every(
      (k) => Object.hasOwn(b, k) && same(Reflect.get(a, k), Reflect.get(b, k)),
    )
  )
}
export function validateReports(d: Clinic, prev?: Clinic) {
  const items = d.reports === undefined ? [] : d.reports
  const prior = prev?.reports ?? []
  if (
    !Array.isArray(items) ||
    items.length < prior.length ||
    items.length > prior.length + 1 ||
    prior.some((r, i) => !same(r, items[i]))
  )
    throw Error(
      'Os relatórios emitidos são permanentes. Emita uma nova versão.',
    )
  if (items.length === prior.length) return
  const r = items[items.length - 1]
  if (
    typeof r?.id !== 'string' ||
    !/^[\w-]{1,64}$/.test(r.id) ||
    prior.some((x) => x.id === r.id) ||
    !isDate(r.issued) ||
    r.issued !== today()
  )
    throw Error('Confira a data e a identificação do relatório.')
  const expected = snapshot(
    { ...d, reports: prior },
    r,
    r.id,
    r.issued,
    r.content ? reportOptions(r.content) : undefined,
  )
  if (!same(r, expected))
    throw Error('Os dados do período mudaram. Revise o relatório novamente.')
}
