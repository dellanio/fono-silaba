import { useEffect, useRef, useState } from 'react'
import { api } from './storage.ts'
import type { Appointment, Clinic } from './clinic.ts'
import type {
  CalendarController,
  CalendarStatus,
  CalendarPreview,
  CalendarLabel,
} from './calendarTypes.ts'
import { makeSimulation } from './calendarDemo.ts'

const disconnected: CalendarStatus = {
  configured: false,
  connected: false,
  label: 'Ocupado',
  busy: [],
  lastSync: null,
}
export const calendarReturn = [
  '#agenda-conectada',
  '#agenda-cancelada',
  '#agenda-falhou',
].includes(location.hash)
  ? location.hash
  : ''
if (calendarReturn) history.replaceState(null, '', location.pathname)
type SyncResponse = CalendarStatus & {
  revision: number
  appointments?: Appointment[]
}

export function useCalendar({
  active,
  data,
  revision,
  disabled,
  save,
  adopt,
}: {
  active: boolean
  data: Clinic
  revision: number | null
  disabled: boolean
  save: (next: Appointment[]) => void
  adopt: (before: number, after: number, slots: Appointment[]) => void
}): CalendarController {
  const demo = revision === null
  const [simulator] = useState(makeSimulation)
  const [status, setStatus] = useState<CalendarStatus>({
    ...disconnected,
    configured: demo,
  })
  const [pending, wait] = useState(false)
  const [preview, setPreview] = useState<CalendarPreview | null>(null)
  const [notice, notify] = useState(
    !demo && calendarReturn === '#agenda-cancelada'
      ? 'Conexão cancelada. A agenda local continua disponível.'
      : '',
  )
  const [error, warn] = useState(
    !demo && calendarReturn === '#agenda-falhou'
      ? 'A conexão com o Google não foi concluída. Inicie novamente.'
      : '',
  )
  const first = useRef(true)
  const running = useRef(false)
  const clear = () => {
    warn('')
    notify('')
    setPreview(null)
  }
  useEffect(() => {
    setPreview(null)
    if (!active || demo || disabled) return
    let current = true
    wait(true)
    api<CalendarStatus>('calendar/status', { revision })
      .then((s) => {
        if (!current) return
        setStatus(s)
        if (
          first.current &&
          s.connected &&
          calendarReturn === '#agenda-conectada'
        )
          notify(
            'Google Agenda conectado. Confira os horários antes de sincronizar.',
          )
        first.current = false
      })
      .catch((e) => {
        if (current) warn(e.message)
      })
      .finally(() => {
        if (current) wait(false)
      })
    return () => {
      current = false
    }
  }, [active, demo, revision, disabled, data.appointments])

  async function perform(fn: () => void | Promise<void>) {
    if (disabled || pending || running.current) return
    running.current = true
    wait(true)
    warn('')
    notify('')
    try {
      await fn()
    } catch (e) {
      setPreview(null)
      warn(
        e instanceof Error
          ? e.message
          : 'Confira os horários e tente novamente.',
      )
    } finally {
      running.current = false
      wait(false)
    }
  }
  return {
    ...status,
    demo,
    pending: pending || disabled,
    error,
    notice,
    preview,
    clear,
    connect: () =>
      void perform(async () => {
        if (demo) {
          setStatus(simulator.connect())
          notify(
            'Simulação iniciada. A conexão fictícia dura até recarregar a página.',
          )
        } else {
          const { url } = await api<{ url: string }>('calendar/connect', {
            revision,
          })
          location.assign(url)
        }
      }),
    disconnect: () =>
      void perform(async () => {
        const s = demo
          ? { ...simulator.disconnect(), revoked: true }
          : await api<CalendarStatus & { revoked: boolean }>(
              'calendar/disconnect',
              { revision },
            )
        setStatus(s)
        setPreview(null)
        notify(
          s.revoked
            ? 'Agenda desconectada. Os eventos já enviados foram preservados.'
            : 'Conexão local removida. Confira a revogação do acesso na sua conta Google.',
        )
      }),
    simulate: () =>
      void perform(() => {
        if (demo) notify(simulator.simulate(data))
      }),
    review: (label: CalendarLabel) =>
      void perform(async () => {
        const result = demo
          ? simulator.review(data, label)
          : await api<CalendarStatus & { preview: CalendarPreview }>(
              'calendar/review',
              { revision, label },
            )
        const { preview: plan, ...s } = result
        setStatus(s)
        setPreview(plan)
      }),
    apply: () =>
      void perform(async () => {
        if (!preview) return
        const { ticket, rows } = preview
        if (revision === null) setStatus(simulator.apply(data, ticket, save))
        else {
          const {
            appointments,
            revision: after,
            ...s
          } = await api<SyncResponse>('calendar/apply', { revision, ticket })
          if (appointments) adopt(revision, after, appointments)
          setStatus(s)
        }
        setPreview(null)
        const skipped = rows.filter((r) => r.action === 'conflict').length
        notify(
          skipped
            ? 'Sincronização concluída. Os horários em conflito foram preservados.'
            : 'Agenda sincronizada. Os horários estão atualizados.',
        )
      }),
  }
}
