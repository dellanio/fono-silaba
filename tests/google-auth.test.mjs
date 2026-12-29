import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import { ApiError } from '../server/access.mjs'
import { createGoogleAuth } from '../server/googleAuth.mjs'

const origin = 'http://127.0.0.1:3210'
const owner = 'consultorio-a'
const session = 'digest-da-sessao'
const scope = 'openid https://www.googleapis.com/auth/calendar.events.owned'
const env = {
  GOOGLE_CLIENT_ID: 'app-test.apps.googleusercontent.com',
  GOOGLE_CLIENT_SECRET: 'segredo-ficticio',
  FONO_CALENDAR_KEY: randomBytes(32).toString('base64'),
}
const grant = {
  access_token: 'acesso-ficticio',
  refresh_token: 'renovacao-ficticia',
  token_type: 'Bearer',
  scope,
}
const failed = (status) => (e) => {
  assert.ok(e instanceof ApiError)
  assert.equal(e.status, status)
  assert.doesNotMatch(e.message, /ficticio|ficticia|sigiloso|invalid_grant/)
  return true
}
const mock = (...results) => {
  const calls = []
  let now = 1000000000
  const auth = createGoogleAuth({
    env,
    clock: () => now,
    request: async (url, options) => {
      calls.push({ url, ...options })
      const value = results.shift()
      if (value instanceof Error) throw value
      return value instanceof Response ? value : Response.json(value)
    },
  })
  const start = () => new URL(auth.start(owner, session, origin)).searchParams
  const finish = (state) =>
    auth.finish(owner, session, origin, { state, code: 'codigo-ficticio' })
  return {
    auth,
    start,
    finish,
    calls,
    passTime: (t) => {
      now += t
    },
  }
}

test('a integração fica desativada se falta uma credencial ou a chave local é inválida', () => {
  for (const bad of [
    { GOOGLE_CLIENT_ID: '' },
    { GOOGLE_CLIENT_SECRET: '  ' },
    { FONO_CALENDAR_KEY: randomBytes(31).toString('base64') },
    { FONO_CALENDAR_KEY: env.FONO_CALENDAR_KEY + '!' },
    { FONO_CALENDAR_KEY: undefined },
  ]) {
    const auth = createGoogleAuth({ env: { ...env, ...bad } })
    assert.equal(auth.configured, false)
    assert.throws(() => auth.start(owner, session, origin), failed(503))
  }
})

test('autorização usa PKCE, solicita só a agenda e um identificador, e protege a troca no servidor', async () => {
  const { auth, calls, finish } = mock(grant, {
    sub: 'conta-google',
    email: 'ignorado',
  })
  assert.equal(auth.configured, true)
  const url = new URL(auth.start(owner, session, origin))
  assert.equal(
    url.origin + url.pathname,
    'https://accounts.google.com/o/oauth2/v2/auth',
  )
  assert.doesNotMatch(
    url.href,
    /segredo|consultorio-a|digest-da-sessao|code_verifier/,
  )
  const params = url.searchParams
  assert.equal(params.get('scope'), scope)
  assert.equal(params.get('access_type'), 'offline')
  assert.equal(params.get('response_type'), 'code')
  assert.equal(params.get('client_id'), env.GOOGLE_CLIENT_ID)
  assert.equal(params.get('redirect_uri'), origin + '/api/calendar/callback')
  assert.equal(params.get('code_challenge_method'), 'S256')
  assert.match(params.get('state'), /^[\w-]{43}$/)
  const result = await finish(params.get('state'))
  assert.deepEqual(result, {
    subject: 'conta-google',
    refreshToken: grant.refresh_token,
  })
  assert.equal(calls.length, 2)
  for (const call of calls) {
    assert.equal(call.redirect, 'error')
    assert.ok(call.signal instanceof AbortSignal)
  }
  const [token, user] = calls
  assert.equal(token.url, 'https://oauth2.googleapis.com/token')
  assert.equal(token.method, 'POST')
  const body = new URLSearchParams(token.body)
  assert.equal(body.get('grant_type'), 'authorization_code')
  assert.equal(body.get('client_secret'), env.GOOGLE_CLIENT_SECRET)
  assert.equal(body.get('code'), 'codigo-ficticio')
  assert.equal(body.get('redirect_uri'), params.get('redirect_uri'))
  assert.match(body.get('code_verifier'), /^[\w-]{43,128}$/)
  assert.equal(
    createHash('sha256').update(body.get('code_verifier')).digest('base64url'),
    params.get('code_challenge'),
  )
  assert.equal(user.url, 'https://openidconnect.googleapis.com/v1/userinfo')
  assert.equal(
    new Headers(user.headers).get('Authorization'),
    'Bearer ' + grant.access_token,
  )
  await assert.rejects(finish(params.get('state')), failed(400))
  assert.equal(calls.length, 2)
})

test('estado de uso único vincula conta, sessão e origem e expira após dez minutos', async () => {
  const { auth, start, finish, calls, passTime } = mock()
  for (const bad of [
    'http://127.0.0.1:3210/outro',
    'https://example.org',
    origin + '@example.org',
    'http://localhost.evil:3210',
  ]) {
    assert.throws(() => auth.start(owner, session, bad), failed(400))
  }
  const old = start()
  const next = start()
  assert.notEqual(next.get('state'), old.get('state'))
  assert.notEqual(next.get('code_challenge'), old.get('code_challenge'))
  await assert.rejects(finish(old.get('state')), failed(400))
  for (const args of [
    ['outro', session, origin],
    [owner, 'outra', origin],
    [owner, session, 'http://localhost:3210'],
  ]) {
    const state = start().get('state')
    await assert.rejects(
      auth.finish(...args, { state, code: 'codigo-ficticio' }),
      failed(400),
    )
  }
  const state = start().get('state')
  passTime(600000)
  await assert.rejects(finish(state), failed(400))
  const denied = start().get('state')
  await assert.rejects(
    auth.finish(owner, session, origin, {
      state: denied,
      error: 'access_denied',
    }),
    failed(400),
  )
  await assert.rejects(finish(denied), failed(400))
  assert.equal(calls.length, 0)
})

test('permissão parcial, identificação ausente e falhas do Google não expõem respostas nem permitem reutilizar um código', async () => {
  for (const [status, ...responses] of [
    [409, { ...grant, scope: 'openid' }],
    [409, { ...grant, refresh_token: undefined }],
    [502, grant, { email: 'sigiloso' }],
    [502, { ...grant, token_type: 1 }],
    [502, { ...grant, token_type: 'Basic' }],
    [502, new Error('sigiloso')],
    [502, new Response('sigiloso')],
    [
      409,
      Response.json(
        { error: 'invalid_grant', error_description: 'sigiloso' },
        { status: 400 },
      ),
    ],
  ]) {
    const { start, finish, calls } = mock(...responses)
    const state = start().get('state')
    await assert.rejects(finish(state), failed(status))
    await assert.rejects(finish(state), failed(400))
    assert.equal(calls.length, responses.length)
  }
})

test('duas abas tentando concluir a mesma conexão fazem uma única troca de código', async () => {
  const { start, finish, calls } = mock(grant, { sub: 'conta-google' })
  const state = start().get('state')
  const first = finish(state)
  await assert.rejects(finish(state), failed(400))
  assert.equal((await first).subject, 'conta-google')
  assert.equal(calls.length, 2)
})

test('renovação e revogação não enviam tokens na URL', async () => {
  const { auth, calls } = mock(
    { access_token: 'novo', token_type: 'Bearer' },
    new Response(''),
    Response.json({ error: 'invalid_token' }, { status: 400 }),
    Response.json({ error: 'invalid_grant' }, { status: 400 }),
    new Error('sigiloso'),
  )
  assert.equal(await auth.refresh(grant.refresh_token), 'novo')
  assert.equal(await auth.revoke(grant.refresh_token), true)
  assert.equal(await auth.revoke(grant.refresh_token), true)
  await assert.rejects(auth.refresh(grant.refresh_token), failed(409))
  await assert.rejects(auth.revoke(grant.refresh_token), failed(502))
  assert.equal(calls[0].url, 'https://oauth2.googleapis.com/token')
  const refresh = new URLSearchParams(calls[0].body)
  assert.equal(refresh.get('refresh_token'), grant.refresh_token)
  assert.equal(refresh.get('grant_type'), 'refresh_token')
  assert.equal(calls[1].url, 'https://oauth2.googleapis.com/revoke')
  assert.equal(
    new URLSearchParams(calls[1].body).get('token'),
    grant.refresh_token,
  )
  for (const call of calls) {
    assert.equal(call.method, 'POST')
    assert.doesNotMatch(call.url, /ficticia|ficticio/)
    assert.equal(call.redirect, 'error')
  }
})

test('o segredo cifrado pertence a uma conta, sobrevive ao reinício e recusa alterações', () => {
  const { auth } = mock()
  const value = 'ç-🕒-' + grant.refresh_token
  const sealed = auth.seal(owner, value)
  assert.notEqual(sealed, auth.seal(owner, value))
  assert.ok(!sealed.includes(value))
  assert.equal(createGoogleAuth({ env }).unseal(owner, sealed), value)
  assert.throws(() => auth.unseal('outro', sealed), failed(409))
  const otherKey = createGoogleAuth({
    env: { ...env, FONO_CALENDAR_KEY: randomBytes(32).toString('base64') },
  })
  assert.throws(() => otherKey.unseal(owner, sealed), failed(409))
  for (const invalid of [
    null,
    '',
    sealed.slice(0, -2),
    sealed + '!',
    sealed.slice(0, 8) + (sealed[8] === 'a' ? 'b' : 'a') + sealed.slice(9),
  ]) {
    assert.throws(() => auth.unseal(owner, invalid), failed(409))
  }
})
