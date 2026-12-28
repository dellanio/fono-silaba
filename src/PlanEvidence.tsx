import { useMemo } from 'react'
import type { CarePlan } from './carePlans.ts'
import { prettyDate, type Clinic } from './clinic.ts'
import { planEvidence } from './planEvidence.ts'

type Props = { data: Clinic; plan: CarePlan; end: string }
type Row = ReturnType<typeof planEvidence>[number]

function Measures({ row }: { row: Row }) {
  const { name, result } = row
  if (!result)
    return (
      <div className="evidence-line">
        <strong>{name}</strong>
        <span>Nenhuma tentativa no período.</span>
      </div>
    )
  const { sessions, attempts, independent, supported, errors, change } = result
  return (
    <div className="evidence-goal">
      <div className="evidence-line">
        <strong>{name}</strong>
        <span>
          {attempts} {attempts === 1 ? 'tentativa' : 'tentativas'} em {sessions}{' '}
          {sessions === 1 ? 'sessão' : 'sessões'}
        </span>
      </div>
      <div className="evidence-bar" aria-hidden="true">
        <i style={{ flex: independent }} />
        <i style={{ flex: supported }} />
        <i style={{ flex: errors }} />
      </div>
      <div className="evidence-legend">
        <span>
          <b>{independent}</b> sem apoio
        </span>
        <span>
          <b>{supported}</b> com apoio
        </span>
        <span>
          <b>{errors}</b> {errors === 1 ? 'erro' : 'erros'}
        </span>
      </div>
      {change && (
        <div className="evidence-change">
          <span>Acertos sem apoio da primeira à última sessão</span>
          <strong>
            de {change.first}% para {change.last}% (
            {change.delta > 0 ? '+' : ''}
            {change.delta} <abbr title="pontos percentuais">p.p.</abbr>)
          </strong>
        </div>
      )}
    </div>
  )
}

export default function PlanEvidence({ data, plan, end }: Props) {
  const rows = useMemo(() => planEvidence(data, plan, end), [data, plan, end])
  const rest = rows.slice(2)
  return (
    <section className="plan-evidence">
      <h3>Tentativas desde o registro</h3>
      <div className="evidence-dates">
        Sessões finalizadas de{' '}
        <time dateTime={plan.recordedOn}>{prettyDate(plan.recordedOn)}</time> a{' '}
        <time dateTime={end}>{prettyDate(end)}</time>
      </div>
      {rows.some((row) => row.result) ? (
        <>
          {rows.slice(0, 2).map((row) => (
            <Measures key={row.goalId} row={row} />
          ))}
          {rest.length > 0 && (
            <details>
              <summary>
                {rest.length === 1
                  ? 'Mais 1 meta'
                  : 'Mais ' + rest.length + ' metas'}
              </summary>
              {rest.map((row) => (
                <Measures key={row.goalId} row={row} />
              ))}
            </details>
          )}
        </>
      ) : (
        <div className="evidence-line">
          Nenhuma tentativa registrada nas metas deste plano no período.
        </div>
      )}
    </section>
  )
}
