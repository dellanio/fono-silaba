import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startLocal } from '../server/index.mjs'
import { example, today, addDays } from '../src/clinic.ts'
import { unzipSync, strFromU8 } from 'fflate'

const env = {
  GOOGLE_CLIENT_ID: 'test.apps.googleusercontent.com',
  GOOGLE_CLIENT_SECRET: 'segredo-local',
  FONO_CALENDAR_KEY: randomBytes(32).toString('base64'),
}
function fakeGoogle() {
  const events = new Map()
  const writes = []
  let seq = 0
  const google = {
    events,
    writes,
    loseResponse: false,
    revokeFails: false,
    request: async (url, options) => {
      const u = new URL(url)
      if (u.hostname === 'oauth2.googleapis.com') {
        if (u.pathname === '/revoke')
          return new Response('', { status: google.revokeFails ? 503 : 200 })
        return Response.json({
          access_token: 'token-ficticio',
          refresh_token: 'renovacao-privada',
          scope: 'openid https://www.googleapis.com/auth/calendar.events.owned',
          token_type: 'Bearer',
        })
      }
      if (u.hostname === 'openidconnect.googleapis.com')
        return Response.json({ sub: 'id-privado-google' })
      assert.equal(u.hostname, 'www.googleapis.com')
      assert.equal(options.headers.Authorization, 'Bearer token-ficticio')
      const id = u.pathname.split('/events/')[1]
      const current = events.get(id)
      if (options.method === 'GET') {
        if (!id)
          return Response.json({
            items: [...events.values()].filter((e) => !e.hidden),
          })
        if (!current) return new Response('', { status: 404 })
        return Response.json(current)
      }
      const body = options.body ? JSON.parse(options.body) : {}
      const target = id ?? body.id
      writes.push({ target, method: options.method, body })
      if (options.method === 'POST' && events.has(target))
        return new Response('', { status: 409 })
      if (id && current.etag !== options.headers['If-Match'])
        return new Response('', { status: 412 })
      if (options.method === 'DELETE') {
        events.delete(id)
        return new Response(null, { status: 204 })
      }
      const item = {
        ...body,
        id: target,
        status: 'confirmed',
        organizer: { self: true },
        etag: '"' + ++seq + '"',
      }
      events.set(target, item)
      if (google.loseResponse) {
        google.loseResponse = false
        throw Error('Conexão interrompida após envio')
      }
      return Response.json(item)
    },
  }
  return google
}
test('Google Agenda no servidor local com PostgreSQL e transporte Google simulado', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'fono-calendar-'))
  const google = fakeGoogle()
  let time = Date.now()
  const app = await startLocal({
    port: 0,
    directory,
    clock: () => time,
    google: { env, request: google.request },
  })
  t.after(async () => {
    await app.close()
    await rm(directory, { recursive: true, force: true })
  })
  async function call(endpoint, body, cookie = '', expected = 200) {
    const res = await fetch(app.url + '/api/' + endpoint, {
      method: body === undefined ? 'GET' : endpoint === 'data' ? 'PUT' : 'POST',
      headers: {
        Origin: app.url,
        'X-Fono': '1',
        Cookie: cookie,
        'Content-Type': 'application/json',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const value = await res.json()
    assert.equal(
      res.status,
      expected,
      endpoint + ' ' + res.status + ' ' + (value.error ?? ''),
    )
    if (endpoint.startsWith('calendar/'))
      assert.doesNotMatch(
        JSON.stringify(value),
        /renovacao-privada|token-ficticio|id-privado-google|segredo-local|et[a]g|Consulta confidencial/,
      )
    return { ...value, cookie: res.headers.get('set-cookie')?.split(';')[0] }
  }
  const data = example()
  const a = data.appointments[1]
  data.appointments = [a]
  data.visits = []
  const register = (email) =>
    call('register', { email, password: randomUUID(), profile: data.profile })
  const owner = await register('conta-a@example.invalid')
  const other = await register('conta-b@example.invalid')
  const cookie = owner.cookie
  let { revision } = await call(
    'data',
    { opId: randomUUID(), data, revision: owner.revision },
    cookie,
  )
  const sync = (name, body = {}, expected = 200) =>
    call('calendar/' + name, { revision, ...body }, cookie, expected)
  async function authorize() {
    const login = await sync('connect')
    const url = new URL(login.url)
    assert.equal(
      url.searchParams.get('redirect_uri'),
      app.url + '/api/calendar/callback',
    )
    const reply = {
      code: 'codigo-valido',
      state: url.searchParams.get('state'),
    }
    await call('calendar/finish', reply, other.cookie, 400)
    await call('calendar/finish', reply, cookie)
  }
  const review = async (label = 'Ocupado') =>
    (await sync('review', { label })).preview
  const confirm = (preview, expected = 200) =>
    sync('apply', { ticket: preview.ticket }, expected)
  const local = async () => call('me', undefined, cookie)
  await t.test(
    'callback estático não reflete o código e a troca exige a sessão que iniciou o fluxo',
    async () => {
      const callback = await fetch(
        app.url + '/api/calendar/callback?code=ignorar&state=privado',
        { headers: { 'Sec-Fetch-Site': 'cross-site' } },
      )
      assert.equal(callback.status, 200)
      assert.match(callback.headers.get('cache-control'), /no-store/)
      const html = await callback.text()
      assert.doesNotMatch(html, /ignorar|privado/)
      assert.match(html, /return\.js/)
      await call('calendar/status', { revision }, '', 401)
      const forbidden = await fetch(app.url + '/api/calendar/finish', {
        method: 'POST',
        headers: { Cookie: cookie, Origin: 'https://example.invalid' },
      })
      assert.equal(forbidden.status, 403)
      await authorize()
      assert.equal((await sync('status')).connected, true)
      const second = await call(
        'calendar/status',
        { revision: other.revision },
        other.cookie,
      )
      assert.equal(second.connected, false)
      await call(
        'calendar/review',
        { revision: other.revision, label: 'Ocupado' },
        other.cookie,
        409,
      )
      const { rows } = await app.db.query(
        'SELECT credential FROM google_calendars',
      )
      assert.equal(rows.length, 1)
      assert.match(rows[0].credential, /^v1\./)
      assert.doesNotMatch(rows[0].credential, /renovacao-privada/)
    },
  )
  await t.test(
    'prévia é vinculada à revisão, à sessão e ao prazo e não grava eventos',
    async () => {
      await sync('review', { label: 'Lia' }, 400)
      await sync('review', { revision: other.revision, label: 'Ocupado' }, 409)
      const item = await review()
      assert.equal(item.rows[0].action, 'send')
      await confirm({ ticket: 'falso' }, 409)
      time += 601000
      await confirm(item, 409)
      const old = await review()
      google.events.set('11111', {
        id: '11111',
        summary: 'Consulta confidencial',
        etag: '"v1"',
        start: { date: today() },
        end: { date: addDays(today(), 1) },
      })
      await confirm(old, 409)
      assert.equal(google.writes.length, 0)
      assert.equal((await local()).revision, revision)
    },
  )
  await t.test(
    'falha depois de criar no Google não duplica no reenvio',
    async () => {
      const item = await review()
      google.loseResponse = true
      await confirm(item, 502)
      assert.equal(google.writes.length, 1)
      const again = await review()
      assert.equal(again.rows[0].action, 'update')
      const applied = await confirm(again)
      assert.equal(applied.busy.length, 1)
      assert.equal(applied.busy[0].duration, 1440)
      assert.equal(google.writes.filter((w) => w.method === 'POST').length, 1)
      assert.equal((await review()).unchanged, 1)
      await confirm(again, 409)
      const renamed = await review('Atendimento')
      assert.equal(renamed.rows[0].action, 'update')
      await confirm(renamed)
      assert.equal(google.writes.at(-1).body.summary, 'Atendimento')
      assert.doesNotMatch(
        JSON.stringify(google.writes),
        /Lia|childId|appointmentId|description|attendees/,
      )
      assert.ok(!JSON.stringify(google.writes).includes(a.id))
    },
  )
  await t.test(
    'movimentação externa exige nova consulta, preserva o horário anterior e aceita cancelamento',
    async () => {
      const id = google.writes[0].target
      const e = google.events.get(id)
      const move = (date) =>
        Object.assign(e, {
          etag: '"moved"',
          start: { dateTime: date + 'T14:15:00-03:00' },
          end: { dateTime: date + 'T15:00:00-03:00' },
        })
      move(addDays(today(), 35))
      e.hidden = true
      const outside = await review('Atendimento')
      assert.equal(outside.rows[0].action, 'conflict')
      e.hidden = false
      move(addDays(today(), 14))
      const moved = await review('Ocupado')
      assert.equal(moved.rows[0].action, 'move')
      assert.equal((await local()).data.appointments[0].status, 'scheduled')
      const result = await confirm(moved)
      assert.equal(google.writes.at(-1).body.summary, 'Ocupado')
      assert.equal(
        google.writes.at(-1).body.start.dateTime,
        addDays(today(), 14) + 'T17:15:00.000Z',
      )
      assert.ok(result.revision > revision)
      revision = result.revision
      const now = await local()
      assert.equal(now.revision, revision)
      assert.deepEqual(now.data.appointments, result.appointments)
      assert.equal(now.data.appointments[0].status, 'cancelled')
      assert.equal(now.data.appointments[1].time, '14:15')
      assert.equal((await review()).unchanged, 1)
      google.events.delete(id)
      const gone = await review('Atendimento')
      assert.equal(gone.rows[0].action, 'cancel')
      const removed = await confirm(gone)
      revision = removed.revision
      assert.equal(removed.appointments[1].status, 'cancelled')
      assert.equal((await review()).rows.length, 0)
    },
  )
  await t.test(
    'a agenda local envia agendamentos e cancelamentos sem exportar a conexão no ZIP',
    async () => {
      const clinic = (await local()).data
      clinic.appointments.push({ ...a, id: 'outro' })
      const save = async () => {
        revision = (
          await call(
            'data',
            { data: clinic, revision, opId: randomUUID() },
            cookie,
          )
        ).revision
      }
      await save()
      await confirm(await review())
      const remaining = google.writes.at(-1).target
      assert.ok(google.events.has(remaining))
      clinic.appointments.at(-1).status = 'cancelled'
      await save()
      const removed = await review()
      assert.equal(removed.rows[0].action, 'remove')
      await confirm(removed)
      assert.ok(!google.events.has(remaining))
      const res = await fetch(app.url + '/api/export', {
        headers: { Cookie: cookie, 'X-Fono-Revision': String(revision) },
      })
      assert.equal(res.status, 200)
      const archive = unzipSync(new Uint8Array(await res.arrayBuffer()))
      assert.deepEqual(
        JSON.parse(strFromU8(archive['consultorio.json'])),
        clinic,
      )
      assert.doesNotMatch(
        strFromU8(archive['consultorio.json']),
        /credential|google_calendars|renovacao-privada/,
      )
    },
  )
  await t.test(
    'desconexão limpa credenciais locais mesmo se o Google estiver indisponível',
    async () => {
      google.revokeFails = true
      const status = await sync('disconnect')
      assert.equal(status.revoked, false)
      assert.equal(status.connected, false)
      assert.deepEqual(status.busy, [])
      assert.equal(
        (await app.db.query('SELECT credential FROM google_calendars')).rows[0]
          .credential,
        null,
      )
      await authorize()
      google.revokeFails = false
      assert.equal((await sync('disconnect')).revoked, true)
    },
  )
})
