import { logAudit } from './audit.mjs'
import { clinicEvents } from '../src/audit.ts'
import { randomBytes } from 'node:crypto'
import { ApiError, digest, minuteLimit } from './access.mjs'
import { currentClinic } from './database.mjs'
import { createGoogleAuth } from './googleAuth.mjs'
import { googleEvents } from './googleEvents.mjs'
import { validateClinic } from '../src/clinic.ts'
import { plusDays } from '../src/scheduling.ts'
import { planSync, acceptIncoming, inWindow } from '../src/calendarSync.ts'

const changed = () =>
  new ApiError(
    409,
    'A agenda mudou. Recarregue o consultório e confira os horários novamente.',
  )
const stale = () =>
  new ApiError(
    409,
    'A conferência expirou ou houve mudanças no Google. Confira os horários novamente.',
  )
const sp = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' })
const connected = async (tx, owner) =>
  (
    await tx.query(
      'SELECT * FROM google_calendars WHERE owner=$1 AND credential IS NOT NULL',
      [owner],
    )
  ).rows[0]

async function snapshot(client, data, links, day) {
  const listed = await client.list(day, plusDays(day, 30))
  const events = new Map(listed.map((e) => [e.id, e]))
  const slots = new Set(
    data.appointments
      .filter(
        (a) =>
          !a.providerId &&
          inWindow(a, day) &&
          ['scheduled', 'cancelled'].includes(a.status),
      )
      .map((a) => a.id),
  )
  // Um evento ausente da lista pode ter mudado de período. Só concluir
  // cancelamento após verificar o identificador persistido individualmente.
  for (const link of links) {
    if (!slots.has(link.appointmentId) || events.has(link.eventId)) continue
    const event = await client.get(link.eventId)
    events.set(link.eventId, event ?? { id: link.eventId, cancelled: true })
  }
  return [...events.values()].sort((a, b) => a.id.localeCompare(b.id))
}

function checkedIncoming(data, links, rows) {
  try {
    const next = acceptIncoming(data, links, rows)
    if (next.appointments !== data.appointments) {
      const clinic = { ...data, appointments: next.appointments }
      validateClinic(clinic, data)
      if (Buffer.byteLength(JSON.stringify(clinic)) > 4 * 1024 * 1024 - 4096)
        throw Error()
    }
    return next
  } catch {
    throw new ApiError(
      409,
      'Não foi possível aplicar as alterações na agenda. Confira os horários e o espaço no consultório.',
    )
  }
}

export function createCalendarService({
  clock = Date.now,
  env = process.env,
  request = globalThis.fetch,
} = {}) {
  const auth = createGoogleAuth({ env, request, clock })
  const reviews = new Map()
  const active = new Set()
  const writes = new Set()
  const limit = minuteLimit(40)
  function status(record) {
    return {
      configured: auth.configured,
      connected: !!record,
      label: record?.label ?? 'Ocupado',
      busy: record?.busy ?? [],
      lastSync: record?.synced_at == null ? null : Number(record.synced_at),
    }
  }
  async function handle(action, authorized, token, body, origin) {
    // Revalidar a sessão a cada transação. Não manter o banco bloqueado
    // enquanto o usuário aguarda a API externa.
    const owner = await authorized((_tx, a) => a.id)
    const run = (fn) =>
      authorized(async (tx, a) => {
        if (a.id !== owner) throw changed()
        const local = await currentClinic(tx, owner)
        if (action !== 'finish' && local.revision !== body.revision)
          throw changed()
        return fn(tx, local)
      })
    if (action === 'status')
      return run(async (tx) => status(await connected(tx, owner)))
    if (active.has(owner))
      throw new ApiError(423, 'Aguarde a operação em andamento.')
    limit(clock())
    active.add(owner)
    if (action === 'apply') writes.add(owner)
    try {
      const { record, data, revision } = await run(async (tx, local) => ({
        record: await connected(tx, owner),
        ...local,
      }))
      if (action === 'connect' || action === 'finish') {
        if (record)
          throw new ApiError(
            409,
            'Já existe um calendário conectado. Desconecte antes de trocar.',
          )
        if (action === 'connect')
          return { url: auth.start(owner, token, origin) }
        const grant = await auth.finish(owner, token, origin, body)
        const subject = digest(owner + ':' + grant.subject)
        const credential = auth.seal(owner, grant.refreshToken)
        await run(async (tx) => {
          await tx.query(
            `INSERT INTO google_calendars(owner,subject,credential) VALUES ($1,$2,$3)
           ON CONFLICT(owner,subject) DO UPDATE SET credential=EXCLUDED.credential`,
            [owner, subject, credential],
          )
          await logAudit(tx, owner, clock(), { kind: 'connected' })
        })
        return { ok: true }
      }
      if (!record) throw new ApiError(409, 'Conecte o Google Agenda primeiro.')
      const { subject, credential, links } = record
      if (action === 'disconnect') {
        reviews.delete(owner)
        await run(async (tx) => {
          await tx.query(
            "UPDATE google_calendars SET credential=NULL, busy='[]', synced_at=NULL WHERE owner=$1 AND subject=$2",
            [owner, subject],
          )
          await logAudit(tx, owner, clock(), { kind: 'disconnected' })
        })
        try {
          await auth.revoke(auth.unseal(owner, credential))
          return { ...status(), revoked: true }
        } catch {
          return { ...status(), revoked: false }
        }
      }
      if (!['review', 'apply'].includes(action))
        throw new ApiError(404, 'Operação indisponível.')
      const saved = reviews.get(owner)
      const applying = action === 'apply'
      if (
        applying &&
        (!saved ||
          saved.token !== token ||
          saved.ticket !== body.ticket ||
          saved.expires <= clock())
      )
        throw stale()
      const label = applying ? saved.label : body.label
      if (!['Atendimento', 'Ocupado'].includes(label))
        throw new ApiError(400, 'Escolha o título dos eventos.')
      const day = sp.format(new Date(clock()))
      const client = googleEvents(
        await auth.refresh(auth.unseal(owner, credential)),
        request,
      )
      const remote = await snapshot(client, data, links, day)
      const { busy, rows, unchanged } = planSync(
        data,
        links,
        remote,
        day,
        label,
      )
      const fingerprint = digest(
        JSON.stringify([subject, revision, day, remote, links, label, rows]),
      )
      if (!applying) {
        await run(() => true)
        for (const [id, value] of reviews)
          if (value.expires <= clock()) reviews.delete(id)
        const ticket = randomBytes(24).toString('base64url')
        reviews.set(owner, {
          ticket,
          fingerprint,
          token,
          expires: clock() + 600000,
          label,
        })
        return { ...status(record), busy, preview: { rows, unchanged, ticket } }
      }
      reviews.delete(owner)
      if (saved.fingerprint !== fingerprint || saved.expires <= clock())
        throw stale()
      const incoming = checkedIncoming(data, links, rows)
      const events = new Map(remote.map((e) => [e.id, e]))
      const existing = new Map(links.map((b) => [b.appointmentId, b]))
      const next = new Map(incoming.bindings.map((b) => [b.appointmentId, b]))
      // Reservar identificadores antes do primeiro envio. Uma queda depois
      // do INSERT não pode criar outro evento na tentativa seguinte.
      let reserved = false
      for (const row of rows) {
        if (row.action === 'send' && !existing.has(row.appointmentId)) {
          const link = {
            appointmentId: row.appointmentId,
            eventId: randomBytes(20).toString('hex'),
            label,
            pending: true,
          }
          existing.set(row.appointmentId, link)
          next.set(row.appointmentId, link)
          reserved = true
        }
      }
      if (reserved)
        await run((tx) =>
          tx.query(
            'UPDATE google_calendars SET links=$3::jsonb WHERE owner=$1 AND subject=$2',
            [owner, subject, JSON.stringify([...existing.values()])],
          ),
        )
      // Liberar horários cancelados antes de enviar as remarcações.
      const outgoing = rows
        .filter(
          (r) => r.newLabel || ['send', 'remove', 'update'].includes(r.action),
        )
        .sort(
          (a, b) =>
            Number(b.action === 'remove') - Number(a.action === 'remove'),
        )
      for (const row of outgoing) {
        const link = existing.get(row.appointmentId)
        const id = link.eventId
        if (row.action === 'move') {
          // O novo identificador local já está em next. Preservar o horário
          // vindo do Google ao atualizar a preferência de privacidade.
          await client.patch(id, events.get(id).etag, row.remote, label)
        } else if (row.action === 'remove') {
          await client.remove(id, events.get(id).etag)
          next.delete(row.appointmentId)
        } else {
          if (row.action === 'send') await client.insert(id, row.local, label)
          else await client.patch(id, events.get(id).etag, row.local, label)
          next.set(row.appointmentId, {
            appointmentId: row.appointmentId,
            eventId: id,
            label,
          })
        }
      }
      const localChanged = incoming.appointments !== data.appointments
      const lastSync = clock()
      return await run(async (tx) => {
        let current = revision
        if (localChanged) {
          const result = await tx.query(
            `UPDATE clinics SET revision=nextval('clinic_revision'), payload=$3::jsonb
             WHERE owner=$1 AND revision=$2 RETURNING revision`,
            [
              owner,
              revision,
              JSON.stringify({ ...data, appointments: incoming.appointments }),
            ],
          )
          if (!result.rows.length) throw changed()
          current = Number(result.rows[0].revision)
        }
        await tx.query(
          `UPDATE google_calendars SET links=$3::jsonb, label=$4, busy=$5::jsonb, synced_at=$6
           WHERE owner=$1 AND subject=$2`,
          [
            owner,
            subject,
            JSON.stringify([...next.values()]),
            label,
            JSON.stringify(busy),
            lastSync,
          ],
        )
        await logAudit(tx, owner, lastSync, [
          { kind: 'synced' },
          ...(localChanged
            ? clinicEvents(data, {
                ...data,
                appointments: incoming.appointments,
              })
            : []),
        ])
        return {
          ...status(record),
          label,
          lastSync,
          busy,
          revision: current,
          ...(localChanged ? { appointments: incoming.appointments } : {}),
        }
      })
    } finally {
      active.delete(owner)
      writes.delete(owner)
    }
  }
  return { handle, writing: (owner) => writes.has(owner) }
}
