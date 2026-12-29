import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  CircleAlert,
  Download,
  Link2,
  Plus,
  ReceiptText,
  X,
  Signature,
} from 'lucide-react'
import type { DocumentRequest } from './filenames'
import {
  type Clinic,
  type Visit,
  prettyDate,
  primaryGuardian,
  today,
} from './clinic'
import {
  type Plan,
  type Receipt,
  type Payment,
  addPlan,
  allocate,
  availablePlans,
  centsFromText,
  currency,
  issueReceipt,
  ledger,
  outstanding,
  pay,
  paymentMethods,
  planKinds,
  planLabel,
  planNumber,
  choiceLabel,
  remaining,
  uncovered,
} from './billing'
import './finance.css'
import './sign-actions.css'

export type FinanceProps = {
  data: Clinic
  childId: string | null
  save: (next: Clinic) => void
  busy: boolean
  download: (r: Receipt) => void
  sign?: (item: DocumentRequest) => void
  registerChild: () => void
}
type Panel =
  | { kind: 'plan'; visit?: Visit }
  | { kind: 'pay'; plan: Plan }
  | { kind: 'link'; visit: Visit }
  | { kind: 'issue'; payment: Payment }
const code = (n: number) => String(n).padStart(4, '0')
function visitLabel(data: Clinic, v: Visit) {
  const time = data.appointments.find((a) => a.id === v.appointmentId)?.time
  return prettyDate(v.date) + (time ? ' às ' + time : ' · Sem agendamento')
}
function nameOf(data: Clinic, id: string) {
  return data.children.find((c) => c.id === id)!.name
}
function period(p: Plan) {
  return (
    prettyDate(p.start) +
    (p.end === p.start
      ? ''
      : p.end
        ? ' a ' + prettyDate(p.end)
        : ' · Sem vencimento')
  )
}

function Form({
  title,
  close,
  action,
  busy,
  submit,
  children,
}: {
  title: string
  close: () => void
  action: string
  busy: boolean
  submit: (fields: FormData) => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const sent = useRef(false)
  const [error, report] = useState('')
  const [dirty, edited] = useState(false)
  const [discard, ask] = useState(false)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  function cancel() {
    if (dirty) ask(true)
    else close()
  }
  return (
    <dialog
      ref={ref}
      className="fin-dialog"
      aria-labelledby="fin-title"
      onCancel={(e) => {
        e.preventDefault()
        if (discard) ask(false)
        else cancel()
      }}
    >
      <form
        autoComplete="off"
        onChange={() => {
          report('')
          edited(true)
        }}
        onSubmit={(e) => {
          e.preventDefault()
          if (sent.current || busy || discard) return
          sent.current = true
          try {
            submit(new FormData(e.currentTarget))
          } catch (error) {
            sent.current = false
            report(
              error instanceof Error
                ? error.message
                : 'Confira os dados do lançamento.',
            )
          }
        }}
      >
        <header className="fin-row">
          <h2 id="fin-title">{title}</h2>
          <button
            type="button"
            aria-label="Fechar"
            className="fin-icon"
            onClick={cancel}
          >
            <X size={18} />
          </button>
        </header>
        <div className="fin-fields" inert={discard}>
          {children}
        </div>
        <footer>
          {discard ? (
            <>
              <p role="alert">Descartar as alterações?</p>
              <div className="fin-actions">
                <button type="button" className="fin-btn" onClick={close}>
                  Descartar
                </button>
                <button
                  type="button"
                  className="fin-btn fin-dark"
                  onClick={() => ask(false)}
                >
                  Continuar editando
                </button>
              </div>
            </>
          ) : (
            <>
              {error && <p role="alert">{error}</p>}
              <div className="fin-actions">
                <button className="fin-btn" type="button" onClick={cancel}>
                  Cancelar
                </button>
                <button
                  className="fin-btn fin-dark"
                  type="submit"
                  disabled={busy}
                >
                  <Check size={17} />
                  {action}
                </button>
              </div>
            </>
          )}
        </footer>
      </form>
    </dialog>
  )
}

type FormProps = Pick<FinanceProps, 'data' | 'busy'> & {
  close: () => void
  commit: (next: Clinic, message: string) => void
}
function NewPlan({
  data,
  childId,
  visit,
  busy,
  close,
  commit,
}: FormProps & { childId: string; visit?: Visit }) {
  const [kind, set] = useState<Plan['kind']>(visit ? 'single' : 'package')
  const [start, setStart] = useState(visit?.date || today())
  const single = kind === 'single'
  const monthly = kind === 'monthly'
  return (
    <Form
      title={visit ? 'Cobrança para a sessão' : 'Nova cobrança'}
      busy={busy}
      close={close}
      action={visit ? 'Criar e vincular' : 'Criar cobrança'}
      submit={(fields) => {
        const selected = visit?.childId || String(fields.get('childId'))
        const next = addPlan(data, {
          childId: selected,
          kind,
          start,
          end: single ? start : String(fields.get('end') || ''),
          units: single ? 1 : Number(fields.get('units')),
          cents: centsFromText(String(fields.get('amount'))),
        })
        commit(
          visit
            ? allocate(next, visit.id, ledger(next).plans.at(-1)!.id)
            : next,
          visit ? 'Cobrança criada e sessão vinculada.' : 'Cobrança criada.',
        )
      }}
    >
      {visit ? (
        <p>
          <strong>{nameOf(data, visit.childId)}</strong>
          <br />
          {visitLabel(data, visit)}
        </p>
      ) : (
        <label>
          Criança
          <select required name="childId" defaultValue={childId}>
            <option value="">Selecione</option>
            {data.children.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} · {prettyDate(c.birth)}
              </option>
            ))}
          </select>
        </label>
      )}
      <label>
        Tipo de cobrança
        <select
          value={kind}
          onChange={(e) => {
            const k = e.target.value as Plan['kind']
            set(k)
            if (k === 'single' && visit) setStart(visit.date)
          }}
        >
          {Object.entries(planKinds).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <div className={single ? '' : 'fin-split'}>
        <label>
          {single ? 'Data da sessão' : 'Início'}
          <input
            type="date"
            required
            value={start}
            max={visit?.date || '9999-12-31'}
            min="1900-01-01"
            readOnly={!!visit && single}
            onChange={(e) => setStart(e.target.value)}
          />
        </label>
        {!single && (
          <label>
            {monthly ? 'Fim da mensalidade' : 'Fim (opcional)'}
            <input
              name="end"
              required={monthly}
              type="date"
              min={visit?.date || start}
              max="9999-12-31"
            />
          </label>
        )}
      </div>
      <div className={single ? '' : 'fin-split'}>
        {!single && (
          <label>
            Sessões contratadas
            <input
              name="units"
              type="number"
              min={1}
              max={9999}
              defaultValue={4}
              required
            />
          </label>
        )}
        <label>
          Valor total (R$)
          <input
            required
            name="amount"
            maxLength={16}
            inputMode="decimal"
            placeholder="0,00"
          />
        </label>
      </div>
      <p className="fin-help">
        {monthly ? 'A mensalidade cobre somente o período informado. ' : ''}
        {visit
          ? 'Este vínculo usará uma sessão e ficará registrado no histórico.'
          : 'A cobrança ficará pendente até o registro de um pagamento.'}{' '}
        Nenhum dinheiro será movimentado.
      </p>
    </Form>
  )
}
function Collect({
  data,
  busy,
  plan,
  close,
  commit,
}: FormProps & { plan: Plan }) {
  const child = data.children.find((c) => c.id === plan.childId)!
  const due = outstanding(ledger(data), plan)
  return (
    <Form
      title="Registrar pagamento"
      action="Registrar e emitir recibo"
      busy={busy}
      close={close}
      submit={(fields) => {
        const paid = pay(data, {
          planId: plan.id,
          payer: String(fields.get('payer')).trim(),
          cpf: String(fields.get('cpf')).replace(/[.\s-]/g, ''),
          cents: centsFromText(String(fields.get('amount'))),
          method: String(fields.get('method')),
          date: String(fields.get('date')),
        })
        const next = issueReceipt(paid, ledger(paid).payments.at(-1)!.id)
        commit(
          next,
          'Pagamento registrado. Recibo ' +
            code(ledger(next).receipts.at(-1)!.number) +
            ' disponível para baixar.',
        )
      }}
    >
      <p>
        <strong>{child.name}</strong>
        <br />
        Nº {planNumber(ledger(data), plan)} · {planLabel(plan)}
      </p>
      <div className="fin-split">
        <label>
          Valor recebido (R$)
          <input
            name="amount"
            required
            maxLength={16}
            inputMode="decimal"
            defaultValue={(due / 100).toFixed(2).replace('.', ',')}
          />
        </label>
        <label>
          Data do pagamento
          <input
            name="date"
            type="date"
            required
            defaultValue={today()}
            min="1900-01-01"
            max={today()}
          />
        </label>
      </div>
      <p className="fin-help">
        Faltam {currency(due)}. Para um pagamento parcial, digite apenas o valor
        recebido.
      </p>
      <label>
        Forma de pagamento
        <select name="method">
          {paymentMethods.map((m) => (
            <option key={m}>{m}</option>
          ))}
        </select>
      </label>
      <label>
        Pagador
        <input
          required
          name="payer"
          defaultValue={primaryGuardian(child).name}
          maxLength={150}
          list="fin-contacts"
        />
      </label>
      <datalist id="fin-contacts">
        {child.guardians.map((g) => (
          <option key={g.id} value={g.name} />
        ))}
      </datalist>
      <label>
        CPF fictício (opcional)
        <input
          name="cpf"
          inputMode="numeric"
          placeholder="000.000.000-00"
          maxLength={14}
        />
      </label>
      <p className="fin-help">
        Confira os dados antes de registrar. O recibo de demonstração manterá os
        dados da emissão. Use apenas dados fictícios.
      </p>
    </Form>
  )
}

function LinkVisit({
  data,
  busy,
  visit,
  close,
  commit,
  create,
}: FormProps & { visit: Visit; create: () => void }) {
  const choices = availablePlans(data, visit)
  return (
    <Form
      title="Vincular sessão"
      busy={busy || !choices.length}
      action="Confirmar vínculo"
      close={close}
      submit={(fields) => {
        commit(
          allocate(data, visit.id, String(fields.get('plan'))),
          'Sessão vinculada à cobrança.',
        )
      }}
    >
      <p>
        <strong>{nameOf(data, visit.childId)}</strong>
        <br />
        {visitLabel(data, visit)}
      </p>
      {choices.length ? (
        <>
          <label>
            Cobrança com saldo
            <select
              required
              name="plan"
              defaultValue={choices.length === 1 ? choices[0].id : ''}
            >
              <option value="">Selecione</option>
              {choices.map((p) => (
                <option key={p.id} value={p.id}>
                  {choiceLabel(ledger(data), p)}
                </option>
              ))}
            </select>
          </label>
          <p className="fin-help">
            A confirmação usará uma unidade do saldo. O vínculo ficará
            registrado no histórico.
          </p>
        </>
      ) : (
        <p>Não há cobrança com saldo para essa data.</p>
      )}
      <button className="fin-btn" type="button" onClick={create}>
        <Plus size={17} /> Criar uma cobrança
      </button>
    </Form>
  )
}

export default function Finance({
  data,
  childId,
  save,
  busy,
  download,
  sign,
  registerChild,
}: FinanceProps) {
  const [filter, select] = useState(childId || data.children[0]?.id || '')
  const [panel, open] = useState<Panel | null>(null)
  const [message, notify] = useState('')
  const [error, report] = useState('')
  const [downloading, setDownload] = useState(false)
  const b = ledger(data)
  const visible = (p: { childId: string }) => !filter || p.childId === filter
  const plans = b.plans.filter(visible).reverse()
  const ids = new Set(plans.map((p) => p.id))
  const payments = b.payments.filter((pay) => ids.has(pay.planId)).reverse()
  const pending = uncovered(data)
    .filter(visible)
    .sort((a, b) => a.date.localeCompare(b.date))
  const total = plans.reduce((sum, p) => sum + p.cents, 0)
  const received = payments.reduce((sum, p) => sum + p.cents, 0)
  const now = today()
  const close = () => open(null)
  const commit = (next: Clinic, note: string) => {
    save(next)
    if (filter && ledger(next).plans.length > b.plans.length) {
      select(ledger(next).plans.at(-1)!.childId)
    }
    close()
    notify(note)
    report('')
    window.scrollTo(0, 0)
  }
  const props = { data, busy, close, commit }
  const changeFilter = (id: string) => {
    select(id)
    notify('')
    report('')
  }
  async function getReceipt(r: Receipt) {
    if (busy || downloading) return
    report('')
    setDownload(true)
    try {
      await download(r)
    } catch {
      report('Não foi possível baixar o recibo. Tente novamente.')
    } finally {
      setDownload(false)
    }
  }
  return (
    <section className="fin">
      <div className="fin-row fin-top">
        <h1>Financeiro</h1>
        <div className="fin-actions">
          {data.children.length > 0 && (
            <select
              aria-label="Filtrar por criança"
              value={filter}
              onChange={(e) => changeFilter(e.target.value)}
            >
              <option value="">Todas as crianças</option>
              {data.children.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} · {prettyDate(c.birth)}
                </option>
              ))}
            </select>
          )}
          <button
            className="fin-btn fin-dark"
            disabled={busy}
            onClick={() =>
              data.children.length ? open({ kind: 'plan' }) : registerChild()
            }
          >
            <Plus size={18} />
            {data.children.length ? 'Nova cobrança' : 'Cadastrar criança'}
          </button>
        </div>
      </div>
      {message && (
        <div role="status" className="fin-note">
          <Check size={18} />
          {busy ? 'Aguardando confirmação do salvamento…' : message}
        </div>
      )}
      {error && (
        <div role="alert" className="fin-note fin-warn">
          {error}
        </div>
      )}
      <div className="fin-layout">
        <aside className="fin-totals">
          <h2>A receber</h2>
          <div className="fin-amount">{currency(total - received)}</div>
          <div className="fin-bar" aria-hidden>
            <i
              style={{ width: (total ? (100 * received) / total : 0) + '%' }}
            />
          </div>
          <div className="fin-row">
            <span>Recebido</span>
            <strong>{currency(received)}</strong>
          </div>
          <div className="fin-row">
            <span>Contratado</span>
            <strong>{currency(total)}</strong>
          </div>
        </aside>
        {pending.length > 0 && (
          <section className="fin-block fin-pending">
            <h2>
              <CircleAlert size={20} /> Sessões sem cobrança
            </h2>
            <p className="fin-help">
              Vincule cada sessão finalizada a uma cobrança com saldo ou crie
              uma nova.
            </p>
            {pending.map((v) => (
              <div className="fin-row fin-pend" key={v.id}>
                <div>
                  <strong>{nameOf(data, v.childId)}</strong>
                  <small>{visitLabel(data, v)}</small>
                </div>
                <button
                  className="fin-btn"
                  disabled={busy}
                  onClick={() =>
                    open(
                      availablePlans(data, v).length
                        ? { kind: 'link', visit: v }
                        : { kind: 'plan', visit: v },
                    )
                  }
                >
                  <Link2 size={16} /> Vincular
                </button>
              </div>
            ))}
          </section>
        )}
        <div className="fin-main">
          <section className="fin-block">
            <h2>
              Cobranças <span>{plans.length}</span>
            </h2>
            {!plans.length && (
              <p className="fin-empty">
                {data.children.length
                  ? 'Crie uma cobrança avulsa, um pacote ou uma mensalidade.'
                  : 'Cadastre uma criança para registrar cobranças e pagamentos.'}
              </p>
            )}
            {plans.map((p) => {
              const due = outstanding(b, p)
              const status =
                due === 0 ? 'Pago' : due === p.cents ? 'Pendente' : 'Parcial'
              const balance = remaining(b, p)
              const history = b.allocations
                .filter((a) => a.planId === p.id)
                .map((a) => data.visits.find((v) => v.id === a.visitId)!)
              return (
                <article key={p.id} className="fin-plan">
                  <div className="fin-row">
                    <div>
                      <h3>{nameOf(data, p.childId)}</h3>
                      <small>
                        {planKinds[p.kind]} nº {planNumber(b, p)} · {period(p)}
                      </small>
                    </div>
                    <span className={'fin-state' + (due ? ' fin-open' : '')}>
                      {status}
                    </span>
                  </div>
                  <div className="fin-grid">
                    <div>
                      <small>Valor total</small>
                      <strong>{currency(p.cents)}</strong>
                    </div>
                    <div>
                      <small>A receber</small>
                      <strong>{currency(due)}</strong>
                    </div>
                    <div>
                      <small>Realizadas</small>
                      <strong>
                        {p.units - balance} de {p.units}
                      </strong>
                    </div>
                    <div>
                      <small>
                        {p.end && p.end < now ? 'Não utilizadas' : 'Saldo'}
                      </small>
                      <strong>
                        {balance} {balance === 1 ? 'sessão' : 'sessões'}
                      </strong>
                    </div>
                  </div>
                  <div className="fin-row">
                    {history.length ? (
                      <details>
                        <summary>
                          Sessões vinculadas <ChevronDown size={17} />
                        </summary>
                        {history.map((v) => (
                          <small key={v.id}>{visitLabel(data, v)}</small>
                        ))}
                      </details>
                    ) : (
                      <span className="fin-help">
                        {p.end && p.end < now
                          ? 'Período encerrado'
                          : p.start > now
                            ? 'Período futuro'
                            : 'Sem sessões vinculadas'}
                      </span>
                    )}
                    {due > 0 && (
                      <button
                        className="fin-btn"
                        disabled={busy}
                        onClick={() => open({ kind: 'pay', plan: p })}
                      >
                        Registrar pagamento <ArrowUpRight size={17} />
                      </button>
                    )}
                  </div>
                </article>
              )
            })}
          </section>
          <section className="fin-block">
            <h2>Pagamentos e recibos</h2>
            {!payments.length && (
              <p className="fin-empty">Nenhum pagamento registrado.</p>
            )}
            {payments.map((payment) => {
              const receipt = b.receipts.find((r) => r.paymentId === payment.id)
              const plan = b.plans.find((p) => p.id === payment.planId)!
              return (
                <div className="fin-row fin-payment" key={payment.id}>
                  <div>
                    <strong>
                      {receipt?.childName || nameOf(data, plan.childId)}
                    </strong>
                    <small>
                      {planKinds[plan.kind]} nº {planNumber(b, plan)} ·{' '}
                      {prettyDate(payment.date)}
                    </small>
                    <small>Pagador · {payment.payer}</small>
                  </div>
                  <div>
                    <strong>{currency(payment.cents)}</strong>
                    <small>{payment.method}</small>
                  </div>
                  {receipt ? (
                    <div className="fin-actions sign-receipt-actions">
                      <button
                        className="fin-btn"
                        disabled={busy || downloading}
                        onClick={() => void getReceipt(receipt)}
                      >
                        <Download size={16} /> Recibo {code(receipt.number)} ·
                        PDF
                      </button>
                      {sign && (
                        <button
                          type="button"
                          className="fin-btn sign-action"
                          aria-label={`Assinatura do recibo ${code(receipt.number)}`}
                          aria-haspopup="dialog"
                          disabled={busy || downloading}
                          onClick={() => sign(receipt)}
                        >
                          <Signature size={17} aria-hidden="true" />
                          Assinatura
                        </button>
                      )}
                    </div>
                  ) : (
                    <button
                      className="fin-btn"
                      disabled={busy}
                      onClick={() => open({ kind: 'issue', payment })}
                    >
                      <ReceiptText size={17} /> Emitir recibo
                    </button>
                  )}
                </div>
              )
            })}
            <p className="fin-help">
              Recibos de demonstração. Nenhuma movimentação financeira é
              realizada.
            </p>
          </section>
        </div>
      </div>
      {panel?.kind === 'plan' && (
        <NewPlan {...props} childId={filter} visit={panel.visit} />
      )}
      {panel?.kind === 'pay' && <Collect {...props} plan={panel.plan} />}
      {panel?.kind === 'link' && (
        <LinkVisit
          {...props}
          visit={panel.visit}
          create={() => open({ kind: 'plan', visit: panel.visit })}
        />
      )}
      {panel?.kind === 'issue' && (
        <Form
          title="Emitir recibo"
          busy={busy}
          close={close}
          action="Emitir recibo"
          submit={() => {
            const next = issueReceipt(data, panel.payment.id)
            commit(
              next,
              'Recibo ' +
                code(ledger(next).receipts.at(-1)!.number) +
                ' disponível para baixar.',
            )
          }}
        >
          <p>
            <strong>{panel.payment.payer}</strong>
          </p>
          <p>
            {currency(panel.payment.cents)} · {panel.payment.method} ·{' '}
            {prettyDate(panel.payment.date)}
          </p>
          <p className="fin-help">
            O recibo de demonstração manterá os dados desta emissão.
          </p>
        </Form>
      )}
    </section>
  )
}
