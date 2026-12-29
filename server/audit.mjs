import {
  actions,
  actorRoles,
  areas,
  auditCsv,
  pageSize,
  maxExport,
} from '../src/audit.ts'
import { validClinicDate } from '../src/clinic.ts'
import { ApiError } from './access.mjs'

// Somente os serviços que confirmam cada operação chamam esta função.
// Enviar uma lista reduz o custo de uma importação ou de uma agenda recorrente.
export async function logAudit(tx, owner, at, entries, member = null) {
  const events = Array.isArray(entries) ? entries : [entries]
  if (!events.length) return
  const values = events.map(({ kind, childId, ref }) => {
    if (!Object.hasOwn(actions, kind)) throw Error('Evento desconhecido.')
    return { kind, childId, ref }
  })
  await tx.query(
    `INSERT INTO audit_events(owner, occurred_at, actor_role, member_id, kind, child_id, reference)
   SELECT $1,$2,$3,$4,event->>'kind',event->>'childId',event->>'ref'
   FROM jsonb_array_elements($5::jsonb) AS event`,
    [
      owner,
      at,
      member?.role ?? 'owner',
      member?.id ?? null,
      JSON.stringify(values),
    ],
  )
}

function check(body) {
  const { area, role, childId, start, end, through, before } = body
  const integer = (x) => x === undefined || (Number.isSafeInteger(x) && x >= 0)
  const date = (x) =>
    !x || (validClinicDate(x) && x >= '1900-01-01' && x <= '9998-12-31')
  if (
    Object.keys(body).some(
      (k) =>
        ![
          'email',
          'area',
          'role',
          'childId',
          'start',
          'end',
          'through',
          'before',
          'includeNames',
        ].includes(k),
    ) ||
    [area, role, childId, start, end].some(
      (x) => x !== undefined && typeof x !== 'string',
    ) ||
    (area && !Object.hasOwn(areas, area)) ||
    (role && !Object.hasOwn(actorRoles, role)) ||
    (childId && !/^[\w-]{1,64}$/.test(childId)) ||
    !date(start) ||
    !date(end) ||
    (start && end && start > end) ||
    !integer(through) ||
    !integer(before) ||
    (before !== undefined && through === undefined) ||
    (body.includeNames !== undefined && typeof body.includeNames !== 'boolean')
  )
    throw new ApiError(400, 'Confira o período e os filtros da auditoria.')
}

export async function auditRequest(tx, account, body, exporting, now) {
  if (body.email !== account.email)
    throw new ApiError(401, 'A conta mudou. Entre novamente.')
  check(body)
  const { id: owner } = account
  // A conta autenticada é sempre a titular do histórico consultado.
  const {
    rows: [scope],
  } = await tx.query(
    `
   SELECT payload->'profile'->>'name' AS name,
   (SELECT coalesce(jsonb_agg(jsonb_build_object('id',c->>'id','name',c->>'name')), '[]'::jsonb)
     FROM jsonb_array_elements(payload->'children') AS c) AS children,
   (SELECT coalesce(max(seq),0) FROM audit_events WHERE owner=$1) AS latest
   FROM clinics WHERE owner=$1`,
    [owner],
  )
  const through = Math.min(
    body.through ?? Number(scope.latest),
    Number(scope.latest),
  )
  const { area, role, childId, start, end, before } = body
  const kinds = area
    ? Object.keys(actions).filter((k) => actions[k][0] === area)
    : null
  const params = [
    owner,
    through,
    role || null,
    childId || null,
    kinds,
    start || null,
    end || null,
  ]
  const where = `e.owner=$1 AND e.seq <= $2 AND ($3::text IS NULL OR e.actor_role=$3)
   AND ($4::text IS NULL OR e.child_id=$4) AND ($5::text[] IS NULL OR e.kind=ANY($5))
   AND ($6::date IS NULL OR e.occurred_at >= extract(epoch FROM ($6::date::timestamp AT TIME ZONE 'America/Sao_Paulo'))*1000)
   AND ($7::date IS NULL OR e.occurred_at < extract(epoch FROM (($7::date+1)::timestamp AT TIME ZONE 'America/Sao_Paulo'))*1000)`
  const {
    rows: [count],
  } = await tx.query(
    'SELECT count(*)::int AS total FROM audit_events e WHERE ' + where,
    params,
  )
  if (
    exporting &&
    (through !== body.through ||
      before !== undefined ||
      count.total > maxExport)
  )
    throw new ApiError(
      400,
      'Atualize a lista ou reduza o período para exportar até 10 mil registros.',
    )
  const { rows } = await tx.query(
    `
 SELECT e.seq,e.occurred_at AS at,e.kind,e.actor_role AS role,e.child_id AS "childId",e.reference AS ref,
    CASE WHEN e.actor_role='owner' THEN $8::text ELSE m.name END AS actor, nullif(invited.name,'') AS target,
    link.guardian_name AS recipient
 FROM audit_events e
 LEFT JOIN team_members m ON m.owner=e.owner AND m.id=e.member_id
 LEFT JOIN team_members invited ON invited.owner=e.owner AND e.kind IN ('invite','revoked','cancelledInvite') AND invited.id::text=e.reference
 LEFT JOIN family_links link ON link.owner=e.owner AND link.child_id=e.child_id
   AND link.id=CASE WHEN e.kind IN ('linkCreated','linkRevoked','linkOpened','reply') THEN e.reference::uuid END
 WHERE ${where} AND ($9::bigint IS NULL OR e.seq<$9)
 ORDER BY e.seq DESC LIMIT $10`,
    [...params, scope.name, before ?? null, exporting ? maxExport : pageSize],
  )
  const events = rows.map((e) => ({
    ...e,
    seq: Number(e.seq),
    at: Number(e.at),
  }))
  if (exporting) {
    const names = new Map(scope.children.map((c) => [c.id, c.name]))
    const csv = auditCsv(events, names, body.includeNames === true)
    await logAudit(tx, owner, now, {
      kind: body.includeNames ? 'auditExportNamed' : 'auditExport',
    })
    return { csv }
  }
  return { through, total: count.total, children: scope.children, rows: events }
}
