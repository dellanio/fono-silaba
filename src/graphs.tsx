import { type Counts, percent, total } from './domain'
import { Check, X, HelpingHand, ListChecks } from 'lucide-react'

export const icons = [Check, HelpingHand, X, ListChecks]

export function linePoints(values: number[], width: number, height: number) {
  return values.map(
    (n, i) =>
      [
        (i * width) / Math.max(1, values.length - 1),
        (height * (100 - n)) / 100,
      ] as const,
  )
}
function curve(data: ReturnType<typeof linePoints>) {
  return data
    .map(([x, y], i) => {
      if (!i) return 'M' + x + ' ' + y
      const [x0, y0] = data[i - 1],
        mid = (x + x0) / 2
      return 'C' + mid + ' ' + y0 + ' ' + mid + ' ' + y + ' ' + x + ' ' + y
    })
    .join(' ')
}
export function Trend({
  history,
  dates,
  row,
  large = false,
}: {
  history: number[]
  dates: string[]
  row: Counts
  large?: boolean
}) {
  const p = percent(row),
    values = p === null ? history : [...history, p]
  const pts = linePoints(values, large ? 200 : 96, large ? 105 : 29)
  if (!pts.length)
    return large ? (
      <span className="no-history">Sem tentativas registradas</span>
    ) : null
  if (pts.length === 1) pts[0] = [large ? 100 : 48, pts[0][1]]
  const [x, y] = pts.at(-1)!
  if (!large)
    return (
      <svg viewBox="-4 -5 104 39" className="tiny-graph" aria-hidden="true">
        <polyline
          points={pts.map((p) => p.join(',')).join(' ')}
          stroke="var(--sage-dark)"
          strokeWidth="1.7"
          fill="none"
          strokeLinejoin="round"
        />
        <circle cx={x} cy={y} r="3.1" fill="var(--accent-warm)" />
      </svg>
    )
  return (
    <svg
      viewBox="-33 -15 252 154"
      role="img"
      aria-label={
        'Histórico de acertos sem apoio, em porcentagem. ' + values.join(', ')
      }
    >
      <defs>
        <linearGradient id="curve-fill" x1="0" x2="0" y1="0" y2="1">
          <stop stopColor="white" stopOpacity=".35" />
          <stop offset="1" stopColor="white" stopOpacity=".01" />
        </linearGradient>
      </defs>
      {[100, 75, 50, 25, 0].map((tick, i) => (
        <g key={tick}>
          <text
            x="-9"
            y={i * 26.25 + 3}
            textAnchor="end"
            fontSize={10}
            fill="var(--ink)"
          >
            {tick}
          </text>
          <path
            d={'M0 ' + i * 26.25 + ' h200'}
            stroke="var(--ink-muted)"
            opacity=".3"
            strokeDasharray="3 4"
          />
        </g>
      ))}
      {pts.length > 1 && (
        <path d={curve(pts) + ' V105 H0Z'} fill="url(#curve-fill)" />
      )}
      <path
        d={curve(pts)}
        stroke="var(--sage-dark)"
        strokeWidth={2.35}
        fill="none"
      />
      {pts.map(([x, y], i) => (
        <g key={i}>
          <circle
            cx={x}
            cy={y}
            r={3.5}
            fill="white"
            stroke="var(--sage-dark)"
          />
          <text
            x={x}
            y={127}
            fontSize={9.6}
            textAnchor="middle"
            fill="var(--ink)"
          >
            {dates[i]}
          </text>
        </g>
      ))}
      <g
        transform={
          'translate(' + (x - 24) + ' ' + (y > 17 ? y - 27 : y + 9) + ')'
        }
      >
        <rect width="42" height="19" rx="9.5" fill="var(--ink)" />
        <text fill="white" x={21} y={13.2} textAnchor="middle" fontSize={11}>
          {values.at(-1)}%
        </text>
      </g>
    </svg>
  )
}

export function Gauge({
  row,
  history,
  dates,
  open,
  name,
}: {
  row: Counts
  history: number[]
  dates: string[]
  name: string
  open: (category: number) => void
}) {
  const p = percent(row),
    a = (Math.PI * 2 * (p || 0)) / 100,
    n = total(row)
  return (
    <div className="instrument">
      <div className="gauge-outer" aria-live="polite" aria-atomic="true">
        <svg className="gauge-ring" viewBox="0 0 300 300" aria-hidden="true">
          <circle
            cx={150}
            cy={150}
            r={144}
            fill="none"
            stroke="var(--track)"
            strokeWidth={3}
          />
          <circle
            cx={150}
            cy={150}
            r={144}
            fill="none"
            stroke="var(--sage-dark)"
            strokeWidth={3.2}
            pathLength={100}
            strokeLinecap="round"
            strokeDasharray={(p || 0) + ' 100'}
            transform="rotate(-90 150 150)"
          />
          <circle
            cx={150 + 144 * Math.sin(a)}
            cy={150 - 144 * Math.cos(a)}
            r="5.7"
            stroke="var(--sage-dark)"
            strokeWidth="2.3"
            fill="var(--surface)"
          />
        </svg>
        <div className="gauge-disc">
          <span className="gauge-dashed" />
          <span className="tick" />
          <span className="gauge-name">{name}</span>
          <span className="score">{p === null ? '—' : p + '%'}</span>
          <span className="measure">
            {n ? 'Acertos sem apoio' : 'Sem tentativas'}
          </span>
          <Trend row={row} history={history} dates={dates} />
        </div>
      </div>
      {[3, 0, 1, 2].map((i, pos) => {
        const Icon = icons[i]
        return (
          <button
            type="button"
            key={i}
            className={'satellite sat-' + pos}
            onClick={() => open(i)}
            title="Ver detalhes da meta"
          >
            <Icon size={16} strokeWidth={1.65} />
            <span>{['Acertos', 'Com apoio', 'Erros', 'Tentativas'][i]}</span>
            <strong>{i === 3 ? n : row[i]}</strong>
          </button>
        )
      })}
    </div>
  )
}
