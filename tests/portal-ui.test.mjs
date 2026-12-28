import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { pilot } from '../src/fixtures.ts'
import {
  activitiesFor,
  liveLink,
  publicActivity,
  linkHistory,
} from '../src/portal.ts'
import { api } from '../src/storage.ts'
const data = pilot(),
  visit = data.visits[0]
const link = {
  id: 'first-link',
  visitId: visit.id,
  childName: 'Lia',
  professional: 'Marina Alves',
  profession: 'Fonoaudióloga',
  expires: Date.now() + 600000,
  created: Date.now(),
  task: visit.family.activity,
  revoked: false,
  response: 'Anotação privada',
  respondedAt: Date.now(),
}
test('retornos e rascunhos de outras crianças não entram na reutilização', () => {
  const mine = { ...link, id: 'my-other', visitId: data.visits[1].id }
  const other = {
    ...link,
    id: 'other',
    visitId: 'their-visit',
    task: { ...link.task, title: 'Outra criança' },
  }
  const d = {
    ...data,
    visits: [
      ...data.visits,
      { ...visit, id: 'their-visit', childId: data.children[1].id },
    ],
  }
  assert.deepEqual(activitiesFor(d, visit, [mine, mine, other]), [link.task])
  assert.deepEqual(activitiesFor(d, data.visits[1], [other]), [link.task])
  assert.deepEqual(activitiesFor(d, visit, [other]), [])
})
test('retorno sem texto e histórico revogado ficam com a profissional', () => {
  const old = { ...link, id: 'old', revoked: true, response: '' }
  assert.equal(liveLink([old], visit.id), undefined)
  assert.equal(liveLink([link], visit.id, link.expires), undefined)
  assert.equal(liveLink([link], visit.id)?.id, link.id)
  assert.equal(liveLink([link], 'ausente'), undefined)
  assert.deepEqual(
    linkHistory([link, old], visit.id).map((x) => x.comment),
    ['Anotação privada', ''],
  )
  const visible = publicActivity({
    ...link,
    task: { ...link.task, privateNote: 'Sigiloso' },
  })
  assert.deepEqual(Object.keys(visible).sort(), [
    'childName',
    'confirmed',
    'expires',
    'profession',
    'professional',
    'task',
  ])
  assert.ok(!JSON.stringify(visible).includes('Sigiloso'))
  assert.ok(!JSON.stringify(visible).includes('privada'))
})
test('o pedido da família omite os cookies da área profissional', async (t) => {
  const fetch = t.mock.method(
    globalThis,
    'fetch',
    async () => new Response('{}'),
  )
  await api('portal/view', { token: 'exemplo' })
  await api('portal/reply', { token: 'exemplo', comment: '' })
  await api('family/list', { revision: 1 })
  assert.deepEqual(
    fetch.mock.calls.map((c) => c.arguments[1].credentials),
    ['omit', 'omit', 'same-origin'],
  )
})
test('página da família e ficha oferecem os controles certos para cada público', async (t) => {
  const vite = await createServer({
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
    appType: 'custom',
  })
  t.after(() => vite.close())
  const render = (c, props) => renderToStaticMarkup(createElement(c, props))
  const { ActivityPage } = await vite.ssrLoadModule('/src/Portal.tsx')
  const { default: Children } = await vite.ssrLoadModule('/src/Children.tsx')
  const { default: Family } = await vite.ssrLoadModule('/src/Family.tsx')
  const visible = publicActivity({ ...link, response: null })
  const markup = render(ActivityPage, {
    value: visible,
    onReply: async () => {},
  })
  assert.match(markup, /A sacola surpresa/)
  assert.match(markup, /Fizemos/)
  assert.doesNotMatch(
    markup,
    /Anotação privada|Martins|Acertos|Marcar presença|Financeiro|Entrar no consultório|Voltar à sessão|CRFa/,
  )
  const submitted = render(ActivityPage, {
    value: publicActivity(link),
    onReply: async () => {},
  })
  assert.match(submitted, /Atividade confirmada/)
  assert.doesNotMatch(submitted, /Anotação privada/)
  const ficha = render(Children, {
    data,
    childId: visit.childId,
    links: [link],
    openFamily: () => {},
  })
  assert.match(ficha, /Anotação privada/)
  assert.match(ficha, /Atividade para casa/)
  const another = render(Children, {
    data,
    childId: data.children[1].id,
    links: [link],
    openFamily: () => {},
  })
  assert.doesNotMatch(another, /Anotação privada/)
  const composer = render(Family, {
    data: visit.family,
    childName: 'Lia',
    professional: 'Marina',
    profession: 'Fonoaudióloga',
    onChange: () => {},
    onExit: () => {},
    visitId: visit.id,
    choices: [],
  })
  assert.match(composer, /Revisei/)
  assert.match(composer, /Gerar link de teste/)
})

test('com servidor, a profissional vê o acesso vigente e o histórico mesmo depois de perder o endereço da aba', async (t) => {
  const vite = await createServer({
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
    appType: 'custom',
  })
  t.after(() => vite.close())
  const { default: Family } = await vite.ssrLoadModule('/src/Family.tsx')
  const current = { ...link, id: 'current', response: null, respondedAt: null }
  const previous = { ...link, revoked: true }
  const compose = (getUrl, links = [current, previous]) =>
    renderToStaticMarkup(
      createElement(Family, {
        childName: 'Lia',
        professional: 'Marina',
        profession: 'Fonoaudióloga',
        data: visit.family,
        visitId: visit.id,
        choices: [],
        sharing: { links, getUrl, ready: true, busy: false },
      }),
    )
  const active = compose((id) =>
    id === current.id
      ? 'http://127.0.0.1:3210/familia#demonstracao'
      : undefined,
  )
  assert.match(active, /Abrir como família/)
  assert.match(active, /Aguardando confirmação/)
  assert.match(active, /Retornos anteriores/)
  assert.match(active, /Anotação privada/)
  assert.doesNotMatch(active, /Ver como família|Gerar link de teste/)
  const reopened = compose(() => undefined)
  assert.match(reopened, /Revogar link/)
  assert.doesNotMatch(reopened, /Abrir como família|Copiar mensagem/)
  const revoked = compose(() => undefined, [previous])
  assert.match(revoked, /Link revogado/)
  assert.match(revoked, /Gerar link local/)
  assert.match(revoked, /Anotação privada/)
})

test('a tela da sessão separa os modelos, o rascunho e o resumo aprovado', async (t) => {
  const vite = await createServer({
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
    appType: 'custom',
  })
  t.after(() => vite.close())
  const { default: VisitView } = await vite.ssrLoadModule('/src/Visit.tsx')
  const { ActivityPage } = await vite.ssrLoadModule('/src/Portal.tsx')
  const done = data.visits[1]
  const screen = (visit) =>
    renderToStaticMarkup(
      createElement(VisitView, {
        data,
        visit,
        familyFrom: 'child',
        onSaveTemplates() {},
      }),
    )
  const open = screen(visit)
  assert.match(open, /Biblioteca de atividades/)
  assert.doesNotMatch(open, /Incluir resumo/)
  const finished = screen(done)
  assert.match(finished, /Incluir resumo da sessão para a família/)
  assert.doesNotMatch(
    finished,
    /checked=""|Histórias com figuras|Escolher uma figura/,
  )
  const task = { ...link.task, summary: 'Revisado <br> em família' }
  const active = screen({
    ...done,
    family: {
      ...done.family,
      shared: task,
      expires: link.expires,
    },
  })
  assert.match(active, /Revisado &lt;br&gt; em família/)
  assert.doesNotMatch(active, /Biblioteca de atividades|Incluir resumo/)
  const page = renderToStaticMarkup(
    createElement(ActivityPage, {
      value: publicActivity({ ...link, task, response: null }),
    }),
  )
  assert.match(page, /Resumo da sessão/)
  assert.match(page, /Revisado &lt;br&gt; em família/)
  assert.doesNotMatch(
    page,
    /Biblioteca de atividades|Histórias com figuras|Revisei/,
  )
})
