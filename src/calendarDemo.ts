import { today, uid, type Clinic, type Appointment } from './clinic.ts'
import { plusDays } from './scheduling.ts'
import {
  acceptIncoming,
  planSync,
  asTime,
  type Binding,
  type RemoteEvent,
  type GoogleSlot,
  overlaps,
  inWindow,
} from './calendarSync.ts'
import type {
  CalendarStatus,
  CalendarLabel,
  CalendarTime,
} from './calendarTypes.ts'

function demoEvent(slot: CalendarTime, id = uid()): GoogleSlot {
  return {
    ...asTime(slot),
    id,
    etag: '"demo"',
    transparent: false,
    unsafe: false,
    cancelled: false,
  }
}

// A agenda fictícia dura até recarregar o HTML. Apenas os horários locais
// confirmados seguem o mesmo caminho de gravação do restante da demonstração.
export function makeSimulation() {
  let links: Binding[] = []
  const events = new Map<string, RemoteEvent>()
  let last:
    | { ticket: string; data: Clinic; label: CalendarLabel; day: string }
    | undefined
  let status: CalendarStatus = {
    connected: false,
    configured: true,
    label: 'Ocupado',
    busy: [],
    lastSync: null,
  }
  let step = 0
  function occupied(date: string, time: string) {
    const e = demoEvent({ date, time, duration: 45 })
    events.set(e.id, e)
  }
  return {
    connect() {
      if (!events.size) occupied(today(), '12:30')
      status = { ...status, connected: true }
      return status
    },
    disconnect() {
      last = undefined
      status = { ...status, connected: false, lastSync: null, busy: [] }
      return status
    },
    simulate(data: Clinic) {
      last = undefined
      const candidates = data.appointments.filter(
        (a) =>
          !a.providerId &&
          a.status === 'scheduled' &&
          inWindow(a, today()) &&
          !data.visits.some((v) => v.appointmentId === a.id),
      )
      const link = links.find(
        (b) =>
          candidates.some((a) => a.id === b.appointmentId) &&
          events.get(b.eventId)?.cancelled === false,
      )
      if (link) {
        const event = events.get(link.eventId)!
        if (!event.cancelled && ++step % 2) {
          for (let i = 0; i < 30; i++) {
            const target = {
              ...event,
              date: plusDays(today(), i),
              time: '16:30',
            }
            if (
              data.appointments.some(
                (a) => !a.providerId && overlaps(a, target),
              ) ||
              [...events.values()].some(
                (e) => !e.cancelled && overlaps(e, target),
              )
            )
              continue
            events.set(event.id, target)
            return 'Remarcação simulada no Google. Confira as alterações para trazê-la ao consultório.'
          }
        }
        events.set(link.eventId, { id: link.eventId, cancelled: true })
        return 'Cancelamento simulado no Google. Confira as alterações antes de aplicá-lo.'
      }
      occupied(plusDays(today(), step++ % 30), '15:30')
      return 'Compromisso pessoal simulado. Confira as alterações para ver o horário ocupado.'
    },
    review(data: Clinic, label: CalendarLabel) {
      const day = today()
      const { busy, rows, unchanged } = planSync(
        data,
        links,
        [...events.values()],
        day,
        label,
      )
      const ticket = uid()
      last = { ticket, data, label, day }
      return { ...status, busy, preview: { rows, unchanged, ticket } }
    },
    apply(data: Clinic, ticket: string, save: (next: Appointment[]) => void) {
      if (
        !last ||
        last.ticket !== ticket ||
        last.data !== data ||
        last.day !== today() ||
        !status.connected
      )
        throw Error('A agenda mudou. Confira as alterações novamente.')
      const { label, day } = last
      const { busy, rows } = planSync(
        data,
        links,
        [...events.values()],
        day,
        label,
      )
      const next = acceptIncoming(data, links, rows)
      if (next.appointments !== data.appointments) save(next.appointments)
      links = next.bindings
      for (const r of rows) {
        if (r.action === 'send') {
          const e = demoEvent(r.local)
          links.push({ appointmentId: r.appointmentId, eventId: e.id, label })
          events.set(e.id, e)
        } else if (r.action === 'remove' || r.action === 'update') {
          const existing = links.find(
            (b) => b.appointmentId === r.appointmentId,
          )!
          if (r.action === 'remove') {
            events.delete(existing.eventId)
            links = links.filter((b) => b !== existing)
          } else existing.label = label
        }
      }
      last = undefined
      status = { ...status, busy, label, lastSync: Date.now() }
      return status
    },
  }
}
