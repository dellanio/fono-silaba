import { test } from 'node:test'
import assert from 'node:assert/strict'
import { example, addDays, today } from '../src/clinic.ts'
import { finish, revise } from '../src/session.ts'
import {
  addPlan,
  allocate,
  availablePlans,
  centsFromText,
  emptyBilling,
  issueReceipt,
  ledger,
  outstanding,
  pay,
  remaining,
  uncovered,
  validateBilling,
} from '../src/billing.ts'

function setup(units = 2) {
  const base = example()
  const visit = base.visits[0]
  const d = addPlan(base, {
    childId: visit.childId,
    kind: 'package',
    start: today(),
    end: '',
    units,
    cents: 12000,
  })
  const p = ledger(d).plans[0]
  const closed = { ...visit, session: finish(visit.session, Date.now()) }
  const payment = {
    planId: p.id,
    payer: 'Ana Martins',
    cpf: '',
    cents: 5317,
    method: 'Pix',
    date: today(),
  }
  return { base, d, p, closed, payment }
}

test('lê reais sem arredondamento silencioso e recusa valores imprecisos', () => {
  assert.equal(centsFromText('0,29'), 29)
  assert.equal(centsFromText('42.5'), 4250)
  assert.equal(centsFromText('1.234,56'), 123456)
  assert.equal(centsFromText('120'), 12000)
  for (const text of [
    '-1',
    '0',
    '0,00',
    '0.099',
    '0,009',
    '1e2',
    '9,9,9',
    '42.',
    '1.999',
    '',
  ])
    assert.throws(() => centsFromText(text))
})

test('só o fechamento consome saldo e uma correção não consome de novo', () => {
  const { d, p, closed } = setup(1)
  assert.equal(remaining(ledger(d), p), 1)
  assert.equal(uncovered(d).length, 0)
  assert.throws(() => allocate(d, closed.id, p.id))
  const done = { ...d, visits: [closed] }
  assert.deepEqual(uncovered(done), [closed])
  const linked = allocate(done, closed.id, p.id)
  assert.equal(remaining(ledger(linked), p), 0)
  assert.equal(uncovered(linked).length, 0)
  assert.equal(allocate(linked, closed.id, p.id), linked)
  const correcting = {
    ...linked,
    visits: [{ ...closed, session: revise(closed.session) }],
  }
  validateBilling(correcting, linked)
  assert.equal(remaining(ledger(correcting), p), 0)
  assert.equal(uncovered(correcting).length, 0)
  const second = { ...closed, id: 'second', appointmentId: null }
  const pending = { ...linked, visits: [closed, second] }
  validateBilling(pending, linked)
  assert.deepEqual(availablePlans(pending, second), [])
  assert.throws(() => allocate(pending, second.id, p.id))
  assert.deepEqual(uncovered(pending), [second])
  const avulso = addPlan(pending, {
    childId: second.childId,
    kind: 'single',
    start: second.date,
    end: second.date,
    units: 1,
    cents: 7000,
  })
  const next = allocate(avulso, second.id, ledger(avulso).plans[1].id)
  assert.equal(uncovered(next).length, 0)
  assert.equal(remaining(ledger(next), p), 0)
  assert.throws(() => allocate(next, second.id, p.id))
})

test('mensalidade não serve para outra criança nem fora do período e aceita ambas as datas-limite', () => {
  const { base, closed } = setup()
  const monthly = {
    childId: closed.childId,
    kind: 'monthly',
    start: today(),
    end: addDays(today(), 25),
    units: 4,
    cents: 45600,
  }
  assert.throws(() => addPlan(base, { ...monthly, end: '' }))
  assert.throws(() => addPlan(base, { ...monthly, end: addDays(today(), -1) }))
  assert.throws(() => addPlan(base, { ...monthly, kind: 'single', units: 3 }))
  const d = addPlan(base, monthly)
  const plan = ledger(d).plans[0]
  assert.equal(availablePlans(d, closed)[0].id, plan.id)
  assert.equal(
    availablePlans(d, { ...closed, date: monthly.end })[0].id,
    plan.id,
  )
  for (const v of [
    { ...closed, childId: base.children[1].id },
    { ...closed, date: addDays(monthly.start, -1) },
    { ...closed, date: addDays(monthly.end, 1) },
  ]) {
    assert.deepEqual(availablePlans(d, v), [])
    assert.throws(() => allocate({ ...d, visits: [v] }, closed.id, plan.id))
  }
})

test('recebimento parcial, recibos em ordem, reemissão e preservação dos dados de emissão', () => {
  const { d, p, payment } = setup()
  assert.equal(outstanding(ledger(d), p), 12000)
  const partial = pay(d, payment)
  assert.equal(outstanding(ledger(partial), p), 6683)
  assert.throws(() => pay(partial, { ...payment, cents: 6684 }))
  assert.throws(() => pay(partial, { ...payment, cents: 11.3 }))
  assert.throws(() => pay(partial, { ...payment, cents: 0 }))
  assert.throws(() => pay(partial, { ...payment, cpf: '0001' }))
  assert.throws(() => pay(partial, { ...payment, date: addDays(today(), 1) }))
  const paid = pay(partial, {
    ...payment,
    cents: 6683,
    cpf: '00000000000',
    method: 'Dinheiro',
  })
  assert.equal(outstanding(ledger(paid), p), 0)
  const [first, last] = ledger(paid).payments
  const one = issueReceipt(paid, first.id)
  assert.equal(issueReceipt(one, first.id), one)
  const two = issueReceipt(one, last.id)
  const receipts = ledger(two).receipts
  assert.deepEqual(
    receipts.map((r) => r.number),
    [1, 2],
  )
  assert.deepEqual(
    receipts.map((r) => r.cents),
    [5317, 6683],
  )
  assert.deepEqual(
    receipts.map((r) => r.cpf),
    ['', '00000000000'],
  )
  const updated = {
    ...two,
    profile: { ...two.profile, name: 'Outro nome' },
    children: two.children.map((c) => ({ ...c, name: 'Alterado' })),
  }
  validateBilling(updated, two)
  assert.equal(receipts[0].author.name, 'Marina Alves')
  assert.equal(receipts[0].childName, 'Lia Martins')
  assert.doesNotMatch(
    JSON.stringify(receipts),
    /Nomear objetos|observation|activity|@/,
  )
  const other = pay(d, payment)
  assert.equal(
    ledger(issueReceipt(other, ledger(other).payments[0].id)).receipts[0]
      .number,
    1,
  )
})

test('validação compartilhada recusa exclusão, alteração, troca de vínculo e numeração adulterada', () => {
  const { d, p, closed, payment } = setup()
  const current = pay(
    allocate({ ...d, visits: [closed] }, closed.id, p.id),
    payment,
  )
  const issued = issueReceipt(current, ledger(current).payments[0].id)
  for (const alter of [
    (b) => b.plans[0].units++,
    (b) => b.payments[0].cents--,
    (b) => b.allocations.pop(),
    (b) => (b.receipts[0].author.name = 'Alterado'),
    (b) => b.receipts.pop(),
    (b) => (b.receipts[0].number = 7),
    (b) => (b.receipts[0].childName = 'Alterado'),
    (b) => b.receipts[0].cents++,
    (b) => b.allocations.push(b.allocations[0]),
    (b) => b.receipts.push({ ...b.receipts[0], id: 'different', number: 2 }),
  ]) {
    const mutated = structuredClone(issued)
    alter(mutated.billing)
    assert.throws(() => validateBilling(mutated, issued))
  }
  for (const alter of [
    (r) => (r.number = 8),
    (r) => (r.childName = 'Outra criança'),
    (r) => (r.author.name = 'Outro'),
    (r) => r.cents++,
    (r) => (r.method = 'Outra forma'),
  ]) {
    const mutated = structuredClone(issued)
    alter(mutated.billing.receipts[0])
    assert.throws(() => validateBilling(mutated, current))
  }
  assert.throws(() =>
    validateBilling({ ...issued, billing: emptyBilling() }, issued),
  )
  assert.throws(() =>
    validateBilling({ ...issued, billing: undefined }, issued),
  )
  const reordered = JSON.parse(
    JSON.stringify(issued, (_, o) =>
      o && typeof o === 'object' && !Array.isArray(o)
        ? Object.fromEntries(Object.entries(o).reverse())
        : o,
    ),
  )
  validateBilling(reordered, issued)
})

test('Financeiro respeita a criança selecionada e aguarda gravação para liberar o PDF', async (t) => {
  const { createElement } = await import('react')
  const { renderToStaticMarkup } = await import('react-dom/server')
  const { createServer } = await import('vite')
  const compiler = await createServer({
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
    appType: 'custom',
  })
  t.after(() => compiler.close())
  const { default: Finance } = await compiler.ssrLoadModule('/src/Finance.tsx')
  const { d, closed, payment } = setup()
  const partial = pay({ ...d, visits: [closed] }, payment)
  const data = issueReceipt(partial, partial.billing.payments[0].id)
  const screen = (childId, busy) =>
    renderToStaticMarkup(createElement(Finance, { data, childId, busy }))
  const ready = screen(null, false)
  assert.match(ready, /66,83/)
  assert.match(ready, /53,17/)
  assert.match(ready, /Parcial/)
  assert.match(ready, /Vincular/)
  assert.match(ready, /Recibo 0001 · PDF/)
  assert.doesNotMatch(ready, /Nomear objetos|sacola surpresa/)
  const other = screen(d.children[1].id, false)
  assert.doesNotMatch(other, /Recibo 0001|53,17|Ana Martins|Vincular/)
  const busy = screen(null, true)
  assert.match(
    busy,
    /<button[^>]*disabled=""[^>]*>(?:(?!<\/button>).)*Recibo 0001 · PDF/s,
  )
  assert.match(
    busy,
    /<button[^>]*disabled=""[^>]*>(?:(?!<\/button>).)*Registrar pagamento/s,
  )
})

test('distingue cobranças de mesma data e saldo com um número estável', async () => {
  const { choiceLabel } = await import('../src/billing.ts')
  const first = {
    id: 'one',
    childId: 'a',
    kind: 'package',
    units: 10,
    cents: 125000,
    start: '2026-12-01',
    end: '',
  }
  const second = { ...first, id: 'two' }
  const book = {
    plans: [first, second],
    allocations: [],
    receipts: [],
    payments: [],
  }
  assert.match(choiceLabel(book, first), /^Nº 001 .*1.250,00 · Saldo 10$/)
  assert.match(choiceLabel(book, second), /^Nº 002 /)
  assert.equal(
    choiceLabel(book, first),
    choiceLabel({ ...book, plans: [first] }, first),
  )
})
