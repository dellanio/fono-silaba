import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'
import { pilot } from '../src/fixtures.ts'
import { today, prettyDate } from '../src/clinic.ts'

let compiler, Children
before(async () => {
  compiler = await createServer({
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
    appType: 'custom',
  })
  Children = (await compiler.ssrLoadModule('/src/Children.tsx')).default
})
after(() => compiler.close())

const render = (data, extras = {}) =>
  renderToStaticMarkup(createElement(Children, { data, ...extras }))

test('o cadastro distingue o contato principal, o consentimento e os campos privados', () => {
  const page = render(pilot(), { create: true })
  assert.match(page, /Situação do atendimento/)
  assert.match(page, /Diagnóstico ou hipótese/)
  assert.match(page, /<textarea[^>]+maxLength="2000"/i)
  assert.match(page, /<input[^>]+type="radio"[^>]+checked=""/)
  assert.match(page, /Responsável principal/)
  assert.match(page, /Observações privadas/)
  assert.match(page, /<textarea[^>]+maxLength="500"/i)
  assert.match(page, /Registrar consentimento simulado/)
})

test('a lista preserva contatos de fichas antigas e usa o principal escolhido sem expor notas internas', () => {
  const data = pilot()
  const child = data.children[0]
  const [first, second] = child.guardians
  delete child.primaryGuardianId
  delete child.status
  delete child.createdAt
  child.diagnosis = 'Hipótese privada do teste'
  second.notes = 'Anotação particular do contato'
  const legacy = render(data)
  assert.ok(legacy.includes(first.name))
  child.primaryGuardianId = second.id
  const directory = render(data)
  assert.ok(directory.includes(second.name))
  assert.ok(!directory.includes(first.name))
  assert.ok(!directory.includes(child.diagnosis))
  assert.ok(!directory.includes(second.notes))
  const record = render(data, { childId: child.id })
  assert.ok(record.includes(child.diagnosis))
  assert.ok(record.includes(second.notes))
  assert.match(record, /Consentimento registrado/)
  assert.ok(
    record.includes(first.name + ' · ' + prettyDate(child.consent.date)),
  )
  assert.match(record, /Arquivar ficha/)
})

test('o arquivo retira a ficha da listagem geral e oferece restauração com histórico', () => {
  const data = pilot()
  const child = data.children[0]
  child.archivedAt = today()
  data.visits = data.visits.filter((v) => v.session.closed)
  data.appointments = []
  const directory = render(data)
  assert.match(directory, /Arquivadas/)
  assert.ok(!directory.includes(child.name))
  const record = render(data, {
    childId: child.id,
    reports() {},
    openFamily() {},
  })
  assert.ok(record.includes('Arquivada em ' + prettyDate(today())))
  assert.match(record, /Restaurar ficha/)
  assert.match(record, /Relatórios/)
  assert.match(record, /Finalizada/)
  assert.doesNotMatch(record, /Atividade para casa|Nova meta|Editar ficha/)
})

test('pausa e alta bloqueiam novos atendimentos e atividades com acesso às evoluções em leitura', () => {
  const data = pilot()
  const child = data.children[0]
  data.visits = data.visits.filter((v) => v.session.closed)
  data.appointments = []
  for (const status of ['paused', 'discharged']) {
    child.status = status
    const record = render(data, { childId: child.id, openFamily() {} })
    assert.match(record, /Reativar atendimento/)
    assert.match(record, /Consultar evolução/)
    assert.match(record, /Consentimento registrado/)
    assert.doesNotMatch(record, /Atividade para casa|Registrar consentimento/)
    assert.doesNotMatch(
      record,
      /<button(?![^>]*disabled)[^>]*>(?:(?!<\/button>).)*(?:Agendar|Iniciar sessão)/s,
    )
  }
})
