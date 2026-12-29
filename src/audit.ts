import {
  sameRecord,
  type Clinic,
  type Appointment,
  type Child,
} from './clinic.ts'
import type { Member } from './team.ts'

export const areas = {
  access: 'Conta e equipe',
  consent: 'Consentimentos',
  clinic: 'Prontuário',
  agenda: 'Agenda',
  family: 'Família',
  documents: 'Documentos',
  finance: 'Financeiro',
}
export const actorRoles = {
  owner: 'Titular',
  professional: 'Profissional',
  reception: 'Recepção',
  family: 'Família',
  system: 'Sistema',
}
export type AuditRole = keyof typeof actorRoles
export type Area = keyof typeof areas
export const actions = {
  registered: ['access', 'Conta criada'],
  login: ['access', 'Entrada na conta'],
  logout: ['access', 'Saída da conta'],
  profile: ['access', 'Perfil atualizado'],
  invite: ['access', 'Convite criado'],
  cancelledInvite: ['access', 'Convite cancelado'],
  accepted: ['access', 'Convite aceito'],
  revoked: ['access', 'Acesso da equipe revogado'],
  left: ['access', 'Saída da equipe'],
  board: ['access', 'Agenda compartilhada consultada'],
  restored: ['access', 'Backup restaurado e acessos desativados'],
  auditExport: ['access', 'Exportação da auditoria sem nomes preparada'],
  auditExportNamed: ['access', 'Exportação da auditoria com nomes preparada'],
  consentAdded: ['consent', 'Consentimento registrado'],
  consentUpdated: ['consent', 'Consentimento atualizado'],
  consentRemoved: ['consent', 'Consentimento retirado'],
  childCreated: ['clinic', 'Ficha cadastrada'],
  childUpdated: ['clinic', 'Ficha atualizada'],
  goals: ['clinic', 'Metas atualizadas'],
  paused: ['clinic', 'Ficha pausada'],
  discharged: ['clinic', 'Alta registrada'],
  archived: ['clinic', 'Ficha arquivada'],
  reactivated: ['clinic', 'Ficha reativada'],
  imported: ['clinic', 'Histórico importado'],
  opened: ['clinic', 'Atendimento consultado na equipe'],
  draft: ['clinic', 'Rascunho da sessão salvo'],
  countRecovered: ['clinic', 'Contagem de tentativas recuperada'],
  closed: ['clinic', 'Evolução finalizada'],
  correction: ['clinic', 'Correção da evolução iniciada'],
  plan: ['clinic', 'Versão do plano individual registrada'],
  booked: ['agenda', 'Horário agendado'],
  replacement: ['agenda', 'Reposição agendada'],
  scheduled: ['agenda', 'Horário reativado'],
  cancelled: ['agenda', 'Horário cancelado'],
  missed: ['agenda', 'Falta registrada'],
  justified: ['agenda', 'Falta justificada'],
  present: ['agenda', 'Presença confirmada'],
  replaced: ['agenda', 'Falta reposta'],
  connected: ['agenda', 'Google Agenda conectado'],
  disconnected: ['agenda', 'Google Agenda desconectado'],
  synced: ['agenda', 'Google Agenda sincronizado'],
  linkCreated: ['family', 'Link de atividade criado'],
  linkRevoked: ['family', 'Link de atividade revogado'],
  linkOpened: ['family', 'Primeira abertura do link'],
  reply: ['family', 'Resposta da família registrada'],
  activity: ['family', 'Atividade para casa atualizada'],
  report: ['documents', 'Relatório emitido'],
  receipt: ['documents', 'Recibo emitido'],
  recordPdf: ['documents', 'PDF do prontuário preparado'],
  documentPdf: ['documents', 'PDF de documento preparado'],
  signed: ['documents', 'Via assinada registrada'],
  signedPdf: ['documents', 'Via assinada acessada'],
  archive: ['documents', 'Exportação do consultório preparada'],
  charge: ['finance', 'Cobrança registrada'],
  payment: ['finance', 'Pagamento registrado'],
  allocation: ['finance', 'Sessão vinculada à cobrança'],
} as const satisfies Record<string, readonly [Area, string]>
export type Action = keyof typeof actions
export type EventData = {
  kind: Action
  childId?: string | null
  ref?: string | null
}
export type AuditRow = EventData & {
  seq: number
  at: number
  role: AuditRole
  actor?: string | null
  target?: string | null
  recipient?: string | null
}
export type Filters = {
  area?: Area | ''
  role?: AuditRole | ''
  childId?: string
  start?: string
  end?: string
}
export type AuditPage = {
  rows: AuditRow[]
  total: number
  through: number
  children: { id: string; name: string }[]
}
export const pageSize = 30
export const maxExport = 10000
const dateFormat = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'America/Sao_Paulo',
})
const hourFormat = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
})
export const auditDay = (at: number) => dateFormat.format(at)
export const auditTime = (at: number) => hourFormat.format(at)
export function matchesAudit(e: AuditRow, f: Filters) {
  const day = auditDay(e.at)
  return (
    (!f.role || f.role === e.role) &&
    (!f.area || f.area === actions[e.kind][0]) &&
    (!f.childId || f.childId === e.childId) &&
    (!f.start || f.start <= day) &&
    (!f.end || f.end >= day)
  )
}

function details({ consent, goals, status, archivedAt, ...rest }: Child) {
  return rest
}
function index<T extends { id: string }>(rows: T[] = []) {
  return new Map(rows.map((item) => [item.id, item]))
}
function appointmentKind(
  a: Appointment,
  old?: Appointment,
): Action | undefined {
  if (!old) return a.replacementFor ? 'replacement' : 'booked'
  if (old.status !== a.status) return a.status
}
// Comparar o estado aceito com a última revisão. Nunca serializar o conteúdo alterado.
export function clinicEvents(before: Clinic, after: Clinic): EventData[] {
  const all: EventData[] = []
  const push = (kind: Action, childId?: string, ref?: string) =>
    all.push({ kind, childId, ref })
  if (!sameRecord(before.profile, after.profile)) push('profile')
  const children = index(before.children)
  for (const child of after.children) {
    const prev = children.get(child.id)
    if (prev === child) continue
    if (!prev) push('childCreated', child.id)
    else {
      if (!sameRecord(details(prev), details(child)))
        push('childUpdated', child.id)
      if (!sameRecord(prev.goals, child.goals)) push('goals', child.id)
      if (
        !!prev.archivedAt !== !!child.archivedAt ||
        (prev.status ?? 'active') !== (child.status ?? 'active')
      )
        push(
          child.archivedAt
            ? 'archived'
            : child.status === 'paused'
              ? 'paused'
              : child.status === 'discharged'
                ? 'discharged'
                : 'reactivated',
          child.id,
        )
    }
    if (!sameRecord(prev?.consent ?? null, child.consent))
      push(
        !child.consent
          ? 'consentRemoved'
          : prev?.consent
            ? 'consentUpdated'
            : 'consentAdded',
        child.id,
      )
  }
  const slots = index(before.appointments)
  for (const a of after.appointments) {
    const kind = appointmentKind(a, slots.get(a.id))
    if (kind) push(kind, a.childId, a.id)
  }
  const visits = index(before.visits)
  for (const visit of after.visits) {
    const old = visits.get(visit.id)
    if (old === visit) continue
    if (!sameRecord(old?.session, visit.session)) {
      const kind = visit.session.closed
        ? 'closed'
        : old?.session.closed
          ? 'correction'
          : 'draft'
      if (!old?.session.closed || !visit.session.closed)
        push(kind, visit.childId, visit.id)
    }
    if (old && !sameRecord(old.family.activity, visit.family.activity))
      push('activity', visit.childId, visit.id)
  }
  function added(
    kind: Action,
    prev: { id: string }[] = [],
    next: { id: string; childId: string }[] = [],
  ) {
    const existing = index(prev)
    for (const row of next)
      if (!existing.has(row.id)) push(kind, row.childId, row.id)
  }
  added('imported', before.importedHistory, after.importedHistory)
  added('plan', before.carePlans, after.carePlans)
  added('report', before.reports, after.reports)
  added('receipt', before.billing?.receipts, after.billing?.receipts)
  added('charge', before.billing?.plans, after.billing?.plans)
  const plans = index(after.billing?.plans)
  const payments = index(before.billing?.payments)
  for (const p of after.billing?.payments ?? [])
    if (!payments.has(p.id)) push('payment', plans.get(p.planId)?.childId, p.id)
  const allocations = new Map(
    before.billing?.allocations.map((a) => [a.visitId, a.planId]),
  )
  for (const a of after.billing?.allocations ?? [])
    if (allocations.get(a.visitId) !== a.planId)
      push('allocation', plans.get(a.planId)?.childId, a.visitId)
  return all
}

export function auditCsv(
  rows: AuditRow[],
  names: Map<string, string>,
  includeNames = false,
  simulation = false,
) {
  function cell(value: string) {
    const label = value.replace(/[\u0000-\u001f\u007f]+/g, ' ')
    const safe = /^\s*[=+@-]/.test(label) ? "'" + label : label
    return '"' + safe.replaceAll('"', '""') + '"'
  }
  const table = [
    [
      ...(simulation ? ['Origem'] : []),
      'Registro',
      'Data (São Paulo)',
      'Hora',
      'Área',
      'Ação',
      'Perfil',
      ...(includeNames ? ['Pessoa', 'Criança', 'Pessoa convidada'] : []),
    ],
  ]
  for (const row of rows) {
    const [area, label] = actions[row.kind]
    table.push([
      ...(simulation ? ['Simulação'] : []),
      String(row.seq),
      auditDay(row.at),
      auditTime(row.at),
      areas[area],
      label,
      actorRoles[row.role],
      ...(includeNames
        ? [
            row.actor ?? '',
            names.get(row.childId ?? '') ?? '',
            row.target ?? '',
          ]
        : []),
    ])
  }
  return (
    '\ufeff' +
    table.map((line) => line.map(cell).join(';')).join('\r\n') +
    '\r\n'
  )
}

export type LogDemo = (
  event: EventData & { target?: string; recipient?: string },
  actor?:
    | Pick<Member, 'role' | 'name'>
    | { role: 'family' | 'system'; name?: string },
) => void
export function demoHistory(data: Clinic) {
  let seq = 0,
    ownerName = data.profile.name
  const rows: AuditRow[] = []
  const add: LogDemo = (event, actor) => {
    rows.unshift({
      ...event,
      seq: ++seq,
      at: Date.now(),
      role: actor?.role ?? 'owner',
      actor: actor ? actor.name : ownerName,
    })
  }
  // Apenas a prévia recebe uma linha do tempo de exemplo.
  function reset(data: Clinic) {
    rows.length = 0
    seq = 0
    ownerName = data.profile.name
    const childId = data.children[0]?.id
    if (childId) {
      const sample: [Action, AuditRole, string?][] = [
        ['login', 'owner'],
        ['consentAdded', 'owner'],
        ['booked', 'reception', 'Clara Souza'],
        ['opened', 'professional', 'Beatriz Lima'],
        ['closed', 'professional', 'Beatriz Lima'],
        ['linkCreated', 'owner'],
        ['linkOpened', 'family'],
        ['reply', 'family'],
        ['report', 'owner'],
      ]
      const now = Date.now()
      for (const [kind, role, name] of sample) {
        rows.unshift({
          seq: ++seq,
          kind,
          role,
          actor: role === 'owner' ? data.profile.name : name,
          at: now - (sample.length - seq + 1) * 180000,
          childId: kind === 'login' ? undefined : childId,
          ...(actions[kind][0] === 'family' && {
            recipient: data.children[0].guardians[0]?.name,
            ref: 'exemplo-01',
          }),
        })
      }
    }
  }
  reset(data)
  function change(prev: Clinic, next: Clinic) {
    ownerName = next.profile.name
    for (const e of clinicEvents(prev, next)) add(e)
    const old = index(prev.visits)
    for (const v of next.visits) {
      const before = old.get(v.id)?.family,
        f = v.family
      if (before === f) continue
      const issued = !!f.shared && f.expires !== before?.expires
      const revoked = f.revoked && !before?.revoked
      if (!f.recipients?.length) {
        if (issued) add({ kind: 'linkCreated', ref: v.id, childId: v.childId })
        if (revoked) add({ kind: 'linkRevoked', ref: v.id, childId: v.childId })
      }
      for (const r of f.recipients ?? []) {
        const original = issued
          ? undefined
          : before?.recipients?.find((x) => x.guardianId === r.guardianId)
        const event = (kind: Action, byFamily = false) =>
          add(
            { kind, ref: v.id, childId: v.childId, recipient: r.guardianName },
            byFamily ? { role: 'family' } : undefined,
          )
        if (issued) event('linkCreated')
        if (r.openedAt && !original?.openedAt) event('linkOpened', true)
        if (r.respondedAt && r.respondedAt !== original?.respondedAt)
          event('reply', true)
        if ((revoked || r.revoked) && !original?.revoked && !before?.revoked)
          event('linkRevoked')
      }
    }
  }
  return { rows, add, change, reset }
}
export type DemoHistory = ReturnType<typeof demoHistory>
