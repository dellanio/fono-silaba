import {
  useEffect,
  useRef,
  useState,
  type RefObject,
  type ReactNode,
} from 'react'
import {
  Building2,
  History,
  CalendarDays,
  Check,
  Copy,
  DoorOpen,
  KeyRound,
  Mail,
  RefreshCw,
  ShieldCheck,
  UserPlus,
  UsersRound,
  X,
} from 'lucide-react'
import { initials, type Clinic } from './clinic'
import { api, RequestFailure, type Account } from './storage'
import { createTeamDemo, type TeamDemo } from './teamDemo'
import type { LogDemo } from './audit'
import type {
  TeamBoard,
  Member,
  Role,
  TeamList,
  TeamCommand,
  TeamSlot,
  BoardResult,
} from './team'
import TeamAgenda from './TeamAgenda'
import TeamVisit from './TeamVisit'
import './team.css'

const roles = {
  owner: 'Titular',
  professional: 'Profissional',
  reception: 'Recepção',
}
const statusLabels = {
  active: 'Ativo',
  revoked: 'Encerrado',
  pending: 'Aguardando aceite',
  expired: 'Expirado',
}
const access = {
  owner:
    'Você administra os acessos e organiza os horários da equipe. Para atender, use sua agenda pessoal.',
  professional:
    'Você vê seus horários e pode registrar sessões das crianças agendadas para você, com consentimento ativo.',
  reception:
    'Você organiza os horários da equipe. Fichas, evoluções e dados financeiros ficam restritos.',
}
const permissions = {
  professional:
    'A pessoa convidada verá apenas os próprios horários. Poderá remarcar, registrar presença ou falta e, com consentimento ativo, consultar as metas e registrar a evolução de cada atendimento.',
  reception:
    'A pessoa convidada verá os nomes das crianças e a agenda da equipe. Poderá agendar, remarcar e registrar presenças e faltas. Não terá acesso às fichas, evoluções ou ao financeiro.',
}
type Invitation = { email: string; code: string; expires: number; role: Role }
type Panel =
  | { kind: 'invite' | 'accept' | 'leave' }
  | { kind: 'code'; invitation: Invitation }
  | { kind: 'revoke'; member: Member }
type Props = {
  data: Clinic
  email: string
  revision: number | null
  simulation: RefObject<TeamDemo | null>
  log?: LogDemo
  audit?: () => void
  disabled: boolean
  waiting: (value: boolean) => void
  lock: () => void
  adopt: (before: number, after: number, data: Clinic) => void
}
const when = (date: number) =>
  new Date(date).toLocaleString('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    dateStyle: 'short',
    timeStyle: 'short',
  })
function message(e: unknown) {
  return e instanceof Error ? e.message : 'Não foi possível atualizar a equipe.'
}
function TeamDialog({
  title,
  close,
  waiting,
  children,
}: {
  title: string
  close: () => void
  waiting: boolean
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const node = ref.current!
    node.showModal()
    return () => node.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-labelledby="team-dialog-title"
      className="tm-dialog"
      onCancel={(e) => {
        e.preventDefault()
        if (!waiting) close()
      }}
    >
      <div className="tm-between">
        <h2 id="team-dialog-title">{title}</h2>
        <button
          className="tm-icon"
          aria-label="Fechar janela"
          disabled={waiting}
          onClick={close}
        >
          <X size={20} />
        </button>
      </div>
      {children}
    </dialog>
  )
}
function People({
  list,
  profile,
  open,
  disabled,
}: {
  list: TeamList
  profile: Clinic['profile']
  open: (panel: Panel) => void
  disabled: boolean
}) {
  const current = list.members.filter((m) =>
    ['active', 'pending'].includes(m.status),
  )
  const past = list.members.filter((m) =>
    ['revoked', 'expired'].includes(m.status),
  )
  const row = (member: Member) => (
    <li key={member.id}>
      <span className="tm-avatar" aria-hidden>
        {member.name ? initials(member.name) : <Mail size={18} />}
      </span>
      <div className="tm-person">
        <strong>{member.name || member.email}</strong>
        <small>
          {roles[member.role]}
          {member.crfa && member.role === 'professional'
            ? ' · CRFa ' + member.crfa
            : ''}
        </small>
        {member.name && <small>{member.email}</small>}
        {member.status === 'pending' && (
          <small>Expira em {when(member.expires)}</small>
        )}
      </div>
      <span className={'tm-tag tm-' + member.status}>
        {statusLabels[member.status]}
      </span>
      {(member.status === 'active' || member.status === 'pending') && (
        <button
          className="tm-text"
          disabled={disabled}
          onClick={() => open({ kind: 'revoke', member })}
        >
          {member.status === 'pending' ? 'Cancelar convite' : 'Revogar acesso'}
        </button>
      )}
    </li>
  )
  return (
    <div className="tm-people">
      <section className="tm-card">
        <div className="tm-between">
          <h2>Pessoas e acessos</h2>
          <button
            className="tm-btn tm-dark"
            disabled={disabled}
            onClick={() => open({ kind: 'invite' })}
          >
            <UserPlus size={17} />
            Convidar pessoa
          </button>
        </div>
        <ul>
          <li>
            <span className="tm-avatar" aria-hidden>
              {initials(profile.name)}
            </span>
            <div className="tm-person">
              <strong>{profile.name} · Você</strong>
              <small>Titular · CRFa {profile.crfa}</small>
            </div>
            <span className="tm-tag">Acesso completo</span>
          </li>
          {current.map(row)}
        </ul>
        {!current.length && (
          <p className="tm-muted">
            Crie um convite para compartilhar a agenda com a primeira pessoa da
            equipe.
          </p>
        )}
        {!!past.length && (
          <details>
            <summary>
              Acessos encerrados e convites expirados ({past.length})
            </summary>
            <ul>{past.map(row)}</ul>
          </details>
        )}
      </section>
      <aside className="tm-card tm-guide">
        <ShieldCheck size={26} />
        <h2>Quem pode fazer o quê?</h2>
        <strong>Profissional</strong>
        <p>{permissions.professional}</p>
        <strong>Recepção</strong>
        <p>{permissions.reception}</p>
        <strong>Titular</strong>
        <p>
          Gerencia os convites e mantém acesso ao cadastro completo, aos
          documentos e ao financeiro do consultório.
        </p>
      </aside>
    </div>
  )
}

export default function TeamPage({
  data,
  email,
  revision,
  simulation,
  log,
  audit,
  disabled,
  waiting,
  lock,
  adopt,
}: Props) {
  const demo = revision === null
  const [list, setList] = useState<TeamList>({ members: [], offices: [] })
  const [office, choose] = useState('own')
  const [tab, select] = useState<'agenda' | 'people'>('agenda')
  const [board, setBoard] = useState<TeamBoard>()
  const [visit, attend] = useState<{ slot: TeamSlot; revision: number } | null>(
    null,
  )
  const [panel, show] = useState<Panel | null>(null)
  const [notice, notify] = useState('')
  const [error, warn] = useState('')
  const [problem, explain] = useState('')
  const [busy, work] = useState(false)
  const [role, assign] = useState<Role>('professional')
  const live = useRef(false)
  const blocked = disabled || busy
  const own = office === 'own'
  const chosen = list.offices.find((o) => o.id === office)
  const close = () => {
    show(null)
    explain('')
  }
  const open = (next: Panel) => {
    show(next)
    assign('professional')
    notify('')
    explain('')
  }
  function begin() {
    work(true)
    waiting(true)
    warn('')
    notify('')
    explain('')
  }
  function end() {
    work(false)
    waiting(false)
  }
  // A agenda não precisa guardar as evoluções das crianças. Só o atendimento
  // aberto usa dados clínicos, consultados novamente ao selecionar o horário.
  function display(next?: TeamBoard) {
    setBoard(
      next && {
        ...next,
        slots: next.slots.map(({ clinical: _, ...slot }) => slot),
      },
    )
  }
  function detachOffice(leaving = false) {
    attend(null)
    close()
    display()
    setList((prev) => ({
      ...prev,
      offices: prev.offices.filter((o) => o.id !== office),
    }))
    choose('own')
    notify('')
    if (!leaving)
      warn(
        'O acesso à equipe foi encerrado. Atualize para voltar ao seu consultório.',
      )
  }
  async function currentAccount() {
    const active = await api<Account>('me')
    if (active.email !== email)
      throw new RequestFailure('A conta mudou. Entre novamente.', 401)
    return active
  }
  async function request<T>(
    action: string,
    body: Record<string, unknown> = {},
    expected = revision,
  ): Promise<T> {
    if (demo) {
      simulation.current ??= createTeamDemo(data, log)
      return simulation.current.request(action, body) as T
    }
    return api<T>('team/' + action, { ...body, revision: expected })
  }
  async function update(target = office) {
    if (blocked) return
    begin()
    try {
      let before = revision
      if (before !== null) {
        const active = await currentAccount()
        if (!live.current) return
        if (active.revision !== before) {
          adopt(before, active.revision, active.data)
          before = active.revision
        }
      }
      const links = await request<TeamList>('list', {}, before)
      if (!live.current) return
      setList(links)
      const next =
        target === 'own' || links.offices.some((o) => o.id === target)
          ? target
          : 'own'
      if (next !== target)
        notify('O vínculo foi encerrado. Você voltou ao seu consultório.')
      const result = await request<BoardResult>(
        'board',
        { officeId: next },
        before,
      )
      if (!live.current) return
      if (next !== office) select('agenda')
      choose(next)
      display(result.board)
    } catch (e) {
      if (e instanceof RequestFailure && e.status === 401) lock()
      display()
      warn(message(e))
    } finally {
      end()
    }
  }
  useEffect(() => {
    live.current = true
    void update()
    return () => {
      live.current = false
    }
  }, [])
  // Uma mudança no consultório pessoal não altera o vínculo. Confirmar a
  // identidade antes de repetir a consulta ou o comando com a mesma revisão
  // da agenda compartilhada. Um conflito nessa agenda exige revisão manual.
  async function inOffice<T>(
    action: 'board' | 'list' | 'apply' | 'check',
    body: Record<string, unknown>,
    current = () => live.current,
  ): Promise<T> {
    try {
      return await request<T>(action, body)
    } catch (e) {
      if (
        !(e instanceof RequestFailure && e.status === 409) ||
        !current() ||
        revision === null
      )
        throw e
      const active = await currentAccount()
      if (
        !current() ||
        active.revision === revision ||
        (own && action === 'apply')
      )
        throw e
      const result = await request<T>(action, body, active.revision)
      if (current()) adopt(revision, active.revision, active.data)
      return result
    }
  }
  async function openVisit(slot: TeamSlot) {
    if (blocked) return
    begin()
    try {
      const { board: latest } = await inOffice<BoardResult>('board', {
        officeId: office,
        slotId: slot.id,
      })
      if (!live.current) return
      display(latest)
      const updated = latest.slots.find((a) => a.id === slot.id)
      if (!updated?.canAttend || !updated.clinical) {
        warn('Este atendimento não está mais disponível. Confira a agenda.')
        return
      }
      attend({ slot: updated, revision: latest.revision })
    } catch (e) {
      if (e instanceof RequestFailure && e.status === 401) lock()
      else if (e instanceof RequestFailure && e.status === 403) detachOffice()
      else warn(message(e))
    } finally {
      end()
    }
  }
  // Os dados da tela não valem como permissão. Revalidar também ao voltar à
  // aba e remover a visão de um consultório que já encerrou o vínculo.
  useEffect(() => {
    if (demo || own || busy) return
    let alive = true
    let checking = false
    async function check() {
      if (checking) return
      checking = true
      try {
        if (visit) {
          const { canAttend } = await inOffice<{ canAttend: boolean }>(
            'check',
            { officeId: office, slotId: visit.slot.id },
            () => alive,
          )
          if (!alive) return
          if (!canAttend) {
            attend(null)
            display()
            warn('O acesso ao atendimento foi encerrado. Confira a agenda.')
          }
        } else {
          const links = await inOffice<TeamList>('list', {}, () => alive)
          if (alive && !links.offices.some((o) => o.id === office))
            detachOffice()
        }
      } catch (e) {
        if (!alive || !(e instanceof RequestFailure)) return
        if (e.status === 401) lock()
        else if (e.status === 403) detachOffice()
        else if (e.status === 409)
          warn('Seu consultório mudou. Atualize a equipe antes de continuar.')
      } finally {
        checking = false
      }
    }
    const timer = window.setInterval(check, 30000)
    window.addEventListener('focus', check)
    return () => {
      alive = false
      window.clearInterval(timer)
      window.removeEventListener('focus', check)
    }
  }, [office, revision, busy, visit])

  async function run(command: TeamCommand) {
    if (!board || blocked) throw Error('Aguarde a atualização da agenda.')
    begin()
    try {
      const result = await inOffice<BoardResult>('apply', {
        officeId: office,
        boardRevision: visit?.revision ?? board.revision,
        sessionRevision: visit?.slot.sessionRevision,
        command,
      })
      if (!live.current) return
      if (revision !== null && own && result.data && result.revision)
        adopt(revision, result.revision, result.data)
      display(result.board)
      if (command.kind === 'session')
        notify(
          command.finish
            ? 'Sessão finalizada e registrada no consultório.'
            : 'Rascunho da sessão salvo.',
        )
    } catch (e) {
      if (e instanceof RequestFailure && e.status === 401) lock()
      else if (e instanceof RequestFailure && e.status === 403) {
        attend(null)
        display()
        warn(
          'Seu acesso mudou. Atualize para consultar os horários disponíveis.',
        )
      } else if (e instanceof RequestFailure && e.status === 409)
        warn('A agenda mudou. Feche a janela e atualize os horários.')
      throw e
    } finally {
      end()
    }
  }

  async function manage(
    action: 'invite' | 'accept' | 'leave' | 'revoke',
    body: Record<string, string>,
  ) {
    if (blocked) return
    begin()
    try {
      const result = await request<{ code?: string; expires: number }>(
        action,
        body,
      )
      if (action === 'invite' && result.code)
        show({
          kind: 'code',
          invitation: {
            email: body.email,
            role,
            code: result.code,
            expires: result.expires,
          },
        })
      else close()
      if (action === 'leave') detachOffice(true)
      const links = await request<TeamList>('list')
      setList(links)
      let to = office
      if (action === 'accept') {
        to =
          links.offices.find(
            (o) => !list.offices.some((old) => old.id === o.id),
          )?.id ?? 'own'
        notify(
          demo
            ? 'Aceite simulado. Confira a visão da pessoa convidada.'
            : 'Convite aceito. Você já pode consultar a agenda da equipe.',
        )
      }
      if (action === 'leave') {
        to = 'own'
        notify(
          'Você saiu da equipe. Seus atendimentos anteriores foram preservados.',
        )
      }
      if (action === 'revoke')
        notify('Acesso encerrado. Os horários anteriores foram preservados.')
      if (to !== office) {
        choose(to)
        select('agenda')
        display()
      }
      const next = await request<BoardResult>('board', { officeId: to })
      display(next.board)
    } catch (e) {
      if (e instanceof RequestFailure && e.status === 401) lock()
      if (action === 'leave' && e instanceof RequestFailure && e.status === 403)
        return detachOffice()
      explain(message(e))
      warn(message(e))
    } finally {
      end()
    }
  }

  const title =
    panel?.kind === 'invite'
      ? 'Convidar pessoa'
      : panel?.kind === 'code'
        ? 'Convite criado'
        : panel?.kind === 'accept'
          ? 'Entrar com código'
          : panel?.kind === 'leave'
            ? 'Sair desta equipe?'
            : panel?.kind === 'revoke' && panel.member.status === 'pending'
              ? 'Cancelar convite?'
              : 'Revogar acesso?'
  return (
    <section className="tm">
      <div className="tm-between tm-heading">
        <h1>Equipe</h1>
        <div className="tm-actions">
          <button
            className="tm-btn tm-plain"
            disabled={blocked}
            onClick={() => void update()}
          >
            <RefreshCw size={17} />
            Atualizar
          </button>
          {own ? (
            <button
              className="tm-btn"
              disabled={blocked}
              onClick={() => open({ kind: 'accept' })}
            >
              <KeyRound size={17} />
              Entrar com código
            </button>
          ) : (
            !demo && (
              <button
                className="tm-btn"
                disabled={blocked}
                onClick={() => open({ kind: 'leave' })}
              >
                <DoorOpen size={17} />
                Sair da equipe
              </button>
            )
          )}
        </div>
      </div>
      <div className="tm-context">
        <div className="tm-office">
          <span className="tm-mark">
            <Building2 size={23} />
          </span>
          <div>
            <span className="micro">
              {demo ? 'Simulação · ' + data.profile.office : 'Consultório'}
            </span>
            {list.offices.length ? (
              <select
                aria-label={demo ? 'Ver como' : 'Escolher consultório'}
                disabled={blocked}
                value={office}
                onChange={(e) => void update(e.target.value)}
              >
                <option value="own">
                  {demo
                    ? 'Titular · ' + data.profile.name
                    : data.profile.office + ' · Meu consultório'}
                </option>
                {list.offices.map((o) => (
                  <option key={o.id} value={o.id}>
                    {demo
                      ? roles[o.role] + ' · ' + o.name
                      : o.office + ' · ' + roles[o.role] + ' · ' + o.name}
                  </option>
                ))}
              </select>
            ) : (
              <h2>{data.profile.office}</h2>
            )}
          </div>
        </div>
        <div className="tm-access">
          <strong>
            {demo
              ? 'Ver como ' + roles[board?.role ?? 'owner'].toLowerCase()
              : roles[chosen?.role ?? 'owner']}
          </strong>
          <p>
            {demo
              ? 'Troque o perfil para comparar os acessos. Esta cópia da agenda dura até recarregar a página.'
              : access[chosen?.role ?? 'owner']}
          </p>
        </div>
      </div>
      {own && (
        <div className="tm-tabs" role="group" aria-label="Seções da equipe">
          <button
            aria-pressed={tab === 'agenda'}
            onClick={() => select('agenda')}
          >
            <CalendarDays size={18} />
            Agenda da equipe
          </button>
          <button
            aria-pressed={tab === 'people'}
            onClick={() => select('people')}
          >
            <UsersRound size={18} />
            Pessoas e acessos
          </button>
          {audit && (
            <button onClick={audit} disabled={blocked}>
              <History size={18} />
              Auditoria
            </button>
          )}
        </div>
      )}
      {!panel && error && (
        <p role="alert" className="tm-error">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="tm-notice">
          {notice}
        </p>
      )}
      {busy && !board && <p role="status">Abrindo equipe…</p>}
      {board &&
        (tab === 'people' && own ? (
          <People
            list={list}
            profile={data.profile}
            open={open}
            disabled={blocked}
          />
        ) : (
          <TeamAgenda
            key={office}
            board={board}
            run={run}
            busy={blocked}
            attend={openVisit}
          />
        ))}
      {visit && board && (
        <TeamVisit
          slot={visit.slot}
          takeover={board.role === 'owner'}
          run={run}
          busy={blocked}
          close={() => attend(null)}
        />
      )}
      {panel && (
        <TeamDialog title={title} waiting={busy} close={close}>
          {panel.kind === 'invite' && (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                const form = new FormData(e.currentTarget)
                void manage('invite', {
                  email: String(form.get('email')).trim(),
                  role,
                })
              }}
            >
              <label>
                E-mail da conta convidada
                <input
                  required
                  type="email"
                  name="email"
                  placeholder="nome@exemplo.com"
                  maxLength={200}
                />
              </label>
              <label>
                Perfil de acesso
                <select
                  value={role}
                  onChange={(e) => assign(e.target.value as Role)}
                >
                  <option value="professional">Profissional</option>
                  <option value="reception">Recepção</option>
                </select>
              </label>
              <p>{permissions[role]}</p>
              <p>
                O código vale por 48 horas. Compartilhe apenas com a pessoa
                convidada. Não há envio automático.
              </p>
              <button className="tm-btn tm-dark" disabled={blocked}>
                <UserPlus size={18} />
                Criar convite
              </button>
            </form>
          )}
          {panel.kind === 'code' && (
            <>
              <p>
                Convite para <strong>{panel.invitation.email}</strong> ·{' '}
                {roles[panel.invitation.role]}. Válido até{' '}
                {when(panel.invitation.expires)} (Brasília).
              </p>
              <label>
                Código de uso único
                <input
                  readOnly
                  value={panel.invitation.code}
                  onFocus={(e) => e.currentTarget.select()}
                />
              </label>
              <p>
                Este código aparece uma única vez.{' '}
                {demo
                  ? 'Teste o aceite aqui ou em Entrar com código.'
                  : 'Na outra conta, abra Equipe e escolha Entrar com código.'}
              </p>
              <button
                className="tm-btn"
                disabled={blocked}
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(panel.invitation.code)
                    explain('Código copiado.')
                  } catch {
                    explain('Selecione o código e copie manualmente.')
                  }
                }}
              >
                <Copy size={17} />
                Copiar código
              </button>
              {demo && (
                <button
                  className="tm-btn tm-dark"
                  disabled={blocked}
                  onClick={() =>
                    void manage('accept', { code: panel.invitation.code })
                  }
                >
                  Simular aceite
                </button>
              )}
            </>
          )}
          {panel.kind === 'accept' && (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                void manage('accept', {
                  code: String(
                    new FormData(e.currentTarget).get('code'),
                  ).trim(),
                })
              }}
            >
              <p>
                {demo
                  ? 'Cole o código criado nesta simulação.'
                  : 'Use a conta que recebeu o convite. Ao entrar, a titular verá seu nome, e-mail e identificação profissional.'}
              </p>
              <label>
                Código do convite
                <input
                  required
                  name="code"
                  autoComplete="off"
                  spellCheck={false}
                  maxLength={100}
                />
              </label>
              <button className="tm-btn tm-dark" disabled={blocked}>
                <Check size={17} />
                Aceitar convite
              </button>
            </form>
          )}
          {panel.kind === 'revoke' && (
            <>
              <p>
                {panel.member.status === 'pending'
                  ? 'O código de ' + panel.member.email + ' perderá a validade.'
                  : (panel.member.name || panel.member.email) +
                    ' perderá o acesso a este consultório. As sessões e os horários serão preservados.'}
              </p>
              <button
                className="tm-btn tm-dark"
                disabled={blocked}
                onClick={() => void manage('revoke', { id: panel.member.id })}
              >
                Confirmar encerramento
              </button>
            </>
          )}
          {panel.kind === 'leave' && (
            <>
              <p>
                Você perderá acesso a {chosen?.office}. Os registros permanecem
                com a titular. Para voltar, solicite outro convite.
              </p>
              <button
                className="tm-btn tm-dark"
                disabled={blocked}
                onClick={() => void manage('leave', { id: office })}
              >
                Confirmar saída
              </button>
            </>
          )}
          {problem && <p role="status">{problem}</p>}
        </TeamDialog>
      )}
    </section>
  )
}
