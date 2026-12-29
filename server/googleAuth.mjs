import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from 'node:crypto'
import { ApiError } from './access.mjs'

const grantUrl = 'https://accounts.google.com/o/oauth2/v2/auth'
const tokenUrl = 'https://oauth2.googleapis.com/token'
const revokeUrl = 'https://oauth2.googleapis.com/revoke'
const userUrl = 'https://openidconnect.googleapis.com/v1/userinfo'
const calendarScope = 'https://www.googleapis.com/auth/calendar.events.owned'
const invalidFlow = () =>
  new ApiError(
    400,
    'Autorização inválida ou expirada. Inicie a conexão novamente.',
  )
const reconnect = () =>
  new ApiError(409, 'Reconecte o Google Agenda e permita o acesso solicitado.')
const unavailable = () =>
  new ApiError(
    502,
    'Não foi possível concluir a autorização com o Google. Tente novamente.',
  )
const secret = () => randomBytes(32).toString('base64url')
const valid = (value) => typeof value === 'string' && !!value.trim()
const redirect = (origin) => origin + '/api/calendar/callback'

function validOrigin(origin) {
  if (typeof origin !== 'string') return false
  const match = /^http:\/\/(?:localhost|127\.0\.0\.1):([1-9]\d{0,4})$/.exec(
    origin,
  )
  return !!match && Number(match[1]) <= 65535
}

function form(values) {
  return {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(values),
  }
}

export function createGoogleAuth({
  env = process.env,
  request = globalThis.fetch,
  clock = Date.now,
} = {}) {
  const client = {
    client_id: env.GOOGLE_CLIENT_ID?.trim(),
    client_secret: env.GOOGLE_CLIENT_SECRET?.trim(),
  }
  const rawKey = env.FONO_CALENDAR_KEY?.trim() ?? ''
  const key = Buffer.from(rawKey, 'base64')
  const configured = !!(
    client.client_id &&
    client.client_secret &&
    key.length === 32 &&
    key.toString('base64') === rawKey
  )
  const ensureConfig = () => {
    if (!configured)
      throw new ApiError(503, 'Configure o Google Agenda no servidor local.')
  }

  // Um início por sessão. Ao reiniciar o servidor o navegador deve recomeçar.
  const pending = new Map()
  function start(owner, session, origin) {
    ensureConfig()
    if (!valid(owner) || !valid(session) || !validOrigin(origin))
      throw invalidFlow()
    const now = clock()
    for (const [id, flow] of pending) {
      if (flow.expires <= now) pending.delete(id)
    }
    const state = secret()
    const verifier = secret()
    pending.set(session, {
      owner,
      origin,
      state,
      verifier,
      expires: now + 600000,
    })
    const auth = new URL(grantUrl)
    auth.search = new URLSearchParams({
      client_id: client.client_id,
      redirect_uri: redirect(origin),
      response_type: 'code',
      scope: 'openid ' + calendarScope,
      access_type: 'offline',
      prompt: 'select_account consent',
      state,
      code_challenge_method: 'S256',
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    }).toString()
    return auth.href
  }

  // Não repassar os corpos das respostas de erro ou dados de rede para o cliente.
  async function send(url, options) {
    ensureConfig()
    try {
      const response = await request(url, {
        ...options,
        redirect: 'error',
        signal: AbortSignal.timeout(8000),
      })
      if (url === revokeUrl && response.ok) return true
      const data = await response.json()
      if (response.ok && data && typeof data === 'object') return data
      if (
        response.status === 400 &&
        url === revokeUrl &&
        data?.error === 'invalid_token'
      )
        return true
      if (url === tokenUrl && data?.error === 'invalid_grant') throw reconnect()
      throw unavailable()
    } catch (error) {
      if (error instanceof ApiError) throw error
      throw unavailable()
    }
  }

  async function exchange(parameters) {
    const data = await send(tokenUrl, form({ ...client, ...parameters }))
    if (
      !valid(data.access_token) ||
      typeof data.token_type !== 'string' ||
      data.token_type.toLowerCase() !== 'bearer'
    )
      throw unavailable()
    const scopes = typeof data.scope === 'string' ? data.scope.split(/\s+/) : []
    const initial = parameters.grant_type === 'authorization_code'
    if (
      (initial || data.scope !== undefined) &&
      !scopes.includes(calendarScope)
    )
      throw reconnect()
    if (initial && (!scopes.includes('openid') || !valid(data.refresh_token)))
      throw reconnect()
    return data
  }

  async function finish(owner, session, origin, reply) {
    ensureConfig()
    const flow = pending.get(session)
    if (
      !flow ||
      flow.owner !== owner ||
      flow.origin !== origin ||
      flow.state !== reply?.state
    )
      throw invalidFlow()
    // Consumir antes da primeira espera, mesmo em caso de recusa ou falha de rede.
    pending.delete(session)
    if (
      flow.expires <= clock() ||
      reply.error ||
      !valid(reply.code) ||
      reply.code.length > 4096
    )
      throw invalidFlow()
    const grant = await exchange({
      grant_type: 'authorization_code',
      code: reply.code,
      code_verifier: flow.verifier,
      redirect_uri: redirect(origin),
    })
    const { sub } = await send(userUrl, {
      method: 'GET',
      headers: { Authorization: 'Bearer ' + grant.access_token },
    })
    if (!valid(sub) || sub.length > 255) throw unavailable()
    return { subject: sub, refreshToken: grant.refresh_token }
  }

  async function refresh(refreshToken) {
    if (!valid(refreshToken)) throw reconnect()
    const grant = await exchange({
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
    })
    return grant.access_token
  }

  async function revoke(refreshToken) {
    if (!valid(refreshToken)) throw reconnect()
    return send(revokeUrl, form({ token: refreshToken }))
  }

  // Formato v1. IV de 12 bytes, etiqueta de 16 bytes e texto cifrado.
  const context = (owner) =>
    Buffer.from(JSON.stringify(['calendar-v1', client.client_id, owner]))
  function seal(owner, plaintext) {
    ensureConfig()
    if (!valid(owner) || !valid(plaintext)) throw reconnect()
    const iv = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm', key, iv)
    cipher.setAAD(context(owner))
    const encrypted = Buffer.concat([
      cipher.update(plaintext, 'utf8'),
      cipher.final(),
    ])
    return (
      'v1.' +
      Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64url')
    )
  }

  function unseal(owner, encrypted) {
    ensureConfig()
    if (
      !valid(owner) ||
      typeof encrypted !== 'string' ||
      !encrypted.startsWith('v1.')
    )
      throw reconnect()
    const value = Buffer.from(encrypted.slice(3), 'base64url')
    if (
      value.length <= 28 ||
      value.toString('base64url') !== encrypted.slice(3)
    )
      throw reconnect()
    try {
      const decipher = createDecipheriv(
        'aes-256-gcm',
        key,
        value.subarray(0, 12),
      )
      decipher.setAAD(context(owner))
      decipher.setAuthTag(value.subarray(12, 28))
      return Buffer.concat([
        decipher.update(value.subarray(28)),
        decipher.final(),
      ]).toString('utf8')
    } catch {
      throw reconnect()
    }
  }

  return { configured, start, finish, refresh, revoke, seal, unseal }
}
