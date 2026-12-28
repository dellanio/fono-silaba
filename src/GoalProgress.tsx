import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Table2 } from 'lucide-react'
import { addDays, prettyDate, today, type Child, type Clinic } from './clinic'
import { goalHistory, inPeriod, type ProgressPoint } from './progress'
import './progress.css'

const ticks = [100, 75, 50, 25, 0]
const details = (p: ProgressPoint) =>
  prettyDate(p.date) +
  ', ' +
  p.independent +
  '% sem apoio, ' +
  p.supported +
  '% com apoio, ' +
  p.errors +
  (p.errors === 1 ? ' erro' : ' erros') +
  ' em ' +
  p.attempts +
  (p.attempts === 1 ? ' tentativa' : ' tentativas')

// Move apenas a área do gráfico e mantém os pontos visíveis no lugar durante a seleção.
export function showSession(
  area: Pick<HTMLDivElement, 'scrollWidth' | 'clientWidth' | 'scrollLeft'>,
  selected: number,
  count: number,
) {
  if (!count) return
  const step = area.scrollWidth / count
  const left = step * selected
  const right = left + step
  if (left < area.scrollLeft) area.scrollLeft = left
  else if (right > area.scrollLeft + area.clientWidth)
    area.scrollLeft = right - area.clientWidth
}

function ProgressChart({ points }: { points: ProgressPoint[] }) {
  const group = useId()
  const plot = useRef<HTMLDivElement>(null)
  const [selected, select] = useState(points.length - 1)
  const current = points[selected]
  const line = (field: 'independent' | 'supported') =>
    points
      .map((p, i) =>
        [((i + 0.5) * 100) / points.length, 100 - p[field]].join(','),
      )
      .join(' ')

  // Em telas estreitas, a escala fica parada e a última sessão começa visível.
  useEffect(() => {
    const area = plot.current
    if (!area) return
    const reveal = () => showSession(area, selected, points.length)
    reveal()
    const observer = new ResizeObserver(reveal)
    observer.observe(area)
    return () => observer.disconnect()
  }, [selected, points.length])

  return (
    <>
      <div className="progress-legend">
        <span>
          <i className="progress-hit" />
          Sem apoio
        </span>
        <span>
          <i className="progress-help" />
          Com apoio
        </span>
      </div>
      <div className="progress-chart">
        <div className="progress-scale" aria-hidden="true">
          {ticks.map((t) => (
            <span key={t} style={{ top: 100 - t + '%' }}>
              {t}%
            </span>
          ))}
        </div>
        <div className="progress-scroll" ref={plot}>
          <div
            className="progress-plot"
            role="radiogroup"
            aria-label="Selecione uma sessão para ver as tentativas"
            style={{ minWidth: points.length * 54 }}
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
            >
              {ticks.map((t) => (
                <line
                  key={t}
                  x2="100"
                  y1={100 - t}
                  y2={100 - t}
                  vectorEffect="non-scaling-stroke"
                />
              ))}
              {points.length > 1 && (
                <>
                  <polyline
                    points={line('supported')}
                    stroke="var(--support)"
                    strokeDasharray="6 4"
                    vectorEffect="non-scaling-stroke"
                  />
                  <polyline
                    points={line('independent')}
                    stroke="var(--sage-dark)"
                    vectorEffect="non-scaling-stroke"
                  />
                </>
              )}
            </svg>
            {points.map((p, i) => (
              <label
                key={p.visitId}
                className="progress-column"
                title={details(p)}
              >
                <input
                  type="radio"
                  name={group}
                  aria-label={'Sessão ' + (i + 1) + ', ' + details(p)}
                  checked={i === selected}
                  onChange={() => select(i)}
                />
                <span className="progress-marks" aria-hidden="true">
                  <i
                    className="progress-help"
                    style={{ top: 100 - p.supported + '%' }}
                  />
                  <i
                    className="progress-hit"
                    style={{ top: 100 - p.independent + '%' }}
                  />
                </span>
                {prettyDate(p.date).slice(0, 5)}
              </label>
            ))}
          </div>
        </div>
      </div>
      <div className="progress-detail" aria-live="polite" aria-atomic="true">
        <div className="kids-line">
          <button
            type="button"
            className="kids-icon"
            aria-label="Sessão anterior"
            disabled={!selected}
            onClick={() => select(selected - 1)}
          >
            <ChevronLeft size={19} />
          </button>
          <div>
            <strong>{prettyDate(current.date)}</strong>
            <small>
              Sessão {selected + 1} de {points.length}
            </small>
          </div>
          <button
            type="button"
            className="kids-icon"
            aria-label="Próxima sessão"
            disabled={selected === points.length - 1}
            onClick={() => select(selected + 1)}
          >
            <ChevronRight size={19} />
          </button>
        </div>
        <dl>
          <div>
            <dt>Sem apoio</dt>
            <dd>
              {current.independent}% <span>({current.independentCount})</span>
            </dd>
          </div>
          <div>
            <dt>Com apoio</dt>
            <dd>
              {current.supported}% <span>({current.supportedCount})</span>
            </dd>
          </div>
          <div>
            <dt>Erros</dt>
            <dd>{current.errors}</dd>
          </div>
          <div>
            <dt>Tentativas</dt>
            <dd>{current.attempts}</dd>
          </div>
        </dl>
      </div>
    </>
  )
}

function ProgressTable({
  points,
  name,
}: {
  points: ProgressPoint[]
  name: string
}) {
  return (
    <details className="progress-table">
      <summary>
        <Table2 size={17} aria-hidden="true" />
        <span>Ver tabela</span>
        <span>Ocultar tabela</span>
      </summary>
      <table>
        <caption>{name} · Acertos por sessão</caption>
        <thead>
          <tr>
            <th scope="col">Data</th>
            <th scope="col">Sem apoio</th>
            <th scope="col">Com apoio</th>
            <th scope="col">Erros</th>
            <th scope="col">Total</th>
          </tr>
        </thead>
        <tbody>
          {points.map((p) => (
            <tr key={p.visitId}>
              <th scope="row">
                <time dateTime={p.date}>
                  {prettyDate(p.date).slice(0, 6)}
                  <wbr />
                  {p.date.slice(0, 4)}
                </time>
              </th>
              <td>
                {p.independent}% <span>({p.independentCount})</span>
              </td>
              <td>
                {p.supported}% <span>({p.supportedCount})</span>
              </td>
              <td>{p.errors}</td>
              <td>{p.attempts}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  )
}

export default function GoalProgress({
  data,
  child,
}: {
  data: Clinic
  child: Child
}) {
  const history = useMemo(() => goalHistory(data, child), [data, child])
  const [goalId, setGoalId] = useState('')
  const [period, setPeriod] = useState('all')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const goal =
    history.find((g) => g.id === goalId) ??
    history.find((g) => g.points.length) ??
    history[0]
  const end = period === 'all' ? '' : period === 'custom' ? to : today()
  const start =
    period === 'all'
      ? ''
      : period === 'custom'
        ? from
        : addDays(end, 1 - Number(period))
  const points = goal ? inPeriod(goal.points, start, end) : []
  return (
    <section className="kids-card goal-progress">
      <h2>Evolução por meta</h2>
      {!goal ? (
        <p className="kids-help">Nenhuma meta cadastrada.</p>
      ) : (
        <>
          <div className="progress-filters">
            <label>
              Meta
              <select
                value={goal.id}
                onChange={(e) => setGoalId(e.target.value)}
              >
                {history.map((g, i) => (
                  <option key={g.id} value={g.id}>
                    {i + 1}. {g.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Período
              <select
                value={period}
                onChange={(e) => setPeriod(e.target.value)}
              >
                <option value="all">Todo o histórico</option>
                <option value="30">Últimos 30 dias</option>
                <option value="90">Últimos 90 dias</option>
                <option value="custom">Personalizado</option>
              </select>
            </label>
          </div>
          {period === 'custom' && (
            <div className="progress-filters">
              <label>
                Início
                <input
                  type="date"
                  value={from}
                  max={to}
                  onChange={(e) => setFrom(e.target.value)}
                />
              </label>
              <label>
                Fim
                <input
                  type="date"
                  value={to}
                  min={from}
                  onChange={(e) => setTo(e.target.value)}
                />
              </label>
            </div>
          )}
          {end && start > end ? (
            <p role="alert">
              A data de início deve ser igual ou anterior à data de fim.
            </p>
          ) : !points.length ? (
            <p role="status" className="kids-help">
              Nenhuma tentativa para esta meta em sessões finalizadas no
              período.
            </p>
          ) : (
            <>
              <p className="kids-help">
                Acertos sobre o total de tentativas em cada sessão finalizada.
                Selecione uma data para ver os detalhes.
              </p>
              <ProgressChart
                key={[goal.id, start, end, points.length].join(':')}
                points={points}
              />
              <ProgressTable points={points} name={goal.name} />
            </>
          )}
        </>
      )}
    </section>
  )
}
