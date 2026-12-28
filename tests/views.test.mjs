import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'
import { createClinic, example, openVisit, today } from '../src/clinic.ts'

const render = (Component, props) =>
  renderToStaticMarkup(createElement(Component, props))

test('telas da demonstração e da conta local', async (t) => {
  // Apenas a transformação dos componentes TSX. Nenhum servidor HTTP é aberto.
  const compiler = await createServer({
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
    appType: 'custom',
  })
  t.after(() => compiler.close())
  const data = example()
  const { SignIn, Settings } = await compiler.ssrLoadModule('/src/Account.tsx')
  const { default: Today } = await compiler.ssrLoadModule('/src/Today.tsx')
  const { default: ChildList } =
    await compiler.ssrLoadModule('/src/Children.tsx')
  const { default: Visit } = await compiler.ssrLoadModule('/src/Visit.tsx')
  const { default: Agenda } = await compiler.ssrLoadModule('/src/Agenda.tsx')
  await t.test('acesso e conta vazia não incluem fichas fictícias', () => {
    const login = render(SignIn, {})
    assert.match(login, /Entrar no consultório/)
    assert.match(login, /type="password"/)
    assert.match(login, /Criar conta de teste/)
    const empty = render(Today, { data: createClinic(data.profile) })
    assert.match(empty, /Usar exemplo fictício/)
    assert.doesNotMatch(login + empty, /Lia Martins|Caio Ramos/)
    const settings = render(Settings, {
      profile: data.profile,
      email: 'teste@example.invalid',
    })
    assert.match(settings, /Sair da conta/)
    assert.doesNotMatch(settings, /Restaurar exemplo/)
  })
  await t.test(
    'responsáveis na ficha, sessão bloqueada para consentimento pendente',
    () => {
      const file = render(ChildList, { data, childId: data.children[0].id })
      assert.match(file, /Ana Martins/)
      assert.match(file, /João Martins/)
      const blocked = render(ChildList, { data, childId: data.children[3].id })
      assert.match(blocked, /Consentimento pendente/)
      assert.match(
        blocked,
        /<button[^>]*disabled=""[^>]*>(?:(?!<\/button>).)*Iniciar sessão/s,
      )
    },
  )
  await t.test(
    'agenda exibe os quatro horários e consultório oferece a retomada',
    () => {
      const calendar = render(Agenda, { data, initialDate: today() })
      for (const c of data.children) assert.ok(calendar.includes(c.name))
      assert.match(render(Today, { data }), /Retomar sessão de Lia Martins/)
    },
  )
  await t.test(
    'novo atendimento não herda a atividade ou os percentuais de outra criança',
    () => {
      const v = openVisit(data, data.children[1].id)
      const markup = render(Visit, { data, visit: v, saveText: 'Salvo' })
      assert.match(markup, /Caio Ramos/)
      assert.match(markup, /Sem tentativas/)
      assert.doesNotMatch(
        markup,
        /Lia Martins|sacola surpresa|67%|Nomear objetos/,
      )
    },
  )
})
