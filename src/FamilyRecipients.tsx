import { useId } from 'react'
import { CircleCheck, Clock3, Eye, Users } from 'lucide-react'
import type { Guardian } from './clinic'
import type { FamilyLink } from './portal'
import type { PastAccess } from './recipients'
import { deadline } from './Portal'
import './recipients.css'

export function PickGuardians({
  guardians,
  primaryId,
  selected,
  choose,
  disabled,
}: {
  guardians: Guardian[]
  primaryId?: string
  selected: string[]
  choose: (ids: string[]) => void
  disabled: boolean
}) {
  if (!guardians.length) return null
  return (
    <fieldset className="family-people" disabled={disabled}>
      <legend>
        <Users size={18} aria-hidden /> Quem vai receber?
      </legend>
      <p className="family-note">
        Selecione um ou mais responsáveis. Você terá um link individual por
        pessoa para a mesma atividade.
      </p>
      <div className="people-list">
        {guardians.map((g) => {
          const checked = selected.includes(g.id)
          return (
            <label key={g.id} className={checked ? 'chosen' : ''}>
              <input
                type="checkbox"
                checked={checked}
                onChange={(e) =>
                  choose(
                    e.target.checked
                      ? [...selected, g.id]
                      : selected.filter((id) => id !== g.id),
                  )
                }
              />
              <span>
                <strong>{g.name}</strong>
                <small>
                  {g.relation}
                  {g.id === primaryId ? ' · Principal' : ''}
                </small>
              </span>
            </label>
          )
        })}
      </div>
    </fieldset>
  )
}

export function AccessPicker({
  links,
  active,
  select,
  disabled,
}: {
  links: FamilyLink[]
  active: FamilyLink
  select: (id: string) => void
  disabled: boolean
}) {
  const group = useId()
  if (!active.guardianName) return null
  return (
    <fieldset className="family-people" disabled={disabled}>
      <legend>Acessos da família</legend>
      <p className="family-note">
        A abertura indica qual link foi usado. Qualquer pessoa com o endereço
        pode acessá-lo.
      </p>
      <div className="people-list">
        {links.map((l) => {
          const confirmed = l.response !== null
          const Icon = confirmed ? CircleCheck : l.openedAt ? Eye : Clock3
          return (
            <label key={l.id} className={active.id === l.id ? 'chosen' : ''}>
              <input
                type="radio"
                name={group}
                checked={active.id === l.id}
                onChange={() => select(l.id)}
              />
              <span>
                <strong>{l.guardianName}</strong>
                <small>
                  <Icon size={15} aria-hidden />
                  {confirmed
                    ? 'Atividade confirmada'
                    : l.openedAt
                      ? 'Link aberto'
                      : 'Sem abertura'}
                </small>
              </span>
            </label>
          )
        })}
      </div>
      <div className="person-detail">
        <strong>Link de {active.guardianName}</strong>
        {active.openedAt && (
          <span>Primeira abertura · {deadline.format(active.openedAt)}</span>
        )}
      </div>
    </fieldset>
  )
}

export function AccessHistory({ items }: { items: PastAccess[] }) {
  if (!items.length) return null
  return (
    <details className="family-feedback people-history">
      <summary>
        Retornos anteriores e acessos encerrados ({items.length})
      </summary>
      {items.map((r, i) => (
        <div key={i}>
          <strong>
            {r.guardianName ?? 'Família'} · {r.title}
          </strong>
          <span>
            {r.revoked ? 'Link revogado' : 'Link expirado'}
            {r.openedAt
              ? ' · Primeira abertura em ' + deadline.format(r.openedAt)
              : r.guardianName
                ? ' · Sem abertura registrada'
                : ''}
          </span>
          {r.response !== null && (
            <p>
              Fizemos
              {r.respondedAt
                ? ' em ' + deadline.format(r.respondedAt)
                : ''} · {r.response || 'Sem comentário'}
            </p>
          )}
        </div>
      ))}
    </details>
  )
}
