import { randomUUID, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { ApiError, digest, minuteLimit } from './access.mjs'
import { familyRequest, listLinks, portalRequest } from './family.mjs'
import { createSignatures, signedArchive } from './signatures.mjs'
import { auditRequest, logAudit } from './audit.mjs'
import { clinicEvents } from '../src/audit.ts'
import { teamRequest } from './team.mjs'
import { createCalendarService } from './calendar.mjs'
import { promisify } from 'node:util'
import { createClinic, updateVisit, validateClinic } from '../src/clinic.ts'
import { reviewCounts } from '../src/counts.ts'
import { asOwner, currentClinic } from './database.mjs'

const derive = promisify(scrypt)
const lifetime = 8 * 60 * 60

const tokenCookie = (token) =>
  `fono_session=${token}; Path=/api; HttpOnly; SameSite=Strict; Max-Age=${token ? lifetime : 0}`
const unauthorized = 'Entre de novo para continuar.'
const conflict =
  'Os dados foram atualizados em outra aba. Confira a versão mais recente.'

export { ApiError }

function validate(data, previous) {
  try {
    validateClinic(data, previous)
  } catch (error) {
    const message =
      error?.constructor === Error
        ? error.message
        : 'Confira os dados do consultório.'
    throw new ApiError(400, message)
  }
}

function clinicFromProfile(profile) {
  if (!profile || typeof profile !== 'object' || Array.isArray(profile))
    throw new ApiError(400, 'Preencha o perfil do consultório.')
  let data
  try {
    data = createClinic(profile)
  } catch {
    throw new ApiError(400, 'Confira os dados do perfil.')
  }
  validate(data)
  return data
}

async function authenticate(db, body, register, now, oldToken) {
  const email =
    typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
  if (email.length > 254 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))
    throw new ApiError(400, 'Informe um e-mail válido.')
  if (
    typeof body.password !== 'string' ||
    body.password.length < 10 ||
    body.password.length > 256
  )
    throw new ApiError(400, 'A senha deve ter entre 10 e 256 caracteres.')

  const data = register ? clinicFromProfile(body.profile) : null
  const account = register
    ? null
    : (
        await db.query(
          'SELECT id, salt, verifier FROM accounts WHERE email=$1',
          [email],
        )
      ).rows[0]
  const salt = account?.salt ?? randomBytes(16).toString('hex')
  const key = await derive(body.password, salt, 64, {
    N: 32768,
    r: 8,
    p: 3,
    maxmem: 64 * 1024 * 1024,
  })
  if (
    !register &&
    (!account || !timingSafeEqual(Buffer.from(account.verifier, 'hex'), key))
  )
    throw new ApiError(401, 'E-mail ou senha incorretos.')

  const owner = account?.id ?? randomUUID()
  const token = randomBytes(32).toString('base64url')
  const result = await db.transaction(async (tx) => {
    if (register) {
      const { rows } = await tx.query(
        'INSERT INTO accounts(id,email,salt,verifier) VALUES ($1,$2,$3,$4) ON CONFLICT (email) DO NOTHING RETURNING id',
        [owner, email, salt, key.toString('hex')],
      )
      if (!rows.length)
        throw new ApiError(409, 'Este e-mail já está cadastrado.')
    }
    await tx.query(
      'DELETE FROM access_tokens WHERE expires_at <= $1 OR digest=$2',
      [now, oldToken],
    )
    await tx.query(
      'INSERT INTO access_tokens(digest,owner,expires_at) VALUES ($1,$2,$3)',
      [digest(token), owner, now + lifetime * 1000],
    )
    await asOwner(tx, owner)
    if (register)
      await tx.query(
        'INSERT INTO clinics(owner, payload) VALUES ($1, $2::jsonb)',
        [owner, JSON.stringify(data)],
      )
    await logAudit(tx, owner, now, { kind: register ? 'registered' : 'login' })
    return { email, ...(await currentClinic(tx, owner)) }
  })
  return { cookie: tokenCookie(token), result }
}

async function update(
  tx,
  owner,
  { revision, opId, data },
  now,
  recovery = false,
) {
  if (
    !Number.isSafeInteger(revision) ||
    revision < 1 ||
    typeof opId !== 'string' ||
    !/^[a-zA-Z0-9_.:-]{1,128}$/.test(opId) ||
    !data ||
    typeof data !== 'object' ||
    Array.isArray(data)
  )
    throw new ApiError(400, 'Pedido de salvamento inválido.')

  const payload = JSON.stringify(data)
  const fingerprint = digest(revision + ':' + payload)
  const {
    rows: [previous],
  } = await tx.query(
    'SELECT digest, revision FROM operations WHERE owner=$1 AND op_id=$2',
    [owner, opId],
  )
  if (previous) {
    if (fingerprint !== previous.digest) throw new ApiError(409, conflict)
    return { revision: Number(previous.revision) }
  }

  const current = await currentClinic(tx, owner)
  if (current.revision !== revision) throw new ApiError(409, conflict)
  validate(data, current.data)
  // A agenda compartilhada atribui os horários pela operação autenticada da equipe.
  const priorSlots = new Set(current.data.appointments.map((a) => a.id))
  if (data.appointments.some((a) => a.providerId && !priorSlots.has(a.id)))
    throw new ApiError(
      403,
      'Use a agenda da equipe para escolher outro profissional.',
    )
  const issued = data.reports?.at(-1)
  if (
    issued?.content?.logo &&
    data.reports.length > (current.data.reports?.length ?? 0)
  ) {
    // Recusar uma imagem ilegível antes de tornar a emissão permanente.
    const { renderReport } = await import('../src/documents.ts')
    const { fonts } = await import('./fonts.mjs')
    try {
      await renderReport(issued, fonts)
    } catch {
      throw new ApiError(
        400,
        'Não foi possível incluir o logotipo. Confira a imagem no perfil.',
      )
    }
  }
  const {
    rows: [saved],
  } = await tx.query(
    `UPDATE clinics SET revision=nextval('clinic_revision'), payload=$3::jsonb
     WHERE owner=$1 AND revision=$2 RETURNING revision`,
    [owner, revision, payload],
  )
  if (!saved) throw new ApiError(409, conflict)
  await tx.query(
    'INSERT INTO operations(owner, op_id, digest, revision) VALUES ($1,$2,$3,$4)',
    [owner, opId, fingerprint, saved.revision],
  )
  const events = clinicEvents(current.data, data)
  if (recovery)
    for (const e of events) if (e.kind === 'draft') e.kind = 'countRecovered'
  await logAudit(tx, owner, now, events)
  return { revision: Number(saved.revision) }
}

// A chave fica fora do cadastro, dos links de família e dos arquivos exportados.
async function countAccess(tx, owner) {
  await tx.query(
    'INSERT INTO count_keys(owner,secret) VALUES ($1,$2) ON CONFLICT DO NOTHING',
    [owner, randomBytes(32).toString('base64')],
  )
  const {
    rows: [{ secret }],
  } = await tx.query('SELECT secret FROM count_keys WHERE owner=$1', [owner])
  return { secret, scope: digest('counts:' + secret).slice(0, 32) }
}
export function createApi(db, clock, google = {}, signing = process.env) {
  const signatures = createSignatures(clock, signing)
  const calendar = createCalendarService({ ...google, clock })
  // O servidor atende apenas o loopback. O limite é compartilhado pela máquina.
  const checkLogin = minuteLimit(20)
  const checkPortal = minuteLimit(60)
  return async function api(endpoint, cookie, body, origin) {
    const now = clock()
    if (endpoint === 'portal/view' || endpoint === 'portal/reply') {
      checkPortal(now)
      return { result: await portalRequest(db, endpoint, body, clock) }
    }
    const raw = cookie?.match(
      /(?:^|;\s*)fono_session=([a-zA-Z0-9_-]{43})(?:;|$)/,
    )?.[1]
    const token = raw ? digest(raw) : null
    if (endpoint === 'login' || endpoint === 'register') {
      checkLogin(now)
      return authenticate(db, body, endpoint === 'register', now, token)
    }
    if (endpoint === 'logout') {
      if (token)
        await db.transaction(async (tx) => {
          const {
            rows: [session],
          } = await tx.query(
            'DELETE FROM access_tokens WHERE digest=$1 RETURNING owner,expires_at',
            [token],
          )
          if (session && Number(session.expires_at) > now) {
            await asOwner(tx, session.owner)
            await logAudit(tx, session.owner, now, { kind: 'logout' })
          }
        })
      return { result: { ok: true }, cookie: tokenCookie('') }
    }
    if (!token) throw new ApiError(401, unauthorized)
    const authorized = (run) =>
      db.transaction(async (tx) => {
        const {
          rows: [account],
        } = await tx.query(
          `SELECT a.id, a.email FROM accounts a JOIN access_tokens s ON s.owner=a.id
         WHERE s.digest=$1 AND s.expires_at > $2`,
          [token, clock()],
        )
        if (!account) throw new ApiError(401, unauthorized)
        await asOwner(tx, account.id)
        return run(tx, account)
      })
    if (endpoint.startsWith('signatures/'))
      return {
        result: await signatures(endpoint.slice(11), authorized, token, body),
      }
    if (endpoint.startsWith('calendar/')) {
      const result = await calendar.handle(
        endpoint.slice(9),
        authorized,
        token,
        body,
        origin,
      )
      return { result }
    }
    return authorized(async (tx, account) => {
      if (
        (endpoint.startsWith('counts/') ||
          (endpoint === 'data' && body.email !== undefined)) &&
        body.email !== account.email
      )
        throw new ApiError(401, 'A conta mudou. Entre novamente.')
      if (endpoint === 'counts/access')
        return { result: await countAccess(tx, account.id) }
      if (endpoint === 'counts/recover') {
        const { scope } = await countAccess(tx, account.id)
        const { data, revision } = await currentClinic(tx, account.id)
        if (
          body.scope !== scope ||
          revision !== body.revision ||
          calendar.writing(account.id)
        )
          throw new ApiError(409, conflict)
        const review = reviewCounts(data, body.draft)
        if (review.state !== 'ready')
          throw new ApiError(
            409,
            'Essa contagem não pode ser aplicada. Confira o consultório atualizado.',
          )
        const next = updateVisit(data, review.visit)
        if (Buffer.byteLength(JSON.stringify(next)) > 4 * 1024 * 1024 - 4096)
          throw new ApiError(413, 'A cópia excede o limite do consultório.')
        return {
          result: await update(
            tx,
            account.id,
            { data: next, revision, opId: randomUUID() },
            now,
            true,
          ),
        }
      }
      if (endpoint === 'audit/list' || endpoint === 'audit/export')
        return {
          result: await auditRequest(
            tx,
            account,
            body,
            endpoint === 'audit/export',
            now,
          ),
        }
      // Chamada interna após renderizar o arquivo, sem rota pública para incluir eventos.
      if (endpoint === 'file-ready') {
        const { revision } = await currentClinic(tx, account.id)
        if (revision !== body.revision) throw new ApiError(409, conflict)
        await logAudit(tx, account.id, now, body.event)
        return { result: { ok: true } }
      }
      if (
        endpoint === 'family/create' ||
        endpoint === 'family/revoke' ||
        endpoint === 'data'
      )
        await tx.query("SELECT set_config('fono.audit_time',$1,true)", [
          String(now),
        ])
      if (endpoint.startsWith('team/'))
        return {
          result: await teamRequest(
            tx,
            account,
            endpoint.slice(5),
            body,
            clock,
            (owner) => calendar.writing(owner),
          ),
        }
      if (endpoint.startsWith('family/')) {
        return {
          result: await familyRequest(tx, account.id, endpoint, body, clock),
        }
      }
      if (endpoint === 'export' || endpoint === 'archive') {
        return {
          result: {
            ...(await currentClinic(tx, account.id)),
            links: await listLinks(tx, account.id),
            ...(endpoint === 'archive' && {
              signed: await signedArchive(tx, account.id),
            }),
          },
        }
      }
      if (endpoint === 'me')
        return {
          result: {
            email: account.email,
            ...(await currentClinic(tx, account.id)),
          },
        }
      if (endpoint !== 'data') throw new ApiError(404, 'Operação indisponível.')
      if (calendar.writing(account.id))
        throw new ApiError(
          423,
          'Sincronização em andamento. Tente salvar novamente em instantes.',
        )
      return { result: await update(tx, account.id, body, now) }
    })
  }
}
