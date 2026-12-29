import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'
import { example, today, addDays } from '../src/clinic.ts'
import { validateSchedule } from '../src/scheduling.ts'

let compiler, Agenda, CalendarPanel, rescheduledSlots, busyDuring
before(async () => {
  compiler = await createServer({
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
    appType: 'custom',
  })
  ;({
    default: Agenda,
    rescheduledSlots,
    busyDuring,
  } = await compiler.ssrLoadModule('/src/Agenda.tsx'))
  CalendarPanel = (await compiler.ssrLoadModule('/src/CalendarPanel.tsx'))
    .default
})
after(() => compiler?.close())

const data = example()
const local = { date: today(), time: '08:15', duration: 30 }
const busy = [{ ...local, summary: 'Reunião particular' }]
const connected = {
  configured: true,
  connected: true,
  label: 'Ocupado',
  busy,
  demo: false,
  pending: false,
  error: '',
  notice: '',
  preview: null,
  lastSync: Date.parse('2026-12-28T15:15:00Z'),
}
const render = (Component, props) =>
  renderToStaticMarkup(createElement(Component, props))
const panel = (state) =>
  render(CalendarPanel, { data, calendar: { ...connected, ...state } })

test('Agenda coloca o compromisso externo em ordem sem título, ficha nem alteração das contagens', () => {
  const html = render(Agenda, {
    data,
    initialDate: today(),
    calendar: connected,
  })
  assert.ok(html.includes('Ocupado · Google Agenda'))
  assert.ok(html.indexOf('08:15') < html.indexOf('09:00'))
  assert.doesNotMatch(html, /Reunião particular/)
  assert.match(html, /Remarcar [^"]+ às /)
  assert.doesNotMatch(html, /Remarcar Lia Martins às 09:00/)
  assert.equal((html.match(/Ficha de /g) ?? []).length, 4)
  const disconnected = render(Agenda, {
    data,
    initialDate: today(),
    calendar: { ...connected, connected: false },
  })
  assert.doesNotMatch(
    disconnected,
    /Ocupado · Google Agenda|Reunião particular/,
  )
})

test('conexão, simulação e privacidade se distinguem com e sem configuração', () => {
  assert.match(panel({ connected: false }), /Conectar Google Agenda/)
  assert.match(panel({ connected: false, demo: true }), /Iniciar simulação/)
  assert.match(
    panel({ connected: false, configured: false }),
    /docs\/google-agenda.md/,
  )
  assert.match(panel({ configured: false }), /docs\/google-agenda.md/)
  const server = panel({})
  assert.match(server, /12:15/)
  assert.match(server, /Ocupado/)
  assert.match(server, /Atendimento/)
  assert.match(server, /Desconectar/)
  assert.doesNotMatch(server, /Simular mudança|Reunião particular|Lia Martins/)
  assert.match(panel({ demo: true }), /Simular mudança no Google/)
  assert.match(
    panel({ error: 'Operação pendente' }),
    /role="alert"[^>]*>Operação pendente/,
  )
})

test('com salvamento pendente, o botão Google Agenda fica inativo e não abre a janela por um aviso antigo', () => {
  const html = render(Agenda, {
    data,
    initialDate: today(),
    calendar: { ...connected, pending: true, notice: 'Aguarde' },
  })
  assert.match(html, /class="sch-btn gc-open" disabled=""/)
  assert.doesNotMatch(html, /<dialog/)
})

test('a prévia distingue direções, conflitos e cancelamentos e exige confirmação de mudanças', () => {
  const rows = ['send', 'update', 'remove', 'move', 'cancel', 'conflict'].map(
    (action, i) => ({
      action,
      local,
      appointmentId: data.appointments[i].id,
      remote: { ...local, time: '10:30' },
      reason: action === 'conflict' ? 'Conflito de exemplo' : undefined,
    }),
  )
  const html = panel({
    preview: { rows, unchanged: 1, ticket: 'nunca-renderizar' },
  })
  for (const message of [
    'Criar no Google',
    'Atualizar título no Google',
    'Cancelar no Google',
    'Remarcar no consultório',
    'Cancelar no consultório',
    'Conflito de exemplo',
    '10:30',
    'Conferi as alterações',
    '1 horário ocupado no Google',
  ])
    assert.ok(html.includes(message), message)
  assert.match(html, /<button[^>]+disabled=""[^>]*>[^]*Confirmar sincronização/)
  assert.doesNotMatch(
    html,
    /nunca-renderizar|Reunião particular|Escola Jardim|diagnóstico/,
  )
  const conflicts = panel({
    preview: { rows: rows.slice(-1), unchanged: 0, ticket: 'x' },
  })
  assert.doesNotMatch(conflicts, /Conferi as alterações/)
  assert.match(conflicts, /Confirmar sincronização/)
})

test('alerta de sobreposição respeita semanas, bordas e dias inteiros', () => {
  const slot = { ...local, date: addDays(today(), 7) }
  assert.equal(busyDuring([slot], local, 1), undefined)
  assert.equal(busyDuring([slot], local, 2), slot)
  assert.equal(busyDuring(busy, { ...local, time: '08:45' }, 1), undefined)
  assert.equal(busyDuring(busy, { ...local, time: '07:45' }, 1), undefined)
  assert.ok(busyDuring(busy, { ...local, time: '08:44' }, 1))
  assert.ok(busyDuring([{ ...local, time: '00:00', duration: 1440 }], local, 1))
  assert.equal(busyDuring(busy, { ...local, date: '' }, 1), undefined)
})

test('a remarcação preserva a falta original e exige mudança real, sem editar o registro anterior', () => {
  const a = { ...data.appointments[0], id: 'origem', status: 'justified' }
  const b = {
    ...a,
    id: 'reposicao',
    date: addDays(today(), 7),
    status: 'scheduled',
    replacementFor: a.id,
  }
  const previous = [a, b]
  const next = rescheduledSlots(previous, b, {
    ...b,
    id: 'novo',
    time: '10:00',
  })
  assert.equal(previous[1].status, 'scheduled')
  assert.equal(next[1].status, 'cancelled')
  assert.equal(next[2].replacementFor, a.id)
  assert.equal(next[2].childId, a.childId)
  validateSchedule(next, data.children, [], previous)
  assert.throws(() => rescheduledSlots(previous, b, { ...b, id: 'igual' }))
  assert.throws(() => rescheduledSlots([a], b, { ...b, id: 'falta' }))
})
