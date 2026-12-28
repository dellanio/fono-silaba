import type { Child, Guardian, Visit } from './clinic.ts'
import type { FamilyState } from './Family.tsx'
import type { Feedback } from './domain.ts'
import { sharedTask, type SharedTask, type FamilyLink } from './portal.ts'

export type Recipient = {
  guardianId: string
  guardianName: string
  openedAt: number | null
  response: string | null
  respondedAt: number | null
  revoked: boolean
}
export type PastAccess = Pick<
  FamilyLink,
  | 'guardianName'
  | 'openedAt'
  | 'response'
  | 'respondedAt'
  | 'revoked'
  | 'expires'
> & { title: string }
export type FamilyFeedback = Feedback & { guardianName?: string }
type Event =
  | { kind: 'open' }
  | { kind: 'revoke' }
  | { kind: 'reply'; comment: string }

export function activeAccesses(
  links: FamilyLink[],
  visitId: string,
  now = Date.now(),
) {
  return links.filter(
    (l) => l.visitId === visitId && !l.revoked && l.expires > now,
  )
}

export function archiveEntry(l: FamilyLink): PastAccess {
  const { guardianName, openedAt, response, respondedAt, revoked, expires } = l
  return {
    title: l.task.title,
    guardianName,
    openedAt,
    response,
    respondedAt,
    revoked,
    expires,
  }
}

// A simulação conserva uma cópia da atividade por edição. Só o estado de
// abertura, resposta e revogação muda de um destinatário para outro.
export function simulatedLinks(
  f: FamilyState,
  visitId: string,
  childName: string,
  professional: string,
  profession: string,
): FamilyLink[] {
  if (!f.shared || !f.expires) return []
  const common = {
    visitId,
    childName,
    professional,
    profession,
    created: f.expires - f.days * 86400000,
    expires: f.expires,
    task: sharedTask(f.shared, f.shared.summary),
  }
  if (!f.recipients)
    return [
      {
        ...common,
        id: 'simulation',
        response: f.response,
        respondedAt: null,
        revoked: f.revoked,
      },
    ]
  return f.recipients.map((r) => ({
    ...r,
    ...common,
    id: r.guardianId,
    revoked: f.revoked || r.revoked,
  }))
}

export function issueSimulation(
  f: FamilyState,
  task: SharedTask,
  contacts: Guardian[],
  now = Date.now(),
): FamilyState {
  if (
    !contacts.length ||
    new Set(contacts.map((c) => c.id)).size !== contacts.length
  )
    throw Error('Selecione os responsáveis da atividade.')
  const archive = [
    ...simulatedLinks(f, '', '', '', '').map(archiveEntry),
    ...(f.archive ?? []),
  ]
  return {
    ...f,
    shared: task,
    expires: now + f.days * 86400000,
    response: null,
    revoked: false,
    archive,
    recipients: contacts.map(({ id, name }) => ({
      guardianId: id,
      guardianName: name,
      revoked: false,
      response: null,
      respondedAt: null,
      openedAt: null,
    })),
  }
}

export function updateSimulation(
  f: FamilyState,
  id: string,
  event: Event,
  now = Date.now(),
): FamilyState {
  if (!f.shared || !f.expires || f.revoked || now >= f.expires) return f
  if (!f.recipients) {
    if (id !== 'simulation') return f
    return event.kind === 'revoke'
      ? { ...f, revoked: true }
      : event.kind === 'reply'
        ? { ...f, response: event.comment }
        : f
  }
  const target = f.recipients.find((r) => r.guardianId === id && !r.revoked)
  if (!target) return f
  const recipients = f.recipients.map((r) => {
    if (r !== target) return r
    if (event.kind === 'revoke') return { ...r, revoked: true }
    const openedAt = r.openedAt ?? now
    return event.kind === 'open'
      ? { ...r, openedAt }
      : { ...r, openedAt, response: event.comment, respondedAt: now }
  })
  return { ...f, recipients, revoked: recipients.every((r) => r.revoked) }
}

export function revokeRemoved(f: FamilyState, child: Child): FamilyState {
  if (!f.recipients || f.revoked) return f
  const ids = new Set(child.guardians.map((g) => g.id))
  if (f.recipients.every((r) => r.revoked || ids.has(r.guardianId))) return f
  const recipients = f.recipients.map((r) =>
    ids.has(r.guardianId) ? r : { ...r, revoked: true },
  )
  return { ...f, recipients, revoked: recipients.every((r) => r.revoked) }
}

export function visitFeedback(
  visit: Visit,
  links: FamilyLink[],
): FamilyFeedback[] {
  const { family: f, id } = visit
  const results: FamilyFeedback[] = []
  const add = (
    title: string,
    record: { response: string | null; guardianName?: string },
  ) => {
    if (record.response !== null)
      results.push({
        title,
        comment: record.response,
        guardianName: record.guardianName,
      })
  }
  for (const l of links) if (l.visitId === id) add(l.task.title, l)
  if (f.shared) {
    for (const r of f.recipients ?? [f]) add(f.shared.title, r)
  }
  for (const r of f.archive ?? []) add(r.title, r)
  return results.concat(f.previous)
}

export function validRecipients(f: FamilyState, child: Child) {
  const name = (v: unknown) =>
    typeof v === 'string' && !!v.trim() && v.length <= 150
  const valid = (r: Recipient | PastAccess, expires: number) => {
    const moment = (value: number) =>
      Number.isSafeInteger(value) && value > 0 && value < expires
    return (
      r &&
      typeof r.revoked === 'boolean' &&
      (r.guardianName === undefined || name(r.guardianName)) &&
      (r.openedAt == null || moment(r.openedAt)) &&
      (r.response === null
        ? r.respondedAt === null
        : typeof r.response === 'string' &&
          r.response.length <= 300 &&
          ((r.guardianName === undefined && r.respondedAt === null) ||
            (r.openedAt != null &&
              r.respondedAt !== null &&
              moment(r.respondedAt) &&
              r.respondedAt >= r.openedAt)))
    )
  }
  if (
    f.archive !== undefined &&
    !(
      Array.isArray(f.archive) &&
      f.archive.every(
        (r) =>
          r &&
          Object.keys(r).every((k) =>
            [
              'guardianName',
              'openedAt',
              'title',
              'revoked',
              'expires',
              'response',
              'respondedAt',
            ].includes(k),
          ) &&
          typeof r.title === 'string' &&
          !!r.title.trim() &&
          r.title.length <= 90 &&
          Number.isSafeInteger(r.expires) &&
          valid(r, r.expires),
      )
    )
  )
    return false
  const rows = f.recipients
  if (rows === undefined) return true
  if (
    !f.shared ||
    !f.expires ||
    f.response !== null ||
    !Array.isArray(rows) ||
    !rows.length
  )
    return false
  const ids = new Set(child.guardians.map((g) => g.id))
  return (
    rows.every(
      (r) =>
        valid(r, f.expires!) &&
        Object.keys(r).length === 6 &&
        name(r.guardianName) &&
        typeof r.guardianId === 'string' &&
        /^[\w-]{1,64}$/.test(r.guardianId) &&
        (r.openedAt === null || typeof r.openedAt === 'number') &&
        (f.revoked || r.revoked || ids.has(r.guardianId)),
    ) && new Set(rows.map((r) => r.guardianId)).size === rows.length
  )
}
