import { useEffect, useRef, useState } from 'react'
import {
  ArrowDownLeft,
  ArrowUpRight,
  CalendarDays,
  CalendarSync,
  CircleAlert,
  FlaskConical,
  Link2Off,
  LockKeyhole,
  RefreshCw,
} from 'lucide-react'
import { prettyDate, today, type Clinic } from './clinic.ts'
import { plusDays } from './scheduling.ts'
import type {
  CalendarController,
  CalendarLabel,
  CalendarRow,
  CalendarTime,
} from './calendarTypes.ts'
import './calendar-panel.css'

const actionText = {
  send: 'Criar no Google',
  update: 'Atualizar título no Google',
  remove: 'Cancelar no Google',
  move: 'Remarcar no consultório',
  cancel: 'Cancelar no consultório',
  conflict: 'Conflito',
}
const lastUpdate = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  dateStyle: 'short',
  timeStyle: 'short',
})
const format = (s: CalendarTime) =>
  prettyDate(s.date) + ' às ' + s.time + ' · ' + s.duration + ' min'

export function calendarState(calendar: CalendarController) {
  if (calendar.pending) return 'Aguarde…'
  if (calendar.error) return 'Revisar conexão'
  if (!calendar.demo && !calendar.configured) return 'Configurar'
  if (calendar.connected) return calendar.demo ? 'Simulação ativa' : 'Conectado'
  if (calendar.demo) return 'Simular'
  return calendar.configured ? 'Conectar' : 'Configurar'
}

function Review({
  calendar,
  data,
  label,
}: {
  calendar: CalendarController
  data: Clinic
  label: CalendarLabel
}) {
  const [checked, check] = useState(false)
  const { rows, unchanged } = calendar.preview!
  const conflicts = rows.filter((x) => x.action === 'conflict').length
  const changes = rows.length - conflicts
  const byChild = new Map(data.children.map((c) => [c.id, c.name]))
  const patients = new Map(
    data.appointments.map((a) => [a.id, byChild.get(a.childId)]),
  )
  return (
    <>
      <section
        className="gc-totals"
        aria-label="Resumo da conferência"
        role="status"
      >
        <span>
          <strong>{changes}</strong>{' '}
          {changes === 1 ? 'alteração' : 'alterações'}
        </span>
        <span>
          <strong>{conflicts}</strong>{' '}
          {conflicts === 1 ? 'conflito' : 'conflitos'}
        </span>
        <span>
          <strong>{unchanged}</strong> sem mudança
        </span>
      </section>
      <p>
        Título no Google <strong>“{label}”</strong>. Os nomes das crianças ficam
        no consultório.
      </p>
      {calendar.busy.length > 0 && (
        <details className="gc-occupied">
          <summary>
            {calendar.busy.length === 1
              ? '1 horário ocupado no Google'
              : calendar.busy.length + ' horários ocupados no Google'}
          </summary>
          <ul>
            {calendar.busy.map((item) => (
              <li key={item.date + item.time}>{format(item)}</li>
            ))}
          </ul>
        </details>
      )}
      {!!conflicts && (
        <p className="sch-alert">
          Os horários em conflito ficam de fora. Ajuste os horários e confira
          novamente.
        </p>
      )}
      {!rows.length && (
        <p>
          Nenhuma alteração nos atendimentos. Confirme para atualizar os
          horários ocupados e a preferência de título.
        </p>
      )}
      {!!rows.length && (
        <ul className="gc-changes">
          {rows.map((row: CalendarRow) => {
            const { action, appointmentId, local, remote } = row
            const inbound = action === 'move' || action === 'cancel'
            const Icon =
              action === 'conflict'
                ? CircleAlert
                : inbound
                  ? ArrowDownLeft
                  : ArrowUpRight
            return (
              <li key={appointmentId + action}>
                <span className={'gc-icon gc-' + action}>
                  <Icon size={18} />
                </span>
                <div>
                  <strong>{actionText[action]}</strong>
                  <p>
                    {patients.get(appointmentId) || 'Horário do consultório'}
                  </p>
                  <p>{format(local)}</p>
                  {action === 'move' && remote && (
                    <p className="gc-target">Para {format(remote)}</p>
                  )}
                  {action === 'conflict' && remote && (
                    <p>Google Agenda · {format(remote)}</p>
                  )}
                  {row.newLabel && (
                    <p>Atualizar o título no Google para “{row.newLabel}”.</p>
                  )}
                  {row.reason && <p className="gc-reason">{row.reason}</p>}
                </div>
              </li>
            )
          })}
        </ul>
      )}
      {!!changes && (
        <label className="sch-check">
          <input
            type="checkbox"
            checked={checked}
            disabled={calendar.pending}
            onChange={(e) => check(e.target.checked)}
          />
          Conferi as alterações nas duas agendas.
        </label>
      )}
      <div className="gc-actions">
        <button
          className="sch-btn"
          type="button"
          onClick={calendar.clear}
          disabled={calendar.pending}
        >
          Voltar
        </button>
        <button
          className="sch-btn sch-dark"
          type="button"
          disabled={calendar.pending || (changes > 0 && !checked)}
          onClick={calendar.apply}
        >
          <RefreshCw size={17} />
          Confirmar sincronização
        </button>
      </div>
    </>
  )
}

export default function CalendarPanel({
  calendar,
  data,
}: {
  calendar: CalendarController
  data: Clinic
}) {
  const {
    demo,
    configured,
    connected,
    pending,
    preview,
    error,
    notice,
    lastSync,
  } = calendar
  const [disconnecting, confirm] = useState(false)
  const [label, choose] = useState<CalendarLabel>(calendar.label)
  const top = useRef<HTMLDivElement>(null)
  useEffect(() => choose(calendar.label), [calendar.label])
  useEffect(() => {
    const dialog = top.current?.closest('dialog')
    if (dialog) dialog.scrollTop = 0
  }, [preview, connected, disconnecting, error, notice])
  const from = today()
  return (
    <div className="sch-form gc-panel" ref={top}>
      {error && (
        <p className="sch-alert" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="gc-message">
          {notice}
        </p>
      )}
      {demo && (
        <p className="gc-help">
          <FlaskConical size={18} />
          <span>
            Simulação local. Nenhuma informação será enviada ao Google.
          </span>
        </p>
      )}
      {pending && (
        <p role="status" className="gc-progress">
          Aguarde enquanto a agenda é atualizada…
        </p>
      )}
      {disconnecting && connected ? (
        <>
          <h3>Desconectar o Google Agenda?</h3>
          <p>
            Os eventos já enviados permanecem no Google. Os atendimentos
            continuam na agenda do consultório e os horários ocupados deixam de
            aparecer aqui.
          </p>
          <div className="gc-actions">
            <button
              type="button"
              className="sch-btn"
              disabled={pending}
              onClick={() => confirm(false)}
            >
              Voltar
            </button>
            <button
              type="button"
              className="sch-btn sch-dark"
              disabled={pending}
              onClick={() => {
                confirm(false)
                calendar.disconnect()
              }}
            >
              Confirmar desconexão
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="gc-intro">
            <CalendarDays size={23} />
            <div>
              <strong>Agenda principal · 30 dias</strong>
              <p>
                {prettyDate(from)} a {prettyDate(plusDays(from, 29))} · São
                Paulo
              </p>
              {connected && (
                <p>
                  {lastSync !== null
                    ? 'Última sincronização em ' + lastUpdate.format(lastSync)
                    : 'Primeira sincronização pendente'}
                </p>
              )}
            </div>
          </div>
          {!demo && !configured && !pending && (
            <p className="sch-note">
              Para ativar a conexão, configure o servidor local conforme o guia{' '}
              <strong>docs/google-agenda.md</strong>. A agenda do consultório
              continua disponível.
            </p>
          )}
          {!connected ? (
            <>
              <p>
                Confira os atendimentos antes de enviá-los. Remarcações e
                cancelamentos no Google também passam pela sua revisão.
              </p>
              <p className="gc-help">
                <LockKeyhole size={18} />
                <span>
                  Os eventos são privados e têm um título genérico, sem nomes ou
                  dados clínicos. Compromissos pessoais aparecem apenas como
                  horários ocupados.
                </span>
              </p>
              {(demo || configured) && (
                <button
                  className="sch-btn sch-dark"
                  type="button"
                  disabled={pending}
                  onClick={calendar.connect}
                >
                  <CalendarSync size={18} />
                  {demo ? 'Iniciar simulação' : 'Conectar Google Agenda'}
                </button>
              )}
            </>
          ) : preview ? (
            <Review
              key={preview.ticket}
              calendar={calendar}
              data={data}
              label={label}
            />
          ) : (
            <>
              <fieldset
                className="gc-options"
                disabled={pending || !configured}
              >
                <legend>Título dos eventos no Google</legend>
                <div>
                  {(['Ocupado', 'Atendimento'] as const).map((value) => (
                    <label key={value}>
                      <input
                        type="radio"
                        name="calendar-label"
                        value={value}
                        checked={value === label}
                        onChange={() => choose(value)}
                      />
                      {value}
                    </label>
                  ))}
                </div>
              </fieldset>
              <p className="gc-help">
                <LockKeyhole size={18} />
                <span>
                  Eventos privados, sem nomes ou dados clínicos. A sincronização
                  é manual. Você confere as duas agendas antes de confirmar.
                </span>
              </p>
              <button
                type="button"
                className="sch-btn sch-dark"
                disabled={pending || !configured}
                onClick={() => calendar.review(label)}
              >
                <CalendarSync size={18} />
                Conferir alterações
              </button>
              {demo && (
                <button
                  type="button"
                  className="sch-btn"
                  disabled={pending}
                  onClick={calendar.simulate}
                >
                  <FlaskConical size={18} />
                  Simular mudança no Google
                </button>
              )}
              <button
                type="button"
                className="sch-link gc-disconnect"
                disabled={pending}
                onClick={() => confirm(true)}
              >
                <Link2Off size={16} />
                Desconectar
              </button>
            </>
          )}
        </>
      )}
    </div>
  )
}
