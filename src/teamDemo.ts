import { clinicEvents, type LogDemo } from './audit.ts'
import { today, uid, type Clinic } from './clinic.ts'
import {
  applyTeamCommand,
  teamBoard,
  type Member,
  type Role,
  type Office,
  type BoardResult,
  type TeamCommand,
} from './team.ts'

// Uma cópia por aba. Mudar a perspectiva não altera a agenda pessoal, nem a
// sincronização simulada do Google, e não cria contas ou credenciais.
export function createTeamDemo(input: Clinic, log?: LogDemo) {
  let data = structuredClone(input),
    revision = 1
  const active = (name: string, role: Role, email: string): Member => ({
    id: uid(),
    name,
    role,
    email,
    crfa: role === 'professional' ? 'Exemplo 2' : '',
    status: 'active',
    expires: 0,
  })
  const members = [
    active('Beatriz Lima', 'professional', 'beatriz@example.invalid'),
    active('Clara Souza', 'reception', 'clara@example.invalid'),
  ]
  const codes = new Map<string, string>()
  const current = (id: string) =>
    members.find((m) => m.id === id && m.status === 'active')
  for (const [i, time] of [
    [1, '09:00'],
    [2, '11:00'],
  ] as const) {
    const childId = data.children[i]?.id
    if (childId) {
      try {
        data = applyTeamCommand(data, members, null, {
          kind: 'book',
          providerId: members[0].id,
          childId,
          date: today(),
          time,
          duration: 45,
          weeks: 1,
        })
      } catch {
        /* A ficha ou o horário do exemplo já pode ter mudado. */
      }
    }
  }
  function list() {
    const offices: Office[] = members
      .filter((m) => m.status === 'active')
      .map(({ id, name, role }) => ({
        id,
        office: data.profile.office,
        name,
        role,
      }))
    return { members: members.map((m) => ({ ...m })), offices }
  }
  function request(action: string, body: Record<string, unknown>) {
    for (const [code, id] of codes) {
      const member = members.find((m) => m.id === id)
      if (member?.status === 'pending' && member.expires <= Date.now())
        member.status = 'expired'
      if (member?.status !== 'pending') codes.delete(code)
    }
    if (action === 'list') return list()
    if (action === 'invite') {
      const email = String(body.email).trim().toLowerCase(),
        role = body.role as Role
      if (!['reception', 'professional'].includes(role))
        throw Error('Escolha o perfil de acesso.')
      if (email.length > 254 || !/^([^@\s]+)@([^@\s]+)\.([^@\s]+)$/.test(email))
        throw Error('Informe um e-mail válido.')
      if (
        members.some(
          (m) => m.email === email && ['active', 'pending'].includes(m.status),
        )
      )
        throw Error('Este e-mail já tem um convite ou acesso ativo.')
      const expires = Date.now() + 48 * 60 * 60 * 1000
      const code = 'DEMO-' + uid().slice(0, 12).toUpperCase()
      const id = uid()
      members.unshift({
        id,
        role,
        email,
        status: 'pending',
        name: '',
        crfa: '',
        expires,
      })
      codes.set(code, id)
      log?.({ kind: 'invite', ref: id })
      return { code, expires }
    }
    if (action === 'accept') {
      const code = String(body.code).trim()
      const m = members.find(
        (m) =>
          m.id === codes.get(code) &&
          m.status === 'pending' &&
          m.expires > Date.now(),
      )
      if (!m) throw Error('Este código de demonstração não está disponível.')
      codes.delete(code)
      m.name = 'Convidado ' + members.length
      m.crfa = m.role === 'professional' ? 'Exemplo ' + members.length : ''
      m.status = 'active'
      log?.({ kind: 'accepted', ref: m.id }, m)
      return { ok: true }
    }
    if (action === 'leave' || action === 'revoke') {
      const m = members.find((m) => m.id === body.id)
      if (!m) throw Error('Vínculo indisponível.')
      log?.(
        {
          kind:
            action === 'leave'
              ? 'left'
              : m.status === 'pending'
                ? 'cancelledInvite'
                : 'revoked',
          ref: m.id,
          target: action === 'leave' ? undefined : m.name,
        },
        action === 'leave' ? m : undefined,
      )
      m.status = 'revoked'
      return { ok: true }
    }
    const actor =
      body.officeId === 'own' ? null : current(String(body.officeId))
    if (actor === undefined) throw Error('Acesso indisponível.')
    if (action === 'apply') {
      if (revision !== body.boardRevision)
        throw Error('Atualize a agenda antes de continuar.')
      const prev = data
      data = applyTeamCommand(data, members, actor, body.command as TeamCommand)
      if (log)
        for (const e of clinicEvents(prev, data)) log(e, actor ?? undefined)
      revision++
    }
    const result: BoardResult = {
      board: teamBoard(
        data,
        members,
        actor,
        revision,
        action === 'board' && typeof body.slotId === 'string'
          ? body.slotId
          : undefined,
      ),
    }
    if (action === 'board') {
      const opened = result.board.slots.find((s) => s.clinical)
      if (opened)
        log?.(
          { kind: 'opened', childId: opened.childId, ref: opened.id },
          actor ?? undefined,
        )
      else if (actor && !body.slotId) log?.({ kind: 'board' }, actor)
    }
    return result
  }
  return { request }
}
export type TeamDemo = ReturnType<typeof createTeamDemo>
