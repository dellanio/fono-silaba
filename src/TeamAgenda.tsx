import { useEffect, useId, useRef, useState } from 'react'
import {
  CalendarClock,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  FileText,
  Play,
  Plus,
  Repeat2,
  SlidersHorizontal,
  UserRound,
  X,
} from 'lucide-react'
import { prettyDate, today } from './clinic'
import {
  orderByDate,
  plusDays,
  reserved,
  statusName,
  suggestTime,
  until,
} from './scheduling'
import type { Provider, TeamBoard, TeamCommand, TeamSlot } from './team'
import './agenda.css'
import './team-agenda.css'

type Props = {
  board: TeamBoard
  busy: boolean
  run: (command: TeamCommand) => Promise<void>
  attend: (slot: TeamSlot) => void
}
type Status = TeamSlot['status']
type ScheduleCommand = Exclude<TeamCommand, { kind: 'session' }>
type Action =
  | { kind: 'book' }
  | { kind: 'move' | 'status' | 'replacement'; slot: TeamSlot }
type Panel = Action & { revision: number }
const minDate = '1900-01-01'
const maxDate = '9998-12-31'
const formatDay = new Intl.DateTimeFormat('pt-BR', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  timeZone: 'UTC',
})
const titles = {
  book: 'Novo horário',
  move: 'Remarcar horário',
  replacement: 'Agendar reposição',
  status: 'Atualizar presença',
}

function providerLabel(provider: Provider) {
  return [
    provider.name,
    provider.crfa && 'CRFa ' + provider.crfa,
    !provider.active && 'Inativo',
  ]
    .filter(Boolean)
    .join(' · ')
}

function optionsFor(slot: TeamSlot, active: boolean): Status[] {
  if (!slot.childActive || slot.visit !== 'none') return []
  if (slot.status === 'scheduled')
    return active && slot.date <= today()
      ? ['present', 'missed', 'justified', 'cancelled']
      : ['missed', 'justified', 'cancelled']
  if (slot.status === 'missed')
    return active ? ['justified', 'scheduled'] : ['justified']
  if (slot.status === 'justified' && !slot.linked)
    return active ? ['missed', 'scheduled'] : ['missed']
  return []
}

export function replacementBooking(
  slot: TeamSlot,
  timing: Pick<TeamSlot, 'date' | 'time' | 'duration'>,
) {
  return {
    ...timing,
    kind: 'book' as const,
    providerId: slot.providerId,
    childId: slot.childId,
    replacementFor: slot.id,
    weeks: 1,
  }
}

export function ScheduleEditor({
  board,
  panel,
  day,
  provider,
  busy,
  submit,
  close,
}: {
  board: TeamBoard
  panel: Panel
  day: string
  provider: string
  busy: boolean
  submit: (command: ScheduleCommand) => Promise<void>
  close: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  const slot = panel.kind === 'book' ? null : panel.slot
  const available = board.providers.filter((p) => p.active)
  const [providerId, chooseProvider] = useState(
    slot?.providerId ??
      (available.some((p) => p.id === provider)
        ? provider
        : available.length === 1
          ? available[0].id
          : ''),
  )
  const [childId, chooseChild] = useState(slot?.childId ?? '')
  const [status, setStatus] = useState<Status | ''>('')
  const absence = panel.kind === 'replacement' ? panel.slot : null
  const [date, setDate] = useState(() => {
    if (!absence) return slot?.date ?? day
    if (absence.date < today()) return today()
    return absence.date === maxDate ? maxDate : plusDays(absence.date, 1)
  })
  const [duration, setDuration] = useState(String(slot?.duration ?? 45))
  const [manualTime, setTime] = useState<string | null>(
    absence ? null : (slot?.time ?? null),
  )
  const [repeat, setRepeat] = useState(false)
  const [count, setCount] = useState('4')
  const [error, warn] = useState('')
  const [saving, setSaving] = useState(false)
  const blocked = busy || saving
  const stale = board.revision !== panel.revision
  const weeks = repeat ? Number(count) : 1
  const time =
    manualTime ??
    suggestTime(
      board.slots.filter(
        (a) => a.providerId === providerId || a.childId === childId,
      ),
      date,
      Number(duration),
      weeks,
      absence?.time,
    )
  const hasRange =
    repeat &&
    date.length === 10 &&
    date >= minDate &&
    date <= maxDate &&
    Number.isInteger(weeks) &&
    weeks >= 2 &&
    weeks <= 52
  const action =
    panel.kind === 'book'
      ? hasRange
        ? 'Agendar ' + weeks + ' horários'
        : 'Agendar'
      : absence
        ? 'Confirmar reposição'
        : panel.kind === 'move'
          ? 'Confirmar remarcação'
          : status === 'cancelled'
            ? 'Confirmar cancelamento'
            : 'Salvar situação'
  const sorted = [...board.children].sort((a, b) =>
    a.name.localeCompare(b.name, 'pt-BR'),
  )
  const sameName = new Set(
    sorted
      .filter((child, i) => sorted[i - 1]?.name === child.name)
      .map((c) => c.name),
  )

  async function save() {
    if (stale || blocked) return
    const next = { date, time, duration: Number(duration) }
    let command: ScheduleCommand
    if (panel.kind === 'status') {
      if (!status || (status === 'present' && panel.slot.date > today())) return
      command = { kind: 'status', id: panel.slot.id, status }
    } else if (panel.kind === 'move') {
      command = { kind: 'move', id: panel.slot.id, ...next }
    } else if (absence) command = replacementBooking(absence, next)
    else command = { kind: 'book', providerId, childId, weeks, ...next }
    warn('')
    setSaving(true)
    try {
      await submit(command)
    } catch (e) {
      setSaving(false)
      warn(e instanceof Error ? e.message : 'Confira os dados do horário.')
    }
  }
  return (
    <dialog
      className="sch-dialog ta-dialog"
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault()
        if (!blocked) close()
      }}
    >
      <div className="sch-row">
        <h2 id={titleId}>{titles[panel.kind]}</h2>
        <button
          type="button"
          className="sch-icon"
          aria-label="Fechar"
          onClick={close}
          disabled={blocked}
        >
          <X size={18} aria-hidden />
        </button>
      </div>
      <form
        className="sch-form"
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
        onChange={() => warn('')}
      >
        {slot ? (
          <div className="sch-contact">
            <strong>{slot.childName}</strong> · {slot.providerName}
            <p>
              {prettyDate(slot.date)} · {slot.time} às {until(slot)}
            </p>
          </div>
        ) : (
          <>
            <label>
              Profissional
              <select
                required
                value={providerId}
                onChange={(e) => chooseProvider(e.target.value)}
                disabled={blocked}
              >
                <option value="">Escolha o profissional</option>
                {available.map((p) => (
                  <option key={p.id} value={p.id}>
                    {providerLabel(p)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Criança
              <select
                required
                value={childId}
                onChange={(e) => chooseChild(e.target.value)}
                disabled={blocked}
              >
                <option value="">Escolha a criança</option>
                {sorted.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                    {sameName.has(c.name) && ' · ' + c.id.slice(0, 6)}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
        {panel.kind === 'status' ? (
          <>
            <label>
              Situação deste horário
              <select
                required
                value={status}
                onChange={(e) => setStatus(e.target.value as Status)}
                disabled={blocked}
              >
                <option value="">Escolha a nova situação</option>
                {optionsFor(
                  panel.slot,
                  available.some((p) => p.id === providerId),
                ).map((key) => (
                  <option key={key} value={key}>
                    {statusName[key]}
                  </option>
                ))}
              </select>
            </label>
            {status === 'present' && (
              <p className="sch-note">
                A presença será definitiva. A evolução ficará pendente até a
                conclusão da sessão.
              </p>
            )}
            {status === 'cancelled' && (
              <p className="sch-note">
                O cancelamento é definitivo e vale apenas para este horário.
              </p>
            )}
          </>
        ) : (
          <>
            {absence ? (
              <p className="sch-note">
                Escolha um horário posterior à falta justificada com o mesmo
                profissional.
              </p>
            ) : (
              slot && (
                <p className="sch-note">
                  O horário anterior será cancelado ao salvar a nova reserva.
                </p>
              )
            )}
            <label>
              Data
              <input
                type="date"
                required
                min={absence?.date ?? minDate}
                max={maxDate}
                value={date}
                onChange={(e) => setDate(e.target.value)}
                disabled={blocked}
              />
            </label>
            <div className="sch-pair">
              <label>
                Início
                <input
                  type="time"
                  required
                  value={time}
                  onChange={(e) => setTime(e.target.value)}
                  disabled={blocked}
                />
              </label>
              <label>
                Duração (min)
                <input
                  type="number"
                  required
                  min={1}
                  max={720}
                  value={duration}
                  onChange={(e) => setDuration(e.target.value)}
                  disabled={blocked}
                />
              </label>
            </div>
            {!slot && (
              <label className="sch-check">
                <input
                  type="checkbox"
                  checked={repeat}
                  onChange={(e) => setRepeat(e.target.checked)}
                  disabled={blocked}
                />
                Repetir toda semana
              </label>
            )}
            {repeat && (
              <label>
                Semanas, incluindo a primeira
                <input
                  type="number"
                  required
                  min={2}
                  max={52}
                  value={count}
                  onChange={(e) => setCount(e.target.value)}
                  disabled={blocked}
                />
              </label>
            )}
            {hasRange && (
              <p className="sch-note">
                {weeks} horários de {prettyDate(date)} até{' '}
                {prettyDate(plusDays(date, 7 * (weeks - 1)))}.
              </p>
            )}
          </>
        )}
        {(error || stale) && (
          <p className="sch-alert" role="alert">
            {stale
              ? 'A agenda mudou. Feche esta janela e confira os horários atuais.'
              : error}
          </p>
        )}
        <button
          className="sch-btn sch-dark"
          type="submit"
          disabled={blocked || stale || (panel.kind === 'status' && !status)}
        >
          <Check size={17} aria-hidden />
          {saving ? 'Salvando…' : action}
        </button>
      </form>
    </dialog>
  )
}

export default function TeamAgenda({ board, busy, run, attend }: Props) {
  const [day, setDay] = useState(today)
  const [dateDraft, editDate] = useState<string | null>(null)
  const [provider, setProvider] = useState('')
  const [panel, show] = useState<Panel | null>(null)
  const [message, notify] = useState('')
  const professional = board.role === 'professional'
  const enabled =
    board.providers.some((p) => p.active) && !!board.children.length
  const selected = board.providers.find((p) => p.id === provider)
  const filtered = selected
    ? board.slots.filter((a) => a.providerId === selected.id)
    : board.slots
  const rows = filtered.filter((a) => a.date === day).sort(orderByDate)
  const upcoming = rows.length
    ? null
    : filtered.filter((a) => a.date > day && reserved(a)).sort(orderByDate)[0]
  const count = rows.filter(reserved).length
  const bookedReplacements = new Set(
    filtered.filter(reserved).map((a) => a.replacementFor),
  )
  const jump = (date: string) => {
    if (date.length === 10 && date >= minDate && date <= maxDate) {
      setDay(date)
      notify('')
    }
  }
  function open(action: Action) {
    show({ ...action, revision: board.revision })
    notify('')
  }
  async function submit(command: ScheduleCommand) {
    await run(command)
    if (command.kind !== 'status') setDay(command.date)
    if (command.kind === 'book' && selected) setProvider(command.providerId)
    notify(
      command.kind === 'book'
        ? command.weeks === 1
          ? 'Horário agendado.'
          : command.weeks + ' horários agendados.'
        : command.kind === 'move'
          ? 'Horário remarcado.'
          : 'Situação atualizada para ' +
            statusName[command.status].toLocaleLowerCase('pt-BR') +
            '.',
    )
    show(null)
  }
  return (
    <section className="sch-page ta-agenda" aria-label="Agenda da equipe">
      <div className="ta-bar">
        <div className="ta-date">
          <button
            type="button"
            className="sch-icon"
            aria-label="Dia anterior"
            disabled={day === minDate}
            onClick={() => jump(plusDays(day, -1))}
          >
            <ChevronLeft size={19} aria-hidden />
          </button>
          <input
            type="date"
            aria-label="Data da agenda"
            value={dateDraft ?? day}
            min={minDate}
            max={maxDate}
            onChange={(e) => {
              editDate(e.target.value)
              jump(e.target.value)
            }}
            onBlur={() => editDate(null)}
          />
          <button
            type="button"
            className="sch-icon"
            aria-label="Próximo dia"
            disabled={day === maxDate}
            onClick={() => jump(plusDays(day, 1))}
          >
            <ChevronRight size={19} aria-hidden />
          </button>
          <button
            className="sch-btn"
            type="button"
            onClick={() => jump(today())}
          >
            Hoje
          </button>
        </div>
        {!professional && (
          <label className="ta-filter">
            <UserRound size={17} aria-hidden />
            <select
              aria-label="Filtrar por profissional"
              value={selected?.id ?? ''}
              onChange={(e) => {
                setProvider(e.target.value)
                notify('')
              }}
            >
              <option value="">Todos os profissionais</option>
              {board.providers.map((p) => (
                <option key={p.id} value={p.id}>
                  {providerLabel(p)}
                </option>
              ))}
            </select>
          </label>
        )}
        {!professional && enabled && (
          <button
            type="button"
            className="sch-btn sch-dark"
            onClick={() => open({ kind: 'book' })}
            aria-haspopup="dialog"
            disabled={busy}
          >
            <Plus size={18} aria-hidden />
            Novo horário
          </button>
        )}
      </div>
      <div className="ta-day">
        <div className="sch-row" aria-live="polite">
          <h2>{formatDay.format(new Date(day + 'T12:00Z'))}</h2>
          <p>
            {count === 1
              ? '1 horário reservado'
              : count + ' horários reservados'}
          </p>
        </div>
        {message && (
          <p className="sch-saved" role="status">
            <Check size={16} aria-hidden />
            {message}
          </p>
        )}
        {!rows.length && (
          <div className="sch-empty">
            <CalendarDays size={34} aria-hidden />
            <h3>Nenhum horário neste dia</h3>
            {upcoming ? (
              <button
                type="button"
                className="sch-btn"
                onClick={() => jump(upcoming.date)}
              >
                <CalendarClock size={18} aria-hidden />
                Próximo atendimento · {prettyDate(upcoming.date)}
              </button>
            ) : (
              <p>
                {professional
                  ? 'Seus horários aparecerão quando a equipe fizer a reserva.'
                  : !enabled
                    ? 'O consultório precisa de uma ficha ativa para agendar.'
                    : 'Escolha outro dia ou reserve um novo horário.'}
              </p>
            )}
          </div>
        )}
        {rows.map((slot) => {
          const provider = board.providers.find((p) => p.id === slot.providerId)
          const active = !!provider?.active
          const canEdit = optionsFor(slot, active).length > 0
          const canMove = canEdit && active && slot.status === 'scheduled'
          const canReplace =
            !professional &&
            active &&
            slot.childActive &&
            slot.visit === 'none' &&
            slot.status === 'justified' &&
            !slot.replacementFor &&
            !bookedReplacements.has(slot.id)
          const canOpen =
            (professional || board.role === 'owner') && slot.canAttend
          const action =
            board.role === 'owner'
              ? 'Resolver pendência'
              : slot.visit === 'none'
                ? 'Atender'
                : slot.visit === 'draft'
                  ? 'Retomar sessão'
                  : 'Ver sessão'
          const context =
            slot.childName + ' às ' + slot.time + ' com ' + slot.providerName
          return (
            <article className="ta-slot" key={slot.id}>
              <div className="sch-time">
                <time dateTime={slot.date + 'T' + slot.time}>{slot.time}</time>
                <small>até {until(slot)}</small>
              </div>
              <div className="ta-person">
                <h3>{slot.childName}</h3>
                <p>
                  {slot.providerName}
                  {!active && ' · Inativo'}
                </p>
              </div>
              <div className="sch-tags">
                <span className={'sch-status sch-' + slot.status}>
                  {statusName[slot.status]}
                </span>
                {slot.replacementFor && <span>Reposição</span>}
                {!slot.childActive && <span>Ficha inativa</span>}
                {slot.visit === 'draft' && <span>Em andamento</span>}
                {professional &&
                  !canOpen &&
                  slot.childActive &&
                  reserved(slot) &&
                  slot.visit === 'none' && (
                    <span>
                      {slot.date > today()
                        ? 'Data futura'
                        : 'Confira a ficha com a titular'}
                    </span>
                  )}
              </div>
              {(canEdit || canOpen || canReplace) && (
                <div className="ta-actions">
                  {canReplace && (
                    <button
                      type="button"
                      className="sch-btn ta-replace"
                      aria-haspopup="dialog"
                      disabled={busy}
                      onClick={() => open({ kind: 'replacement', slot })}
                      aria-label={'Agendar reposição de ' + context}
                    >
                      <Repeat2 size={16} aria-hidden />
                      Agendar reposição
                    </button>
                  )}
                  {canMove && (
                    <button
                      type="button"
                      className="sch-link"
                      aria-haspopup="dialog"
                      disabled={busy}
                      onClick={() => open({ kind: 'move', slot })}
                      aria-label={'Remarcar ' + context}
                    >
                      <CalendarClock size={16} aria-hidden />
                      Remarcar
                    </button>
                  )}
                  {canEdit && (
                    <button
                      type="button"
                      className="sch-btn sch-attend"
                      aria-haspopup="dialog"
                      disabled={busy}
                      onClick={() => open({ kind: 'status', slot })}
                      aria-label={'Atualizar presença de ' + context}
                    >
                      <SlidersHorizontal size={16} aria-hidden />
                      Presença
                    </button>
                  )}
                  {canOpen && (
                    <button
                      type="button"
                      className="sch-btn sch-dark"
                      disabled={busy}
                      onClick={() => attend(slot)}
                      aria-label={action + ' · ' + context}
                    >
                      {slot.visit === 'closed' ? (
                        <FileText size={16} aria-hidden />
                      ) : (
                        <Play size={16} aria-hidden />
                      )}
                      {action}
                    </button>
                  )}
                </div>
              )}
            </article>
          )
        })}
      </div>
      {panel && (
        <ScheduleEditor
          board={board}
          panel={panel}
          provider={selected?.id ?? ''}
          day={day}
          busy={busy}
          close={() => show(null)}
          submit={submit}
        />
      )}
    </section>
  )
}
