import { logAudit } from './audit.mjs'
import { clinicEvents } from '../src/audit.ts'
import { randomBytes, randomUUID } from 'node:crypto'
import { applyTeamCommand, teamBoard, TeamDenied } from '../src/team.ts'
import { ApiError, digest } from './access.mjs'
import { asOwner } from './database.mjs'

const lifetime = 48 * 60 * 60 * 1000
const validId = (id) =>
  typeof id === 'string' &&
  /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)
const denied = () =>
  new ApiError(
    403,
    'Você não tem acesso a esta equipe. Atualize seus vínculos.',
  )
const invalidCode = () =>
  new ApiError(
    404,
    'Convite indisponível. Confira o código, o e-mail e a validade.',
  )
const changed = () =>
  new ApiError(
    409,
    'A agenda da equipe mudou. Atualize os horários e tente novamente.',
  )

// A API inicia a transação como titular da conta que fez login. Para descobrir
// outros consultórios, o papel abaixo só lê identificadores. A política RLS
// admite vínculos ativos dessa conta ou um convite com e-mail, código e prazo
// conferidos. Nenhum identificador de titular vem diretamente do navegador.
async function discover(tx, id, invitation) {
  await tx.exec('SET LOCAL ROLE fono_team_reader')
  if (invitation) {
    await tx.query(
      `SELECT set_config('fono.team_email',$1,true), set_config('fono.team_digest',$2,true),
        set_config('fono.team_time',$3,true)`,
      [invitation.email, invitation.digest, String(invitation.now)],
    )
  }
  const { rows } = await tx.query(
    `SELECT id, owner FROM team_members WHERE current_user='fono_team_reader'
      AND row_security_active('team_members') AND status=$1
      AND ($2::uuid IS NULL OR id=$2)`,
    [invitation ? 'pending' : 'active', id ?? null],
  )
  return rows
}

async function ownMembers(tx, owner, now, lock = false) {
  const { rows } = await tx.query(
    `SELECT id, email, name, crfa, role, expires_at AS expires,
      CASE WHEN status='pending' AND expires_at <= $2 THEN 'expired' ELSE status END AS status
     FROM team_members WHERE owner=$1 ORDER BY created_at DESC, id${lock ? ' FOR UPDATE' : ''}`,
    [owner, now],
  )
  return rows.map((row) => ({ ...row, expires: Number(row.expires) }))
}

async function list(tx, account, now) {
  const members = await ownMembers(tx, account.id, now)
  const offices = []
  for (const { id, owner } of await discover(tx)) {
    await asOwner(tx, owner)
    const { rows } = await tx.query(
      `SELECT m.id, m.role, c.payload->'profile'->>'office' AS office,
        c.payload->'profile'->>'name' AS name
       FROM team_members m JOIN clinics c ON m.owner=c.owner
       WHERE m.id=$1 AND m.owner=$2 AND m.member=$3 AND m.status='active'`,
      [id, owner, account.id],
    )
    if (rows.length) offices.push(rows[0])
  }
  offices.sort((a, b) => a.office.localeCompare(b.office, 'pt-BR'))
  return { members, offices }
}

async function invite(tx, account, body, now) {
  const email =
    typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
  if (email.length > 254 || !/^[^@\s\0]+@[^@\s\0]+\.[^@\s\0]+$/.test(email))
    throw new ApiError(400, 'Informe um e-mail válido.')
  if (email === account.email)
    throw new ApiError(400, 'Convide uma pessoa com outro e-mail.')
  if (!['professional', 'reception'].includes(body.role))
    throw new ApiError(400, 'Escolha o perfil de acesso.')
  // Um convite vencido não bloqueia outro para o mesmo e-mail.
  await tx.query(
    `UPDATE team_members SET status='expired', digest=NULL
     WHERE owner=$1 AND email=$2 AND status='pending' AND expires_at <= $3`,
    [account.id, email, now],
  )
  const code = randomBytes(32).toString('base64url')
  const expires = now + lifetime
  const { rows } = await tx.query(
    `INSERT INTO team_members(id,owner,email,role,status,digest,created_at,expires_at)
     VALUES ($1,$2,$3,$4,'pending',$5,$6,$7) ON CONFLICT DO NOTHING RETURNING id`,
    [randomUUID(), account.id, email, body.role, digest(code), now, expires],
  )
  if (!rows.length)
    throw new ApiError(
      409,
      'Este e-mail já tem um convite pendente ou acesso ativo.',
    )
  await logAudit(tx, account.id, now, { kind: 'invite', ref: rows[0].id })
  return { code, expires }
}

async function accept(tx, account, profile, value, now) {
  const code = typeof value === 'string' ? value.trim() : ''
  if (!/^[A-Za-z0-9_-]{43}$/.test(code)) throw invalidCode()
  const hash = digest(code)
  const [link] = await discover(tx, null, {
    email: account.email,
    digest: hash,
    now,
  })
  if (!link || link.owner === account.id) throw invalidCode()
  await asOwner(tx, link.owner)
  const { rows } = await tx.query(
    `UPDATE team_members SET status='active', digest=NULL, member=$1,
       name=$2, crfa=$3, accepted_at=$4
     WHERE id=$5 AND owner=$6 AND status='pending' AND expires_at>$4
       AND email=$7 AND digest=$8 RETURNING id, role`,
    [
      account.id,
      profile.name,
      profile.crfa,
      now,
      link.id,
      link.owner,
      account.email,
      hash,
    ],
  )
  if (!rows.length) throw invalidCode()
  // Falhas revertem a transação inteira, mantendo o convite pendente.
  if (
    rows[0].role === 'professional' &&
    (profile.profession === 'Recepção' || profile.crfa === 'Não se aplica')
  )
    throw new ApiError(
      400,
      'Este convite exige um perfil profissional com CRFa. Confira seu perfil ou peça um convite para recepção.',
    )
  await logAudit(
    tx,
    link.owner,
    now,
    { kind: 'accepted', ref: link.id },
    rows[0],
  )
  return { ok: true }
}

async function officeOwner(tx, account, id) {
  if (id === 'own') return account.id
  if (!validId(id)) throw denied()
  const [link] = await discover(tx, id)
  if (!link) throw denied()
  await asOwner(tx, link.owner)
  return link.owner
}

async function remove(tx, account, id, leave, now) {
  if (!validId(id)) throw denied()
  const owner = leave ? await officeOwner(tx, account, id) : account.id
  const { rows } = await tx.query(
    `UPDATE team_members SET status='revoked', revoked_at=$1, digest=NULL
     WHERE id=$2 AND owner=$3 AND status IN ('pending','active')
       AND ($4::uuid IS NULL OR member=$4) RETURNING id,role,member`,
    [now, id, owner, leave ? account.id : null],
  )
  if (!rows.length) throw denied()
  await logAudit(
    tx,
    owner,
    now,
    {
      kind: leave ? 'left' : rows[0].member ? 'revoked' : 'cancelledInvite',
      ref: id,
    },
    leave ? rows[0] : null,
  )
  return { ok: true }
}

// A revisão do horário inclui a autorização atual, as metas e o rascunho.
// Serve apenas para comparar edições sob o bloqueio da transação. As permissões
// são conferidas de novo para cada leitura e comando.
function sessionRevision(slot) {
  if (!slot?.canAttend || !slot.clinical || slot.visit === 'closed') return
  return digest(JSON.stringify(slot))
}

async function schedule(tx, account, body, now, isWriting, apply, check) {
  const owner = await officeOwner(tx, account, body.officeId)
  // A identidade do membro e sua permissão vêm do banco, inclusive no
  // salvamento. Bloquear a agenda e os vínculos enquanto a alteração é feita.
  const {
    rows: [clinic],
  } = await tx.query(
    `SELECT revision,payload FROM clinics WHERE owner=$1${apply ? ' FOR UPDATE' : ''}`,
    [owner],
  )
  const members = await ownMembers(tx, owner, now, apply)
  let actor = null
  if (owner !== account.id) {
    actor = members.find(
      (m) =>
        m.id === body.officeId &&
        m.status === 'active' &&
        m.email === account.email,
    )
    if (!actor) throw denied()
  }
  let data = clinic.payload
  let revision = Number(clinic.revision)
  if (apply) {
    if (revision !== body.boardRevision) {
      if (
        actor?.role !== 'professional' ||
        body.command?.kind !== 'session' ||
        !Number.isSafeInteger(body.boardRevision) ||
        body.boardRevision < 1 ||
        body.boardRevision >= revision ||
        !body.sessionRevision
      )
        throw changed()
      const current = teamBoard(
        data,
        members,
        actor,
        revision,
        body.command.id,
      ).slots.find((a) => a.id === body.command.id)
      if (sessionRevision(current) !== body.sessionRevision) throw changed()
    }
    if (isWriting(owner))
      throw new ApiError(
        423,
        'Sincronização em andamento. Tente novamente em instantes.',
      )
    try {
      data = applyTeamCommand(data, members, actor, body.command)
    } catch (error) {
      if (error instanceof TeamDenied) throw new ApiError(403, error.message)
      throw new ApiError(
        400,
        error?.constructor === Error
          ? error.message
          : 'Confira a alteração solicitada.',
      )
    }
    const payload = JSON.stringify(data)
    if (Buffer.byteLength(payload) > 4 * 1024 * 1024 - 4096)
      throw new ApiError(
        413,
        'O consultório atingiu o limite de armazenamento.',
      )
    const { rows } = await tx.query(
      `UPDATE clinics SET payload=$3::jsonb, revision=nextval('clinic_revision')
       WHERE owner=$1 AND revision=$2 RETURNING revision`,
      [owner, revision, payload],
    )
    if (!rows.length) throw changed()
    await logAudit(tx, owner, now, clinicEvents(clinic.payload, data), actor)
    revision = Number(rows[0].revision)
  }
  const board = teamBoard(
    data,
    members,
    actor,
    revision,
    apply || check ? undefined : body.slotId,
  )
  if (check)
    return {
      canAttend: board.slots.some((s) => s.id === body.slotId && s.canAttend),
    }
  if (!apply) {
    const opened = board.slots.find((s) => s.clinical)
    if (opened)
      await logAudit(
        tx,
        owner,
        now,
        { kind: 'opened', childId: opened.childId, ref: opened.id },
        actor,
      )
    else if (actor && !body.slotId)
      await logAudit(tx, owner, now, { kind: 'board' }, actor)
  }
  if (actor?.role === 'professional') {
    for (const slot of board.slots) {
      const value = sessionRevision(slot)
      if (value) slot.sessionRevision = value
    }
  }
  return actor ? { board } : { board, data, revision }
}

export async function teamRequest(tx, account, action, body, clock, isWriting) {
  const {
    rows: [personal],
  } = await tx.query(
    "SELECT revision,payload->'profile' AS profile FROM clinics WHERE owner=$1",
    [account.id],
  )
  if (body?.revision !== Number(personal.revision))
    throw new ApiError(
      409,
      'Seu consultório mudou em outra aba. Recarregue o consultório.',
    )
  const now = clock()
  switch (action) {
    case 'list':
      return list(tx, account, now)
    case 'invite':
      return invite(tx, account, body, now)
    case 'accept':
      return accept(tx, account, personal.profile, body.code, now)
    case 'revoke':
    case 'leave':
      return remove(tx, account, body.id, action === 'leave', now)
    case 'check':
    case 'board':
    case 'apply':
      return schedule(
        tx,
        account,
        body,
        now,
        isWriting,
        action === 'apply',
        action === 'check',
      )
    default:
      throw new ApiError(404, 'Operação indisponível.')
  }
}
