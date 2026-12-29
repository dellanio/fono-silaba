import {
  canAttend,
  openVisit,
  updateVisit,
  validateClinic,
  uid,
  today,
  validClinicDate,
  type Child,
  type Appointment,
  type Clinic,
  type Goal,
  type Visit,
} from './clinic.ts'
import { repeatBooking, reserved, setAttendance } from './scheduling.ts'
import { finish as finishSession, fresh, type Session } from './session.ts'

export type Role = 'professional' | 'reception'
export type Member = {
  id: string
  email: string
  name: string
  crfa: string
  role: Role
  status: 'pending' | 'active' | 'expired' | 'revoked'
  expires: number
}
export type Office = { id: string; office: string; name: string; role: Role }
export type TeamList = { members: Member[]; offices: Office[] }
export type Provider = {
  id: string
  name: string
  crfa: string
  active: boolean
}
export type TeamSlot = {
  id: string
  providerId: string
  providerName: string
  childId: string
  childName: string
  childActive: boolean
  date: string
  time: string
  duration: number
  status: Appointment['status']
  replacementFor: string | null
  linked: boolean
  visit: 'none' | 'draft' | 'closed'
  canAttend: boolean
  sessionRevision?: string
  clinical?: { goals: Goal[]; session: Visit['session'] }
}
export type TeamBoard = {
  revision: number
  office: string
  role: Role | 'owner'
  providers: Provider[]
  children: { id: string; name: string }[]
  slots: TeamSlot[]
}
type Timing = { date: string; time: string; duration: number }
export type TeamCommand =
  | ({
      kind: 'book'
      providerId: string
      childId: string
      weeks: number
      replacementFor?: string | null
    } & Timing)
  | ({ kind: 'move'; id: string } & Timing)
  | { kind: 'status'; id: string; status: Appointment['status'] }
  | { kind: 'session'; id: string; session: Visit['session']; finish: boolean }

export type BoardResult = { board: TeamBoard; data?: Clinic; revision?: number }
export class TeamDenied extends Error {}
const denied = () => new TeamDenied('Seu acesso não permite esta ação.')
function provider(actor: Member | null, members: Member[]) {
  if (
    actor &&
    (actor.status !== 'active' ||
      !members.some(
        (m) =>
          m.id === actor.id && m.role === actor.role && m.status === 'active',
      ))
  )
    throw denied()
  return actor?.role === 'professional' ? actor : null
}

function roster(data: Clinic, members: Member[]) {
  return [
    {
      id: 'own',
      name: data.profile.name,
      crfa: data.profile.crfa,
      active: true,
    },
    ...members
      .filter(
        (m) =>
          m.role === 'professional' &&
          (m.status === 'active' || (m.status === 'revoked' && m.name)),
      )
      .map((m) => ({
        id: m.id,
        name: m.name,
        crfa: m.crfa,
        active: m.status === 'active',
      })),
  ]
}

function canOpen(
  slot: Appointment,
  child: Child,
  v: Visit | undefined,
  actor: Member | null,
  members: Member[],
  day: string,
) {
  // Após a saída, só a titular pode resolver um rascunho ou uma presença
  // pendente. O horário continua vinculado ao profissional de origem.
  const eligible = actor
    ? actor.role === 'professional' && slot.providerId === actor.id
    : !!slot.providerId &&
      !v?.session.closed &&
      (v || slot.status === 'present') &&
      members.some(
        (m) =>
          m.id === slot.providerId &&
          m.status === 'revoked' &&
          m.role === 'professional',
      )
  return !!(
    eligible &&
    reserved(slot) &&
    slot.date <= day &&
    child.consent &&
    canAttend(child) &&
    (v
      ? !v.session.versions.length &&
        (!v.session.closed ||
          (v.session.author?.name === actor?.name &&
            v.session.author?.crfa === actor?.crfa))
      : child.goals.some((g) => g.status === 'active'))
  )
}

// Montar respostas por campo, inclusive para objetos aninhados recebidos do cadastro.
// Nenhuma ficha, mídia, atividade familiar ou informação de cobrança segue para a equipe.
function sessionFields(s: Session): Session {
  const { activity, guidance, observation, next } = s.note
  return {
    active: s.active,
    closed: s.closed,
    versions: [],
    rows: s.rows.map(([a, b, c]) => [a, b, c]),
    note: { activity, guidance, observation, next },
    log: s.log.map(({ goal, category, delta }) => ({ goal, category, delta })),
    ...(s.author && { author: { name: s.author.name, crfa: s.author.crfa } }),
  }
}
function clinical(child: Child, v: Visit | undefined) {
  const goals = (
    v?.goals ?? child.goals.filter((g) => g.status === 'active')
  ).map(({ id, name, criterion, area, status }) => ({
    id,
    name,
    criterion,
    area,
    status,
  }))
  const session = v ? sessionFields(v.session) : fresh(true)
  if (!v) session.rows = goals.map(() => [0, 0, 0])
  return { goals, session }
}

export function teamBoard(
  data: Clinic,
  members: Member[],
  actor: Member | null,
  revision: number,
  slotId?: string,
): TeamBoard {
  const pro = provider(actor, members)
  const slots: TeamSlot[] = []
  const day = today()
  const visits = new Map(
    data.visits.filter((v) => v.appointmentId).map((v) => [v.appointmentId, v]),
  )
  const patients = new Map(data.children.map((child) => [child.id, child]))
  const linked = new Set(data.appointments.map((a) => a.replacementFor))
  for (const a of data.appointments) {
    if (pro && a.providerId !== pro.id) continue
    const child = patients.get(a.childId)!
    const v = visits.get(a.id)
    const allowed = canOpen(a, child, v, actor, members, day)
    slots.push({
      id: a.id,
      childId: child.id,
      childName: child.name,
      childActive: canAttend(child),
      providerId: a.providerId ?? 'own',
      providerName: a.providerName ?? data.profile.name,
      date: a.date,
      time: a.time,
      duration: a.duration,
      status: a.status,
      replacementFor: a.replacementFor,
      linked: linked.has(a.id),
      visit: v ? (v.session.closed ? 'closed' : 'draft') : 'none',
      canAttend: allowed,
      ...(allowed && slotId === a.id && { clinical: clinical(child, v) }),
    })
  }
  return {
    revision,
    office: data.profile.office,
    role: actor?.role ?? 'owner',
    slots: slots.sort(
      (a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time),
    ),
    children: pro
      ? []
      : data.children.filter(canAttend).map(({ id, name }) => ({ id, name })),
    providers: roster(data, members).filter((p) =>
      pro
        ? p.id === pro.id
        : p.active || slots.some((a) => a.providerId === p.id),
    ),
  }
}

// Cada alteração é reconstruída a partir do estado atual do consultório. O cliente
// nunca escolhe a autoria nem fornece o cadastro a ser gravado por outro usuário.
export function applyTeamCommand(
  data: Clinic,
  members: Member[],
  actor: Member | null,
  command: TeamCommand,
): Clinic {
  const pro = provider(actor, members)
  if (!command || typeof command !== 'object')
    throw new Error('Confira a operação solicitada.')
  const appointments = data.appointments
  const commit = (rows: Appointment[]) => {
    const next = { ...data, appointments: rows }
    validateClinic(next, data)
    return next
  }
  if (command.kind === 'book') {
    if (pro) throw denied()
    const selected = roster(data, members).find(
      (p) => p.id === command.providerId && p.active,
    )
    if (!selected) throw denied()
    const { date, time, duration, childId, weeks } = command
    if (!validClinicDate(date)) throw Error('Confira a data do horário.')
    const rows = repeatBooking(
      {
        date,
        time,
        duration,
        childId,
        status: 'scheduled',
        replacementFor: command.replacementFor ?? null,
        ...(selected.id !== 'own' && {
          providerId: selected.id,
          providerName: selected.name,
        }),
      },
      weeks,
      uid,
    )
    return commit([...appointments, ...rows])
  }
  const slot = appointments.find((a) => a.id === command.id)
  if (!slot || (pro && slot.providerId !== pro.id)) throw denied()
  const visit = data.visits.find((v) => v.appointmentId === slot.id)
  const child = data.children.find((c) => c.id === slot.childId)!
  if (command.kind === 'session') {
    if (
      !canOpen(slot, child, visit, actor, members, today()) ||
      visit?.session.closed
    )
      throw denied()
    const current = visit ?? openVisit(data, slot.childId, slot.id)
    const input = command.session
    if (
      !input ||
      input.closed !== null ||
      input.author !== undefined ||
      input.versions?.length !== 0 ||
      typeof command.finish !== 'boolean'
    )
      throw Error('Confira a autoria e o estado da sessão.')
    let session = sessionFields(input)
    const { name, crfa } = pro ?? data.profile
    const signer = { name, crfa }
    if (command.finish) {
      session = finishSession(session, Date.now())
      if (!session.closed)
        throw Error('Registre pelo menos uma tentativa para finalizar.')
      session = { ...session, author: signer }
    }
    const next = updateVisit(data, { ...current, session })
    validateClinic(next, data, signer)
    return next
  }
  if (visit) throw new Error('Já existe uma sessão para esse horário.')
  const active =
    !slot.providerId ||
    members.some(
      (m) =>
        m.id === slot.providerId &&
        m.role === 'professional' &&
        m.status === 'active',
    )
  if (command.kind === 'move') {
    if (!active) throw denied()
    if (slot.status !== 'scheduled')
      throw Error('Só é possível remarcar um horário agendado.')
    const { date, time, duration } = command
    if (slot.date === date && slot.time === time && slot.duration === duration)
      throw Error('Altere a data, o início ou a duração.')
    return commit([
      ...setAttendance(appointments, slot.id, 'cancelled'),
      { ...slot, id: uid(), date, time, duration },
    ])
  }
  if (command.kind === 'status') {
    if (!active && ['scheduled', 'present'].includes(command.status))
      throw denied()
    if (command.status === 'replaced')
      throw Error('Confirme a presença na reposição.')
    return commit(setAttendance(appointments, slot.id, command.status))
  }
  throw Error('Operação de equipe indisponível.')
}
