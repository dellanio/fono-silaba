import { useEffect, useId, useRef, useState } from 'react'
import {
  Check,
  ChevronLeft,
  ClipboardCheck,
  FileText,
  Plus,
  Save,
  Undo2,
  X,
} from 'lucide-react'
import { prettyDate, type Goal } from './clinic'
import { percent, total } from './domain'
import { record, undo, type Session } from './session'
import type { TeamCommand, TeamSlot } from './team'
import './team-visit.css'

type Props = {
  slot: TeamSlot
  takeover?: boolean
  run: (command: TeamCommand) => Promise<void>
  close: () => void
  busy: boolean
}
type Stage = 'edit' | 'review' | 'discard'
const fields = [
  ['activity', 'Atividade da sessão'],
  ['observation', 'Resposta da criança'],
  ['guidance', 'Orientações aos responsáveis'],
  ['next', 'Próxima sessão'],
] as const
const categories = ['Sem apoio', 'Com apoio', 'Erro']
function attempts(n: number) {
  return n === 1 ? '1 tentativa' : n + ' tentativas'
}

export function sessionCopy(goals: Goal[], session: Session) {
  const lines = goals.map(({ name }, i) => {
    const row = session.rows[i]
    const rate = percent(row)
    const counts = categories
      .map((label, c) => row[c] + ' ' + label.toLocaleLowerCase('pt-BR'))
      .join(' · ')
    return (
      name + '\n' + counts + (rate === null ? '' : ' · ' + rate + '% sem apoio')
    )
  })
  for (const [key, label] of fields) {
    if (session.note[key]) lines.push(label + '\n' + session.note[key])
  }
  return lines.join('\n\n')
}

export default function TeamVisit(props: Props) {
  if (!props.slot.canAttend || !props.slot.clinical) return null
  return <SessionDialog key={props.slot.id} {...props} />
}

function SessionDialog({ slot, run, close, busy, takeover }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const recovery = useRef<HTMLTextAreaElement>(null)
  const { session: original, goals } = slot.clinical!
  const [session, set] = useState(original)
  const [stage, change] = useState<Stage>('edit')
  const [error, warn] = useState('')
  const [conflict, markConflict] = useState(false)
  const [saving, work] = useState(false)
  const closed = session.closed !== null
  const editing = !closed && stage === 'edit'
  const blocked = busy || saving
  const dirty =
    !closed &&
    (session.log.length !== original.log.length ||
      session.log.some((entry, i) => entry !== original.log[i]) ||
      fields.some(([key]) => session.note[key] !== original.note[key]))
  const count = session.rows.reduce((n, r) => n + total(r), 0)

  useEffect(() => {
    const d = dialog.current!
    d.showModal()
    return () => d.close()
  }, [])
  useEffect(() => {
    panel.current?.scrollTo(0, 0)
    panel.current?.focus()
  }, [stage])
  useEffect(() => {
    if (!dirty) return
    const protect = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = true
    }
    window.addEventListener('beforeunload', protect)
    return () => window.removeEventListener('beforeunload', protect)
  }, [dirty])

  function leave() {
    if (blocked) return
    if (stage === 'discard') change('edit')
    else if (dirty) change('discard')
    else close()
  }
  async function save(finish: boolean) {
    if (
      blocked ||
      conflict ||
      closed ||
      stage === 'discard' ||
      (finish && (stage !== 'review' || !count))
    )
      return
    work(true)
    warn('')
    try {
      await run({ kind: 'session', id: slot.id, session, finish })
      close()
    } catch (e) {
      warn(
        e instanceof Error
          ? e.message
          : 'Não foi possível salvar a sessão. Tente novamente.',
      )
      markConflict(e instanceof Error && 'status' in e && e.status === 409)
      panel.current?.scrollTo(0, 0)
      work(false)
    }
  }
  const title = closed
    ? 'Evolução finalizada'
    : stage === 'review'
      ? 'Revisar evolução'
      : stage === 'discard'
        ? 'Alterações pendentes'
        : 'Registrar tentativas'
  return (
    <dialog
      ref={dialog}
      className="tv-modal"
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault()
        leave()
      }}
    >
      <header>
        <div>
          <h2 id={titleId}>{title}</h2>
          <p>
            <strong>{slot.childName}</strong> · {prettyDate(slot.date)} às{' '}
            {slot.time}
          </p>
          <p>
            {takeover && 'Horário de '}
            {session.author?.name ?? slot.providerName}
            {session.author && ' · CRFa ' + session.author.crfa}
          </p>
        </div>
        <button
          type="button"
          className="tv-button tv-close"
          aria-label={
            stage === 'discard' ? 'Voltar à sessão' : 'Fechar atendimento'
          }
          disabled={blocked}
          onClick={leave}
        >
          <X size={19} aria-hidden />
        </button>
      </header>
      <div ref={panel} className="tv-content" tabIndex={-1}>
        {stage === 'discard' ? (
          <p>
            Há alterações sem salvar. Se sair agora, você perderá as tentativas
            e anotações feitas desde o último salvamento.
          </p>
        ) : (
          <>
            {takeover && (
              <p className="tv-notice">
                O profissional saiu da equipe. Confira os registros antes de
                concluir. A evolução ficará em seu nome.
              </p>
            )}
            {error && (
              <div className="tv-error">
                <p role="alert">{error}</p>
                {conflict && (
                  <>
                    <p>
                      Copie as anotações para um local privado antes de sair.
                      Atualize a agenda e confira o atendimento antes de refazer
                      o registro.
                    </p>
                    <textarea
                      readOnly
                      ref={recovery}
                      aria-label="Anotações e contagens para recuperação"
                      rows={4}
                      value={sessionCopy(goals, session)}
                    />
                    <button
                      type="button"
                      className="tv-button"
                      onClick={() => {
                        recovery.current?.focus()
                        recovery.current?.select()
                      }}
                    >
                      Selecionar texto para copiar
                    </button>
                  </>
                )}
              </div>
            )}
            <div className="tv-summary">
              <strong aria-live="polite">{attempts(count)}</strong>
              {editing && (
                <button
                  type="button"
                  className="tv-button"
                  disabled={blocked || !session.log.length}
                  onClick={() => set(undo)}
                >
                  <Undo2 size={16} aria-hidden />
                  Desfazer
                </button>
              )}
            </div>
            {goals.map((goal, index) => {
              const row = session.rows[index]
              const rate = percent(row)
              return (
                <section key={goal.id} className="tv-goal">
                  <div className="tv-goal-title">
                    <h3>{goal.name}</h3>
                    <span>
                      {rate === null
                        ? 'Sem tentativas'
                        : attempts(total(row)) + ' · ' + rate + '% sem apoio'}
                    </span>
                  </div>
                  {goal.criterion && <p>{goal.criterion}</p>}
                  <div className="tv-counts">
                    {categories.map((label, category) =>
                      editing ? (
                        <button
                          type="button"
                          key={label}
                          disabled={blocked || row[category] >= 1000000}
                          aria-label={
                            label + ' · ' + goal.name + ' · ' + row[category]
                          }
                          onClick={() =>
                            set((s) =>
                              record(s, { goal: index, category, delta: 1 }),
                            )
                          }
                        >
                          <span>{label}</span>
                          <strong>{row[category]}</strong>
                          <Plus size={17} aria-hidden />
                        </button>
                      ) : (
                        <div key={label}>
                          <span>{label}</span>
                          <strong>{row[category]}</strong>
                        </div>
                      ),
                    )}
                  </div>
                </section>
              )
            })}
            <section className="tv-notes">
              <h3>
                <FileText size={18} aria-hidden />
                Evolução{editing && <small>Opcional</small>}
              </h3>
              {fields.map(([key, label]) =>
                editing ? (
                  <label key={key}>
                    {label}
                    <textarea
                      rows={3}
                      disabled={blocked}
                      maxLength={1800}
                      value={session.note[key]}
                      onChange={(e) => {
                        const value = e.target.value
                        set((s) => ({
                          ...s,
                          note: { ...s.note, [key]: value },
                        }))
                      }}
                    />
                  </label>
                ) : (
                  <div key={key}>
                    <strong>{label}</strong>
                    <p>{session.note[key] || 'Sem registro'}</p>
                  </div>
                ),
              )}
            </section>
            {!takeover && stage === 'review' && (
              <p className="tv-notice">
                Ao finalizar, você confirma a presença e registra a evolução em
                seu nome. A titular pode consultar a evolução. A recepção vê
                apenas os dados do agendamento.
              </p>
            )}
          </>
        )}
      </div>
      <footer key={stage}>
        {closed ? (
          <button
            type="button"
            className="tv-button tv-primary"
            onClick={close}
            disabled={blocked}
          >
            Voltar à agenda
          </button>
        ) : stage === 'discard' ? (
          <>
            <button
              type="button"
              className="tv-button tv-warn"
              onClick={close}
              disabled={blocked}
            >
              Sair sem salvar
            </button>
            <button
              type="button"
              className="tv-button tv-primary"
              onClick={() => change('edit')}
              disabled={blocked}
            >
              Continuar editando
            </button>
          </>
        ) : stage === 'review' ? (
          <>
            <button
              type="button"
              className="tv-button"
              onClick={() => change('edit')}
              disabled={blocked}
            >
              <ChevronLeft size={16} aria-hidden />
              Voltar
            </button>
            <button
              type="button"
              className="tv-button tv-primary"
              onClick={() => void save(true)}
              disabled={blocked || conflict}
            >
              <Check size={17} aria-hidden />
              {saving ? 'Salvando…' : 'Confirmar e finalizar'}
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              className="tv-button"
              onClick={() => void save(false)}
              disabled={blocked || !dirty || conflict}
            >
              <Save size={17} aria-hidden />
              {saving ? 'Salvando…' : 'Salvar rascunho'}
            </button>
            <button
              type="button"
              className="tv-button tv-primary"
              onClick={() => change('review')}
              disabled={blocked || !count || conflict}
            >
              <ClipboardCheck size={17} aria-hidden />
              Revisar
            </button>
          </>
        )}
      </footer>
    </dialog>
  )
}
