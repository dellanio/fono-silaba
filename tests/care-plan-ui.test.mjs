import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'
import { pilotWithPlan } from '../src/fixtures.ts'
import {
  createClinic,
  today,
  prettyDate,
  addDays,
  validateClinic,
} from '../src/clinic.ts'
import { makeCarePlan } from '../src/carePlans.ts'
import { portable, checkMediaSpace } from '../src/storage.ts'

let compiler, Today, Children, CarePlanView, PlanEditor
before(async () => {
  compiler = await createServer({
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
    appType: 'custom',
  })
  Today = (await compiler.ssrLoadModule('/src/Today.tsx')).default
  Children = (await compiler.ssrLoadModule('/src/Children.tsx')).default
  const plans = await compiler.ssrLoadModule('/src/CarePlanView.tsx')
  CarePlanView = plans.default
  PlanEditor = plans.PlanEditor
})
after(() => compiler?.close())
const render = (C, props) => renderToStaticMarkup(createElement(C, props))
const noop = () => {}

test('a prévia inclui oito sessões no primeiro ciclo e a conta local registra o exemplo no dia de hoje', () => {
  const d = pilotWithPlan()
  validateClinic(d, d)
  assert.equal(d.carePlans[0].recordedOn, addDays(today(), -56))
  const account = pilotWithPlan(d.profile)
  validateClinic(account, createClinic(account.profile))
  assert.equal(account.carePlans[0].recordedOn, today())
})

test('Hoje leva ao plano da criança e a ficha mostra a data de revisão', () => {
  const data = pilotWithPlan(),
    plan = data.carePlans[0]
  const home = render(Today, { data, openPlan: noop })
  assert.ok(home.includes('Revisões de planos'))
  assert.ok(home.includes('Abrir plano de Lia Martins'))
  assert.doesNotMatch(home, /sacola surpresa/i)
  const record = render(Children, {
    data,
    childId: plan.childId,
    openPlan: noop,
  })
  assert.ok(record.includes('Plano individual'))
  assert.ok(record.includes(prettyDate(plan.reviewOn)))
  assert.ok(!record.includes(plan.priority))
  const other = render(Children, {
    data,
    childId: data.children[1].id,
    openPlan: noop,
  })
  assert.ok(other.includes('Criar plano'))
  assert.ok(!other.includes(plan.priority))
})

test('o plano tem estratégias e orientações próprias, sem dados clínicos alheios ou contatos', () => {
  const data = pilotWithPlan(),
    child = data.children[0],
    plan = data.carePlans[0]
  const view = render(CarePlanView, { data, child })
  for (const value of [
    plan.priority,
    plan.goals[0].strategy,
    plan.school,
    plan.family,
    'Revisar plano',
    'Baixar PDF',
  ])
    assert.ok(view.includes(value), value)
  for (const privateText of [
    child.diagnosis,
    child.guardians[0].notes,
    child.history.expectation,
    data.children[1].name,
  ])
    assert.ok(!view.includes(privateText), privateText)
  child.status = 'paused'
  const locked = render(CarePlanView, { data, child })
  assert.ok(locked.includes(plan.priority))
  assert.doesNotMatch(locked, /Revisar plano/)
  assert.ok(
    !render(Today, { data, openPlan: noop }).includes('Revisões de planos'),
  )
})

test('o editor só reaproveita metas ativas e pede balanço na revisão', () => {
  const data = pilotWithPlan(),
    child = data.children[0],
    previous = data.carePlans[0]
  child.goals[1].status = 'achieved'
  const review = render(PlanEditor, { data, child, previous })
  assert.match(review, /Balanço do período/)
  assert.ok(review.includes(previous.goals[0].strategy))
  assert.ok(!review.includes(previous.goals[1].strategy))
  assert.match(review, /min="\d{4}-\d{2}-\d{2}"/)
  const first = render(PlanEditor, { data, child: data.children[1] })
  assert.doesNotMatch(first, /Balanço do período|Lia Martins/)
  assert.match(first, /Registrar plano/)
})

test('a revisão substitui o lembrete, preserva a consulta de versões e sobrevive à reabertura do HTML', (t) => {
  const memory = new Map()
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k) => memory.get(k) ?? null,
      setItem: (k, v) => memory.set(k, v),
    },
  })
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous)
    else delete globalThis.localStorage
  })
  const local = portable(),
    data = local.data,
    child = data.children[0],
    plan = data.carePlans[0]
  const next = makeCarePlan(data, {
    childId: child.id,
    priority: 'Nova prioridade',
    reviewOn: addDays(today(), 40),
    reflection: 'Observação do ciclo',
    family: '',
    school: '',
    goals: plan.goals.map(({ goalId, strategy }) => ({ goalId, strategy })),
  })
  const updated = { ...data, carePlans: [plan, next] }
  validateClinic(updated, data)
  local.write(updated)
  const restored = portable().data
  assert.deepEqual(restored.carePlans, updated.carePlans)
  const view = render(CarePlanView, { data: restored, child })
  assert.ok(view.includes(next.reflection))
  assert.match(view, /Versão 1/)
  assert.match(view, /Versão 2/)
  assert.doesNotMatch(
    render(Today, { data: restored, openPlan: noop }),
    /Abrir plano de Lia Martins/,
  )
})

test('o primeiro cadastro abre o formulário e só permite registro após conferência', () => {
  const data = pilotWithPlan()
  const first = render(CarePlanView, {
    data,
    child: data.children[1],
    busy: false,
  })
  assert.match(first, /Criar plano individual/)
  assert.match(
    first,
    /name="confirmPlan"[^>]*required|<input[^>]*required[^>]*name="confirmPlan"/,
  )
  const blocked = render(CarePlanView, {
    data,
    child: data.children[3],
    busy: false,
  })
  assert.doesNotMatch(blocked, /Registrar plano|Criar plano individual/)
  assert.match(blocked, /Registre o consentimento/)
})

test('uma versão que excederia o orçamento de armazenamento mantém o formulário recuperável', () => {
  const data = pilotWithPlan()
  const before = {
    ...data,
    carePlans: [],
    padding: 'a'.repeat(4 * 1024 * 1024 - 65536),
  }
  assert.throws(
    () => checkMediaSpace(before, { ...before, carePlans: data.carePlans }),
    /O plano excede/,
  )
  assert.doesNotThrow(() => checkMediaSpace({ ...data, carePlans: [] }, data))
})
