import { upcomingReviews } from './carePlans'
import GardenArt from './GardenArt'
import {
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  FilePenLine,
  NotebookTabs,
  Home,
  Plus,
  UserRoundPlus,
} from 'lucide-react'
import { useState } from 'react'
import {
  age,
  canAttend,
  initials,
  prettyDate,
  today,
  type Clinic,
  type Visit,
} from './clinic'
import { percent, total } from './domain'
import {
  firstMonday,
  orderByDate,
  plusDays,
  reserved,
  statusName,
  until,
} from './scheduling'
const weekday = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom']
function Focus({
  v,
  data,
  go,
  open,
  activity,
}: {
  v: Visit
  data: Clinic
  go: () => void
  open: () => void
  activity?: () => void
}) {
  const child = data.children.find((c) => c.id === v.childId)!
  const { rows, active } = v.session
  const count = rows.reduce((a, r) => a + total(r), 0)
  const score = percent(rows[active])
  const turn = ((score ?? 0) * Math.PI) / 50
  return (
    <aside className="co-focus">
      <div className="spread">
        <span className="co-running">
          <i />
          Sessão em aberto
        </span>
        <button
          type="button"
          className="circle"
          aria-label={'Ver ficha de ' + child.name}
          onClick={open}
        >
          <ArrowUpRight size={19} />
        </button>
      </div>
      <div className="co-focus-heading">
        <div>
          <h2>{child.name}</h2>
          <p>
            {age(child.birth)} · {prettyDate(v.date)}
          </p>
        </div>
        <GardenArt />
      </div>
      <div className="co-meter">
        <svg viewBox="0 0 220 220" aria-hidden>
          <circle
            cx={110}
            cy={110}
            r={103}
            stroke="var(--track)"
            fill="none"
            strokeWidth={2}
          />
          <circle
            cx={110}
            cy={110}
            r={103}
            stroke="var(--ink)"
            fill="none"
            strokeWidth={3}
            transform="rotate(-90 110 110)"
            pathLength={100}
            strokeDasharray={(score || 0) + ' 100'}
            strokeLinecap="round"
          />
          <circle
            cx={110 + 103 * Math.sin(turn)}
            cy={110 - 103 * Math.cos(turn)}
            r={5}
            fill="white"
            stroke="var(--ink)"
            strokeWidth={2}
          />
          <circle
            cx={110}
            cy={110}
            r={90}
            stroke="#ffffffbc"
            fill="none"
            strokeDasharray="2 4"
          />
        </svg>
        <div>
          <span>{v.goals[active].name}</span>
          <b>{score === null ? '—' : score + '%'}</b>
          <span>{score === null ? 'Sem tentativas' : 'Acertos sem apoio'}</span>
        </div>
      </div>
      <div className="co-summary">
        <div>
          <b>{count}</b>Tentativas
        </div>
        <div>
          <b>{rows.length}</b>Metas
        </div>
      </div>
      <button className="action dark" onClick={go}>
        Retomar sessão
        <ArrowRight size={18} />
      </button>
      {activity && child.consent && (
        <button className="co-activity" onClick={activity}>
          <Home size={18} />
          Atividade para casa
        </button>
      )}
    </aside>
  )
}
type Props = {
  data: Clinic
  agenda: (date: string) => void
  select: (id: string | null, create?: boolean) => void
  start: (id: string, slot: string) => void
  resume: (id: string) => void
  seed: () => void
  openPlan?: (id: string) => void
  openFamily?: (id: string) => void
}
export default function Today({
  data,
  agenda,
  select,
  start,
  resume,
  seed,
  openPlan,
  openFamily,
}: Props) {
  const now = today()
  const [date, setDate] = useState(now)
  const monday = firstMonday(date)
  const days = weekday.map((label, i) => ({ label, iso: plusDays(monday, i) }))
  const { appointments, visits, children } = data
  const rows = appointments.filter((x) => x.date === date).sort(orderByDate)
  const child = (id: string) => children.find((c) => c.id === id)!
  const bySlot = (id: string) => visits.find((v) => v.appointmentId === id)
  const drafts = visits.filter((v) => !v.session.closed).reverse()
  const focus = drafts.find((v) => child(v.childId).consent)
  const pending = appointments.filter(
    (a) => a.status === 'present' && !bySlot(a.id),
  )
  const reviews = upcomingReviews(data, now)
  const waiting = children.filter((c) => canAttend(c) && !c.consent)
  const issues =
    waiting.length +
    pending.length +
    drafts.filter((v) => v.id !== focus?.id && child(v.childId).consent).length
  const longDate = new Date(date + 'T12:00Z').toLocaleDateString('pt-BR', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  })
  if (!children.length)
    return (
      <section className="co-welcome">
        <h1>Hoje</h1>
        <div>
          <h2>Seu primeiro atendimento</h2>
          <p>
            Cadastre uma criança e suas metas ou explore o consultório com
            quatro fichas fictícias.
          </p>
          <div className="co-actions">
            <button className="action dark" onClick={() => select(null, true)}>
              <UserRoundPlus size={19} /> Cadastrar criança
            </button>
            <button className="action light" onClick={seed}>
              Usar exemplo fictício <ArrowRight size={18} />
            </button>
          </div>
        </div>
      </section>
    )
  return (
    <div className="co-today">
      <div className="co-titles">
        <div>
          <h1>{date === now ? 'Hoje' : 'Agenda do dia'}</h1>
          <p>{longDate}</p>
        </div>
        <button className="action dark" onClick={() => select(null, true)}>
          <Plus size={18} />
          Nova criança
        </button>
      </div>
      <div className="co-columns">
        <div>
          <section className="co-calendar">
            <div className="spread">
              <h2>Atendimentos</h2>
              <button className="co-link" onClick={() => agenda(date)}>
                <CalendarDays size={17} />
                Abrir agenda
                <ChevronRight size={16} />
              </button>
            </div>
            <div className="co-days">
              <button
                aria-label="Semana anterior"
                onClick={() => setDate(plusDays(date, -7))}
              >
                <ChevronLeft size={19} />
              </button>
              {days.map(({ iso, label }) => (
                <button
                  key={iso}
                  aria-label={prettyDate(iso)}
                  aria-pressed={iso === date}
                  aria-current={iso === now ? 'date' : undefined}
                  onClick={() => setDate(iso)}
                >
                  <span>{label}</span>
                  <strong>{iso.slice(-2)}</strong>
                  {appointments.some((a) => a.date === iso && reserved(a)) && (
                    <i />
                  )}
                </button>
              ))}
              <button
                aria-label="Próxima semana"
                onClick={() => setDate(plusDays(date, 7))}
              >
                <ChevronRight size={19} />
              </button>
            </div>
            {rows.length === 0 && (
              <div className="co-nothing">
                <p>Nenhum horário para este dia.</p>
                <button className="action light" onClick={() => agenda(date)}>
                  Agendar atendimento
                </button>
              </div>
            )}
            {rows.map((a) => {
              const c = child(a.childId),
                v = bySlot(a.id)
              const ready =
                canAttend(c) &&
                c.consent &&
                (v || c.goals.some((g) => g.status === 'active'))
              const state = !reserved(a)
                ? statusName[a.status]
                : v?.session.closed
                  ? 'Finalizada'
                  : !c.consent
                    ? 'Sem consentimento'
                    : !ready
                      ? 'Sem metas'
                      : v
                        ? 'Em andamento'
                        : a.status === 'present'
                          ? 'Evolução pendente'
                          : a.replacementFor
                            ? 'Reposição'
                            : 'Agendada'
              return (
                <div className="co-slot" key={a.id}>
                  <div className="co-time">
                    {a.time}
                    <small>{until(a)}</small>
                  </div>
                  <button className="co-who" onClick={() => select(c.id)}>
                    <span className="avatar kid">{initials(c.name)}</span>
                    <span>
                      {c.name}
                      <small>
                        {age(c.birth)} · {a.duration} min
                      </small>
                    </span>
                  </button>
                  <span
                    className={
                      'co-state' +
                      (!ready && reserved(a)
                        ? ' attention'
                        : v
                          ? ' underway'
                          : '')
                    }
                  >
                    {state}
                  </span>
                  <button
                    className="co-link"
                    aria-label={
                      (!reserved(a)
                        ? 'Abrir horário'
                        : !ready
                          ? 'Ver ficha'
                          : v?.session.closed
                            ? 'Ver evolução'
                            : v
                              ? 'Retomar sessão'
                              : 'Iniciar sessão') +
                      ' de ' +
                      c.name
                    }
                    onClick={() =>
                      !reserved(a)
                        ? agenda(date)
                        : !ready
                          ? select(c.id)
                          : start(c.id, a.id)
                    }
                  >
                    {!reserved(a)
                      ? 'Agenda'
                      : !ready
                        ? 'Ficha'
                        : v?.session.closed
                          ? 'Ver evolução'
                          : v
                            ? 'Retomar'
                            : 'Iniciar'}{' '}
                    <ArrowUpRight size={17} />
                  </button>
                </div>
              )
            })}
            {date !== now && (
              <button className="co-link" onClick={() => setDate(now)}>
                Voltar para hoje
              </button>
            )}
          </section>
          {openPlan && reviews.length > 0 && date === now && (
            <section className="co-pending cp-due">
              <h2>
                Revisões de planos <span>{reviews.length}</span>
              </h2>
              {reviews.map((plan) => {
                const name = child(plan.childId).name
                const label =
                  plan.reviewOn === now
                    ? 'Hoje'
                    : plan.reviewOn < now
                      ? 'Em atraso · ' + prettyDate(plan.reviewOn)
                      : prettyDate(plan.reviewOn)
                return (
                  <button
                    key={plan.id}
                    onClick={() => openPlan(plan.childId)}
                    aria-label={
                      'Abrir plano de ' +
                      name +
                      ' · Revisão ' +
                      label.toLowerCase()
                    }
                  >
                    <NotebookTabs size={19} />
                    <span>{name}</span>
                    <strong
                      className={plan.reviewOn <= now ? 'cp-attention' : ''}
                    >
                      {label}
                    </strong>
                    <ChevronRight size={18} />
                  </button>
                )
              })}
            </section>
          )}
          {issues > 0 && (
            <section className="co-pending">
              <h2>
                Pendências <span>{issues}</span>
              </h2>
              {drafts
                .filter((v) => v.id !== focus?.id && child(v.childId).consent)
                .map((v) => (
                  <button key={v.id} onClick={() => resume(v.id)}>
                    <FilePenLine size={18} />
                    <span>
                      {child(v.childId).name} · Continuar evolução de{' '}
                      {prettyDate(v.date)}
                    </span>
                    <ChevronRight size={18} />
                  </button>
                ))}
              {pending.map((a) => (
                <button key={a.id} onClick={() => start(a.childId, a.id)}>
                  <FilePenLine size={18} />
                  <span>
                    {child(a.childId).name} · Registrar evolução de{' '}
                    {prettyDate(a.date)} às {a.time}
                  </span>
                  <ChevronRight size={18} />
                </button>
              ))}
              {waiting.map((c) => (
                <button key={c.id} onClick={() => select(c.id)}>
                  <CircleAlert size={18} />
                  <span>{c.name} · Registrar consentimento</span>
                  <ChevronRight size={18} />
                </button>
              ))}
            </section>
          )}
        </div>
        {focus ? (
          <Focus
            v={focus}
            data={data}
            open={() => select(focus.childId)}
            go={() => resume(focus.id)}
            activity={openFamily ? () => openFamily(focus.id) : undefined}
          />
        ) : (
          <aside className="co-focus co-clear">
            <GardenArt />
            <h2>Nenhuma sessão em aberto</h2>
            <p>
              Inicie um atendimento pela agenda ou escolha a ficha para atender
              sem horário marcado.
            </p>
            <button className="action dark" onClick={() => select(null)}>
              Ver crianças <ArrowRight size={18} />
            </button>
          </aside>
        )}
      </div>
    </div>
  )
}
