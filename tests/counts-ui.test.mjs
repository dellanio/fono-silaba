import { before, after, test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { example, updateVisit, saveChildRecord } from '../src/clinic.ts'
import { record } from '../src/session.ts'
import { sampleCounts } from '../src/counts.ts'

let server, dialog, warning
before(async () => {
  server = await createServer({
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
    appType: 'custom',
  })
  const mod = await server.ssrLoadModule('/src/CountRecovery.tsx')
  dialog = mod.default
  warning = mod.CountWarning
})
after(() => server?.close())

const data = example()
const item = {
  at: Date.now(),
  draft: sampleCounts(data),
  key: 'demo',
  value: '',
}
const view = (data, items, demo = false) =>
  renderToStaticMarkup(
    createElement(dialog, { data, items, demo, status: 'ready' }),
  )

test('a janela distingue teste de recuperação real, mostra as três categorias e preserva o conteúdo clínico', () => {
  const page = view(data, [item], true)
  for (const word of [
    '19',
    '20',
    '6 → 7',
    'Acerto',
    'Apoio',
    'Erro',
    'Nomear objetos',
    'Simulação',
    'Recuperar contagem',
  ])
    assert.ok(page.includes(word), word)
  assert.ok(!page.includes(data.visits[0].session.note.observation))
  assert.doesNotMatch(page, /Descartar cópia/)
  const real = view(data, [item])
  assert.match(real, /Descartar cópia/)
  assert.doesNotMatch(real, /Simulação/)
  assert.match(view(data, []), /Nenhuma contagem pendente/)
})
test('uma cópia repetida, em conflito ou sem consentimento não tem botão de recuperação', () => {
  const v = data.visits[0]
  const equal = updateVisit(data, {
    ...v,
    session: { ...v.session, ...item.draft.latest },
  })
  const conflict = updateVisit(data, {
    ...v,
    session: record(v.session, { goal: 2, category: 1, delta: 1 }),
  })
  const without = saveChildRecord(data, { ...data.children[0], consent: null })
  for (const [d, match] of [
    [equal, /já estão salvas/],
    [conflict, /contagem mudou/],
    [without, /não pode ser aplicada/],
  ]) {
    const html = view(d, [item])
    assert.match(html, match)
    assert.doesNotMatch(html, /Recuperar contagem<\/button>/)
  }
  assert.doesNotMatch(view(without, [item]), /Lia|Nomear objetos/)
})
test('o aviso diferencia contagem recuperável, fila em memória e armazenamento indisponível', () => {
  const text = (status) =>
    renderToStaticMarkup(createElement(warning, { status, retryable: true }))
  assert.match(text('saved'), /24 horas/)
  assert.match(text('saved'), /anotações pendentes ficam só nesta aba/)
  assert.match(text('unavailable'), /Cópia local indisponível/)
  assert.doesNotMatch(text('writing'), /24 horas/)
  assert.match(text('ready'), /pendentes estão nesta aba/)
})
