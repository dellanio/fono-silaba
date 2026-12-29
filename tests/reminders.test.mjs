import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'
import { example } from '../src/clinic.ts'
import {
  canRemind,
  reminderText,
  whatsappNumber,
  whatsappDraft,
} from '../src/reminder.ts'

const data = example()
const child = data.children[0]
const slot = {
  ...data.appointments.find((a) => a.childId === child.id),
  id: 'futuro',
  status: 'scheduled',
  date: '2099-01-01',
  time: '00:10',
}

test('lembrete só antes do início em São Paulo e com ficha ativa e consentimento', () => {
  const before = new Date('2099-01-01T03:09:59Z')
  assert.equal(canRemind(slot, child, before), true)
  assert.equal(canRemind(slot, child, new Date('2099-01-01T02:59Z')), true)
  assert.equal(canRemind(slot, child, new Date('2099-01-01T03:10Z')), false)
  assert.equal(canRemind(slot, child, new Date('2099-01-02T00:00Z')), false)
  for (const change of [
    { status: 'paused' },
    { status: 'discharged' },
    { archivedAt: '2026-01-01' },
    { consent: null },
    { id: 'outra-criança' },
  ])
    assert.equal(canRemind(slot, { ...child, ...change }, before), false)
  for (const status of [
    'cancelled',
    'present',
    'missed',
    'justified',
    'replaced',
  ])
    assert.equal(canRemind({ ...slot, status }, child, before), false)
})

test('a mensagem inicial contém somente uma saudação, o horário e um pedido de confirmação', () => {
  assert.equal(
    reminderText(slot),
    'Olá! Passando para lembrar do nosso horário em 01/01/2099 às 00:10 (horário de São Paulo). Pode confirmar, por favor?',
  )
})

test('o número brasileiro conserva o DDD 55 e não corrige dígitos ausentes', () => {
  for (const input of [
    '(55) 91234-5678',
    '55 9 1234 5678',
    '5555912345678',
    '+55 (55) 91234-5678',
  ]) {
    assert.deepEqual(whatsappNumber(input), {
      digits: '5555912345678',
      display: '+55 (55) 91234-5678',
    })
  }
  assert.deepEqual(whatsappNumber('11 2345-6789'), {
    digits: '551123456789',
    display: '+55 (11) 2345-6789',
  })
  for (const input of [
    '',
    '912345678',
    '(11) 9123-4567',
    '00 91234-5678',
    '23 91234-5678',
    '+11 91234-5678',
    '011912345678',
    '55 (11) 91234-5678 ramal 2',
    '11 91234 5678 / 11 92345 6789',
    'wa.me/5511912345678',
  ])
    assert.equal(whatsappNumber(input), null, input)
})

test('o rascunho exige confirmação, telefone válido e texto e codifica a edição integral', () => {
  const phone = '(11) 91234-5678'
  const text = 'Olá, tudo bem?\nPode confirmar 14:00? &text=outra#mensagem'
  assert.equal(whatsappDraft(phone, text, false), null)
  assert.equal(whatsappDraft('', text, true), null)
  assert.equal(whatsappDraft(phone, '   ', true), null)
  const url = new URL(whatsappDraft(phone, text, true))
  assert.equal(url.origin + url.pathname, 'https://wa.me/5511912345678')
  assert.deepEqual([...url.searchParams], [['text', text]])
  assert.equal(url.hash, '')
})

test('a agenda oferece o lembrete só quando disponível e a revisão começa sem autorização', async (t) => {
  const compiler = await createServer({
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
    appType: 'custom',
  })
  t.after(() => compiler.close())
  const { default: Agenda } = await compiler.ssrLoadModule('/src/Agenda.tsx')
  const { default: Reminder } =
    await compiler.ssrLoadModule('/src/Reminder.tsx')
  const render = (component, props) =>
    renderToStaticMarkup(createElement(component, props))
  const agenda = (change, visits = []) =>
    render(Agenda, {
      initialDate: slot.date,
      data: {
        ...data,
        appointments: [slot],
        children: [{ ...child, ...change }],
        visits,
      },
    })
  assert.match(agenda({}), /Lembrete/)
  assert.doesNotMatch(agenda({}), /Iniciar sessão/)
  assert.doesNotMatch(agenda({ consent: null }), /Lembrete/)
  assert.match(agenda({ consent: null }), /Registrar consentimento/)
  assert.doesNotMatch(
    agenda({}, [{ ...data.visits[0], appointmentId: slot.id }]),
    /Lembrete/,
  )

  const noPhone = render(Reminder, { slot, child })
  assert.match(noPhone, /Sem WhatsApp cadastrado/)
  assert.match(noPhone, /Copiar texto/)
  assert.match(noPhone, /Cancelar/)
  assert.doesNotMatch(noPhone, /Abrir WhatsApp|wa\.me/)
  const guardians = child.guardians.map((g, i) =>
    i === 1 ? { ...g, phone: '(11) 91234-5678' } : g,
  )
  const preview = render(Reminder, {
    slot,
    child: { ...child, guardians, primaryGuardianId: guardians[1].id },
  })
  assert.match(preview, /selected="">João Martins/)
  assert.match(preview, /\+55 \(11\) 91234-5678/)
  assert.match(preview, /<textarea[^>]*>Olá!/)
  assert.match(preview, /<input[^>]*type="checkbox"/)
  assert.match(preview, /<button[^>]*disabled=""[^>]*>[^]*Abrir WhatsApp/)
  assert.doesNotMatch(preview, /checked=""|wa\.me|Escola Jardim|frases curtas/)
})
