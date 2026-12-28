import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  Copy,
  Link2,
  Link2Off,
  MessageCircle,
  Smartphone,
  Timer,
  ExternalLink,
  RefreshCw,
  CheckCircle2,
} from 'lucide-react'
import { forFamily, type Activity, type Feedback } from './domain'
import {
  publicActivity,
  sharedTask,
  summaryLimit,
  validSummary,
  type SharedTask,
  type FamilyLink,
} from './portal'
import { ActivityPage, Steps, deadline } from './Portal'
import type { Sharing } from './useSharing'
import './family.css'
import { MediaEditor } from './ActivityMedia.tsx'
import { AccessPicker, AccessHistory, PickGuardians } from './FamilyRecipients'
import type { Guardian } from './clinic'
import {
  activeAccesses,
  archiveEntry,
  issueSimulation,
  simulatedLinks,
  updateSimulation,
  type Recipient,
  type PastAccess,
} from './recipients'
import ActivityLibrary from './ActivityLibrary.tsx'
import { hasActivityText, type ActivityTemplate } from './activityLibrary.ts'

export type FamilyState = {
  activity: Activity
  days: number
  expires: number | null
  revoked: boolean
  response: string | null
  shared: SharedTask | null
  previous: Feedback[]
  recipients?: Recipient[]
  archive?: PastAccess[]
}

const message =
  'Olá! Preparei uma atividade para vocês fazerem em casa. Quando terminarem, toquem em “Fizemos” na página da atividade. Agradeço!'
type Props = {
  childName: string
  professional: string
  profession: string
  data: FamilyState
  visitId: string
  choices: Activity[]
  guardians?: Guardian[]
  primaryId?: string
  suggestedSummary?: string
  templates?: ActivityTemplate[]
  onSaveTemplates?: (templates: ActivityTemplate[]) => void
  sharing?: Sharing
  saving?: boolean
  saveText?: string
  onChange: (d: FamilyState) => void
  onExit: () => void
  backText?: string
}

export default function Family({
  childName,
  professional,
  profession,
  data,
  visitId,
  choices,
  guardians = [],
  primaryId,
  suggestedSummary,
  templates = [],
  onSaveTemplates,
  sharing,
  saving,
  saveText,
  onChange,
  onExit,
  backText = 'Voltar à sessão',
}: Props) {
  const [picked, choose] = useState<string[]>([])
  const [selected, select] = useState('')
  const [mediaBusy, waitForMedia] = useState(false)
  const [problem, setProblem] = useState('')
  const [preview, showPreview] = useState(false)
  const [copyStatus, copied] = useState('')
  const [reviewed, approve] = useState(false)
  const [includeSummary, include] = useState(false)
  const [summary, writeSummary] = useState(suggestedSummary ?? '')
  const [invalid, warn] = useState(false)
  const [, tick] = useState(0)
  const messageText = useRef<HTMLParagraphElement>(null)
  const { activity } = data
  const history = sharing
    ? sharing.links.filter((l) => l.visitId === visitId)
    : simulatedLinks(data, visitId, childName, professional, profession)
  const latest = history[0]
  const live = activeAccesses(history, visitId)
  const active: FamilyLink | undefined =
    live.find((l) => l.id === selected) ?? live[0]
  const url = active && sharing?.getUrl(active.id)
  const past = [
    ...history.filter((l) => !live.includes(l)).map(archiveEntry),
    ...(data.archive ?? []),
  ]
  if (sharing && data.shared)
    past.push(
      ...simulatedLinks(data, visitId, childName, professional, profession).map(
        archiveEntry,
      ),
    )
  const contacts = guardians.filter((g) => picked.includes(g.id))
  const noContacts = !contacts.length
  const disabled = !!(saving || sharing?.busy || (sharing && !sharing.ready))
  const text = url ? message + '\n\n' + url : message
  useEffect(() => {
    if (!active) return
    const check = () => tick((n) => n + 1)
    const timer = window.setTimeout(
      check,
      Math.max(0, active.expires - Date.now() + 5),
    )
    document.addEventListener('visibilitychange', check)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', check)
    }
  }, [active?.expires])
  useEffect(() => {
    window.scrollTo(0, 0)
    copied('')
    approve(false)
    if (!active) showPreview(false)
    else {
      include(false)
      choose([])
    }
  }, [preview, active?.id])

  function change(next: FamilyState) {
    approve(false)
    warn(false)
    setProblem('')
    try {
      onChange(next)
    } catch (error) {
      setProblem(
        error instanceof Error
          ? error.message
          : 'Não foi possível atualizar a atividade.',
      )
    }
  }
  function edit(field: 'title' | 'instructions' | 'frequency', value: string) {
    change({ ...data, activity: { ...activity, [field]: value } })
  }
  async function copyMessage() {
    if (
      !active ||
      active.expires <= Date.now() ||
      disabled ||
      (!url && sharing)
    )
      return
    try {
      await navigator.clipboard.writeText(text)
      copied(
        url
          ? 'Mensagem e link local copiados.'
          : 'Texto de teste copiado sem link.',
      )
    } catch {
      if (messageText.current)
        window.getSelection()?.selectAllChildren(messageText.current)
      copied('Copie o texto selecionado pelo menu do navegador.')
    }
  }
  async function issue() {
    if (!reviewed || disabled || mediaBusy || noContacts) return
    if (includeSummary && !validSummary(summary)) return
    const shared = sharedTask(activity, includeSummary ? summary : undefined)
    if (
      ![shared.title, shared.frequency, shared.instructions].every((v) =>
        v.trim(),
      )
    ) {
      warn(true)
      return
    }
    select('')
    if (sharing) {
      await sharing.create(
        visitId,
        shared.summary,
        contacts.map((g) => g.id),
      )
      return
    }
    change(issueSimulation(data, shared, contacts))
  }
  if (preview && active && !sharing) {
    return (
      <ActivityPage
        value={publicActivity(active)}
        back={() => showPreview(false)}
        onReply={async (comment) => {
          if (data.revoked || !data.expires || data.expires <= Date.now()) {
            showPreview(false)
            return
          }
          const next = updateSimulation(data, active.id, {
            kind: 'reply',
            comment,
          })
          if (next === data) return showPreview(false)
          onChange(next)
        }}
      />
    )
  }
  return (
    <main className="family-page">
      <header className="family-line">
        <button
          type="button"
          className="family-button family-light"
          onClick={onExit}
          disabled={sharing?.busy}
        >
          <ArrowLeft size={18} />
          {backText}
        </button>
        <span className="family-micro">
          {sharing ? 'Servidor local' : 'Simulação local'} ·{' '}
          {saveText ?? (saving ? 'Salvando…' : 'Demonstração')}
        </span>
      </header>
      <div className="family-layout">
        <section className="family-card">
          <h1>{active ? 'Atividade compartilhada' : 'Atividade para casa'}</h1>
          <p className="family-note">
            {active
              ? 'Confira a atividade e acompanhe o retorno da família.'
              : 'Prepare a atividade para a família de ' + childName + '.'}
          </p>
          {sharing?.problem && (
            <div className="family-alert" role="alert">
              {sharing.problem}{' '}
              <button
                type="button"
                className="family-button family-soft"
                onClick={() => void sharing.refresh()}
              >
                Atualizar
              </button>
            </div>
          )}
          {sharing && !sharing.ready && !sharing.problem && (
            <p role="status">Conferindo os acessos…</p>
          )}
          {active ? (
            <div className="family-access">
              <AccessPicker
                links={live}
                active={active}
                select={select}
                disabled={disabled}
              />
              <div className="family-line family-validity">
                <span>
                  <Timer size={18} />
                  Até {deadline.format(active.expires)} (Brasília)
                </span>
                <button
                  type="button"
                  className="family-button family-revoke"
                  disabled={disabled}
                  onClick={() => {
                    if (
                      live.length > 1 &&
                      !confirm(
                        'Revogar somente o link de ' +
                          active.guardianName +
                          '?',
                      )
                    )
                      return
                    if (sharing) void sharing.revoke(active.id)
                    else
                      change(
                        updateSimulation(data, active.id, { kind: 'revoke' }),
                      )
                  }}
                >
                  <Link2Off size={17} />
                  Revogar link
                </button>
              </div>
              {!sharing || url ? (
                <>
                  <h2>Mensagem para a família</h2>
                  <p ref={messageText} className="family-message">
                    {text}
                  </p>
                  <p className="family-note">
                    {sharing
                      ? 'Este link só abre neste computador. Abrir como família também registra a abertura do link individual. Não encaminhe o link pelo WhatsApp.'
                      : 'Ver como família simula a abertura do link selecionado. A cópia inclui só a mensagem de teste.'}
                  </p>
                  <div className="family-actions">
                    {sharing ? (
                      !disabled &&
                      url && (
                        <a
                          className="family-button family-primary"
                          href={url}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          <ExternalLink size={17} />
                          Abrir como família
                        </a>
                      )
                    ) : (
                      <button
                        className="family-button family-primary"
                        type="button"
                        disabled={disabled}
                        onClick={() => {
                          const next = updateSimulation(data, active.id, {
                            kind: 'open',
                          })
                          if (next !== data) change(next)
                          showPreview(true)
                        }}
                      >
                        <Smartphone size={18} />
                        Ver como família
                      </button>
                    )}
                    <button
                      className="family-button family-soft"
                      type="button"
                      disabled={disabled}
                      onClick={copyMessage}
                    >
                      <Copy size={17} />
                      Copiar mensagem
                    </button>
                  </div>
                  {copyStatus && (
                    <p className="family-note" role="status">
                      {copyStatus}
                    </p>
                  )}
                </>
              ) : (
                <p className="family-message">
                  O acesso continua ativo. O endereço só fica disponível na aba
                  que o gerou. Para preparar novos links, encerre os acessos
                  ativos desta atividade.
                </p>
              )}
            </div>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                void issue()
              }}
            >
              {latest && (
                <p className="family-alert" role="status">
                  {latest.revoked ? 'Link revogado.' : 'Link expirado.'} Revise
                  a atividade para criar outro.
                </p>
              )}
              {onSaveTemplates && (
                <ActivityLibrary
                  templates={templates}
                  onSave={onSaveTemplates}
                  onApply={(task) =>
                    change({ ...data, activity: forFamily(task) })
                  }
                  current={activity}
                  disabled={disabled || mediaBusy}
                />
              )}
              {choices.length > 0 && (
                <label className="family-field">
                  Reutilizar atividade de {childName}
                  <select
                    value=""
                    disabled={sharing?.busy || mediaBusy}
                    onChange={(e) => {
                      if (!e.target.value) return
                      if (hasActivityText(activity)) {
                        if (
                          !confirm(
                            'Substituir a atividade atual, inclusive os anexos?',
                          )
                        )
                          return
                      }
                      change({
                        ...data,
                        activity: forFamily(choices[Number(e.target.value)]),
                      })
                    }}
                  >
                    <option value="">Selecionar atividade anterior</option>
                    {choices.map((choice, i) => (
                      <option key={i} value={i}>
                        {choice.title} · {choice.instructions.slice(0, 46)}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label className="family-field">
                Título da atividade
                <input
                  required
                  maxLength={90}
                  disabled={sharing?.busy}
                  value={activity.title}
                  onChange={(e) => edit('title', e.target.value)}
                />
              </label>
              <label className="family-field">
                Como brincar
                <textarea
                  required
                  maxLength={1200}
                  rows={4}
                  disabled={sharing?.busy}
                  value={activity.instructions}
                  onChange={(e) => edit('instructions', e.target.value)}
                />
                <small>
                  Escreva um passo por linha. Evite incluir dados pessoais ou
                  clínicos.
                </small>
              </label>
              <div className="family-fields">
                <label className="family-field">
                  Frequência sugerida
                  <input
                    required
                    maxLength={100}
                    disabled={sharing?.busy}
                    value={activity.frequency}
                    onChange={(e) => edit('frequency', e.target.value)}
                  />
                </label>
                <label className="family-field">
                  Validade
                  <select
                    value={data.days}
                    disabled={sharing?.busy}
                    onChange={(e) =>
                      change({ ...data, days: Number(e.target.value) })
                    }
                  >
                    {[1, 3, 7, 14].map((d) => (
                      <option key={d} value={d}>
                        {d} {d === 1 ? 'dia' : 'dias'}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <MediaEditor
                value={activity.media}
                disabled={!!sharing?.busy}
                onBusy={waitForMedia}
                onChange={(media) => {
                  const next = { ...activity }
                  if (media) next.media = media
                  else delete next.media
                  change({ ...data, activity: next })
                }}
              />
              {problem && (
                <p className="family-alert" role="alert">
                  {problem}
                </p>
              )}
              {suggestedSummary === undefined ? (
                <p className="family-note family-summary-hint">
                  Depois de finalizar a evolução, você poderá incluir um resumo
                  da sessão.
                </p>
              ) : (
                <div className="family-summary-box">
                  <label className="family-review">
                    <input
                      type="checkbox"
                      checked={includeSummary}
                      disabled={sharing?.busy}
                      onChange={(e) => {
                        include(e.target.checked)
                        approve(false)
                      }}
                    />
                    Incluir resumo da sessão para a família
                  </label>
                  {includeSummary && (
                    <label className="family-field">
                      Resumo da sessão
                      <textarea
                        required
                        rows={5}
                        maxLength={summaryLimit}
                        disabled={sharing?.busy}
                        placeholder="Conte o que fizeram na sessão, com palavras simples."
                        value={summary}
                        onChange={(e) => {
                          writeSummary(e.target.value)
                          approve(false)
                        }}
                      />
                      <small>
                        {suggestedSummary
                          ? 'O rascunho usa a atividade e a orientação da evolução. '
                          : 'Os campos da evolução estão vazios ou excedem o limite. '}
                        Retire dados pessoais e clínicos. O rascunho é
                        descartado ao sair sem gerar o link.
                      </small>
                      <small>
                        {summary.length} de {summaryLimit} caracteres
                      </small>
                      {!validSummary(summary) && (
                        <small>
                          Escreva o resumo ou desmarque a opção para continuar.
                        </small>
                      )}
                    </label>
                  )}
                </div>
              )}
              <PickGuardians
                guardians={guardians}
                primaryId={primaryId}
                selected={picked}
                disabled={!!sharing?.busy}
                choose={(ids) => {
                  choose(ids)
                  approve(false)
                }}
              />
              {invalid && (
                <p role="alert" className="family-alert">
                  Preencha todos os campos da atividade.
                </p>
              )}
              <label className="family-review">
                <input
                  type="checkbox"
                  disabled={noContacts || mediaBusy || !!sharing?.busy}
                  checked={reviewed}
                  onChange={(e) => approve(e.target.checked)}
                />
                {guardians.length
                  ? 'Revisei os destinatários e todo o conteúdo que a família verá.'
                  : 'Revisei as instruções que a família verá.'}
              </label>
              <div className="family-actions">
                <button
                  className="family-button family-primary"
                  type="submit"
                  disabled={
                    disabled ||
                    !reviewed ||
                    noContacts ||
                    mediaBusy ||
                    (includeSummary && !validSummary(summary))
                  }
                >
                  <Link2 size={18} />
                  {sharing?.busy
                    ? 'Aguarde…'
                    : contacts.length > 1
                      ? 'Gerar ' +
                        contacts.length +
                        (sharing ? ' links locais' : ' links de teste')
                      : sharing
                        ? 'Gerar link local'
                        : latest
                          ? 'Gerar novo link de teste'
                          : 'Gerar link de teste'}
                </button>
                <span className="family-note">
                  {sharing
                    ? 'Acesso sem login neste computador. Quem tem o link pode responder.'
                    : 'Simulação nesta aba, sem envio de mensagens.'}
                </span>
              </div>
            </form>
          )}
          {active && (
            <div className="family-feedback">
              <div className="family-line">
                <h2>
                  <MessageCircle size={19} />
                  {active.guardianName
                    ? 'Retorno de ' + active.guardianName
                    : 'Retorno da família'}
                </h2>
                {sharing && (
                  <button
                    type="button"
                    className="family-button family-soft"
                    disabled={sharing.busy || saving}
                    onClick={() => void sharing.refresh()}
                  >
                    <RefreshCw size={16} />
                    Atualizar
                  </button>
                )}
              </div>
              {active.response !== null ? (
                <>
                  <p role="status">
                    <CheckCircle2 size={20} />
                    Atividade realizada
                    {active.respondedAt
                      ? ' · ' + deadline.format(active.respondedAt)
                      : ''}
                  </p>
                  <p className="family-reply">
                    {active.response || 'Sem comentário'}
                  </p>
                </>
              ) : (
                <p className="family-note">Aguardando confirmação.</p>
              )}
            </div>
          )}
          <AccessHistory items={past} />
          {!!data.previous.length && (
            <details className="family-feedback">
              <summary>Retornos anteriores ({data.previous.length})</summary>
              {data.previous.map((v, i) => (
                <p key={i}>
                  {v.title} · Fizemos · {v.comment || 'Sem comentário'}
                </p>
              ))}
            </details>
          )}
        </section>
        <aside className="family-preview">
          <div className="family-line">
            <span className="family-micro">
              {active
                ? 'Atividade para ' + active.childName
                : 'Prévia da família'}
            </span>
            <Smartphone size={23} />
          </div>
          <Steps
            task={
              active?.task ??
              sharedTask(activity, includeSummary ? summary : undefined)
            }
          />
          <p className="family-note">
            {active?.professional ?? professional} ·{' '}
            {active?.profession ?? profession}
          </p>
        </aside>
      </div>
    </main>
  )
}
