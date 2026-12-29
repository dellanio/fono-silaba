import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'
import { plusDays } from '../src/scheduling.ts'
import { today } from '../src/clinic.ts'

let server, TeamAgenda, ScheduleEditor, replacementBooking
before(async () => {
  server = await createServer({
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
    appType: 'custom',
  })
  const agenda = await server.ssrLoadModule('/src/TeamAgenda.tsx')
  TeamAgenda = agenda.default
  ScheduleEditor = agenda.ScheduleEditor
  replacementBooking = agenda.replacementBooking
})
after(() => server?.close())

const providers = [
  { id: 'own', name: 'Marina Alves', crfa: 'Teste 1', active: true },
  { id: 'ana', name: 'Ana Dias', crfa: 'Teste 2', active: true },
]
const children = [
  { id: 'lia', name: 'Lia Martins' },
  { id: 'caio', name: 'Caio Ramos' },
]
const sample = {
  id: 'a',
  providerId: 'ana',
  providerName: 'Ana Dias',
  childId: 'lia',
  childName: 'Lia Martins',
  childActive: true,
  time: '09:00',
  duration: 45,
  date: today(),
  status: 'scheduled',
  replacementFor: null,
  linked: false,
  visit: 'none',
  canAttend: false,
}
const second = {
  ...sample,
  id: 'b',
  providerId: 'own',
  providerName: 'Marina Alves',
  childId: 'caio',
  childName: 'Caio Ramos',
}
function render(props = {}, busy = false) {
  const board = {
    revision: 1,
    office: 'Consultório',
    providers,
    role: 'owner',
    children,
    slots: [sample, second],
    ...props,
  }
  return renderToStaticMarkup(
    createElement(TeamAgenda, {
      board,
      busy,
      run: async () => {},
      attend: () => {},
    }),
  )
}
test('a agenda mostra horários simultâneos, data e profissional sem misturar o dia seguinte', () => {
  const page = render({
    slots: [
      sample,
      second,
      {
        ...sample,
        id: 'c',
        childName: 'Somente amanhã',
        date: plusDays(today(), 1),
      },
    ],
  })
  assert.equal(page.match(/09:00<\/time>/g)?.length, 2)
  assert.match(page, /Lia Martins/)
  assert.match(page, /Caio Ramos/)
  assert.match(page, /Marina Alves/)
  assert.match(page, /Ana Dias/)
  assert.doesNotMatch(page, /Somente amanhã/)
  assert.match(page, /Dia anterior/)
  assert.match(page, /Próximo dia/)
  assert.match(page, /Todos os profissionais/)
  assert.match(page, /Novo horário/)
})
test('a recepção pode agendar e atualizar presença, sem ações clínicas', () => {
  const page = render({
    role: 'reception',
    slots: [
      {
        ...sample,
        canAttend: true,
        clinical: { note: 'Observação reservada' },
      },
    ],
  })
  assert.match(page, /Novo horário/)
  assert.match(page, /Remarcar/)
  assert.match(page, /Atualizar presença/)
  assert.doesNotMatch(
    page,
    /Atender|Retomar sessão|Ver sessão|Observação reservada/,
  )
})
test('a profissional só recebe as ações de sessão disponíveis para cada horário', () => {
  const board = {
    role: 'professional',
    children: [],
    providers: [providers[1]],
  }
  for (const [visit, label] of [
    ['none', 'Atender'],
    ['draft', 'Retomar sessão'],
    ['closed', 'Ver sessão'],
  ]) {
    const page = render({
      ...board,
      slots: [{ ...sample, visit, canAttend: true }],
    })
    assert.ok(page.includes(label))
    assert.doesNotMatch(page, /Novo horário|Todos os profissionais/)
    if (visit !== 'none')
      assert.doesNotMatch(page, /Remarcar|Atualizar presença/)
  }
  assert.doesNotMatch(
    render({ ...board, slots: [sample] }),
    /Atender|Retomar sessão|Ver sessão/,
  )
})
test('histórico cancelado e reposições vinculadas não admitem mudanças pela lista', () => {
  const page = render({
    slots: [
      { ...sample, status: 'cancelled' },
      { ...second, status: 'justified', linked: true },
    ],
  })
  assert.match(page, /Cancelada/)
  assert.match(page, /Falta justificada/)
  assert.doesNotMatch(page, /Remarcar|Atualizar presença/)
})
test('a agenda vazia permite encontrar o próximo dia com atendimento e orienta sem crianças ativas', () => {
  const empty = render({ slots: [], children: [] })
  assert.match(empty, /Nenhum horário/)
  assert.doesNotMatch(empty, /Novo horário/)
  const next = render({ slots: [{ ...sample, date: plusDays(today(), 1) }] })
  assert.match(next, /Próximo atendimento/)
  assert.match(next, /Novo horário/)
})

test('a ficha inativa e o desligamento preservam o histórico e limitam as alterações', () => {
  const page = render({ slots: [{ ...sample, childActive: false }] })
  assert.match(page, /Ficha inativa/)
  assert.doesNotMatch(page, /Remarcar|Atualizar presença/)
  const revoked = render({
    slots: [sample],
    providers: [providers[0], { ...providers[1], active: false }],
  })
  assert.match(revoked, /Ana Dias · Inativo/)
  assert.doesNotMatch(revoked, /Remarcar/)
  assert.match(revoked, /Atualizar presença/)
})
test('um salvamento em curso bloqueia as ações sobre o horário', () => {
  const page = render(
    { slots: [{ ...sample, canAttend: true }], role: 'professional' },
    true,
  )
  const actions = (page.match(/<button [^>]+>/g) ?? []).filter((button) =>
    button.includes('Lia Martins'),
  )
  assert.equal(actions.length, 3)
  assert.ok(actions.every((button) => button.includes('disabled')))
})
function editor(kind, slot) {
  return renderToStaticMarkup(
    createElement(ScheduleEditor, {
      board: { revision: 1, role: 'owner', providers, children, slots: [slot] },
      panel: { kind, revision: 1, slot },
      day: slot.date,
      provider: '',
      busy: false,
      submit: async () => {},
      close: () => {},
    }),
  )
}
test('a presença só pode ser confirmada no dia do atendimento ou depois', () => {
  assert.match(editor('status', sample), /value="present"/)
  const page = editor('status', { ...sample, date: plusDays(today(), 1) })
  assert.doesNotMatch(page, /value="present"/)
  assert.match(page, /value="cancelled"/)
})
test('uma reposição preserva profissional e criança da falta e gera um único horário', () => {
  const absence = { ...sample, status: 'justified' }
  for (const role of ['owner', 'reception'])
    assert.match(render({ role, slots: [absence] }), /Agendar reposição/)
  assert.doesNotMatch(
    render({ role: 'professional', slots: [absence] }),
    /Agendar reposição/,
  )
  assert.doesNotMatch(
    render({
      providers: [providers[0], { ...providers[1], active: false }],
      slots: [absence],
    }),
    /Agendar reposição/,
  )
  const view = editor('replacement', absence)
  assert.match(view, /Confirmar reposição/)
  assert.match(view, /Ana Dias/)
  assert.match(view, /Lia Martins/)
  assert.doesNotMatch(view, /Repetir toda semana|<select/)
  const timing = { date: plusDays(today(), 1), time: '15:00', duration: 30 }
  assert.deepEqual(replacementBooking(absence, timing), {
    kind: 'book',
    childId: 'lia',
    providerId: 'ana',
    weeks: 1,
    replacementFor: 'a',
    ...timing,
  })
})
test('a reposição cancelada permite outro horário e a ativa não pode ser duplicada', () => {
  const absence = { ...sample, status: 'justified', linked: true }
  const replacement = {
    ...sample,
    id: 'replacement',
    replacementFor: 'a',
    date: plusDays(today(), 1),
  }
  assert.doesNotMatch(
    render({ slots: [absence, replacement] }),
    /Agendar reposição/,
  )
  assert.match(
    render({ slots: [absence, { ...replacement, status: 'cancelled' }] }),
    /Agendar reposição/,
  )
  assert.doesNotMatch(
    render({
      slots: [{ ...absence, linked: false, replacementFor: 'source' }],
    }),
    /Agendar reposição/,
  )
})
test('somente a titular pode resolver uma pendência de quem saiu', () => {
  for (const visit of ['draft', 'none']) {
    const slot = { ...sample, visit, status: 'present', canAttend: true }
    const board = {
      providers: [{ ...providers[1], active: false }],
      slots: [slot],
    }
    assert.match(render(board), /Resolver pendência/)
    assert.doesNotMatch(
      render({ ...board, role: 'reception' }),
      /Resolver pendência|Retomar sessão|Atender/,
    )
    assert.doesNotMatch(
      render({ ...board, slots: [{ ...slot, canAttend: false }] }),
      /Resolver pendência/,
    )
  }
})
