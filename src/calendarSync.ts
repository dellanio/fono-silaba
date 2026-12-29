import { type Appointment, type Clinic, uid } from './clinic.ts'
import {
  plusDays,
  orderByDate,
  reserved,
  validateSchedule,
} from './scheduling.ts'
import type {
  CalendarTime,
  CalendarRow,
  CalendarLabel,
} from './calendarTypes.ts'

export type Binding = {
  appointmentId: string
  eventId: string
  label: CalendarLabel
  pending?: boolean
}
export type GoogleSlot = CalendarTime & {
  id: string
  etag: string
  unsafe: boolean
  transparent: boolean
  cancelled: false
}
export type RemoteEvent = GoogleSlot | { id: string; cancelled: true }
export const asTime = ({ date, time, duration }: CalendarTime) => ({
  date,
  time,
  duration,
})
const offset = (time: string) =>
  Number(time.slice(0, 2)) * 60 + Number(time.slice(3))
const minute = (slot: CalendarTime) =>
  Date.parse(slot.date + 'T00:00Z') / 60000 + offset(slot.time)
const stamp = (n: number) =>
  String(Math.floor(n / 60)).padStart(2, '0') +
  ':' +
  String(n % 60).padStart(2, '0')
const same = (a: CalendarTime, b: CalendarTime) =>
  a.date === b.date && a.time === b.time && a.duration === b.duration
export const overlaps = (a: CalendarTime, b: CalendarTime) =>
  minute(a) < minute(b) + b.duration && minute(b) < minute(a) + a.duration

// A interface recebe apenas faixas de indisponibilidade. Recorta eventos longos
// no período solicitado e junta compromissos sobrepostos antes de exibi-los.
export function busyTimes(events: GoogleSlot[], day: string): CalendarTime[] {
  const base = Date.parse(day + 'T00:00Z') / 60000
  const result: CalendarTime[] = []
  const sorted = events
    .filter((e) => !e.transparent)
    .sort((a, b) => minute(a) - minute(b))
  for (const e of sorted) {
    const start = minute(e) - base
    const end = Math.min(start + e.duration, 30 * 1440)
    let i = Math.max(start, 0)
    while (i < end) {
      const date = plusDays(day, Math.floor(i / 1440))
      const from = i % 1440
      const duration = Math.min(1440 - from, end - i)
      const prev = result.at(-1)
      if (
        prev &&
        prev.date === date &&
        offset(prev.time) + prev.duration >= from
      )
        prev.duration = Math.max(
          prev.duration,
          from + duration - offset(prev.time),
        )
      else result.push({ date, time: stamp(from), duration })
      i += duration
    }
  }
  return result
}

export function inWindow(slot: CalendarTime, day: string) {
  return slot.date >= day && slot.date < plusDays(day, 30)
}

function replace(
  appointments: Appointment[],
  original: Appointment,
  moved?: CalendarTime,
  nextId = uid(),
) {
  const next = appointments.map((a) =>
    a.id === original.id ? { ...a, status: 'cancelled' as const } : a,
  )
  if (moved) next.push({ ...original, ...asTime(moved), id: nextId })
  return next
}

export function planSync(
  data: Clinic,
  bindings: Binding[],
  remote: RemoteEvent[],
  day: string,
  label: CalendarLabel,
) {
  const links = new Map(bindings.map((b) => [b.appointmentId, b]))
  const live = remote.filter((e): e is GoogleSlot => !e.cancelled)
  const events = new Map(live.map((e) => [e.id, e]))
  const appointments = new Map(
    data.appointments.filter((a) => !a.providerId).map((a) => [a.id, a]),
  )
  const visited = new Set(data.visits.map((v) => v.appointmentId))
  const rows: CalendarRow[] = []
  let unchanged = 0
  const slots = data.appointments
    .filter((a) => !a.providerId && inWindow(a, day))
    .sort(orderByDate)
  const removing = new Set<string>()
  for (const b of bindings) {
    const a = appointments.get(b.appointmentId)
    const e = events.get(b.eventId)
    if (
      a &&
      inWindow(a, day) &&
      a.status === 'cancelled' &&
      e &&
      !e.unsafe &&
      !e.transparent &&
      same(a, e)
    )
      removing.add(e.id)
  }
  for (const slot of slots) {
    const link = links.get(slot.id)
    const event = link ? events.get(link.eventId) : undefined
    const local = asTime(slot)
    const row = (action: CalendarRow['action'], reason?: string) => {
      rows.push({
        appointmentId: slot.id,
        local,
        action,
        ...(event ? { remote: asTime(event) } : {}),
        ...(reason ? { reason } : {}),
        ...(action === 'move' && (link?.label !== label || link.pending)
          ? { newLabel: label }
          : {}),
      })
    }
    const blocked = (reason: string) => row('conflict', reason)
    if (slot.status === 'cancelled') {
      if (event) {
        if (removing.has(event.id)) row('remove')
        else
          blocked('O evento também mudou no Google. Confira as duas agendas.')
      }
      continue
    }
    if (slot.status !== 'scheduled') continue
    const occupied = (time: CalendarTime) =>
      live.some(
        (e) =>
          e.id !== event?.id &&
          !removing.has(e.id) &&
          !e.transparent &&
          overlaps(e, time),
      )
    if (!link || (link.pending && !event)) {
      if (occupied(local))
        blocked('Já há um compromisso no Google nesse horário.')
      else row('send')
      continue
    }
    if (event?.unsafe || event?.transparent) {
      blocked(
        'Confira o tipo, a disponibilidade e os convidados do evento no Google.',
      )
      continue
    }
    if (!event || !same(event, slot)) {
      if (visited.has(slot.id)) {
        blocked('Há uma sessão vinculada. O horário original foi preservado.')
        continue
      }
      if (event) {
        if (!inWindow(event, day)) {
          blocked('O novo horário está fora do período de sincronização.')
          continue
        }
        if (
          occupied(event) ||
          data.appointments.some(
            (a) =>
              a.id !== slot.id &&
              (!a.providerId || a.childId === slot.childId) &&
              reserved(a) &&
              overlaps(a, event),
          )
        ) {
          blocked('O novo horário coincide com outro compromisso.')
          continue
        }
      }
      try {
        validateSchedule(
          replace(data.appointments, slot, event),
          data.children,
          data.visits,
          data.appointments,
        )
        row(event ? 'move' : 'cancel')
      } catch {
        blocked('A alteração não é compatível com a ficha ou a reposição.')
      }
      continue
    }
    if (occupied(local)) blocked('Há sobreposição com outro evento no Google.')
    else if (link.label !== label || link.pending) row('update')
    else unchanged++
  }
  // Um evento vinculado pode estar em outro horário, inclusive se a ficha
  // local estiver fora da janela. Só ocultar o que a agenda já representa.
  const covered = new Set(removing)
  for (const b of bindings) {
    const a = appointments.get(b.appointmentId)
    const e = events.get(b.eventId)
    if (a && reserved(a) && e && same(a, e)) covered.add(e.id)
  }
  for (const r of rows)
    if (r.action === 'move') covered.add(links.get(r.appointmentId)!.eventId)
  const busy = busyTimes(
    live.filter((e) => !covered.has(e.id)),
    day,
  )
  return { rows, unchanged, busy }
}

// A remarcação mantém o horário anterior cancelado e transfere o vínculo
// do Google para o novo agendamento. O histórico clínico nunca é reescrito.
export function acceptIncoming(
  data: Clinic,
  bindings: Binding[],
  rows: CalendarRow[],
  makeId = uid,
) {
  let appointments = data.appointments
  const next = new Map(bindings.map((b) => [b.appointmentId, b]))
  for (const r of rows) {
    if (r.action !== 'move' && r.action !== 'cancel') continue
    const a = appointments.find((s) => s.id === r.appointmentId)
    const link = next.get(r.appointmentId)
    if (
      !a ||
      a.providerId ||
      a.status !== 'scheduled' ||
      !same(a, r.local) ||
      !link ||
      (r.action === 'move' && !r.remote)
    )
      throw Error('Confira os horários novamente.')
    const id = makeId()
    appointments = replace(
      appointments,
      a,
      r.action === 'move' ? r.remote : undefined,
      id,
    )
    next.delete(a.id)
    if (r.action === 'move')
      next.set(id, {
        appointmentId: id,
        eventId: link.eventId,
        label: r.newLabel ?? link.label,
      })
  }
  if (appointments !== data.appointments)
    validateSchedule(
      appointments,
      data.children,
      data.visits,
      data.appointments,
    )
  return { appointments, bindings: [...next.values()] }
}
