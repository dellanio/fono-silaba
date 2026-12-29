import { randomBytes, randomUUID } from 'node:crypto'
import { sharedTask, validSummary } from '../src/portal.ts'
import { canAttend } from '../src/registration.ts'
import { ApiError, digest } from './access.mjs'

const unavailable = 'Acesso indisponível.'
const publicColumns =
  'child_name AS "childName", professional, profession, task, expires_at AS expires'

export async function listLinks(tx, owner) {
  const { rows } = await tx.query(
    `SELECT id, visit_id AS "visitId", ${publicColumns}, created_at AS created, revoked,
       response, responded_at AS "respondedAt", guardian_id AS "guardianId",
       guardian_name AS "guardianName", opened_at AS "openedAt"
     FROM family_links WHERE owner=$1 ORDER BY created_at DESC, seq DESC`,
    [owner],
  )
  return rows.map(({ guardianId, guardianName, openedAt, ...row }) => ({
    ...row,
    ...(guardianId === null
      ? {}
      : {
          guardianId,
          guardianName,
          openedAt: openedAt === null ? null : Number(openedAt),
        }),
    created: Number(row.created),
    expires: Number(row.expires),
    respondedAt: row.respondedAt === null ? null : Number(row.respondedAt),
  }))
}

// Sem seleção explícita, preservar o contrato da versão 0.7.
function recipients(child, ids) {
  if (ids === undefined) return [null]
  const contacts = new Map(child.guardians.map((g) => [g.id, g]))
  if (
    !Array.isArray(ids) ||
    !ids.length ||
    ids.length > contacts.size ||
    new Set(ids).size !== ids.length ||
    !ids.every((id) => contacts.has(id))
  )
    throw new ApiError(400, 'Selecione os responsáveis cadastrados na ficha.')
  return ids.map((id) => contacts.get(id))
}

async function createLinks(
  tx,
  owner,
  clinic,
  { visitId, summary, summaryReviewed, guardianIds },
  now,
) {
  const visit = clinic.visits.find((v) => v.id === visitId)
  if (!visit) throw new ApiError(404, 'Sessão indisponível.')
  const child = clinic.children.find((c) => c.id === visit.childId)
  if (!child?.consent)
    throw new ApiError(400, 'Registre o consentimento antes de compartilhar.')
  if (!canAttend(child))
    throw new ApiError(400, 'Reative a ficha para compartilhar a atividade.')
  const { days, activity } = visit.family
  if (
    summary !== undefined &&
    (!visit.session.closed ||
      summaryReviewed !== true ||
      !validSummary(summary))
  )
    throw new ApiError(
      400,
      'Finalize a sessão e revise o resumo antes de compartilhar.',
    )
  const task = sharedTask(activity, summary)
  if (
    ![1, 3, 7, 14].includes(days) ||
    ![task.title, task.instructions, task.frequency].every((value) =>
      value.trim(),
    )
  )
    throw new ApiError(
      400,
      'Preencha o título, as instruções e a frequência da atividade.',
    )
  const selected = recipients(child, guardianIds)
  const issued = selected.map(() => ({
    id: randomUUID(),
    token: randomBytes(32).toString('base64url'),
  }))
  const records = selected.map((guardian, i) => ({
    id: issued[i].id,
    digest: digest(issued[i].token),
    guardianId: guardian?.id,
    guardianName: guardian?.name,
  }))

  // A transação já detém o bloqueio do consultório. Substituir o lote inteiro e
  // enviar a atividade ao banco apenas uma vez, mesmo se houver anexos.
  await tx.query(
    'UPDATE family_links SET revoked=true WHERE owner=$1 AND visit_id=$2 AND NOT revoked',
    [owner, visit.id],
  )
  await tx.query(
    `INSERT INTO family_links
      (id, digest, guardian_id, guardian_name, owner, visit_id, child_id, child_name,
        professional, profession, task, created_at, expires_at)
    SELECT (r->>'id')::uuid, r->>'digest', r->>'guardianId', r->>'guardianName',
      $2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10
    FROM jsonb_array_elements($1::jsonb) WITH ORDINALITY AS recipient(r, position_no)
    ORDER BY position_no DESC`,
    [
      JSON.stringify(records),
      owner,
      visit.id,
      child.id,
      child.name.trim().split(/\s+/)[0],
      clinic.profile.name,
      clinic.profile.profession,
      JSON.stringify(task),
      now,
      now + days * 86_400_000,
    ],
  )
  return guardianIds === undefined ? issued[0] : { issued }
}

export async function familyRequest(tx, owner, endpoint, body, clock) {
  const create = endpoint === 'family/create'
  // A criação concorre com outro link ou uma retirada do consentimento.
  // A revisão de clínica é global e impede operar na conta de outra aba.
  const {
    rows: [clinic],
  } = await tx.query(
    create
      ? 'SELECT revision, payload FROM clinics WHERE owner=$1 FOR UPDATE'
      : 'SELECT revision FROM clinics WHERE owner=$1',
    [owner],
  )
  if (body?.revision !== Number(clinic.revision))
    throw new ApiError(
      409,
      'A versão do consultório mudou. Recarregue a página.',
    )
  let issued
  if (create) {
    issued = await createLinks(tx, owner, clinic.payload, body, clock())
  } else if (endpoint === 'family/revoke') {
    if (
      typeof body.id !== 'string' ||
      !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(body.id)
    )
      throw new ApiError(404, unavailable)
    const { rows } = await tx.query(
      'UPDATE family_links SET revoked=true WHERE owner=$1 AND id=$2 RETURNING id',
      [owner, body.id],
    )
    if (!rows.length) throw new ApiError(404, unavailable)
  } else if (endpoint !== 'family/list') {
    throw new ApiError(404, 'Operação indisponível.')
  }
  return { ...issued, links: await listLinks(tx, owner) }
}

export async function portalRequest(db, endpoint, body, clock) {
  const { token, comment } = body ?? {}
  if (typeof token !== 'string' || !/^[a-zA-Z0-9_-]{43}$/.test(token))
    throw new ApiError(404, unavailable)
  return db.transaction(async (tx) => {
    const now = clock()
    await tx.exec('SET LOCAL ROLE fono_portal')
    await tx.query(
      "SELECT set_config('fono.family_digest',$1,true), set_config('fono.family_time',$2,true)",
      [digest(token), String(now)],
    )
    // A política da tabela limita leitura e alteração ao único link válido.
    // Nunca aceitar um identificador de criança, sessão ou consultório do portal.
    const reply = endpoint === 'portal/reply'
    const valid =
      typeof comment === 'string' &&
      comment.length <= 300 &&
      !comment.includes('\0')
    const selection = `${publicColumns}, responded_at IS NOT NULL AS confirmed`
    // Se o papel ou a proteção de linhas deixar de valer, não ler nem alterar dados.
    const scope = `current_user='fono_portal' AND row_security_active('family_links') AND expires_at>$1`
    // A primeira abertura precede a resposta, inclusive se elas chegarem juntas.
    // Em caso de erro, a transação também desfaz a abertura.
    if (!reply || valid)
      await tx.query(`UPDATE family_links SET opened_at=$1 WHERE ${scope}`, [
        now,
      ])
    const { rows } =
      reply && valid
        ? await tx.query(
            `UPDATE family_links SET response=$2, responded_at=$1 WHERE ${scope} RETURNING ${selection}`,
            [now, comment],
          )
        : await tx.query(
            `SELECT ${selection} FROM family_links WHERE ${scope}`,
            [now],
          )
    if (rows.length !== 1) throw new ApiError(404, unavailable)
    const [row] = rows
    if (reply && !valid)
      throw new ApiError(400, 'Escreva um comentário com até 300 caracteres.')
    return {
      ...row,
      task: sharedTask(row.task, row.task.summary),
      expires: Number(row.expires),
    }
  })
}
