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
import {
  forFamily,
  archiveFeedback,
  type Activity,
  type Feedback,
} from './domain'
import {
  linkHistory,
  liveLink,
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
  suggestedSummary?: string
  templates?: ActivityTemplate[]
  onSaveTemplates?: (templates: ActivityTemplate[]) => void
  sharing?: Sharing
  saving?: boolean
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
  suggestedSummary,
  templates = [],
  onSaveTemplates,
  sharing,
  saving,
  onChange,
  onExit,
  backText = 'Voltar à sessão',
}: Props) {
  const [preview, showPreview] = useState(false)
  const [copyStatus, copied] = useState('')
  const [reviewed, approve] = useState(false)
  const [includeSummary, include] = useState(false)
  const [summary, writeSummary] = useState(suggestedSummary ?? '')
  const [invalid, warn] = useState(false)
  const [, tick] = useState(0)
  const messageText = useRef<HTMLParagraphElement>(null)
  const { activity } = data
  const simulated: FamilyLink | undefined =
    data.shared && data.expires
      ? {
          id: 'simulation',
          visitId,
          childName,
          professional,
          profession,
          task: sharedTask(data.shared, data.shared.summary),
          created: data.expires - data.days * 86400000,
          expires: data.expires,
          response: data.response,
          respondedAt: null,
          revoked: data.revoked,
        }
      : undefined
  const history = sharing
    ? sharing.links.filter((l) => l.visitId === visitId)
    : simulated
      ? [simulated]
      : []
  const latest = history[0]
  const active = liveLink(history, visitId)
  const url = active && sharing?.getUrl(active.id)
  const prior = [...linkHistory(history.slice(1), visitId), ...data.previous]
  if (sharing && data.response !== null && data.shared)
    prior.push({ title: data.shared.title, comment: data.response })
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
    else include(false)
  }, [preview, active?.id])

  function change(next: FamilyState) {
    approve(false)
    warn(false)
    onChange(next)
  }
  function edit(field: keyof Activity, value: string) {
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
    if (!reviewed || disabled) return
    if (includeSummary && !validSummary(summary)) return
    const shared = sharedTask(activity, includeSummary ? summary : undefined)
    if (!Object.values(shared).every((v) => v.trim())) {
      warn(true)
      return
    }
    if (sharing) {
      await sharing.create(visitId, shared.summary)
      return
    }
    onChange({
      ...data,
      shared,
      revoked: false,
      response: null,
      previous: archiveFeedback(data.previous, data.shared, data.response),
      expires: Date.now() + data.days * 86400000,
    })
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
          onChange({ ...data, response: comment })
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
          {saving ? 'Salvando…' : 'Demonstração'}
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
                    if (sharing) void sharing.revoke(active.id)
                    else onChange({ ...data, revoked: true })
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
                      ? 'O link abre somente neste computador. Quem tiver o endereço poderá responder. Não encaminhe o link local pelo WhatsApp.'
                      : 'A simulação copia apenas a mensagem. Para testar um link sem login, execute a versão com servidor.'}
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
                        onClick={() => showPreview(true)}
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
                  que o gerou. Para obter outro, revogue este link e gere um
                  novo.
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
                  disabled={disabled}
                />
              )}
              {choices.length > 0 && (
                <label className="family-field">
                  Reutilizar atividade de {childName}
                  <select
                    value=""
                    disabled={sharing?.busy}
                    onChange={(e) => {
                      if (!e.target.value) return
                      if (hasActivityText(activity)) {
                        if (
                          !confirm(
                            'Substituir o texto atual pela atividade selecionada?',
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
              {invalid && (
                <p role="alert" className="family-alert">
                  Preencha todos os campos da atividade.
                </p>
              )}
              <label className="family-review">
                <input
                  type="checkbox"
                  checked={reviewed}
                  onChange={(e) => approve(e.target.checked)}
                />
                {includeSummary
                  ? 'Revisei o resumo e as instruções que a família verá.'
                  : 'Revisei as instruções que a família verá.'}
              </label>
              <div className="family-actions">
                <button
                  className="family-button family-primary"
                  type="submit"
                  disabled={
                    disabled ||
                    !reviewed ||
                    (includeSummary && !validSummary(summary))
                  }
                >
                  <Link2 size={18} />
                  {sharing?.busy
                    ? 'Aguarde…'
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
          {latest && (
            <div className="family-feedback">
              <div className="family-line">
                <h2>
                  <MessageCircle size={19} />
                  Retorno da família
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
              {latest.response !== null ? (
                <>
                  <p role="status">
                    <CheckCircle2 size={20} />
                    Atividade realizada
                    {latest.respondedAt
                      ? ' · ' + deadline.format(latest.respondedAt)
                      : ''}
                  </p>
                  <p className="family-reply">
                    {latest.response || 'Sem comentário'}
                  </p>
                </>
              ) : (
                <p className="family-note">
                  {active
                    ? 'Aguardando confirmação.'
                    : 'Sem retorno neste acesso.'}
                </p>
              )}
            </div>
          )}
          {!!prior.length && (
            <details className="family-feedback">
              <summary>Retornos anteriores ({prior.length})</summary>
              {prior.map((v, i) => (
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
