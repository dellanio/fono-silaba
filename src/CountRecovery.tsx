import { useState, useRef, useEffect } from 'react'
import {
  ArrowRight,
  Check,
  CloudOff,
  History,
  LockKeyhole,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react'
import { prettyDate, type Clinic, type Visit } from './clinic'
import { countTotal, reviewCounts, type CountReview } from './counts'
import type { StoredCount } from './countStore'
import type { CountStatus } from './countJournal'
import './countRecovery.css'

const displayDate = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
})
export function PendingNotice({
  n,
  open,
  disabled,
}: {
  n: number
  open: () => void
  disabled: boolean
}) {
  return (
    <div className="cr-banner">
      <History aria-hidden size={21} />
      <div>
        <strong>
          {n === 1
            ? '1 contagem para conferir'
            : n + ' contagens para conferir'}
        </strong>
        <p>Este navegador guardou tentativas que ficaram sem confirmação.</p>
      </div>
      <button className="action dark" onClick={open} disabled={disabled}>
        Conferir <ArrowRight size={16} />
      </button>
    </div>
  )
}

export function CountWarning({
  status,
  retryable,
}: {
  status: CountStatus
  retryable?: boolean
}) {
  const text =
    status === 'saved'
      ? 'Contagem guardada neste navegador por até 24 horas. As anotações pendentes ficam só nesta aba.'
      : status === 'writing' || status === 'starting'
        ? 'Preparando uma cópia da contagem. Mantenha a aba aberta.'
        : status === 'unavailable'
          ? 'Cópia local indisponível. Mantenha esta aba aberta até salvar.'
          : 'As alterações pendentes estão nesta aba.'
  return (
    <span className="cr-warning">
      <CloudOff size={18} aria-hidden />
      <span>
        {text}
        {retryable &&
          ' O envio será tentado novamente quando a conexão voltar.'}
      </span>
    </span>
  )
}
function Comparison({
  review,
  demo,
}: {
  review: Exclude<CountReview, { state: 'blocked' }>
  demo: boolean
}) {
  const { child, visit, current, state } = review
  const { rows } = visit.session
  return (
    <>
      <h3>{child}</h3>
      <p>Sessão de {prettyDate(visit.date)}</p>
      <div className="cr-totals">
        <span>
          {demo ? 'Na sessão' : 'No servidor'}
          <strong>{countTotal(current)}</strong>
        </span>
        <ArrowRight aria-hidden size={22} />
        <span>
          Na cópia<strong>{countTotal(rows)}</strong>
        </span>
      </div>
      <table aria-label="Tentativas por meta na sessão e na cópia">
        <thead>
          <tr>
            <th scope="col">Meta</th>
            <th scope="col">Acerto</th>
            <th scope="col">Apoio</th>
            <th scope="col">Erro</th>
          </tr>
        </thead>
        <tbody>
          {visit.goals.map((g, i) => (
            <tr key={g.id}>
              <th scope="row">{g.name}</th>
              {rows[i].map((n, j) => (
                <td key={j}>
                  {n === current[i][j] ? (
                    n
                  ) : (
                    <strong className="cr-delta">
                      {current[i][j]} → {n}
                    </strong>
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {state === 'ready' ? (
        <p className="cr-info">
          Apenas a contagem e o histórico de toques serão recuperados. As
          anotações da sessão permanecem como estão. A evolução continua aberta.
        </p>
      ) : (
        <p className="cr-info" role="status">
          {state === 'same'
            ? 'Estas tentativas já estão salvas. Você pode descartar a cópia.'
            : 'A contagem mudou em outro atendimento ou aba. Compare os valores e revise a sessão antes de descartar a cópia. A recuperação automática está bloqueada.'}
        </p>
      )}
    </>
  )
}
type Props = {
  data: Clinic
  items: StoredCount[]
  demo: boolean
  status: CountStatus
  close: () => void
  apply: (item: StoredCount, v: Visit) => Promise<void>
  discard: (item: StoredCount) => void
}
function Detail({
  data,
  item,
  demo,
  apply,
  discard,
}: { item: StoredCount } & Pick<Props, 'data' | 'demo' | 'apply' | 'discard'>) {
  const review = reviewCounts(data, item.draft)
  const [confirm, ask] = useState(false)
  const [error, warn] = useState('')
  const [saving, wait] = useState(false)
  return (
    <>
      {!demo && item.at > 0 && (
        <p className="cr-time">
          Cópia de {displayDate.format(item.at)} · Horário de São Paulo
        </p>
      )}
      {review.state === 'blocked' ? (
        <p className="cr-info">
          Esta cópia não pode ser aplicada. Confira a ficha, o consentimento, as
          metas e se a sessão ainda está aberta.
        </p>
      ) : (
        <Comparison review={review} demo={demo} />
      )}
      {error && <p role="alert">{error}</p>}
      {confirm ? (
        <div className="cr-confirm">
          <p>
            Descartar esta cópia do navegador? Os dados do consultório serão
            mantidos. Não será possível recuperar os toques descartados.
          </p>
          <div className="cr-actions">
            <button className="action light" onClick={() => ask(false)}>
              Cancelar
            </button>
            <button
              className="action dark"
              onClick={() => {
                try {
                  discard(item)
                } catch (e) {
                  warn((e as Error).message)
                  ask(false)
                }
              }}
            >
              Confirmar descarte
            </button>
          </div>
        </div>
      ) : (
        <div className="cr-actions">
          {!demo && (
            <button
              className="cr-plain"
              onClick={() => ask(true)}
              disabled={saving}
            >
              <Trash2 size={16} /> Descartar cópia
            </button>
          )}
          {review.state === 'ready' && (
            <button
              className="action dark"
              disabled={saving}
              onClick={async () => {
                wait(true)
                warn('')
                try {
                  await apply(item, review.visit)
                } catch (e) {
                  wait(false)
                  warn((e as Error).message)
                }
              }}
            >
              {saving ? (
                <>
                  <Check size={17} />
                  Salvando…
                </>
              ) : (
                <>
                  <RotateCcw size={17} />
                  Recuperar contagem
                </>
              )}
            </button>
          )}
        </div>
      )}
    </>
  )
}
export default function CountRecovery({
  data,
  items,
  demo,
  status,
  close,
  apply,
  discard,
}: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const [selected, select] = useState('')
  const [busy, work] = useState(false)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  const item = items.find((v) => v.key === selected) ?? items[0]
  return (
    <dialog
      ref={ref}
      className="cr-dialog"
      aria-labelledby="cr-title"
      onCancel={(e) => (busy ? e.preventDefault() : close())}
    >
      <header>
        <h2 id="cr-title">Recuperar contagem</h2>
        <button
          className="cr-plain"
          disabled={busy}
          onClick={close}
          aria-label="Fechar"
        >
          <X size={21} />
        </button>
      </header>
      {demo ? (
        <p className="cr-demo">
          <History size={18} /> Simulação com um acerto a mais na primeira meta.
          Ao confirmar, a contagem muda apenas nesta prévia.
        </p>
      ) : (
        <p className="cr-demo">
          <LockKeyhole size={18} /> Cópias temporárias deste navegador. Confira
          os valores antes de recuperar.
        </p>
      )}
      {items.length > 1 && (
        <label>
          Escolha uma cópia
          <select
            value={item.key}
            disabled={busy}
            onChange={(e) => select(e.target.value)}
          >
            {items.map((v, i) => {
              const r = reviewCounts(data, v.draft)
              return (
                <option key={v.key} value={v.key}>
                  {i + 1} · {r.state === 'blocked' ? 'Indisponível' : r.child}{' '}
                  {v.at ? displayDate.format(v.at) : ''}
                </option>
              )
            })}
          </select>
        </label>
      )}
      {item ? (
        <Detail
          key={item.key}
          data={data}
          item={item}
          demo={demo}
          discard={discard}
          apply={async (entry, v) => {
            work(true)
            try {
              await apply(entry, v)
            } finally {
              work(false)
            }
          }}
        />
      ) : (
        <p role="status" className="cr-info">
          {demo
            ? 'Para simular a recuperação, registre uma tentativa e deixe a sessão aberta.'
            : status === 'starting'
              ? 'Verificando este navegador…'
              : status === 'unavailable'
                ? 'Não foi possível consultar as cópias. Confira a conexão e o armazenamento do navegador.'
                : 'Nenhuma contagem pendente neste navegador.'}
        </p>
      )}
    </dialog>
  )
}
