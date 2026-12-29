import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  ArrowUpRight,
  Bell,
  CalendarClock,
  CalendarDays,
  CalendarSync,
  LockKeyhole,
  CalendarPlus,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Play,
  Plus,
  Repeat2,
  SlidersHorizontal,
  UserRound,
  UsersRound,
  X,
} from 'lucide-react'
import {
  type Appointment,
  type Child,
  canAttend,
  type Clinic,
  type Visit,
  prettyDate,
  today,
  uid,
} from './clinic'
import {
  firstMonday,
  orderByDate,
  plusDays,
  repeatBooking,
  reserved,
  setAttendance,
  suggestTime,
  statusName,
  until,
  validateSchedule,
} from './scheduling'
import Reminder from './Reminder.tsx'
import { canRemind } from './reminder.ts'
import './agenda.css'
import CalendarPanel, { calendarState } from './CalendarPanel'
import type { CalendarController, CalendarTime } from './calendarTypes.ts'

export type AgendaProps = {
  team?: () => void
  calendar?: CalendarController
  data: Clinic
  bookFor: string | null
  initialDate: string
  save: (appointments: Appointment[]) => void
  start: (childId: string, appointmentId: string) => void
  select: (childId: string | null, create?: boolean) => void
}
type Panel =
  | {
      kind: 'new'
      childId?: string
      absence?: Appointment
      moving?: Appointment
    }
  | { kind: 'calendar' }
  | { kind: 'status'; slot: Appointment }
  | { kind: 'reminder'; id: string }
type Status = Appointment['status']
const weekdays = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom']
const spellDate = (iso: string, options: Intl.DateTimeFormatOptions) =>
  new Date(iso + 'T00:00Z').toLocaleDateString('pt-BR', {
    ...options,
    timeZone: 'UTC',
  })
function rangeTitle(first: string, last: string) {
  const format = (date: string, year: boolean) =>
    spellDate(date, {
      month: 'short',
      year: year ? 'numeric' : undefined,
    })
      .replaceAll(' de ', ' ')
      .replaceAll('.', '')
  const end = spellDate(last, { month: 'long', year: 'numeric' })
  return first.slice(0, 7) === last.slice(0, 7)
    ? end
    : format(first, first.slice(0, 4) !== last.slice(0, 4)) +
        ' – ' +
        format(last, true)
}

const minuteOfDay = (time: string) =>
  Number(time.slice(0, 2)) * 60 + Number(time.slice(3))
function busyEnd(a: CalendarTime) {
  const end = minuteOfDay(a.time) + a.duration
  return (
    String(Math.floor(end / 60)).padStart(2, '0') +
    ':' +
    String(end % 60).padStart(2, '0')
  )
}

export function busyDuring(
  busy: CalendarTime[],
  slot: CalendarTime,
  weeks: number,
) {
  if (
    !busy.length ||
    !slot.date ||
    !slot.time ||
    slot.duration < 1 ||
    !Number.isInteger(weeks) ||
    weeks < 1 ||
    weeks > 52 ||
    slot.date.length !== 10 ||
    slot.date > '9998-12-31' ||
    !Number.isFinite(Date.parse(slot.date))
  )
    return
  const start = minuteOfDay(slot.time)
  const dates = new Set(
    Array.from({ length: weeks }, (_, i) => plusDays(slot.date, i * 7)),
  )
  return busy.find((item) => {
    const occupied = minuteOfDay(item.time)
    return (
      dates.has(item.date) &&
      occupied < start + slot.duration &&
      start < occupied + item.duration
    )
  })
}

export function rescheduledSlots(
  appointments: Appointment[],
  moving: Appointment,
  next: Appointment,
) {
  const current = appointments.find((a) => a.id === moving.id)
  if (!current || current.status !== 'scheduled')
    throw Error('O horário mudou. Confira a agenda novamente.')
  const { date, time, duration } = next
  if (
    current.date === date &&
    current.time === time &&
    current.duration === duration
  )
    throw Error('Altere a data, o início ou a duração.')
  return [
    ...setAttendance(appointments, current.id, 'cancelled'),
    { ...current, id: next.id, date, time, duration },
  ]
}

function Dialog({
  calendar,
  title,
  close,
  children,
}: {
  title: string
  calendar?: CalendarController
  close: () => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const element = ref.current!
    element.showModal()
    return () => element.close()
  }, [])
  return (
    <dialog
      className={calendar ? 'sch-dialog gc-modal' : 'sch-dialog'}
      ref={ref}
      onCancel={(e) =>
        calendar?.pending && !calendar.demo ? e.preventDefault() : close()
      }
      aria-labelledby="sch-title"
    >
      <div className="sch-row">
        <h2 id="sch-title">{title}</h2>
        <button
          className="sch-icon"
          type="button"
          onClick={close}
          aria-label="Fechar"
          disabled={calendar?.pending && !calendar.demo}
        >
          <X size={19} />
        </button>
      </div>
      {children}
    </dialog>
  )
}

function BookingForm({
  busy,
  children,
  appointments,
  panel,
  day,
  submit,
  close,
}: {
  children: Child[]
  busy: CalendarTime[]
  appointments: Appointment[]
  panel: Extract<Panel, { kind: 'new' }>
  day: string
  submit: (slots: Appointment[]) => void
  close: () => void
}) {
  const { absence, moving } = panel
  const [patient, choose] = useState(
    moving?.childId ?? absence?.childId ?? panel.childId ?? '',
  )
  const [date, setDate] = useState(
    absence
      ? today() > absence.date
        ? today()
        : plusDays(absence.date, 1)
      : (moving?.date ?? day),
  )
  const [manualTime, setTime] = useState<string | null>(moving?.time ?? null)
  const [duration, setDuration] = useState(
    String(moving?.duration ?? absence?.duration ?? 45),
  )
  const [weekly, toggle] = useState(false)
  const [weeks, count] = useState('4')
  const [error, show] = useState('')
  const matches = children.find((c) => c.id === patient)
  const total = weekly ? Number(weeks) : 1
  const time =
    manualTime ??
    suggestTime(appointments, date, Number(duration), total, absence?.time)
  const occupied = busyDuring(
    busy,
    { date, time, duration: Number(duration) },
    total,
  )
  const preview =
    weekly &&
    Number.isInteger(total) &&
    total >= 2 &&
    total <= 52 &&
    date &&
    date.length === 10 &&
    date <= '9998-12-31'
  return (
    <Dialog
      title={
        moving
          ? 'Remarcar horário'
          : absence
            ? 'Agendar reposição'
            : 'Novo horário'
      }
      close={close}
    >
      <form
        className="sch-form"
        onSubmit={(e) => {
          e.preventDefault()
          try {
            const slots = repeatBooking(
              {
                childId: patient,
                date,
                time,
                duration: Number(duration),
                status: 'scheduled',
                replacementFor: moving?.replacementFor ?? absence?.id ?? null,
              },
              total,
              uid,
            )
            submit(slots)
          } catch (e) {
            show(
              e instanceof Error ? e.message : 'Confira os dados do horário.',
            )
          }
        }}
        onChange={() => show('')}
      >
        {moving ? (
          <p className="sch-note">
            <strong>{matches?.name}</strong>
            <br />O horário de {prettyDate(moving.date)} às {moving.time} será
            cancelado ao confirmar a nova reserva.
          </p>
        ) : absence ? (
          <p className="sch-note">
            <strong>{matches?.name}</strong>
            <br />
            Repor a falta de {prettyDate(absence.date)} às {absence.time}.
          </p>
        ) : (
          <label>
            Criança
            <select
              required
              value={patient}
              onChange={(e) => choose(e.target.value)}
            >
              <option value="">Escolha a criança</option>
              {[...children]
                .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} · {prettyDate(c.birth)}
                  </option>
                ))}
            </select>
          </label>
        )}
        <label>
          Data
          <input
            required
            type="date"
            max="9998-12-31"
            min={absence?.date ?? matches?.birth ?? '1900-01-01'}
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </label>
        <div className="sch-pair">
          <label>
            Início
            <input
              required
              type="time"
              value={time}
              onChange={(e) => setTime(e.target.value)}
            />
          </label>
          <label>
            Duração (min)
            <input
              required
              type="number"
              min={1}
              max={720}
              value={duration}
              onChange={(e) => setDuration(e.target.value)}
            />
          </label>
        </div>
        {!absence && !moving && (
          <label className="sch-check">
            <input
              type="checkbox"
              checked={weekly}
              onChange={(e) => toggle(e.target.checked)}
            />
            Repetir toda semana
          </label>
        )}
        {weekly && (
          <>
            <label>
              Semanas, incluindo a primeira
              <input
                type="number"
                min={2}
                max={52}
                required
                value={weeks}
                onChange={(e) => count(e.target.value)}
              />
            </label>
            {preview && (
              <p className="sch-note">
                {total} horários de {prettyDate(date)} até{' '}
                {prettyDate(plusDays(date, 7 * (total - 1)))}.
              </p>
            )}
          </>
        )}
        {occupied && (
          <p className="sch-alert" role="status">
            Há um compromisso no Google Agenda em {prettyDate(occupied.date)},
            das {occupied.time} às {busyEnd(occupied)}. Você pode salvar no
            consultório, mas precisará resolver o conflito para sincronizar.
          </p>
        )}
        {matches && !matches.consent && (
          <p className="sch-note">
            Antes de iniciar a sessão, registre o consentimento na ficha.
          </p>
        )}
        {error && (
          <p className="sch-alert" role="alert">
            {error}
          </p>
        )}
        <button className="sch-btn sch-dark" type="submit">
          <CalendarPlus size={18} />
          {moving
            ? 'Confirmar remarcação'
            : absence
              ? 'Confirmar reposição'
              : preview
                ? 'Agendar ' + total + ' horários'
                : 'Agendar'}
        </button>
      </form>
    </Dialog>
  )
}

function StatusForm({
  child,
  slot,
  visit,
  close,
  change,
}: {
  child: Child
  slot: Appointment
  visit?: Visit
  close: () => void
  change: (next: Status) => void
}) {
  const [next, choose] = useState<Status>(slot.status)
  const [error, show] = useState('')
  const options: Status[] = visit
    ? ['scheduled', 'present']
    : slot.status === 'scheduled'
      ? ['scheduled', 'present', 'missed', 'justified', 'cancelled']
      : ['scheduled', 'missed', 'justified']
  return (
    <Dialog title="Atualizar presença" close={close}>
      <form
        className="sch-form"
        onSubmit={(e) => {
          e.preventDefault()
          if (next === slot.status) return
          try {
            change(next)
          } catch (e) {
            show(e instanceof Error ? e.message : 'Confira este horário.')
          }
        }}
      >
        <p className="sch-note">
          <strong>{child.name}</strong>
          <br />
          {prettyDate(slot.date)} · {slot.time} às {until(slot)}
        </p>
        <label>
          Situação deste horário
          <select
            value={next}
            onChange={(e) => {
              show('')
              choose(e.target.value as Status)
            }}
          >
            {options
              .filter((key) => key !== 'present' || slot.date <= today())
              .map((key) => (
                <option key={key} value={key}>
                  {statusName[key]}
                </option>
              ))}
          </select>
        </label>
        {visit && (
          <p className="sch-note">
            Já existe uma sessão aberta. Não é mais possível cancelar ou marcar
            falta.
          </p>
        )}
        {next === 'present' && (
          <p className="sch-note">
            A presença será definitiva e a evolução ficará pendente.
            {slot.replacementFor && ' A falta original ficará como reposta.'}
          </p>
        )}
        {next === 'cancelled' && (
          <p className="sch-note">
            Só este horário será cancelado. Essa ação é definitiva.
          </p>
        )}
        {next === 'justified' && (
          <p className="sch-note">
            {slot.replacementFor
              ? 'Você poderá remarcar a reposição na falta original.'
              : 'Depois de salvar, escolha “Agendar reposição” para definir o novo horário.'}
          </p>
        )}
        {error && (
          <p className="sch-alert" role="alert">
            {error}
          </p>
        )}
        <button
          className="sch-btn sch-dark"
          type="submit"
          disabled={next === slot.status}
        >
          <Check size={18} />
          {next === 'cancelled' ? 'Confirmar cancelamento' : 'Salvar situação'}
        </button>
      </form>
    </Dialog>
  )
}

export default function Agenda({
  team,
  calendar,
  data,
  bookFor,
  initialDate,
  save,
  start,
  select,
}: AgendaProps) {
  const now = today()
  const [clock, setClock] = useState(() => new Date())
  useEffect(() => {
    // Reavaliar os lembretes no início de cada minuto e ao voltar à aba.
    const refresh = () => setClock(new Date())
    const timer = window.setTimeout(refresh, 60000 - (Date.now() % 60000))
    document.addEventListener('visibilitychange', refresh)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [clock])
  const [day, setDay] = useState(initialDate || now)
  const [panel, open] = useState<Panel | null>(
    bookFor
      ? { kind: 'new', childId: bookFor }
      : !calendar?.pending && (calendar?.notice || calendar?.error)
        ? { kind: 'calendar' }
        : null,
  )
  const [note, notify] = useState('')
  const [dateDraft, editDate] = useState<string | null>(null)
  const monday = firstMonday(day)
  const week = weekdays.map((label, i) => ({
    label,
    date: plusDays(monday, i),
  }))
  const sunday = week[6].date
  const { appointments, children, visits } = data
  const eligible = children.filter(canAttend)
  const byChild = new Map(children.map((c) => [c.id, c]))
  const byId = new Map(appointments.map((a) => [a.id, a]))
  const sessions = new Map(visits.map((v) => [v.appointmentId, v]))
  const reminder = panel?.kind === 'reminder' ? byId.get(panel.id) : null
  const reminderChild = reminder && byChild.get(reminder.childId)
  const replacements = new Map(
    appointments
      .filter((a) => a.replacementFor && reserved(a))
      .map((a) => [a.replacementFor, a]),
  )
  const linked = new Set(appointments.map((a) => a.replacementFor))
  const pending = appointments
    .filter(
      (a) =>
        canAttend(byChild.get(a.childId)!) &&
        !a.replacementFor &&
        a.status === 'justified' &&
        !replacements.has(a.id),
    )
    .sort(orderByDate)
  const current = appointments
    .filter((a) => a.date >= monday && a.date <= sunday)
    .sort(orderByDate)
  const busy = calendar?.connected ? calendar.busy : []
  const rows: (Appointment | CalendarTime)[] = [
    ...current.filter((a) => a.date === day),
    ...busy
      .filter((a) => a.date === day)
      .map(({ date, time, duration }) => ({ date, time, duration })),
  ].sort((a, b) => a.time.localeCompare(b.time))
  const count = (status: Status) =>
    current.filter((a) => a.status === status).length
  const jump = (date: string) => {
    if (date.length === 10 && date >= '1900-01-01' && date <= '9998-12-31') {
      setDay(date)
      notify('')
    }
  }
  const book = () =>
    eligible.length ? open({ kind: 'new' }) : select(null, !children.length)
  const close = () => {
    if (panel?.kind === 'calendar') calendar?.clear()
    open(null)
  }
  const apply = (next: Appointment[], message: string) => {
    validateSchedule(next, children, visits, appointments)
    save(next)
    notify(message)
    close()
  }
  const submit = (added: Appointment[]) => {
    if (panel?.kind === 'new' && panel.moving) {
      apply(
        rescheduledSlots(appointments, panel.moving, added[0]),
        'Horário remarcado.',
      )
      setDay(added[0].date)
      return
    }
    apply(
      [...appointments, ...added],
      added.length > 1
        ? added.length + ' horários adicionados à agenda.'
        : 'Horário adicionado à agenda.',
    )
    setDay(added[0].date)
  }
  const shift = (n: number) => jump(plusDays(day, n))
  const reschedule = (absence: Appointment) => open({ kind: 'new', absence })
  const booked = current.filter(reserved)
  return (
    <section className="sch-page">
      <div className="sch-row sch-title">
        <div className="sch-inline sch-switch">
          <h1>Agenda</h1>
          {team && (
            <button type="button" className="sch-link" onClick={team}>
              <UsersRound size={17} />
              Ver equipe
            </button>
          )}
        </div>
        {calendar && (
          <button
            type="button"
            aria-haspopup="dialog"
            className="sch-btn gc-open"
            disabled={calendar.pending}
            onClick={() => open({ kind: 'calendar' })}
          >
            <CalendarSync size={19} />
            <span>
              Google Agenda<small>{calendarState(calendar)}</small>
            </span>
          </button>
        )}
        <button className="sch-btn sch-dark" onClick={book}>
          <Plus size={18} />
          {eligible.length
            ? 'Novo horário'
            : children.length
              ? 'Ver fichas'
              : 'Cadastrar criança'}
        </button>
      </div>
      {calendar &&
        panel?.kind !== 'calendar' &&
        (calendar.error || calendar.notice) && (
          <p
            className={calendar.error ? 'sch-alert' : 'sch-saved'}
            role={calendar.error ? 'alert' : 'status'}
          >
            {calendar.error || calendar.notice}
          </p>
        )}
      <div className="sch-layout">
        <div>
          <section className="sch-calendar" aria-label="Semana">
            <div className="sch-row sch-tools">
              <h2>{rangeTitle(monday, sunday)}</h2>
              <div className="sch-inline">
                <button
                  className="sch-icon"
                  aria-label="Semana anterior"
                  onClick={() => shift(-7)}
                >
                  <ChevronLeft size={20} />
                </button>
                <button className="sch-btn" onClick={() => jump(now)}>
                  Hoje
                </button>
                <button
                  className="sch-icon"
                  aria-label="Próxima semana"
                  onClick={() => shift(7)}
                >
                  <ChevronRight size={20} />
                </button>
              </div>
            </div>
            <div className="sch-week">
              {week.map(({ date, label }) => {
                const n = booked.filter((a) => a.date === date).length
                const occupied = busy.some((a) => a.date === date)
                return (
                  <button
                    key={date}
                    className={occupied ? 'sch-day gc-day' : 'sch-day'}
                    onClick={() => jump(date)}
                    aria-current={date === now ? 'date' : undefined}
                    aria-pressed={date === day}
                    aria-label={
                      label +
                      ', ' +
                      prettyDate(date) +
                      ', ' +
                      n +
                      (n === 1 ? ' horário' : ' horários') +
                      (occupied ? ', com compromisso no Google Agenda' : '')
                    }
                  >
                    <span>{label}</span>
                    <strong>{Number(date.slice(-2))}</strong>
                    <small aria-hidden>
                      {n === 0 ? '—' : n}
                      <span>
                        {n === 0 ? '' : n === 1 ? ' horário' : ' horários'}
                      </span>
                    </small>
                  </button>
                )
              })}
            </div>
          </section>
          <div className="sch-row sch-current">
            <h2>
              {day === now ? 'Hoje' : spellDate(day, { weekday: 'long' })}
            </h2>
            <input
              type="date"
              aria-label="Ir para a data"
              min="1900-01-01"
              max="9998-12-31"
              value={dateDraft ?? day}
              onChange={(e) => {
                editDate(e.target.value)
                jump(e.target.value)
              }}
              onBlur={() => editDate(null)}
            />
          </div>
          {note && (
            <p className="sch-saved" role="status">
              <Check size={17} />
              {note}
            </p>
          )}
          <div className="sch-list">
            {rows.length === 0 && (
              <section className="sch-empty">
                <CalendarDays size={36} strokeWidth={1.4} />
                <h3>Nenhum horário neste dia</h3>
                <p>
                  {children.length
                    ? 'Escolha uma criança e reserve um horário único ou semanal.'
                    : 'Cadastre uma criança antes de fazer seu primeiro agendamento.'}
                </p>
                <button className="sch-btn" onClick={book}>
                  <CalendarPlus size={18} />
                  {eligible.length
                    ? 'Agendar neste dia'
                    : children.length
                      ? 'Ver fichas'
                      : 'Cadastrar criança'}
                </button>
              </section>
            )}
            {rows.map((a) => {
              if (!('childId' in a))
                return (
                  <article
                    key={'busy-' + a.date + a.time}
                    className="sch-slot gc-busy"
                  >
                    <div className="sch-time">
                      <strong>{a.time}</strong>
                      <small>até {busyEnd(a)}</small>
                    </div>
                    <span className="sch-inline">
                      <LockKeyhole size={16} />
                      Ocupado · Google Agenda
                    </span>
                  </article>
                )
              const c = byChild.get(a.childId)!
              const session = sessions.get(a.id)
              const source = a.replacementFor
                ? byId.get(a.replacementFor)
                : null
              const replacement = replacements.get(a.id)
              const ready =
                canAttend(c) &&
                c.consent &&
                (session || c.goals.some((g) => g.status === 'active'))
              const canEdit =
                canAttend(c) &&
                (a.status === 'scheduled' ||
                  a.status === 'missed' ||
                  (a.status === 'justified' && !linked.has(a.id)))
              const mustBook =
                canAttend(c) &&
                !source &&
                a.status === 'justified' &&
                !replacement
              return (
                <article className="sch-slot" key={a.id}>
                  <div className="sch-time">
                    <strong>{a.time}</strong>
                    <small>até {until(a)}</small>
                  </div>
                  <div className="sch-patient">
                    <button
                      className="sch-child"
                      onClick={() => select(c.id)}
                      aria-label={'Ficha de ' + c.name}
                    >
                      {c.name}
                      <ArrowUpRight size={16} />
                    </button>
                    <div className="sch-tags">
                      <span className={'sch-status sch-' + a.status}>
                        {statusName[a.status]}
                      </span>
                      {canEdit && !session && a.status === 'scheduled' && (
                        <button
                          type="button"
                          className="sch-link gc-remarcar"
                          aria-haspopup="dialog"
                          aria-label={'Remarcar ' + c.name + ' às ' + a.time}
                          onClick={() => open({ kind: 'new', moving: a })}
                        >
                          <CalendarClock size={15} />
                          Remarcar
                        </button>
                      )}
                      {!session && canRemind(a, c, clock) && (
                        <button
                          type="button"
                          className="sch-link sch-remind"
                          aria-haspopup="dialog"
                          aria-label={'Lembrete de ' + c.name + ' às ' + a.time}
                          onClick={() => open({ kind: 'reminder', id: a.id })}
                        >
                          <Bell size={15} />
                          Lembrete
                        </button>
                      )}
                      {session?.session.closed
                        ? 'Evolução finalizada'
                        : a.status === 'present'
                          ? 'Evolução pendente'
                          : session
                            ? 'Em atendimento'
                            : null}
                    </div>
                    {source && (
                      <button
                        className="sch-link"
                        onClick={() => jump(source.date)}
                      >
                        <Repeat2 size={16} />
                        Falta de {prettyDate(source.date)}
                      </button>
                    )}
                    {replacement && (
                      <button
                        className="sch-link"
                        onClick={() => jump(replacement.date)}
                      >
                        <Repeat2 size={16} />
                        Reposição em {prettyDate(replacement.date)} às{' '}
                        {replacement.time}
                      </button>
                    )}
                  </div>
                  <div className="sch-inline sch-controls">
                    {reserved(a) &&
                      (!ready || a.date <= now || session?.session.closed) &&
                      (ready ? (
                        <button
                          className="sch-btn"
                          onClick={() => start(c.id, a.id)}
                        >
                          {session?.session.closed ? (
                            <ArrowUpRight size={16} />
                          ) : (
                            <Play size={15} />
                          )}
                          {session
                            ? session.session.closed
                              ? 'Ver evolução'
                              : 'Retomar sessão'
                            : 'Iniciar sessão'}
                        </button>
                      ) : (
                        <button
                          className="sch-btn"
                          onClick={() => select(c.id)}
                        >
                          <UserRound size={16} />
                          {!canAttend(c)
                            ? 'Ver ficha'
                            : c.consent
                              ? 'Definir metas'
                              : 'Registrar consentimento'}
                        </button>
                      ))}
                    {mustBook && (
                      <button className="sch-btn" onClick={() => reschedule(a)}>
                        <CalendarPlus size={16} />
                        Agendar reposição
                      </button>
                    )}
                    {canEdit && (
                      <button
                        aria-label={
                          'Atualizar presença de ' + c.name + ' às ' + a.time
                        }
                        title="Atualizar presença"
                        className="sch-btn sch-attend"
                        onClick={() => open({ kind: 'status', slot: a })}
                      >
                        <SlidersHorizontal size={16} />
                        Presença
                      </button>
                    )}
                  </div>
                </article>
              )
            })}
          </div>
        </div>
        <aside className="sch-aside">
          <div className="sch-summary">
            <div className="sch-row">
              <h2>Esta semana</h2>
              <CalendarDays size={21} />
            </div>
            <p>
              {prettyDate(monday).slice(0, 5)} a{' '}
              {prettyDate(sunday).slice(0, 5)}
            </p>
            <div className="sch-values">
              <div>
                <strong>{count('scheduled')}</strong>Agendadas
              </div>
              <div>
                <strong>{count('present')}</strong>Presenças
              </div>
              <div>
                <strong>
                  {count('missed') + count('justified') + count('replaced')}
                </strong>
                Faltas
              </div>
              <div>
                <strong>{count('cancelled')}</strong>Canceladas
              </div>
            </div>
            <div className="sch-inline">
              <Clock3 size={16} />
              Horário de São Paulo
            </div>
          </div>
          <section className="sch-pending">
            <div className="sch-row">
              <h2>Reposições</h2>
              <Repeat2 size={20} />
            </div>
            {!pending.length ? (
              <p>Não há faltas justificadas aguardando reposição.</p>
            ) : (
              <>
                <p>
                  Faltas justificadas sem novo horário, em todas as semanas.
                </p>
                {pending.map((a) => (
                  <button
                    key={a.id}
                    onClick={() => reschedule(a)}
                    className="sch-row"
                  >
                    <span>
                      {byChild.get(a.childId)?.name}
                      <small>
                        {prettyDate(a.date)} · {a.time}
                      </small>
                    </span>
                    <CalendarPlus size={19} aria-label="Agendar reposição" />
                  </button>
                ))}
              </>
            )}
          </section>
        </aside>
      </div>
      {panel?.kind === 'calendar' && calendar && (
        <Dialog title="Google Agenda" close={close} calendar={calendar}>
          <CalendarPanel calendar={calendar} data={data} />
        </Dialog>
      )}
      {panel?.kind === 'new' && (
        <BookingForm
          busy={busy}
          appointments={appointments}
          panel={panel}
          day={day}
          children={eligible}
          submit={submit}
          close={close}
        />
      )}
      {panel?.kind === 'reminder' && (
        <Dialog title="Lembrete de sessão" close={close}>
          {reminder &&
          reminderChild &&
          !sessions.has(reminder.id) &&
          canRemind(reminder, reminderChild, clock) ? (
            <Reminder
              key={reminder.id + reminder.date + reminder.time}
              slot={reminder}
              child={reminderChild}
              close={close}
            />
          ) : (
            <div className="sch-form">
              <p className="sch-alert" role="alert">
                Este horário não está mais disponível para lembrete.
              </p>
              <button className="sch-btn" type="button" onClick={close}>
                Voltar à agenda
              </button>
            </div>
          )}
        </Dialog>
      )}
      {panel?.kind === 'status' && (
        <StatusForm
          slot={panel.slot}
          child={byChild.get(panel.slot.childId)!}
          visit={sessions.get(panel.slot.id)}
          close={close}
          change={(next) =>
            apply(
              setAttendance(appointments, panel.slot.id, next),
              'Situação atualizada para ' +
                statusName[next].toLocaleLowerCase() +
                '.',
            )
          }
        />
      )}
    </section>
  )
}
