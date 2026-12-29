import { createRoot } from 'react-dom/client'
import { lazy, Suspense, useEffect, useState, useRef } from 'react'
import {
  CalendarDays,
  ChartNoAxesCombined,
  Wallet,
  Check,
  ChevronDown,
  CircleAlert,
  House,
  Settings2,
  UsersRound,
  ContactRound,
} from 'lucide-react'
import './index.css'
import './app.css'
import {
  api,
  changesQueue,
  checkMediaSpace,
  portable,
  RequestFailure,
  type Account,
  type Status,
} from './storage'
import {
  initials,
  canAttend,
  saveChildRecord,
  today,
  openVisit,
  updateVisit,
  validateClinic,
  type Visit,
  type Clinic,
  type Child,
} from './clinic'
import { reserved } from './scheduling'
import VisitView from './Visit'
import { Brand, SignIn, Settings } from './Account'
import Children from './Children'
import Today from './Today'
import RecordPage from './RecordPage'
import CarePlanView from './CarePlanView'
import { demoHistory } from './audit'
import CountRecovery, { CountWarning, PendingNotice } from './CountRecovery'
import { useCounts, useReconnect } from './useCounts'
import type { TeamDemo } from './teamDemo'
import type { Simulation } from './signatures'
import type { DocumentRequest } from './filenames'
import { pilotWithRecords } from './fixtures'
import Finance from './Finance'
import Reports from './Reports'
import { downloadFile } from './download'
import { Portal } from './Portal'
import { useCalendar, calendarReturn } from './useCalendar.ts'
import { useSharing } from './useSharing'
import { applyTheme } from './themes.ts'
import { ThemePicker } from './Themes.tsx'
import './office.css'
import './care-plans.css'
import './plan-evidence.css'
import './records.css'

const SignatureDialog = lazy(() => import('./SignatureDialog'))
const AuditPage = lazy(() => import('./AuditPage'))
const TeamPage = lazy(() => import('./TeamPage'))
const Agenda = lazy(() => import('./Agenda'))
const ImportPage = lazy(() => import('./ImportPage'))

const demo =
  document.documentElement.dataset.preview === 'true' || import.meta.env.DEV
type Page =
  | { name: 'today' }
  | { name: 'agenda'; date: string; bookFor: string | null }
  | {
      name: 'children'
      childId: string | null
      create: boolean
      section?: 'plan' | 'record' | 'import'
    }
  | { name: 'profile' | 'team' }
  | { name: 'audit'; from: 'profile' | 'team' | 'record'; childId?: string }
  | { name: 'reports' | 'finance'; childId: string | null }
  | {
      name: 'visit'
      id: string
      temporary?: Visit
      familyFrom?: 'today' | 'child'
    }
const ok: Status = { pending: 0, error: '', conflict: false }
function Office({
  account,
  exit,
}: {
  account: Account | null
  exit: () => void
}) {
  const [local] = useState(() => (account ? null : portable()))
  const [data, set] = useState<Clinic>(() => account?.data ?? local!.data)
  const [preview] = useState(() => (account ? null : demoHistory(data)))
  const [status, report] = useState<Status>(ok)
  const [signing, openSignature] = useState<DocumentRequest | null>(null)
  const [simulations] = useState<Simulation[]>(() => [])
  const [producing, setProducing] = useState(false)
  const [locked, lock] = useState(false)
  const teamSimulation = useRef<TeamDemo | null>(null)
  const [teamBusy, waitTeam] = useState(false)
  useEffect(() => {
    if (!account) return
    let live = true
    const check = async () => {
      try {
        const active = await api<Account>('me')
        if (live && active.email !== account.email) lock(true)
      } catch (e) {
        if (live && e instanceof RequestFailure && e.status === 401) lock(true)
      }
    }
    const channel =
      typeof BroadcastChannel === 'undefined'
        ? null
        : new BroadcastChannel('fono-login')
    if (channel) channel.onmessage = () => lock(true)
    const interval = window.setInterval(check, 60000)
    window.addEventListener('focus', check)
    window.addEventListener('pageshow', check)
    return () => {
      live = false
      channel?.close()
      window.clearInterval(interval)
      window.removeEventListener('focus', check)
      window.removeEventListener('pageshow', check)
    }
  }, [account])
  const counts = useCounts(account?.email, locked, () => lock(true))
  const [writer] = useState(() =>
    changesQueue(
      account?.revision ?? 0,
      async (op) => {
        try {
          counts.journal.begin(op.data)
          const result = await api<{ revision: number }>('data', {
            ...op,
            email: account?.email,
          })
          counts.journal.confirm(op.data)
          return result
        } catch (e) {
          if (e instanceof RequestFailure && e.status === 401) lock(true)
          throw e
        }
      },
      report,
    ),
  )
  useReconnect(status, writer, locked)
  const [page, show] = useState<Page>(
    account && calendarReturn
      ? { name: 'agenda', date: today(), bookFor: null }
      : { name: 'today' },
  )
  const [notice, warn] = useState('')
  const [date, setDate] = useState(today)
  const draft = useRef(data)
  const saveText = status.error
    ? status.retryable && counts.status === 'saved'
      ? 'Contagem guardada neste navegador'
      : 'Falha ao salvar'
    : status.pending
      ? 'Salvando…'
      : local
        ? local.saved
          ? 'Salvo no navegador'
          : 'Só nesta aba'
        : 'Salvo'
  useEffect(() => {
    const protect = (e: BeforeUnloadEvent) => {
      if (writer.pending || status.error) {
        e.preventDefault()
        e.returnValue = true
      }
    }
    const timer = window.setInterval(() => setDate(today()), 60000)
    window.addEventListener('beforeunload', protect)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('beforeunload', protect)
    }
  }, [writer, status.error])
  function change(next: Clinic, reset = false, counted?: Visit) {
    if (!reset) {
      checkMediaSpace(draft.current, next)
      validateClinic(next, draft.current)
    }
    if (local) {
      try {
        local.write(next)
        if (reset) preview?.reset(next)
        else preview?.change(draft.current, next)
      } catch (e) {
        report({ error: (e as Error).message, pending: 1, conflict: true })
      }
    } else {
      if (counted)
        counts.journal.capture(
          draft.current.visits.find((v) => v.id === counted.id) ?? null,
          counted,
        )
      writer.add(next, counted?.id)
    }
    draft.current = next
    set(next)
  }
  function go(to: Page) {
    if (teamBusy || (to.name === 'team' && (writer.pending || busy))) return
    warn('')
    show(to)
    window.scrollTo(0, 0)
  }
  const select = (id: string | null, create = false) =>
    go({ name: 'children', childId: id, create })
  const openPlan = (childId: string) =>
    go({ name: 'children', childId, create: false, section: 'plan' })
  const openRecord = (childId: string) =>
    go({ name: 'children', childId, create: false, section: 'record' })
  const openImport = (childId: string | null = null) =>
    go({ name: 'children', childId, create: false, section: 'import' })
  const home = () => go({ name: 'today' })
  const schedule = (date: string, bookFor: string | null = null) =>
    go({ name: 'agenda', date, bookFor })
  const reports = (childId: string | null = null) =>
    go({ name: 'reports', childId })
  const finance = (childId: string | null = null) =>
    go({ name: 'finance', childId })
  const busy = !!status.pending || !!status.error || producing
  const calendar = useCalendar({
    active: page.name === 'agenda',
    data,
    revision: account ? writer.revision : null,
    disabled: busy || locked,
    save: (appointments) => change({ ...data, appointments }),
    adopt: (before, after, appointments) => {
      writer.adopt(before, after)
      const next = { ...draft.current, appointments }
      draft.current = next
      set(next)
    },
  })
  const sharing = useSharing(
    account ? writer.revision : null,
    busy || locked,
    lock,
  )
  const sign = (item: DocumentRequest) => {
    if (!busy && !writer.pending) openSignature(item)
  }
  async function download(item?: DocumentRequest) {
    if (busy || writer.pending) return
    setProducing(true)
    warn('')
    try {
      await downloadFile(data, account ? writer.revision : null, item)
      if (preview) {
        if (!item) preview.add({ kind: 'archive' })
        else if ('childId' in item)
          preview.add({
            kind: 'documentPdf',
            childId: item.childId,
            ref: item.id,
          })
        else preview.add({ kind: 'recordPdf', childId: item.id, ref: item.id })
      }
    } catch (e) {
      if (e instanceof RequestFailure && e.status === 401) {
        lock(true)
        return
      }
      warn(
        e instanceof RequestFailure
          ? e.message
          : 'Não foi possível preparar o arquivo. Verifique a conexão e tente novamente.',
      )
      window.scrollTo(0, 0)
    } finally {
      setProducing(false)
    }
  }
  const profile = () => go({ name: 'profile' })
  const child = (id: string) => data.children.find((c) => c.id === id)!
  const resume = (id: string, familyFrom?: 'today' | 'child') => {
    const v = data.visits.find((v) => v.id === id)
    if (!v) return
    if (!child(v.childId).consent || !canAttend(child(v.childId))) {
      select(v.childId)
      return
    }
    go({ name: 'visit', id, familyFrom })
  }
  const start = (id: string, slot?: string) => {
    if (!child(id).consent || !canAttend(child(id))) {
      select(id)
      return
    }
    let appt = slot
    if (!appt) {
      const matches = data.appointments.filter(
        (a) =>
          !a.providerId &&
          a.date === date &&
          a.childId === id &&
          reserved(a) &&
          !data.visits.some((v) => v.appointmentId === a.id),
      )
      if (matches.length === 1) appt = matches[0].id
      if (matches.length > 1) {
        schedule(date)
        warn('Há vários horários para a criança hoje. Escolha qual iniciar.')
        return
      }
    }
    try {
      const visit = openVisit(data, id, appt)
      // A simples abertura de um horário não cria pendência nem impede registrar falta.
      go({
        name: 'visit',
        id: visit.id,
        temporary: data.visits.includes(visit) ? undefined : visit,
      })
    } catch (e) {
      select(id)
      warn((e as Error).message)
    }
  }
  const saveChild = (c: Child) => {
    change(saveChildRecord(data, c))
    select(c.id)
  }
  const v =
    page.name === 'visit'
      ? (data.visits.find((v) => v.id === page.id) ?? page.temporary)
      : null
  if (locked)
    return (
      <main className="co-auth">
        <div className="co-authbox">
          <Brand />
          <h1>Acesso encerrado</h1>
          <p>
            O acesso expirou ou a conta mudou em outra aba.{' '}
            {writer.pending
              ? 'Para recuperar o rascunho, entre na conta original em outra aba e retome aqui.'
              : 'Reabra o consultório para continuar.'}
          </p>
          {writer.pending && (
            <button
              className="action light"
              onClick={async () => {
                try {
                  const active = await api<Account>('me')
                  if (active.email === account?.email) {
                    lock(false)
                    void writer.retry()
                    return
                  }
                } catch {}
                warn('A conta original ainda não está conectada.')
              }}
            >
              Retomar rascunho
            </button>
          )}
          {notice === 'A conta original ainda não está conectada.' && (
            <p>{notice}</p>
          )}
          <button className="action dark" onClick={() => location.reload()}>
            Reabrir consultório
          </button>
        </div>
      </main>
    )
  const nav = [
    { name: 'today', title: 'Hoje', icon: House, run: home },
    {
      name: 'agenda',
      title: 'Agenda',
      icon: CalendarDays,
      run: () => schedule(date),
    },
    {
      name: 'children',
      title: 'Crianças',
      icon: UsersRound,
      run: () => select(null),
    },
    {
      name: 'reports',
      title: 'Relatórios',
      icon: ChartNoAxesCombined,
      run: () => reports(),
    },
    {
      name: 'finance',
      title: 'Financeiro',
      icon: Wallet,
      run: () => finance(),
    },
    {
      name: 'team',
      title: 'Equipe',
      icon: ContactRound,
      run: () => go({ name: 'team' }),
    },
    { name: 'profile', title: 'Perfil', icon: Settings2, run: profile },
  ]
  const otherSlots = new Set(
    data.appointments.filter((a) => a.providerId).map((a) => a.id),
  )
  const personal = otherSlots.size
    ? {
        ...data,
        appointments: data.appointments.filter((a) => !a.providerId),
        visits: data.visits.filter(
          (v) => !v.appointmentId || !otherSlots.has(v.appointmentId),
        ),
      }
    : data
  const current = personal.appointments.filter((a) => a.date === date)
  const missing =
    personal.visits.filter((v) => !v.session.closed).length +
    personal.appointments.filter(
      (a) =>
        a.status === 'present' &&
        !data.visits.some((v) => v.appointmentId === a.id),
    ).length
  const counters = [
    ['Horários', current.filter(reserved).length],
    ['Presenças', current.filter((a) => a.status === 'present').length],
    ['Em aberto', missing],
    ['Crianças', data.children.filter((c) => !c.archivedAt).length],
  ]
  const pending = status.pending > 0
  const restore = () => {
    simulations.length = 0
    teamSimulation.current = null
    change(pilotWithRecords(), true)
    home()
  }
  return (
    <>
      {counts.show && (
        <CountRecovery
          data={data}
          items={counts.items}
          demo={!!local}
          status={counts.status}
          close={counts.close}
          discard={(item) => {
            counts.remove(item)
            if (counts.items.length === 1) counts.close()
          }}
          apply={async (item, visit) => {
            if (busy || writer.pending || draft.current !== data)
              throw Error(
                'O consultório mudou. Confira a versão atual antes de continuar.',
              )
            const next = updateVisit(data, visit)
            validateClinic(next, data)
            if (local) {
              local.write(next)
              preview?.add({
                kind: 'countRecovered',
                childId: visit.childId,
                ref: visit.id,
              })
            } else {
              const revision = writer.revision
              const saved = await counts.apply(item, revision)
              writer.adopt(revision, saved)
            }
            counts.remove(item, true)
            draft.current = next
            set(next)
            counts.close()
            go({ name: 'visit', id: visit.id })
          }}
        />
      )}
      {signing && (
        <Suspense
          fallback={
            <div className="co-warning" role="status">
              Abrindo assinatura…
            </div>
          }
        >
          <SignatureDialog
            data={data}
            item={signing}
            simulations={simulations}
            log={preview?.add}
            revision={account ? writer.revision : null}
            close={() => openSignature(null)}
            lock={() => lock(true)}
          />
        </Suspense>
      )}
      {status.error && (
        <div className="co-warning" role="alert">
          <strong>{status.error}</strong>
          <CountWarning
            status={local ? 'ready' : counts.status}
            retryable={status.retryable}
          />
          <button
            className="action light"
            onClick={() => {
              const a = document.createElement('a')
              const href = URL.createObjectURL(
                new Blob([JSON.stringify(data, null, 2)], {
                  type: 'application/json',
                }),
              )
              a.download = 'Rascunho_ficticio.json'
              a.href = href
              a.click()
              setTimeout(() => URL.revokeObjectURL(href), 5000)
            }}
          >
            Baixar rascunho
          </button>
          {!status.conflict && (
            <button
              className="action light"
              onClick={() => void writer.retry()}
            >
              Tentar de novo
            </button>
          )}
          <button className="action dark" onClick={() => location.reload()}>
            Recarregar
          </button>
        </div>
      )}
      {v ? (
        <VisitView
          key={v.id}
          data={data}
          visit={v}
          sharing={sharing}
          familyFrom={page.name === 'visit' ? page.familyFrom : undefined}
          openReports={() => reports(v.childId)}
          openFinance={() => finance(v.childId)}
          onSaveTemplates={(activityTemplates) =>
            change({ ...draft.current, activityTemplates })
          }
          saveVisit={(updated, planId) => {
            if (
              page.name === 'visit' &&
              page.temporary &&
              !data.visits.includes(v) &&
              updated.session.log.length === 0 &&
              updated.session.note === v.session.note &&
              updated.family === v.family
            ) {
              show({ ...page, temporary: updated })
              return
            }
            const countTap =
              !v.session.closed &&
              !updated.session.closed &&
              updated.session.rows !== v.session.rows
            change(
              updateVisit(data, updated, planId),
              false,
              countTap ? updated : undefined,
            )
          }}
          leave={home}
          patient={() => select(v.childId)}
          saveText={saveText}
          saving={busy}
        />
      ) : (
        <div className="co-shell">
          <header className="topbar co-top">
            <button
              type="button"
              aria-label="Início"
              disabled={teamBusy}
              onClick={home}
            >
              <Brand logo={data.profile.logo} />
            </button>
            {page.name !== 'team' && page.name !== 'audit' && (
              <div className="kpis">
                {counters.map(([label, value]) => (
                  <div className="kpi" key={label}>
                    {label}
                    <strong>{value}</strong>
                  </div>
                ))}
              </div>
            )}
            <div className="top-actions">
              {page.name !== 'team' && page.name !== 'audit' && (
                <span className="co-saved" role="status">
                  {!pending && !status.error && local?.saved !== false && (
                    <Check size={15} />
                  )}
                  {producing ? 'Gerando arquivo…' : saveText}
                </span>
              )}
              <ThemePicker compact />
              <button
                className="who"
                disabled={teamBusy}
                onClick={profile}
                aria-label="Meu consultório"
              >
                <span className="avatar">{initials(data.profile.name)}</span>
                <span>
                  {data.profile.name}
                  <small>{data.profile.office}</small>
                </span>
                <ChevronDown size={15} />
              </button>
            </div>
          </header>
          <main className="co-page">
            {notice && (
              <p className="co-info" role="alert">
                <CircleAlert size={18} />
                {notice}
              </p>
            )}
            {account && page.name === 'today' && counts.items.length > 0 && (
              <PendingNotice
                n={counts.items.length}
                disabled={busy}
                open={() => counts.open(data)}
              />
            )}
            {page.name === 'today' && (
              <Today
                data={personal}
                key={date}
                select={select}
                openPlan={openPlan}
                agenda={schedule}
                start={start}
                resume={resume}
                openFamily={(id) => resume(id, 'today')}
                seed={() => change(pilotWithRecords(data.profile))}
              />
            )}
            {page.name === 'audit' && (
              <Suspense fallback={<p role="status">Abrindo auditoria…</p>}>
                <AuditPage
                  data={data}
                  email={account?.email ?? ''}
                  preview={preview}
                  childId={page.childId}
                  origin={
                    page.from === 'record'
                      ? 'Prontuário'
                      : page.from === 'profile'
                        ? 'Meu consultório'
                        : 'Equipe'
                  }
                  back={() =>
                    page.from === 'record'
                      ? openRecord(page.childId!)
                      : go({ name: page.from })
                  }
                  lock={() => lock(true)}
                />
              </Suspense>
            )}
            {page.name === 'team' && (
              <Suspense fallback={<p role="status">Abrindo equipe…</p>}>
                <TeamPage
                  data={data}
                  email={account?.email ?? ''}
                  revision={account ? writer.revision : null}
                  simulation={teamSimulation}
                  log={preview?.add}
                  audit={() => go({ name: 'audit', from: 'team' })}
                  disabled={busy}
                  waiting={waitTeam}
                  lock={() => lock(true)}
                  adopt={(before, after, next) => {
                    writer.adopt(before, after)
                    draft.current = next
                    set(next)
                  }}
                />
              </Suspense>
            )}
            {page.name === 'agenda' && (
              <Suspense fallback={<p role="status">Abrindo agenda…</p>}>
                <Agenda
                  calendar={calendar}
                  key={page.date + (page.bookFor ?? '')}
                  initialDate={page.date}
                  bookFor={page.bookFor}
                  data={personal}
                  team={() => go({ name: 'team' })}
                  save={(appointments) =>
                    change({
                      ...data,
                      appointments: otherSlots.size
                        ? [
                            ...appointments,
                            ...data.appointments.filter((a) => a.providerId),
                          ]
                        : appointments,
                    })
                  }
                  start={start}
                  select={select}
                />
              </Suspense>
            )}
            {page.name === 'children' &&
              page.section === 'plan' &&
              page.childId && (
                <CarePlanView
                  sign={sign}
                  key={page.childId}
                  data={data}
                  child={child(page.childId)}
                  busy={busy}
                  back={() => select(page.childId)}
                  download={download}
                  save={(plan) =>
                    change({
                      ...data,
                      carePlans: [...(data.carePlans ?? []), plan],
                    })
                  }
                />
              )}
            {page.name === 'children' &&
              page.section === 'record' &&
              page.childId && (
                <RecordPage
                  audit={() =>
                    go({
                      name: 'audit',
                      from: 'record',
                      childId: page.childId!,
                    })
                  }
                  sign={sign}
                  key={page.childId}
                  data={data}
                  child={child(page.childId)}
                  links={sharing?.links}
                  back={() => select(page.childId)}
                  busy={busy}
                  openImport={() => openImport(page.childId)}
                  download={() =>
                    void download({ kind: 'record', id: page.childId! })
                  }
                />
              )}
            {page.name === 'children' && page.section === 'import' && (
              <Suspense
                fallback={<p role="status">Preparando a importação…</p>}
              >
                <ImportPage
                  key={page.childId}
                  data={data}
                  target={page.childId ? child(page.childId) : undefined}
                  busy={busy}
                  failed={!!status.error}
                  save={change}
                  openRecord={openRecord}
                  back={() =>
                    page.childId ? openRecord(page.childId) : select(null)
                  }
                />
              </Suspense>
            )}
            {page.name === 'children' && !page.section && (
              <Children
                key={(page.childId || '') + page.create}
                data={data}
                childId={page.childId}
                create={page.create}
                openRecord={openRecord}
                openImport={() => openImport()}
                openPlan={openPlan}
                select={select}
                openFamily={(id) => resume(id, 'child')}
                links={sharing?.links}
                reports={reports}
                finance={finance}
                save={saveChild}
                start={start}
                schedule={(id) => schedule(date, id)}
                resume={resume}
              />
            )}
            {page.name === 'reports' && (
              <Reports
                sign={sign}
                data={data}
                childId={page.childId}
                save={change}
                busy={busy}
                registerChild={() => select(null, true)}
                download={download}
              />
            )}
            {page.name === 'finance' && (
              <Finance
                sign={sign}
                data={data}
                childId={page.childId}
                save={change}
                busy={busy}
                registerChild={() => select(null, true)}
                download={download}
              />
            )}
            {page.name === 'profile' && (
              <Settings
                recover={() => counts.open(data)}
                audit={() => go({ name: 'audit', from: 'profile' })}
                team={() => go({ name: 'team' })}
                saving={busy}
                exportData={() => void download()}
                profile={data.profile}
                email={account?.email || ''}
                save={(profile) => change({ ...data, profile })}
                reset={restore}
                logout={async () => {
                  await api('logout', {})
                  exit()
                }}
              />
            )}
          </main>
          <nav className="co-nav" aria-label="Consultório">
            {nav.map(({ name, title, icon: Icon, run }) => (
              <button
                key={name}
                disabled={teamBusy || (name === 'team' && busy)}
                onClick={run}
                aria-current={page.name === name ? 'page' : undefined}
              >
                <Icon size={18} />
                {title}
              </button>
            ))}
          </nav>
        </div>
      )}
    </>
  )
}
function App() {
  const [account, enter] = useState<Account | null | undefined>(
    demo ? null : undefined,
  )
  const [failure, error] = useState('')
  useEffect(() => {
    if (!demo)
      api<Account>('me')
        .then(enter)
        .catch((e) => {
          if (e instanceof RequestFailure && e.status === 401) enter(null)
          else error('Não foi possível acessar o servidor local.')
        })
  }, [])
  if (account === undefined)
    return (
      <main className="co-auth">
        <div className="co-authbox">
          <Brand />
          <p role="status">{failure || 'Abrindo consultório…'}</p>
          {failure && (
            <button className="action dark" onClick={() => location.reload()}>
              Tentar novamente
            </button>
          )}
        </div>
      </main>
    )
  function switchAccount(a: Account | null) {
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel('fono-login')
      ch.postMessage('changed')
      ch.close()
    }
    enter(a)
  }
  if (!demo && !account) return <SignIn enter={switchAccount} />
  return <Office account={account} exit={() => switchAccount(null)} />
}
applyTheme()
const root = createRoot(document.getElementById('root')!)
// Nunca inicializar o consultório ou consultar a conta na página da família.
if (!demo && location.pathname === '/familia') {
  function openPortal() {
    const token = location.hash.slice(1)
    history.replaceState(null, '', location.pathname)
    root.render(<Portal key={token} token={token} />)
  }
  openPortal()
  window.addEventListener('hashchange', openPortal)
} else root.render(<App />)
