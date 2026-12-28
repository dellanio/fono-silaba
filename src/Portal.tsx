import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  AudioLines,
  Check,
  CheckCircle2,
  Clock3,
  Link2Off,
  MessageCircle,
  RefreshCw,
} from 'lucide-react'
import type { ActivityView, SharedTask } from './portal'
import { api, RequestFailure } from './storage'
import { MediaPreview } from './ActivityMedia.tsx'
import './family.css'

export const deadline = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'America/Sao_Paulo',
})
export function Steps({ task }: { task: SharedTask }) {
  const steps = task.instructions
    .split(/\n+/)
    .map((v) => v.trim())
    .filter(Boolean)
  return (
    <div className="family-steps">
      {task.summary && (
        <section className="family-summary">
          <h2>Resumo da sessão</h2>
          <p>{task.summary}</p>
        </section>
      )}
      <h2>{task.title.trim() || 'Título da atividade'}</h2>
      <p className="family-frequency">
        <Clock3 size={17} aria-hidden />
        {task.frequency.trim() || 'Frequência sugerida'}
      </p>
      <MediaPreview value={task.media} />
      <ol>
        {steps.map((step, i) => (
          <li key={i}>
            <span>{step}</span>
          </li>
        ))}
      </ol>
    </div>
  )
}

function Birds() {
  return (
    <svg
      viewBox="0 0 164 100"
      width="138"
      height="84"
      aria-hidden="true"
      className="portal-birds"
    >
      <path
        d="M4 80Q75 99 159 74"
        stroke="var(--ink)"
        strokeWidth="3.4"
        strokeLinecap="round"
        fill="none"
      />
      <path
        d="M137 80q1-20 15-22 4 14-15 22m-16 4q22-6 29 8-13 10-29-8M22 84Q5 83 1 64q19 2 21 20"
        fill="var(--sage-dark)"
      />
      <g stroke="var(--ink)" strokeWidth="3" fill="none">
        <path d="M49 71l-2 16m15-15 1 15m46-13-1 10m11-10 2 9" />
      </g>
      <path
        d="M11 45q17 2 25-12C51 3 79 13 81 37c4 48-36 57-53 26Z"
        fill="#fdf5e6"
      />
      <path
        d="M71 43c-14 35-42 20-48 7 18 7 24-19 48-7Z"
        fill="var(--sage-dark)"
      />
      <path d="M80 31l11 6-10 4" fill="var(--accent-warm)" />
      <circle cx="69" cy="30" r="2.7" fill="var(--ink)" />
      <path
        d="M98 59c-1-20 21-23 30-5 4 8 10 8 14 6-7 31-43 28-44-1Z"
        fill="var(--accent-warm)"
      />
      <path
        d="M108 62c5-10 17 6 22 4-3 8-16 10-22-4Z"
        fill="var(--accent-warm-soft)"
      />
      <circle cx="107" cy="53" r="2.2" fill="var(--ink)" />
      <path d="M98 53l-8 4 8 3" fill="var(--danger-ink)" />
      <g stroke="var(--ink)" strokeWidth="2.6" strokeLinecap="round">
        <path d="M93 17l5-10m5 17 11-6m-4 16 8 1" />
      </g>
    </svg>
  )
}

function Frame({
  back,
  children,
}: {
  back?: () => void
  children: React.ReactNode
}) {
  return (
    <main className="family-page family-mobile">
      <div className="family-phone">
        <header className="family-line portal-header">
          {back ? (
            <button
              type="button"
              onClick={back}
              className="family-button family-light"
            >
              <ArrowLeft size={18} />
              Voltar
            </button>
          ) : (
            <span>
              <AudioLines size={23} /> Fono infantil
            </span>
          )}
          <span className="family-micro">
            {back ? 'Simulação local' : 'Atividade para casa'}
          </span>
        </header>
        {children}
      </div>
    </main>
  )
}
export function ActivityPage({
  value,
  onReply,
  back,
  draft,
}: {
  value: ActivityView
  onReply: (comment: string) => Promise<void>
  back?: () => void
  draft?: { current: string }
}) {
  const [comment, setText] = useState(draft?.current ?? '')
  const [editing, edit] = useState(!!(value.confirmed && draft?.current))
  function setComment(text: string) {
    if (draft) draft.current = text
    setText(text)
  }
  const [sending, send] = useState(false)
  const [error, warn] = useState('')
  const confirmed = value.confirmed && !editing
  const result = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (confirmed) result.current?.focus({ preventScroll: true })
  }, [confirmed])
  return (
    <Frame back={back}>
      <article className="family-card portal-sheet">
        <div className="portal-greeting">
          <h1>Para {value.childName}</h1>
          <Birds />
        </div>
        <Steps task={value.task} />
        {confirmed ? (
          <div className="portal-done" role="status" ref={result} tabIndex={-1}>
            <CheckCircle2 size={25} />
            <div>
              <strong>Atividade confirmada</strong>
              <p>
                {back
                  ? 'O retorno já aparece na ficha de teste.'
                  : 'A profissional já pode ver o retorno.'}
              </p>
              <button
                type="button"
                className="family-button family-soft"
                onClick={() => {
                  edit(true)
                  warn('')
                }}
              >
                <MessageCircle size={17} />
                Atualizar comentário
              </button>
            </div>
          </div>
        ) : (
          <form
            onSubmit={async (e) => {
              e.preventDefault()
              if (sending) return
              send(true)
              warn('')
              try {
                await onReply(comment.trim())
                setComment('')
                edit(false)
              } catch (e) {
                warn(
                  e instanceof RequestFailure && e.status === 429
                    ? 'Aguarde um minuto para tentar de novo.'
                    : 'Não foi possível confirmar. Verifique a conexão e tente novamente.',
                )
              } finally {
                send(false)
              }
            }}
          >
            <label className="family-field">
              Comentário opcional
              <textarea
                rows={3}
                maxLength={300}
                value={comment}
                placeholder="Como foi a brincadeira?"
                onChange={(e) => setComment(e.target.value)}
                disabled={sending}
              />
              <small>
                {editing ? 'O novo comentário substitui o anterior. ' : ''}
                Somente a profissional poderá ler. Use dados fictícios.
              </small>
            </label>
            {error && (
              <p role="alert" className="family-alert">
                {error}
              </p>
            )}
            <button
              disabled={sending}
              className="family-button family-primary"
              type="submit"
            >
              <Check size={20} />
              {sending
                ? 'Salvando…'
                : editing
                  ? 'Salvar comentário'
                  : 'Fizemos'}
            </button>
            {editing && (
              <button
                className="family-button family-light portal-cancel"
                type="button"
                disabled={sending}
                onClick={() => {
                  setComment('')
                  edit(false)
                }}
              >
                Cancelar
              </button>
            )}
          </form>
        )}
        <footer>
          <strong>{value.professional}</strong> · {value.profession}
          <br />
          Disponível até {deadline.format(value.expires)} (Brasília)
        </footer>
      </article>
      <p className="portal-notice">
        {back
          ? 'Prévia com dados fictícios. Nada é enviado.'
          : 'Demonstração local. A profissional pode acompanhar a abertura e o retorno deste link. Quem tem o endereço pode responder. Evite encaminhá-lo.'}
      </p>
    </Frame>
  )
}

export function Portal({ token }: { token: string }) {
  const [value, update] = useState<ActivityView | null>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'gone' | 'offline'>(
    'loading',
  )
  const [retry, repeat] = useState(0)
  const draft = useRef('')
  const version = useRef(0)
  const submitting = useRef(false)
  function close() {
    draft.current = ''
    version.current++
    update(null)
    setState('gone')
  }
  useEffect(() => {
    if (state === 'gone') return
    if (!/^[a-zA-Z0-9_-]{43}$/.test(token)) {
      close()
      return
    }
    const check = async () => {
      if (document.hidden || submitting.current) return
      const request = ++version.current
      try {
        const view = await api<ActivityView>('portal/view', { token })
        if (request !== version.current) return
        if (view.expires <= Date.now()) return close()
        update(view)
        setState('ready')
      } catch (e) {
        if (request !== version.current) return
        if (e instanceof RequestFailure && e.status === 404) return close()
        setState('offline')
      }
    }
    void check()
    const timer = window.setInterval(check, 30000)
    const resume = () => {
      if (document.visibilityState === 'visible') void check()
    }
    document.addEventListener('visibilitychange', resume)
    window.addEventListener('pageshow', resume)
    return () => {
      version.current++
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', resume)
      window.removeEventListener('pageshow', resume)
    }
  }, [token, retry, state === 'gone'])
  useEffect(() => {
    if (!value) return
    const timer = window.setTimeout(
      close,
      Math.max(0, value.expires - Date.now()),
    )
    return () => window.clearTimeout(timer)
  }, [value?.expires])
  if (state === 'ready' && value)
    return (
      <ActivityPage
        value={value}
        draft={draft}
        onReply={async (comment) => {
          const id = ++version.current
          submitting.current = true
          try {
            const view = await api<ActivityView>('portal/reply', {
              token,
              comment,
            })
            if (id === version.current) update(view)
          } catch (e) {
            if (e instanceof RequestFailure && e.status === 404) close()
            else throw e
          } finally {
            submitting.current = false
          }
        }}
      />
    )
  return (
    <Frame>
      <section className="family-card portal-state" role="status">
        {state === 'gone' ? (
          <>
            <Link2Off size={28} />
            <h1>Acesso indisponível</h1>
            <p>
              Reabra o link recebido. Se o acesso continuar indisponível, peça
              outro à profissional.
            </p>
          </>
        ) : state === 'offline' ? (
          <>
            <h1>Não foi possível abrir a atividade</h1>
            <p>Confira se o servidor local está em execução.</p>
            <button
              className="family-button family-primary"
              onClick={() => {
                setState('loading')
                repeat((n) => n + 1)
              }}
            >
              <RefreshCw size={17} />
              Tentar novamente
            </button>
          </>
        ) : (
          <p>Abrindo atividade…</p>
        )}
      </section>
    </Frame>
  )
}
