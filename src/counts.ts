import {
  canAttend,
  openVisit,
  sameRecord,
  validClinicDate,
  type Clinic,
  type Visit,
} from './clinic.ts'
import { record, type Session } from './session.ts'
import { total, type Counts } from './domain.ts'

type Tally = Pick<Session, 'rows' | 'log' | 'active'>
export type CountDraft = {
  id: string
  childId: string
  appointmentId: string | null
  date: string
  goals: string[]
  versions: number
  base: Tally | null
  sent: Tally | null
  latest: Tally
}
export const countTotal = (rows: Counts[]) =>
  rows.reduce((n, row) => n + total(row), 0)
export function tally(visit: Visit): Tally {
  const { rows, log, active } = visit.session
  return {
    rows: rows.map(([a, b, c]) => [a, b, c]),
    log: log.map(({ goal, category, delta }) => ({ goal, category, delta })),
    active,
  }
}
export function prepareCounts(
  before: Visit | null,
  after: Visit,
  sending?: Visit,
): CountDraft {
  const { id, childId, appointmentId, date } = after
  return {
    id,
    childId,
    appointmentId,
    date,
    goals: after.goals.map((g) => g.id),
    versions: after.session.versions.length,
    base: before ? tally(before) : null,
    sent: sending ? tally(sending) : null,
    latest: tally(after),
  }
}
export function sampleCounts(data: Clinic) {
  const v = data.visits.find(
    (v) =>
      !v.session.closed &&
      reviewCounts(data, prepareCounts(v, v)).state === 'same',
  )
  if (!v) return null
  return prepareCounts(v, {
    ...v,
    session: record(v.session, { goal: 0, category: 0, delta: 1 }),
  })
}

function valid(t: Tally, n: number) {
  return (
    t &&
    typeof t === 'object' &&
    Object.keys(t).length === 3 &&
    Number.isInteger(t.active) &&
    t.active >= 0 &&
    t.active < n &&
    Array.isArray(t.rows) &&
    t.rows.length === n &&
    t.rows.every(
      (r) =>
        Array.isArray(r) &&
        r.length === 3 &&
        r.every((x) => Number.isSafeInteger(x) && x >= 0 && x <= 1000000),
    ) &&
    Array.isArray(t.log) &&
    t.log.every(
      (e) =>
        e &&
        Object.keys(e).length === 3 &&
        Number.isInteger(e.goal) &&
        e.goal >= 0 &&
        e.goal < n &&
        [0, 1, 2].includes(e.category) &&
        [1, -1].includes(e.delta),
    )
  )
}
function matches(current: Tally, candidate: Tally | null) {
  return (
    !!candidate &&
    sameRecord(current.rows, candidate.rows) &&
    sameRecord(current.log, candidate.log)
  )
}
export type CountReview =
  | { state: 'blocked' }
  | {
      state: 'ready' | 'changed' | 'same'
      visit: Visit
      child: string
      current: Counts[]
    }

// Aplicar somente os campos da contagem. Notas, atividade e autoria vêm do consultório.
export function reviewCounts(
  data: Clinic,
  draft: CountDraft | null,
): CountReview {
  const blocked = { state: 'blocked' } as const
  if (
    !draft ||
    typeof draft !== 'object' ||
    !Array.isArray(draft.goals) ||
    !draft.goals.length ||
    typeof draft.id !== 'string' ||
    !/^[\w-]{1,64}$/.test(draft.id) ||
    !validClinicDate(draft.date) ||
    !valid(draft.latest, draft.goals.length) ||
    [draft.base, draft.sent].some(
      (t) => t !== null && !valid(t, draft.goals.length),
    )
  )
    return blocked
  const child = data.children.find((c) => c.id === draft.childId)
  if (!child?.consent || !canAttend(child)) return blocked
  if (draft.appointmentId !== null) {
    const a = data.appointments.find((a) => a.id === draft.appointmentId)
    if (
      !a ||
      a.childId !== child.id ||
      a.date !== draft.date ||
      a.providerId ||
      !['scheduled', 'present'].includes(a.status)
    )
      return blocked
  }
  const existing = data.visits.find((v) => v.id === draft.id)
  let v = existing
  if (!v) {
    if (
      (draft.base !== null &&
        (countTotal(draft.base.rows) > 0 || draft.base.log.length > 0)) ||
      draft.versions !== 0 ||
      draft.date < child.birth
    )
      return blocked
    try {
      const fresh = openVisit(data, child.id, draft.appointmentId)
      if (data.visits.includes(fresh) || draft.date > fresh.date) return blocked
      v = { ...fresh, id: draft.id, date: draft.date }
    } catch {
      return blocked
    }
  }
  if (
    v.childId !== child.id ||
    v.appointmentId !== draft.appointmentId ||
    v.date !== draft.date ||
    v.session.closed !== null ||
    v.session.versions.length !== draft.versions ||
    !sameRecord(
      v.goals.map((g) => g.id),
      draft.goals,
    )
  )
    return blocked
  const current = v.session.rows
  const state = matches(v.session, draft.latest)
    ? 'same'
    : !existing ||
        matches(v.session, draft.base) ||
        matches(v.session, draft.sent)
      ? 'ready'
      : 'changed'
  const { rows, active, log } = draft.latest
  return {
    state,
    child: child.name,
    current,
    visit: { ...v, session: { ...v.session, rows, active, log } },
  }
}
