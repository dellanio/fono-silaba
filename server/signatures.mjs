import { logAudit } from './audit.mjs'
import { randomUUID } from 'node:crypto'
import { isAbsolute } from 'node:path'
import { lstat } from 'node:fs/promises'
import { today } from '../src/clinic.ts'
import { renderDocument, renderMedicalRecord } from '../src/documents.ts'
import { prepareSignaturePdf } from '../src/signaturePage.ts'
import { fonts } from './fonts.mjs'
import { ApiError, digest, minuteLimit } from './access.mjs'
import { currentClinic } from './database.mjs'
import { listLinks } from './family.mjs'
import { signPdf } from './signPdf.mjs'

const ttl = 10 * 60_000
const metadata = `id, kind, document_id AS "documentId", code,
source_digest AS "sourceDigest", signed_digest AS digest,
created_at AS "at", certificate, fingerprint, valid_until AS "validUntil"`
const stale = () =>
  new ApiError(
    409,
    'Os dados ou a prévia mudaram. Reabra o documento e confira a nova via.',
  )
const changed = () =>
  new ApiError(
    409,
    'O consultório foi atualizado em outra aba. Recarregue a página para conferir os dados atuais.',
  )
const missing = () => new ApiError(404, 'Documento indisponível.')

function checked(row) {
  if (!row) throw missing()
  if (digest(row.bytes) !== row.digest)
    throw new ApiError(
      409,
      'A via arquivada diverge do registro. Confira o backup antes de usá-la.',
    )
  return row
}
export async function signedArchive(tx, owner) {
  const { rows } = await tx.query(
    `SELECT ${metadata}, bytes FROM signed_documents WHERE owner=$1 ORDER BY created_at,id`,
    [owner],
  )
  return rows.map(checked)
}

function resolveDocument(data, kind, id) {
  if (typeof id !== 'string' || !/^[\w-]{1,64}$/.test(id)) throw missing()
  if (kind === 'record' && data.children.some((c) => c.id === id))
    return { author: data.profile }
  const documents = new Map([
    ['receipt', data.billing?.receipts],
    ['report', data.reports],
    ['care-plan', data.carePlans],
  ])
  const item = documents.get(kind)?.find((entry) => entry.id === id)
  if (!item) throw missing()
  const author =
    kind === 'care-plan'
      ? { name: item.professional, crfa: item.crfa }
      : item.author
  return { item, author }
}

async function snapshot(tx, account, { kind, id, revision }) {
  const current = await currentClinic(tx, account.id)
  if (current.revision !== revision) throw changed()
  const { data } = current
  const { item, author } = resolveDocument(data, kind, id)
  // Uma leitura ou resposta da família não muda a revisão do consultório.
  const links = []
  if (kind === 'record') {
    const visits = new Set(
      data.visits.filter((v) => v.childId === id).map((v) => v.id),
    )
    for (const link of await listLinks(tx, account.id))
      if (visits.has(link.visitId)) links.push(link)
  }
  const context =
    kind === 'record' ? digest(JSON.stringify([today(), links])) : null
  return { data, item, author, links, context }
}

export function createSignatures(clock, settings) {
  const path = settings.FONO_SIGNING_P12 || ''
  const login = settings.FONO_SIGNING_ACCOUNT?.trim().toLowerCase()
  const throttle = minuteLimit(8)
  const pending = new Map()
  function discard(ticket) {
    clearTimeout(pending.get(ticket)?.timer)
    pending.delete(ticket)
  }
  function prune() {
    for (const [key, value] of pending)
      if (clock() >= value.expires) discard(key)
  }
  async function ready(account) {
    if (account.email !== login || !isAbsolute(path)) return false
    try {
      return (await lstat(path)).isFile()
    } catch {
      return false
    }
  }

  async function review(authorized, token, { kind, id, revision }) {
    const { data, item, links, context, author, history, account } =
      await authorized(async (tx, account) => {
        const source = await snapshot(tx, account, { kind, id, revision })
        const { rows } = await tx.query(
          `SELECT ${metadata} FROM signed_documents
        WHERE owner=$1 AND kind=$2 AND document_id=$3 ORDER BY created_at DESC,id`,
          [account.id, kind, id],
        )
        return { ...source, history: rows, account }
      })
    const source = item
      ? await renderDocument(item, fonts)
      : await renderMedicalRecord(data, id, fonts, links)
    const sourceDigest = digest(source)
    const current = history.find(
      (copy) => kind !== 'record' || copy.sourceDigest === sourceDigest,
    )
    const summary = { history, sourceDigest, current: current?.id }
    if (current) return summary
    const { name, crfa } = author
    if (name !== data.profile.name || crfa !== data.profile.crfa)
      return {
        ...summary,
        problem:
          'Nome ou CRFa diferente do perfil atual. Confira a autoria e a versão do documento.',
      }
    if (!(await ready(account)))
      return {
        ...summary,
        problem:
          'Certificado A1 indisponível para esta conta. Confira a configuração do servidor local no guia de assinatura.',
      }
    const code = randomUUID().replaceAll('-', '').slice(0, 12).toUpperCase()
    const preview = await prepareSignaturePdf(source, fonts, {
      code,
      name,
      crfa,
      demo: false,
      date: new Date(clock()).toISOString(),
    })
    if (preview.length > 20 * 1024 * 1024)
      throw new ApiError(
        413,
        'A via excede 20 MiB. Revise o tamanho dos anexos.',
      )
    const previewDigest = digest(preview)
    const ticket = randomUUID()
    const expires = clock() + ttl
    // Limitar a memória das prévias e invalidar a anterior desta sessão.
    for (const [key, entry] of pending)
      if (entry.token === token && !entry.busy) discard(key)
    if (pending.size >= 4) {
      const candidate = [...pending.keys()].find(
        (key) => !pending.get(key).busy,
      )
      if (!candidate)
        throw new ApiError(
          429,
          'Há outras assinaturas em andamento. Aguarde um instante.',
        )
      discard(candidate)
    }
    pending.set(ticket, {
      timer: setTimeout(() => discard(ticket), ttl).unref(),
      token,
      owner: account.id,
      kind,
      id,
      name,
      revision,
      context,
      code,
      expires,
      sourceDigest,
      previewDigest,
      preview,
    })
    return {
      ...summary,
      ticket,
      code,
      expires,
      previewDigest,
      previewPdf: Buffer.from(preview).toString('base64'),
    }
  }

  async function confirm(authorized, token, body) {
    const { ticket, password, reviewed, revision, previewDigest } = body
    const entry = pending.get(ticket)
    if (
      !entry ||
      entry.token !== token ||
      entry.busy ||
      revision !== entry.revision ||
      previewDigest !== entry.previewDigest
    )
      throw stale()
    if (reviewed !== true)
      throw new ApiError(400, 'Confirme a leitura da prévia antes de assinar.')
    const { owner, kind, id, name, context, code, sourceDigest, preview } =
      entry
    async function validate(tx, account) {
      if (
        account.id !== owner ||
        clock() >= entry.expires ||
        pending.get(ticket) !== entry ||
        !(await ready(account))
      )
        throw stale()
      const state = await snapshot(tx, account, entry)
      if (state.context !== context) throw stale()
      return state
    }
    entry.busy = true
    try {
      await authorized(validate)
      throttle(clock())
      const at = clock()
      const { bytes, certificate, fingerprint, validUntil } = await signPdf(
        preview,
        { path, password, name, now: new Date(at) },
      )
      // Evitar manter o banco bloqueado enquanto o OpenSSL trabalha.
      const copy = await authorized(async (tx, account) => {
        const { item } = await validate(tx, account)
        const { rows } = await tx.query(
          `INSERT INTO signed_documents
        (owner,id,kind,document_id,code,source_digest,signed_digest,created_at,certificate,fingerprint,valid_until,bytes)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) ON CONFLICT DO NOTHING RETURNING ${metadata}`,
          [
            owner,
            randomUUID(),
            kind,
            id,
            code,
            sourceDigest,
            digest(bytes),
            at,
            certificate,
            fingerprint,
            validUntil,
            bytes,
          ],
        )
        if (!rows.length)
          throw new ApiError(
            409,
            'Esta via já foi assinada. Reabra o histórico.',
          )
        await logAudit(tx, owner, at, {
          kind: 'signed',
          childId: kind === 'record' ? id : item.childId,
          ref: id,
        })
        return rows[0]
      })
      discard(ticket)
      return copy
    } finally {
      entry.busy = false
    }
  }

  return async (action, authorized, token, body) => {
    prune()
    if (action === 'review') return review(authorized, token, body)
    if (action === 'confirm') return confirm(authorized, token, body)
    if (action !== 'download') throw missing()
    return authorized(async (tx, account) => {
      if (
        typeof body.id !== 'string' ||
        !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(body.id)
      )
        throw missing()
      const { revision, data } = await currentClinic(tx, account.id)
      if (revision !== body.revision) throw changed()
      const { rows } = await tx.query(
        'SELECT kind,document_id,signed_digest AS digest,bytes FROM signed_documents WHERE owner=$1 AND id=$2',
        [account.id, body.id],
      )
      const { bytes } = checked(rows[0])
      const { kind, document_id: id } = rows[0]
      const { item } = resolveDocument(data, kind, id)
      await logAudit(tx, account.id, clock(), {
        kind: 'signedPdf',
        childId: kind === 'record' ? id : item.childId,
        ref: id,
      })
      return { pdf: Buffer.from(bytes).toString('base64') }
    })
  }
}
