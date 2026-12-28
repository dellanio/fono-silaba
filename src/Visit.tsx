import {
  type Clinic,
  type Visit,
  age,
  prettyDate,
  initials,
  primaryGuardian,
  visitSeries,
  today,
} from './clinic'
import {
  useState,
  useEffect,
  useRef,
  type ReactNode,
  type Dispatch,
  type SetStateAction,
} from 'react'
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  BookOpenCheck,
  Bell,
  Check,
  ChevronDown,
  ChevronRight,
  Clock3,
  FileText,
  History,
  Home,
  LayoutGrid,
  Minus,
  NotebookPen,
  PanelRightOpen,
  Pencil,
  Printer,
  Search,
  SlidersHorizontal,
  Target,
  Undo2,
  User,
  Users,
  X,
} from 'lucide-react'
import {
  availablePlans,
  ledger,
  planLabel,
  planNumber,
  choiceLabel,
  remaining,
} from './billing'
import { plansFor } from './carePlans'
import { total, percent, summary, type Entry } from './domain'
import { labels, finish, revise, record, undo, type Session } from './session'
import { Gauge, icons, Trend } from './graphs'
import './index.css'
import Family from './Family'
import type { Sharing } from './useSharing'
import { activitiesFor, summaryDraft } from './portal'
import { activeAccesses, visitFeedback } from './recipients'
import './app.css'

type Screen = 'session' | 'review' | 'family'
type Overlay =
  | 'patient'
  | 'settings'
  | 'activity'
  | 'counts'
  | 'trend'
  | 'minus'
  | 'search'
  | 'notifications'
  | 'history'
  | 'edit'
function IconButton({
  label,
  onClick,
  children,
  style = '',
}: {
  label: string
  onClick: () => void
  children: ReactNode
  style?: string
}) {
  return (
    <button
      type="button"
      className={'circle ' + style}
      onClick={onClick}
      title={label}
      aria-label={label}
    >
      {children}
    </button>
  )
}
function Modal({
  title,
  children,
  close,
}: {
  title: string
  children: ReactNode
  close: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current!
    d.showModal()
    return () => d.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className="popup"
      onCancel={close}
      aria-labelledby="dlgtitle"
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="pop-inner">
        <div className="spread">
          <h2 id="dlgtitle">{title}</h2>
          <IconButton label="Fechar" onClick={close}>
            <X size={20} />
          </IconButton>
        </div>
        {children}
      </div>
    </dialog>
  )
}
const fields = {
  activity: 'Atividade da sessão',
  observation: 'Resposta da criança',
  guidance: 'Orientações aos responsáveis',
  next: 'Próxima sessão',
}
function EditNote({
  s,
  set,
  short = false,
}: {
  s: Session
  set: Dispatch<SetStateAction<Session>>
  short?: boolean
}) {
  return (
    <div className="note-fields">
      {(Object.keys(fields) as (keyof typeof fields)[])
        .slice(0, short ? 2 : 4)
        .map((key) => (
          <label key={key}>
            {fields[key]}
            <textarea
              rows={short ? 3 : 2}
              maxLength={1800}
              readOnly={!!s.closed}
              value={s.note[key]}
              onChange={(e) => {
                const text = e.target.value
                set((v) => ({ ...v, note: { ...v.note, [key]: text } }))
              }}
              placeholder="Escreva aqui…"
            />
          </label>
        ))}
    </div>
  )
}
export default function VisitView({
  data,
  visit,
  saveVisit,
  onSaveTemplates,
  sharing,
  familyFrom,
  openFinance,
  openReports,
  leave,
  patient,
  saveText,
  saving,
}: {
  data: Clinic
  visit: Visit
  saveVisit: (visit: Visit, planId?: string) => void
  onSaveTemplates?: (
    templates: NonNullable<Clinic['activityTemplates']>,
  ) => void
  sharing?: Sharing
  familyFrom?: 'today' | 'child'
  openFinance?: () => void
  openReports?: () => void
  leave: () => void
  patient: () => void
  saveText: string
  saving: boolean
}) {
  const { session: s, family } = visit
  const channels = activeAccesses(sharing?.links ?? [], visit.id)
  const feedback = visitFeedback(visit, sharing?.links ?? [])
  const book = ledger(data)
  const options = availablePlans(data, visit)
  const [planId, choosePlan] = useState(() =>
    options.length === 1 ? options[0].id : '',
  )
  const linked = book.allocations.find((a) => a.visitId === visit.id)
  const billed = book.plans.find((p) => p.id === linked?.planId)
  const selected = options.find((p) => p.id === planId)
  const { profile } = data
  const child = data.children.find((c) => c.id === visit.childId)!
  const startTime = data.appointments.find(
    (a) => a.id === visit.appointmentId,
  )?.time
  const dateLabel =
    prettyDate(visit.date).slice(0, 5) + (startTime ? ' · ' + startTime : '')
  const names = visit.goals.map((g) => g.name)
  const first = child.name.trim().split(/\s+/)[0]
  const set: Dispatch<SetStateAction<Session>> = (value) => {
    const session = typeof value === 'function' ? value(s) : value
    if (s !== session) saveVisit({ ...visit, session })
  }
  const history = visitSeries(data, visit, s.active)
  const values = history.map((v) => v.rate)
  const dates = [
    ...history.map((v) => prettyDate(v.date).slice(0, 5)),
    prettyDate(visit.date).slice(0, 5),
  ]
  const [screen, show] = useState<Screen>(
    familyFrom ? 'family' : s.closed ? 'review' : 'session',
  )
  const [overlay, open] = useState<Overlay | null>(null)
  const [hidden, hide] = useState(false)
  const [reason, changeReason] = useState('')
  const [q, query] = useState('')
  const [filter, select] = useState(3)
  const [unread, notify] = useState(true)
  const a = s.active,
    row = s.rows[a],
    n = total(row),
    pct = percent(row)
  const sums = [0, 1, 2].map((c) => s.rows.reduce((v, r) => v + r[c], 0))
  const all = sums.reduce((v, b) => v + b, 0)
  const last = s.log.at(-1)
  const go = (view: Screen) => {
    open(null)
    show(view)
    window.scrollTo(0, 0)
  }
  const close = () => open(null)
  const choose = (i: number) => set((v) => ({ ...v, active: i }))
  const add = (goal: number, category: number, delta: Entry['delta'] = 1) =>
    set((v) => record(v, { goal, category, delta }))
  const detail = (i = 3) => {
    select(i)
    open('counts')
  }
  const status = s.closed ? 'Finalizada' : 'Em andamento'
  useEffect(() => {
    const listen = (e: KeyboardEvent) => {
      if (overlay || screen !== 'session' || s.closed || e.altKey || e.repeat)
        return
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        set(undo)
        return
      }
      if (e.ctrlKey || e.metaKey) return
      if (['1', '2', '3'].includes(e.key)) {
        e.preventDefault()
        add(a, Number(e.key) - 1)
      }
    }
    window.addEventListener('keydown', listen)
    return () => window.removeEventListener('keydown', listen)
  }, [a, screen, overlay, s])
  const summaryText = summary(names, s.rows)
  const chart = <Trend row={row} history={values} dates={dates} large />
  const note = <EditNote s={s} set={set} short />
  const review = () => go('review')
  const household = () => go('family')
  const back = () => go('session')
  const logText = last
    ? (last.delta === 1 ? '+1 ' : '−1 ') +
      labels[last.category].toLowerCase() +
      ' · ' +
      names[last.goal]
    : ''
  const nameCard = (
    <div className="person">
      <span className="avatar kid">{initials(child.name)}</span>
      <div>
        <h2>{child.name}</h2>
        <span>{age(child.birth)} · Caso fictício</span>
      </div>
    </div>
  )
  const activeTitle = names[a]
  const plan =
    !s.closed && !s.versions.length ? plansFor(data, child.id)[0] : undefined
  const goalId = visit.goals[a].id
  const activeGoal = child.goals.find(
    (g) => g.id === goalId && g.status === 'active',
  )
  const strategy = plan?.goals.find(
    (g) =>
      g.goalId === goalId &&
      g.name === activeTitle &&
      g.name === activeGoal?.name &&
      g.area === activeGoal.area,
  )
  const filtered = [
    { label: child.name, run: () => open('patient') },
    ...names.map((name, i) => ({
      label: name,
      run: () => {
        choose(i)
        close()
      },
    })),
    { label: 'Revisar evolução', run: review },
    { label: 'Atividade para a família', run: household },
  ].filter((e) =>
    e.label.toLocaleLowerCase().includes(q.trim().toLocaleLowerCase()),
  )
  const tools = [
    { label: 'Sessão', ico: LayoutGrid, click: back },
    { label: 'Ficha de ' + first, ico: User, click: () => open('patient') },
    { label: 'Revisar evolução', ico: FileText, click: review },
    { label: 'Atividade para casa', ico: Home, click: household },
    { label: 'Histórico', ico: History, click: () => open('history') },
    { label: 'Ajustes', ico: SlidersHorizontal, click: () => open('settings') },
  ]
  const dialog = () => {
    if (!overlay) return null
    const title = {
      patient: 'Ficha de ' + first,
      settings: 'Demonstração local',
      activity: 'Registro da atividade',
      history: 'Histórico da sessão',
      counts: activeTitle,
      trend: 'Evolução da meta',
      minus: 'Corrigir uma tentativa',
      search: 'Buscar na sessão',
      notifications: 'Notificações',
      edit: 'Corrigir a evolução?',
    }[overlay]
    return (
      <Modal key={overlay} title={title} close={close}>
        {overlay === 'settings' && (
          <>
            <p>
              {profile.name} · {profile.profession}
            </p>
            <p>Use somente informações fictícias. {saveText}.</p>
            <p>
              Selecione a meta pelo nome. Use 1 para acerto, 2 para apoio, 3
              para erro e Ctrl + Z para desfazer.
            </p>
            <button className="light action" onClick={patient}>
              Abrir ficha completa
            </button>
            <button className="dark action" onClick={leave}>
              Voltar a Hoje
            </button>
          </>
        )}
        {overlay === 'edit' && (
          <>
            <p>
              A versão atual ficará disponível no histórico. As alterações não
              modificam a atividade já compartilhada.
            </p>
            <label>
              Motivo da correção
              <input
                placeholder="Descreva o que precisa mudar"
                maxLength={250}
                value={reason}
                onChange={(e) => changeReason(e.target.value)}
              />
            </label>
            <button
              className="dark action"
              disabled={!reason.trim()}
              onClick={() => {
                set((v) => revise(v, reason.trim()))
                changeReason('')
                go('session')
              }}
            >
              Abrir correção <Pencil size={17} />
            </button>
          </>
        )}
        {overlay === 'activity' && (
          <>
            {note}
            <p className="discreet">{saveText} · Apenas dados fictícios</p>
            <button className="dark action" onClick={close}>
              Concluir <Check size={18} />
            </button>
          </>
        )}
        {overlay === 'search' && (
          <>
            <input
              type="search"
              autoFocus
              value={q}
              placeholder="Criança, meta ou ação"
              aria-label="Buscar"
              onChange={(e) => query(e.target.value)}
            />
            {filtered.map((v) => (
              <button
                className="line-item"
                key={v.label + filtered.indexOf(v)}
                onClick={v.run}
              >
                {v.label}
                <ChevronRight size={16} />
              </button>
            ))}
            {!filtered.length && <p>Nenhum resultado. Tente outro termo.</p>}
          </>
        )}
        {overlay === 'patient' && (
          <>
            {nameCard}
            <p>Atendimento individual · {dateLabel}</p>
            <p>
              Responsáveis · {child.guardians.map((g) => g.name).join(', ')}
            </p>
            <button className="light action" onClick={patient}>
              Ver ficha completa
            </button>
            <strong>Metas ativas</strong>
            {names.map((name, i) => (
              <button
                key={i}
                className="line-item"
                onClick={() => {
                  choose(i)
                  close()
                }}
              >
                {name}
                <ChevronRight size={17} />
              </button>
            ))}
            <button className="dark action" onClick={household}>
              Atividade da família <ArrowRight size={17} />
            </button>
            {feedback.map((v, i) => (
              <p key={i} className="wrap">
                {v.guardianName ? v.guardianName + ' · ' : ''}
                {v.title} · Fizemos · {v.comment || 'Sem comentário'}
              </p>
            ))}
          </>
        )}
        {overlay === 'notifications' && (
          <>
            <button className="line-item" onClick={review}>
              {s.closed ? 'Evolução finalizada' : 'Evolução em aberto'}{' '}
              <ArrowUpRight size={20} />
            </button>
            <button className="line-item" onClick={household}>
              {(
                sharing
                  ? channels.some((l) => l.response !== null)
                  : family.response !== null ||
                    family.recipients?.some((r) => r.response !== null)
              )
                ? 'A família confirmou a atividade'
                : channels.length > 0 || family.shared
                  ? 'Ver atividade preparada'
                  : 'Preparar a atividade em casa'}
              <ArrowUpRight size={20} />
            </button>
          </>
        )}
        {overlay === 'minus' && (
          <>
            <p>{activeTitle} · Qual contagem deseja reduzir?</p>
            {labels.map((l, j) => (
              <button
                className="line-item"
                key={l}
                disabled={!row[j]}
                onClick={() => {
                  add(a, j, -1)
                  close()
                }}
              >
                <span>
                  {l} ({row[j]})
                </span>
                <span>−1</span>
              </button>
            ))}
          </>
        )}
        {overlay === 'counts' && (
          <>
            {strategy && (
              <div className="cp-hint">
                <strong>Estratégia do plano · Versão {plan?.version}</strong>
                <p>{strategy.strategy}</p>
              </div>
            )}
            <p>{n} tentativas nesta meta</p>
            {labels.map((l, i) => (
              <div
                className={'line-item ' + (i === filter ? 'highlight' : '')}
                key={l}
              >
                {l}
                <strong>{row[i]}</strong>
              </div>
            ))}
            <p>
              {pct === null
                ? 'Sem tentativas'
                : row[0] + ' de ' + n + ' sem apoio (' + pct + '%)'}
            </p>
            <button className="dark action" onClick={() => open('trend')}>
              Comparar sessões <ArrowRight size={18} />
            </button>
          </>
        )}
        {overlay === 'trend' && (
          <>
            <p>{activeTitle} · Acertos sem apoio</p>
            <div className="modal-chart">{chart}</div>
            {[...values, pct].map((v, i) => (
              <div key={i} className="line-item">
                {dates[i]}
                {i === values.length ? ' · Sessão atual' : ''}
                <strong>{v === null ? 'Sem tentativas' : v + '%'}</strong>
              </div>
            ))}
          </>
        )}
        {overlay === 'history' && (
          <>
            <p>
              {prettyDate(visit.date)} · {child.name}
            </p>
            <div className="history">{summaryText || 'Sem tentativas'}</div>
            {s.versions.map((v, j) => (
              <details key={j}>
                <summary>
                  Versão {j + 1} · {v.author?.name} · CRFa {v.author?.crfa} ·{' '}
                  {new Date(v.closed).toLocaleString('pt-BR')}
                </summary>
                <div className="history">
                  <strong>Motivo da correção</strong>
                  <p>{v.reason}</p>
                  {v.rows.map((r, i) => (
                    <p key={i}>
                      {names[i]} · Acerto {r[0]} · Com apoio {r[1]} · Erro{' '}
                      {r[2]}
                    </p>
                  ))}
                  {'\n'}
                  {Object.values(v.note).join('\n')}
                </div>
              </details>
            ))}
            <h3>Alterações na contagem</h3>
            {!s.log.length ? (
              <p>Sem novos toques nesta versão.</p>
            ) : (
              s.log
                .slice()
                .reverse()
                .map((entry, j) => (
                  <div className="line-item" key={j}>
                    {names[entry.goal]}
                    <span>
                      {entry.delta > 0 ? '+1' : '−1'} {labels[entry.category]}
                    </span>
                  </div>
                ))
            )}
          </>
        )}
      </Modal>
    )
  }
  if (screen === 'family')
    return (
      <Family
        childName={first}
        professional={profile.name}
        profession={profile.profession}
        data={family}
        saveText={saveText}
        guardians={child.guardians}
        primaryId={primaryGuardian(child).id}
        templates={data.activityTemplates}
        onSaveTemplates={onSaveTemplates}
        suggestedSummary={summaryDraft(visit)}
        choices={activitiesFor(data, visit, sharing?.links ?? [])}
        sharing={sharing}
        visitId={visit.id}
        saving={saving}
        backText={
          familyFrom === 'today'
            ? 'Voltar ao início'
            : familyFrom === 'child'
              ? 'Voltar à ficha'
              : undefined
        }
        onChange={(f) => saveVisit({ ...visit, family: f })}
        onExit={
          familyFrom === 'today'
            ? leave
            : familyFrom === 'child'
              ? patient
              : back
        }
      />
    )
  if (screen === 'review')
    return (
      <main className="review-page">
        <header className="spread">
          <button className="action light" onClick={back}>
            <ArrowLeft size={17} /> Voltar à sessão
          </button>
          <span className="muted">Demonstração · {saveText}</span>
        </header>
        <div className="review-title">
          <h1>{s.closed ? 'Evolução finalizada' : 'Revisar evolução'}</h1>
          <p>
            {child.name} · {dateLabel}
          </p>
          {s.author && (
            <p>
              {s.author.name} · CRFa {s.author.crfa}
            </p>
          )}
        </div>
        <div className="review-grid">
          <aside>
            <h2>Acertos sem apoio</h2>
            {s.rows.map((r, i) => (
              <div className="review-stat" key={i}>
                <div className="spread">
                  {names[i]}
                  <b>{total(r) ? percent(r) + '%' : '—'}</b>
                </div>
                <div className="progress">
                  <div style={{ width: (percent(r) || 0) + '%' }} />
                </div>
                <span>
                  {r[0]} de {total(r)} tentativas
                </span>
              </div>
            ))}
            <p className="muted">
              As tentativas com apoio entram no total de cada meta.
            </p>
            <button className="action light" onClick={() => open('history')}>
              <History size={17} /> Ver histórico
            </button>
            <div className="visit-billing">
              <h2>Cobrança da sessão</h2>
              {s.closed || s.versions.length > 0 ? (
                <>
                  {billed ? (
                    <p>
                      Nº {planNumber(book, billed)} · {planLabel(billed)}
                      <br />
                      Saldo de sessões após os lançamentos ·{' '}
                      {remaining(book, billed)}
                    </p>
                  ) : (
                    <p>Esta sessão está pendente de vínculo no Financeiro.</p>
                  )}
                  {!s.closed && <p>A correção preserva a cobrança original.</p>}
                  {s.closed && (
                    <>
                      {openFinance && (
                        <button className="action light" onClick={openFinance}>
                          Ver financeiro
                        </button>
                      )}
                      {openReports && (
                        <button className="action light" onClick={openReports}>
                          Ver relatórios
                        </button>
                      )}
                    </>
                  )}
                </>
              ) : options.length ? (
                <>
                  <select
                    aria-label="Cobrança da sessão"
                    value={planId}
                    onChange={(e) => choosePlan(e.target.value)}
                  >
                    <option value="">Vincular depois</option>
                    {options.map((p) => (
                      <option key={p.id} value={p.id}>
                        {choiceLabel(book, p)}
                      </option>
                    ))}
                  </select>
                  <p>
                    {selected
                      ? 'Ao finalizar, o saldo de sessões passará de ' +
                        remaining(book, selected) +
                        ' para ' +
                        (remaining(book, selected) - 1) +
                        '.'
                      : 'Você poderá vincular esta sessão no Financeiro.'}
                  </p>
                </>
              ) : (
                <p>
                  Sem saldo disponível. A sessão ficará pendente no Financeiro.
                </p>
              )}
            </div>
          </aside>
          <section>
            <h2>Registro da profissional</h2>
            <div className="history">
              {summaryText ||
                'Registre ao menos uma tentativa na sessão para finalizar.'}
            </div>
            <EditNote s={s} set={set} />
            {!s.closed && !s.versions.length && visit.date > today() && (
              <p role="alert" className="co-info">
                O atendimento está marcado para {prettyDate(visit.date)}, uma
                data futura. Finalizar agora confirma a presença
                {selected
                  ? ' e desconta uma sessão da cobrança selecionada'
                  : ''}
                . Para aguardar o atendimento, mantenha o rascunho.
              </p>
            )}
            <footer className="spread">
              {s.closed ? (
                <>
                  <button
                    className="action light"
                    disabled={saving}
                    onClick={() => open('edit')}
                  >
                    Corrigir
                  </button>
                  <button
                    className="action light"
                    onClick={() => window.print()}
                  >
                    <Printer size={17} /> Imprimir
                  </button>
                  <button className="action dark" onClick={household}>
                    Atividade para casa <ArrowRight size={17} />
                  </button>
                </>
              ) : (
                <>
                  <button className="action light" onClick={back}>
                    Manter rascunho
                  </button>
                  <button
                    className="action dark"
                    disabled={!all || saving}
                    onClick={() => {
                      saveVisit(
                        { ...visit, session: finish(s, Date.now()) },
                        s.versions.length ? undefined : planId,
                      )
                      window.scrollTo(0, 0)
                    }}
                  >
                    Finalizar evolução <Check size={18} />
                  </button>
                </>
              )}
            </footer>
          </section>
        </div>
        {dialog()}
      </main>
    )
  return (
    <div
      className={
        'app-shell' +
        (hidden ? ' no-panel' : '') +
        (names.length > 3 || names.some((n) => n.length > 34)
          ? ' tall-session'
          : '')
      }
    >
      <header className="topbar">
        <button
          className="brand visit-back"
          aria-label="Voltar a Hoje"
          onClick={leave}
        >
          <span className="brand-mark">
            <ArrowLeft size={21} />
          </span>
          <div>
            <strong>Hoje</strong>
            <div className="micro">{saveText}</div>
          </div>
        </button>
        <div className="kpis">
          {['Tentativas', 'Acertos', 'Com apoio', 'Erros'].map((k, i) => (
            <div className="kpi" key={k}>
              <span>{k}</span>
              <strong>{[all, ...sums][i]}</strong>
            </div>
          ))}
        </div>
        <div className="top-actions">
          <IconButton
            label="Buscar"
            onClick={() => {
              query('')
              open('search')
            }}
          >
            <Search size={18} />
          </IconButton>
          <IconButton
            label="Notificações"
            onClick={() => {
              notify(false)
              open('notifications')
            }}
          >
            <Bell size={18} />
            {unread && <i className="dot" />}
          </IconButton>
          <button
            className="who"
            onClick={() => open('settings')}
            aria-label="Ajustes da demonstração"
            title="Ajustes e atalhos de teclado"
          >
            <span className="avatar">{initials(profile.name)}</span>
            <span>
              {profile.name}
              <small>{profile.profession}</small>
            </span>
            <ChevronDown size={15} />
          </button>
        </div>
      </header>
      <button className="compact-patient" onClick={() => open('patient')}>
        <span className="avatar kid">{initials(child.name)}</span>
        <span>
          {child.name} <small>· {age(child.birth)}</small>
        </span>
        <span className="compact-status">{status}</span>
        <ChevronRight size={16} />
      </button>
      <main className="workspace">
        <aside className="sidebar">
          <section className="card person-card">
            <div className="spread">
              {nameCard}
              <IconButton
                label={'Ficha de ' + first}
                onClick={() => open('patient')}
              >
                <ArrowUpRight size={18} />
              </IconButton>
            </div>
            <div className="chips">
              <span>{visit.goals[a].area}</span>
              <span>
                {names.length} {names.length === 1 ? 'meta' : 'metas'}
              </span>
            </div>
            <div className="spread visit">
              <div>
                Atendimento<b>{dateLabel}</b>
              </div>
              <div>
                Sessão
                <b>
                  <i />
                  {status}
                </b>
              </div>
            </div>
          </section>
          <section className="card rhythm">
            <div className="spread">
              <div>
                <h2>Tentativas</h2>
                <p className="muted">Por meta nesta sessão</p>
              </div>
              <IconButton
                label="Histórico da sessão"
                onClick={() => open('history')}
              >
                <ChevronRight size={18} />
              </IconButton>
            </div>
            <div className="waves">
              {s.rows.map((r, i) => (
                <button
                  key={i}
                  title={names[i] + ' · ' + total(r)}
                  aria-label={names[i] + ' · ' + total(r) + ' tentativas'}
                  onClick={() => choose(i)}
                  className={a === i ? 'picked' : ''}
                >
                  <div>
                    {[
                      0.14, 0.2, 0.38, 0.58, 0.8, 1, 0.8, 0.58, 0.38, 0.2, 0.14,
                    ].map((v, j) => (
                      <i
                        key={j}
                        style={{
                          height:
                            3 +
                            (v * 92 * total(r)) /
                              Math.max(1, ...s.rows.map(total)) +
                            '%',
                        }}
                      />
                    ))}
                  </div>
                  <span>{total(r)}</span>
                </button>
              ))}
            </div>
            <div className="spread">
              <div className="number">
                {all} <small>no total</small>
              </div>
              <button className="tag muted" onClick={() => open('history')}>
                Ver registros
              </button>
            </div>
          </section>
          <section className="card activity-card">
            <div className="spread">
              <h2>Atividade</h2>
              <IconButton
                label="Ver atividade"
                onClick={() => open('activity')}
              >
                <ChevronRight size={18} />
              </IconButton>
            </div>
            <p>{s.note.activity || 'Nenhuma atividade registrada.'}</p>
            <span className="muted">
              <Clock3 size={15} /> {saveText}
            </span>
            <div className="split-action">
              <button className="action dark" onClick={() => open('activity')}>
                {s.closed ? 'Ler atividade' : 'Editar atividade'}
                <Pencil size={15} />
              </button>
              <IconButton
                label="Preparar atividade para casa"
                style="dark"
                onClick={household}
              >
                <Home size={18} />
              </IconButton>
            </div>
          </section>
        </aside>
        <section className="middle">
          <div className="center-top">
            <button className="action dark" onClick={review}>
              <FileText size={16} />
              {s.closed ? 'Ver evolução' : 'Revisar evolução'}
            </button>
            {hidden && (
              <IconButton label="Reabrir painel" onClick={() => hide(false)}>
                <PanelRightOpen size={17} />
              </IconButton>
            )}
          </div>
          <div className="dial-zone">
            <Gauge
              row={row}
              name={activeTitle}
              history={values}
              dates={dates}
              open={detail}
            />
            <div className="tools">
              {[Target, NotebookPen, BookOpenCheck, Users].map((I, i) => (
                <IconButton
                  key={i}
                  style={!i ? 'dark' : ''}
                  label={
                    ['Detalhes da meta', 'Anotações', 'Revisão', 'Família'][i]
                  }
                  onClick={
                    [() => detail(), () => open('activity'), review, household][
                      i
                    ]
                  }
                >
                  <I size={18} />
                </IconButton>
              ))}
            </div>
          </div>
          <div className="record">
            <div className="spread rec-head">
              <h2>Metas da sessão</h2>
              {s.closed ? (
                <button
                  className="undo"
                  disabled={saving}
                  onClick={() => open('edit')}
                >
                  <Pencil size={16} /> Corrigir
                </button>
              ) : (
                <button
                  className="undo"
                  disabled={!last}
                  title={logText}
                  onClick={() => set(undo)}
                >
                  <Undo2 size={16} /> Desfazer
                </button>
              )}
            </div>
            <div className="goal-list">
              {s.rows.map((r, i) => (
                <div key={i} className={'goal' + (i === a ? ' selected' : '')}>
                  <button
                    className="goal-name"
                    aria-pressed={i === a}
                    onClick={() => choose(i)}
                  >
                    {names[i]}
                    <small>
                      {total(r)} {total(r) === 1 ? 'tentativa' : 'tentativas'} ·{' '}
                      {percent(r) === null ? '—' : percent(r) + '%'}
                    </small>
                  </button>
                  {labels.map((l, j) => {
                    const I = icons[j]
                    return (
                      <button
                        disabled={!!s.closed}
                        key={j}
                        className={'counter cat' + j}
                        aria-label={l + ' em ' + names[i] + ', ' + r[j]}
                        onClick={() => add(i, j)}
                      >
                        <I size={16} />
                        <span>{l}</span>
                        <b>{r[j]}</b>
                      </button>
                    )
                  })}
                  <button
                    className="reduce"
                    aria-label={'Reduzir em ' + names[i]}
                    disabled={!total(r) || !!s.closed}
                    onClick={() => {
                      choose(i)
                      open('minus')
                    }}
                  >
                    <Minus size={16} />
                  </button>
                </div>
              ))}
            </div>
            <div role="status" className="live">
              {logText}
            </div>
          </div>
          <nav className="bottom-nav" aria-label="Navegação da sessão">
            {tools.map(({ label, ico: I, click }, i) => (
              <IconButton
                key={label}
                label={label}
                style={!i ? 'dark' : ''}
                onClick={() => {
                  if (!i) {
                    document
                      .querySelector('.record')
                      ?.scrollIntoView({ block: 'nearest' })
                  } else click()
                }}
              >
                <I size={19} strokeWidth={1.7} />
              </IconButton>
            ))}
          </nav>
        </section>
        {!hidden && (
          <aside className="inspector">
            <div className="side-info">
              <div className="spread">
                <div className="micro">Meta selecionada</div>
                <IconButton label="Recolher painel" onClick={() => hide(true)}>
                  <X size={17} />
                </IconButton>
              </div>
              <h2>{activeTitle}</h2>
              <p>{dateLabel}</p>
              <button className="tag" onClick={() => detail()}>
                <i />
                {n ? 'Em acompanhamento' : 'Sem tentativas'}
              </button>
              <div className="pair">
                <div>
                  {row[0]} <small>de {n}</small>
                  <span>Sem apoio</span>
                </div>
                <div>
                  {row[1]} <small>de {n}</small>
                  <span>Com apoio</span>
                </div>
              </div>
            </div>
            <section className="trend">
              <div className="spread">
                <h3>Acertos sem apoio</h3>
                <IconButton
                  label="Detalhar evolução da meta"
                  onClick={() => open('trend')}
                >
                  <ArrowUpRight size={17} />
                </IconButton>
              </div>
              <button
                className="chart"
                onClick={() => open('trend')}
                aria-label="Comparar sessões"
              >
                {chart}
              </button>
              <div className="split-action">
                <button className="action dark" onClick={review}>
                  Ver evolução <ArrowRight size={17} />
                </button>
                <IconButton
                  style="dark"
                  label="Abrir histórico"
                  onClick={() => open('history')}
                >
                  <History size={18} />
                </IconButton>
              </div>
            </section>
            <section className="side-foot">
              <div className="spread">
                <h3>Tipos de resposta</h3>
                <span className="tag">{n} no total</span>
              </div>
              <div className="distribution">
                {labels.map((l, i) => (
                  <div key={l}>
                    <strong>
                      {n ? Math.round((row[i] * 100) / n) + '%' : '—'}
                    </strong>
                    <small>{l}</small>
                  </div>
                ))}
              </div>
              <div className="ticks" aria-hidden>
                {Array.from({ length: 36 }, (_, i) => {
                  const j = n
                    ? ((i + 0.5) / 36) * n < row[0]
                      ? 0
                      : ((i + 0.5) / 36) * n < row[0] + row[1]
                        ? 1
                        : 2
                    : -1
                  return (
                    <i
                      className={'bar' + j}
                      key={i}
                      style={{
                        height: n
                          ? 25 +
                            ([58, 34, 49][j] || 1) *
                              (0.56 + 0.43 * Math.cos(i * 1.3)) +
                            '%'
                          : '8%',
                      }}
                    />
                  )
                })}
              </div>
            </section>
          </aside>
        )}
      </main>
      {dialog()}
    </div>
  )
}
