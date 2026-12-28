import { today, uid, prettyDate, type Clinic, type Visit } from './clinic.ts'

export type Plan = {
  id: string
  childId: string
  kind: 'single' | 'package' | 'monthly'
  start: string
  end: string
  units: number
  cents: number
}
export type Allocation = { visitId: string; planId: string }
export type Payment = {
  id: string
  planId: string
  payer: string
  cpf: string
  cents: number
  method: string
  date: string
}
export type Receipt = {
  id: string
  number: number
  paymentId: string
  childId: string
  childName: string
  payer: string
  cpf: string
  cents: number
  method: string
  date: string
  issued: string
  description: string
  author: { name: string; profession: string; office: string; crfa: string }
}
export type Billing = {
  plans: Plan[]
  payments: Payment[]
  receipts: Receipt[]
  allocations: Allocation[]
}

export const planKinds = {
  single: 'Avulso',
  package: 'Pacote',
  monthly: 'Mensalidade',
}
export const paymentMethods = [
  'Pix',
  'Dinheiro',
  'Cartão de débito',
  'Cartão de crédito',
  'Transferência',
  'Outro',
]
export const emptyBilling = (): Billing => ({
  plans: [],
  payments: [],
  receipts: [],
  allocations: [],
})
// Contas da versão 0.3 não têm lançamentos, mas podem ter evoluções já finalizadas.
export const ledger = (d: Clinic): Billing =>
  d.billing === undefined ? emptyBilling() : d.billing
const real = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
})
export const currency = (cents: number) => real.format(cents / 100)
const amount = (x: number) =>
  Number.isSafeInteger(x) && x > 0 && x <= 9999999999

export function centsFromText(value: string) {
  const raw = value.trim()
  const formatted = /^\d{1,3}(?:\.\d{3})+,\d{1,2}$/.test(raw)
  const normalized = formatted ? raw.replaceAll('.', '') : raw
  if (!/^\d+(?:[.,]\d{1,2})?$/.test(normalized))
    throw Error(
      'Digite o valor em reais com até duas casas decimais, como 125,50.',
    )
  const [reais, centavos = ''] = normalized.split(/[,.]/)
  const valueInCents = Number(reais + centavos.padEnd(2, '0'))
  if (!amount(valueInCents))
    throw Error('O valor deve ser de R$ 0,01 a R$ 99.999.999,99.')
  return valueInCents
}
export function planLabel(p: Plan) {
  return (
    planKinds[p.kind] +
    ' · ' +
    p.units +
    (p.units === 1 ? ' sessão' : ' sessões') +
    ' · ' +
    prettyDate(p.start) +
    (p.end && p.end !== p.start ? ' a ' + prettyDate(p.end) : '')
  )
}
// Os planos só são acrescentados. A posição permanece a mesma ao filtrar por criança.
export function planNumber(b: Billing, p: Plan) {
  return String(b.plans.findIndex((item) => item.id === p.id) + 1).padStart(
    3,
    '0',
  )
}
export function choiceLabel(b: Billing, p: Plan) {
  return (
    'Nº ' +
    planNumber(b, p) +
    ' · ' +
    planLabel(p) +
    ' · ' +
    currency(p.cents) +
    ' · Saldo ' +
    remaining(b, p)
  )
}
export function remaining(b: Billing, p: Plan) {
  return p.units - b.allocations.filter((a) => a.planId === p.id).length
}
export function outstanding(b: Billing, p: Plan) {
  return (
    p.cents -
    b.payments.reduce(
      (sum, pmt) => (pmt.planId === p.id ? sum + pmt.cents : sum),
      0,
    )
  )
}
const billable = (v: Visit) =>
  !!v.session.closed || v.session.versions.length > 0
const covers = (p: Plan, v: Visit) =>
  p.childId === v.childId && v.date >= p.start && (!p.end || v.date <= p.end)
export function availablePlans(d: Clinic, v: Visit) {
  const b = ledger(d)
  if (b.allocations.some((a) => a.visitId === v.id)) return []
  return b.plans.filter((p) => covers(p, v) && remaining(b, p) > 0)
}
export function uncovered(d: Clinic) {
  const used = new Set(ledger(d).allocations.map((a) => a.visitId))
  return d.visits.filter((v) => billable(v) && !used.has(v.id))
}

function receiptSnapshot(
  d: Clinic,
  p: Plan,
  payment: Payment,
  id: string,
  number: number,
  issued: string,
): Receipt {
  const child = d.children.find((x) => x.id === p.childId)!
  const { name, profession, office, crfa } = d.profile
  return {
    id,
    number,
    issued,
    paymentId: payment.id,
    childId: child.id,
    childName: child.name,
    payer: payment.payer,
    cpf: payment.cpf,
    cents: payment.cents,
    method: payment.method,
    date: payment.date,
    description: planLabel(p),
    author: { name, profession, office, crfa },
  }
}

function updated(d: Clinic, b: Billing): Clinic {
  const next = { ...d, billing: b }
  validateBilling(next, d)
  return next
}
export function addPlan(d: Clinic, input: Omit<Plan, 'id'>) {
  const b = ledger(d)
  return updated(d, { ...b, plans: [...b.plans, { ...input, id: uid() }] })
}
export function pay(d: Clinic, input: Omit<Payment, 'id'>) {
  const b = ledger(d)
  return updated(d, {
    ...b,
    payments: [...b.payments, { ...input, id: uid() }],
  })
}
export function issueReceipt(d: Clinic, paymentId: string) {
  const b = ledger(d)
  if (b.receipts.some((r) => r.paymentId === paymentId)) return d
  const payment = b.payments.find((p) => p.id === paymentId)
  if (!payment) throw Error('Selecione um pagamento registrado.')
  const plan = b.plans.find((p) => p.id === payment.planId)!
  const receipt = receiptSnapshot(
    d,
    plan,
    payment,
    uid(),
    b.receipts.length + 1,
    today(),
  )
  return updated(d, { ...b, receipts: [...b.receipts, receipt] })
}
export function allocate(d: Clinic, visitId: string, planId: string) {
  const b = ledger(d)
  const current = b.allocations.find((a) => a.visitId === visitId)
  if (current?.planId === planId) return d
  if (current) throw Error('Esta sessão já foi vinculada.')
  return updated(d, {
    ...b,
    allocations: [...b.allocations, { visitId, planId }],
  })
}

const validDate = (s: string) =>
  typeof s === 'string' &&
  /^\d{4}-\d\d-\d\d$/.test(s) &&
  Number.isFinite(Date.parse(s)) &&
  new Date(s).toISOString().slice(0, 10) === s
const validText = (s: string) =>
  typeof s === 'string' && s.trim() !== '' && s.length <= 150
const validId = (s: string) => typeof s === 'string' && /^[\w-]{1,64}$/.test(s)
// Igualdade sem depender da ordem das colunas do JSONB.
function same(x: unknown, y: unknown): boolean {
  if (x === y) return true
  if (
    !x ||
    !y ||
    typeof x !== 'object' ||
    typeof y !== 'object' ||
    Array.isArray(x) ||
    Array.isArray(y)
  )
    return false
  const keys = Object.keys(x)
  return (
    keys.length === Object.keys(y).length &&
    keys.every(
      (k) => Object.hasOwn(y, k) && same(Reflect.get(x, k), Reflect.get(y, k)),
    )
  )
}
function exact(row: object, keys: string[]) {
  return (
    !!row &&
    Object.keys(row).length === keys.length &&
    keys.every((k) => Object.hasOwn(row, k))
  )
}

export function validateBilling(d: Clinic, prev?: Clinic): void {
  const b = ledger(d)
  const old = prev ? ledger(prev) : emptyBilling()
  const keys = ['plans', 'payments', 'receipts', 'allocations'] as const
  if (!b || !exact(b, [...keys])) throw Error('Dados financeiros inválidos.')
  for (const key of keys) {
    const rows = b[key]
    if (!Array.isArray(rows) || old[key].some((r, i) => !same(r, rows[i])))
      throw Error('Mantenha os lançamentos financeiros já registrados.')
  }
  const now = today()
  const children = new Set(d.children.map((c) => c.id))
  const visits = new Map(d.visits.map((v) => [v.id, v]))
  const plans = new Map<string, Plan>()
  const payments = new Map<string, Payment>()
  const units = new Map<string, number>()
  const balances = new Map<string, number>()
  for (const p of b.plans) {
    if (
      !exact(p, ['id', 'childId', 'kind', 'start', 'end', 'units', 'cents']) ||
      !validId(p.id) ||
      plans.has(p.id) ||
      !children.has(p.childId) ||
      typeof p.kind !== 'string' ||
      !Object.hasOwn(planKinds, p.kind)
    )
      throw Error('Confira a criança e o tipo da cobrança.')
    if (
      !validDate(p.start) ||
      (p.end !== '' && (!validDate(p.end) || p.end < p.start)) ||
      (p.kind === 'monthly' && !p.end)
    )
      throw Error(
        'Confira o período da cobrança. A mensalidade exige uma data final.',
      )
    if (
      !amount(p.cents) ||
      !Number.isSafeInteger(p.units) ||
      p.units < 1 ||
      p.units > 9999 ||
      (p.kind === 'single' && p.units !== 1)
    )
      throw Error('Confira o valor e a quantidade de sessões contratadas.')
    plans.set(p.id, p)
    units.set(p.id, p.units)
    balances.set(p.id, p.cents)
  }
  const allocated = new Set<string>()
  for (const a of b.allocations) {
    if (!exact(a, ['visitId', 'planId']) || allocated.has(a.visitId))
      throw Error('Uma sessão só pode ser vinculada uma vez.')
    const p = plans.get(a.planId),
      v = visits.get(a.visitId)
    if (!v || !billable(v))
      throw Error('Finalize a evolução antes de vincular a sessão.')
    if (!p || !covers(p, v))
      throw Error(
        'Escolha uma cobrança válida para a criança e a data da sessão.',
      )
    const balance = units.get(p.id)!
    if (balance <= 0) throw Error('A cobrança não tem saldo de sessões.')
    units.set(p.id, balance - 1)
    allocated.add(v.id)
  }
  for (const pay of b.payments) {
    if (
      !exact(pay, [
        'id',
        'planId',
        'payer',
        'cpf',
        'method',
        'date',
        'cents',
      ]) ||
      !validId(pay.id) ||
      payments.has(pay.id) ||
      !plans.has(pay.planId)
    )
      throw Error('Confira o vínculo do pagamento.')
    if (
      !validText(pay.payer) ||
      typeof pay.cpf !== 'string' ||
      (pay.cpf !== '' && !/^\d{11}$/.test(pay.cpf))
    )
      throw Error(
        'Informe o pagador. O CPF fictício deve ter 11 dígitos ou ficar em branco.',
      )
    if (
      !paymentMethods.includes(pay.method) ||
      !validDate(pay.date) ||
      pay.date > now
    )
      throw Error(
        'Confira a forma e a data do pagamento. Não use uma data futura.',
      )
    const balance = balances.get(pay.planId)!
    if (!amount(pay.cents) || pay.cents > balance)
      throw Error(
        'O valor recebido deve ser positivo e não pode ultrapassar ' +
          currency(balance) +
          '.',
      )
    payments.set(pay.id, pay)
    balances.set(pay.planId, balance - pay.cents)
  }
  const receipts = new Set<string>(),
    receipted = new Set<string>()
  for (const [i, r] of b.receipts.entries()) {
    if (
      !r ||
      !validId(r.id) ||
      receipts.has(r.id) ||
      r.number !== i + 1 ||
      receipted.has(r.paymentId)
    )
      throw Error('Confira a sequência e a identificação dos recibos.')
    const payment = payments.get(r.paymentId)
    if (
      !payment ||
      !validDate(r.issued) ||
      r.issued < payment.date ||
      r.issued > now
    )
      throw Error('Confira o pagamento e a data de emissão do recibo.')
    const plan = plans.get(payment.planId)!
    const expected = receiptSnapshot(d, plan, payment, r.id, i + 1, r.issued)
    // Cadastros podem ter mudado depois da emissão. O prefixo imutável já foi conferido.
    if (i < old.receipts.length) {
      expected.author = r.author
      expected.childName = r.childName
    }
    if (
      !validText(r.childName) ||
      !r.author ||
      ![
        r.author.name,
        r.author.office,
        r.author.profession,
        r.author.crfa,
      ].every(validText) ||
      !same(r, expected)
    )
      throw Error(
        'Os dados do recibo devem corresponder ao pagamento e à ficha de emissão.',
      )
    receipts.add(r.id)
    receipted.add(r.paymentId)
  }
}
