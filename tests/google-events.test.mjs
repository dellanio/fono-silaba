import { test } from 'node:test'
import assert from 'node:assert/strict'
import { googleEvents } from '../server/googleEvents.mjs'
import { ApiError } from '../server/access.mjs'

const slot = { date: '2026-12-28', time: '09:00', duration: 45 }
const resource = {
  id: 'ab12345',
  etag: '"v1"',
  organizer: { self: true },
  status: 'confirmed',
  start: { dateTime: '2026-12-28T12:00:00Z' },
  end: { dateTime: '2026-12-28T09:45:00-03:00' },
}
const normalized = {
  id: resource.id,
  etag: resource.etag,
  ...slot,
  cancelled: false,
  transparent: false,
  unsafe: false,
}
const period = ['2026-12-28', '2027-01-04']
const token = 'chave-de-teste'
const privateTitle = 'Atividade confidencial'
function setup(...replies) {
  const calls = []
  const client = googleEvents(token, async (address, options) => {
    calls.push({ url: new URL(address), ...options })
    const value = replies.shift()
    if (value instanceof Error) throw value
    return value instanceof Response ? value : Response.json(value)
  })
  return { client, calls }
}
const failure = (status) => (error) =>
  error instanceof ApiError &&
  error.status === status &&
  !error.message.includes(privateTitle) &&
  !error.message.includes(token)

test('lista todas as páginas, só com campos de horários da agenda principal e sem dados clínicos', async () => {
  const { client, calls } = setup(
    { items: [{ ...resource, summary: privateTitle }], nextPageToken: 'p+2' },
    { items: [{ id: 'retirado', status: 'cancelled' }] },
  )
  assert.deepEqual(await client.list(...period), [
    normalized,
    { id: 'retirado', cancelled: true },
  ])
  assert.equal(calls.length, 2)
  for (const { url, headers, signal, redirect } of calls) {
    assert.equal(url.origin, 'https://www.googleapis.com')
    assert.equal(url.pathname, '/calendar/v3/calendars/primary/events')
    assert.equal(url.searchParams.get('singleEvents'), 'true')
    assert.equal(url.searchParams.get('timeZone'), 'America/Sao_Paulo')
    assert.equal(url.searchParams.get('showDeleted'), 'true')
    assert.equal(
      Date.parse(url.searchParams.get('timeMin')),
      Date.parse('2026-12-28T03:00Z'),
    )
    assert.equal(
      Date.parse(url.searchParams.get('timeMax')),
      Date.parse('2027-01-04T03:00Z'),
    )
    assert.match(url.searchParams.get('fields'), /nextPageToken/)
    assert.doesNotMatch(
      url.searchParams.get('fields'),
      /summary|description|location|email|displayName/i,
    )
    assert.doesNotMatch(url.href, new RegExp(token))
    assert.equal(new Headers(headers).get('authorization'), 'Bearer ' + token)
    assert.equal(redirect, 'error')
    assert.ok(signal instanceof AbortSignal)
  }
  assert.equal(calls[1].url.searchParams.get('pageToken'), 'p+2')
})

test('intervalos em São Paulo cobrem dia inteiro, virada da data e frações de minuto', async () => {
  const { client } = setup({
    items: [
      {
        ...resource,
        start: { date: '2026-12-28' },
        end: { date: '2026-12-30' },
      },
      {
        ...resource,
        id: 'virada',
        start: { dateTime: '2026-12-29T02:45:00Z' },
        end: { dateTime: '2026-12-29T03:20:00Z' },
      },
      {
        ...resource,
        id: 'segundos',
        start: { dateTime: '2026-12-28T09:00:10-03:00' },
        end: { dateTime: '2026-12-28T09:45:00.500-03:00' },
      },
    ],
  })
  const [day, night, fraction] = await client.list(...period)
  assert.deepEqual(day, {
    ...normalized,
    time: '00:00',
    duration: 2880,
    unsafe: true,
  })
  assert.deepEqual(night, {
    ...normalized,
    id: 'virada',
    time: '23:45',
    duration: 35,
    unsafe: true,
  })
  assert.deepEqual(fraction, {
    ...normalized,
    id: 'segundos',
    duration: 46,
    unsafe: true,
  })
})

test('reuniões, eventos de terceiros, séries e eventos não editáveis nunca são candidatos a alteração', async () => {
  const flags = [
    { attendees: [{ self: true }] },
    { attendeesOmitted: true },
    { organizer: {} },
    { recurringEventId: 'serie' },
    { recurrence: ['RRULE:FREQ=DAILY'] },
    { eventType: 'focusTime' },
    { endTimeUnspecified: true },
    { locked: true },
  ]
  const { client } = setup(
    {
      items: flags.map((flag, i) => ({
        ...resource,
        ...flag,
        id: 'evento' + i,
      })),
    },
    { ...resource, transparency: 'transparent' },
  )
  const events = await client.list(...period)
  assert.equal(events.length, flags.length)
  assert.ok(events.every((x) => x.unsafe && !x.transparent))
  assert.equal((await client.get(resource.id)).transparent, true)
})

test('criação só contém o rótulo genérico escolhido e os horários, sem lembrete nem convite', async () => {
  const { client, calls } = setup(resource)
  const input = { ...slot, childId: 'Ficha123', notes: privateTitle }
  assert.deepEqual(
    await client.insert(resource.id, input, 'Ocupado'),
    normalized,
  )
  const [request] = calls
  assert.equal(request.method, 'POST')
  const data = JSON.parse(request.body)
  assert.equal(data.id, resource.id)
  assert.equal(data.summary, 'Ocupado')
  assert.equal(data.visibility, 'private')
  assert.equal(data.transparency, 'opaque')
  assert.equal(data.start.timeZone, 'America/Sao_Paulo')
  assert.equal(
    Date.parse(data.start.dateTime),
    Date.parse(resource.start.dateTime),
  )
  assert.equal(Date.parse(data.end.dateTime), Date.parse(resource.end.dateTime))
  assert.equal(data.reminders.useDefault, false)
  assert.equal(data.attendees, undefined)
  assert.doesNotMatch(
    request.body,
    /Ficha123|Atividade confidencial|description|location/,
  )
})

test('remarcação e exclusão enviam a versão exata em If-Match', async () => {
  const { client, calls } = setup(resource, new Response(null, { status: 204 }))
  await client.patch(
    resource.id,
    resource.etag,
    { ...slot, time: '23:15' },
    'Atendimento',
  )
  await client.remove(resource.id, resource.etag)
  assert.deepEqual(
    calls.map((c) => c.method),
    ['PATCH', 'DELETE'],
  )
  for (const { url, headers } of calls) {
    assert.ok(url.pathname.endsWith('/events/' + resource.id))
    assert.equal(new Headers(headers).get('if-match'), resource.etag)
  }
  const data = JSON.parse(calls[0].body)
  assert.equal(data.id, undefined)
  assert.equal(data.summary, 'Atendimento')
  assert.equal(Date.parse(data.end.dateTime), Date.parse('2026-12-29T03:00Z'))
})

test('falhas de rede e conflitos nunca resultam em nova escrita ou vazamento', async () => {
  for (const [status, local] of [
    [401, 409],
    [403, 403],
    [404, 409],
    [409, 409],
    [410, 409],
    [412, 409],
    [429, 429],
    [503, 502],
  ]) {
    const { client, calls } = setup(new Response(privateTitle, { status }))
    await assert.rejects(
      client.patch(resource.id, resource.etag, slot, 'Ocupado'),
      failure(local),
    )
    assert.equal(calls.length, 1)
  }
  const { client, calls } = setup(new Error(privateTitle + ' ' + token))
  await assert.rejects(
    client.insert(resource.id, slot, 'Atendimento'),
    failure(502),
  )
  assert.equal(calls.length, 1)
})

test('404 e 410 apenas na leitura individual significam ausência do evento', async () => {
  for (const status of [404, 410]) {
    const { client } = setup(
      new Response('', { status }),
      new Response('', { status }),
    )
    assert.equal(await client.get(resource.id), null)
    await assert.rejects(client.list(...period), ApiError)
  }
})

test('dados de entrada inválidos não geram tráfego', async () => {
  const { client, calls } = setup()
  for (const operation of [
    client.get('../events'),
    client.remove(resource.id, '*'),
    client.patch(resource.id, '', slot, 'Atendimento'),
    client.insert('id-com-hifen', slot, 'Ocupado'),
    client.insert(resource.id, slot, privateTitle),
    client.insert(resource.id, { ...slot, date: '2026-02-30' }, 'Ocupado'),
    client.insert(resource.id, { ...slot, time: '23:59' }, 'Ocupado'),
    client.list(period[1], period[0]),
  ])
    await assert.rejects(operation, ApiError)
  assert.equal(calls.length, 0)
})

test('uma página incompleta, inconsistente ou cíclica não retorna uma agenda parcial', async () => {
  const repeated = { nextPageToken: 'outra' }
  for (const steps of [
    [repeated, repeated],
    [repeated, { items: [{ ...resource, end: {} }] }],
    [{ items: [{ ...resource, start: { dateTime: 'horário inválido' } }] }],
    [{ items: 'inválido' }],
    [new Response('não é JSON')],
  ]) {
    const { client } = setup(...steps)
    await assert.rejects(client.list(...period), ApiError)
  }
})

test('as respostas com zona IANA explícita podem omitir o deslocamento numérico', async () => {
  const { client } = setup(
    {
      ...resource,
      start: { dateTime: '2026-12-28T09:00:00', timeZone: 'America/Sao_Paulo' },
      end: { dateTime: '2026-12-28T07:45:00', timeZone: 'America/New_York' },
    },
    { ...resource, end: { dateTime: '2026-12-28T07:45:00', timeZone: 'xxx' } },
  )
  assert.deepEqual(await client.get(resource.id), normalized)
  await assert.rejects(client.get(resource.id), failure(502))
})

test('recusa respostas que alteram a identidade do vínculo e versões divergentes em páginas distintas', async () => {
  const { client } = setup(
    { ...resource, id: 'evento2' },
    { items: [resource], nextPageToken: 'pagina2' },
    { items: [{ ...resource, etag: '"v2"' }] },
  )
  await assert.rejects(client.get(resource.id), failure(502))
  await assert.rejects(client.list(...period), failure(502))
})
