import { useMemo, useState } from 'react'
import {
  CalendarDays,
  ChevronDown,
  Download,
  FileCheck2,
  FilePenLine,
  Files,
  History,
  Pencil,
  Plus,
  Signature,
} from 'lucide-react'
import type { DocumentRequest } from './filenames'
import { addDays, prettyDate, today, type Clinic } from './clinic'
import { percent, total } from './domain'
import { nextVersion, reportPeriod, type Report } from './reports'
import {
  type Draft,
  Editor,
  ExtraFields,
  ReportModel,
  ReviewContent,
} from './ReportPersonalization'
import './reports.css'
import './sign-actions.css'

export type ReportsProps = {
  data: Clinic
  childId: string | null
  save: (next: Clinic) => void
  busy: boolean
  download: (report: Report) => void
  sign?: (item: DocumentRequest) => void
  registerChild: () => void
}
type Period = ReturnType<typeof reportPeriod>
type Target = Report['recipient']
const countLabel = (n: number, one: string, many: string) =>
  n + ' ' + (n === 1 ? one : many)

function Measure({ point }: { point: Report['goals'][number]['first'] }) {
  return point ? (
    <>
      <b>{percent(point.counts)}%</b>
      <small>{prettyDate(point.date)}</small>
    </>
  ) : (
    <span aria-label="Sem medição">—</span>
  )
}

function PeriodDetails({ period }: { period: Period }) {
  const { goals, sessions, absences } = period
  return (
    <section className="rpt-card">
      <div className="rpt-line">
        <h2>Acertos sem apoio</h2>
        <span className="rpt-badge">
          {countLabel(
            sessions.length,
            'sessão finalizada',
            'sessões finalizadas',
          )}
        </span>
      </div>
      <p className="rpt-note">
        O percentual de cada meta considera todas as tentativas do período.
      </p>
      <div className="rpt-head rpt-grid" aria-hidden="true">
        <span>Meta</span>
        <span>Primeira</span>
        <span>Última</span>
        <span>Período</span>
      </div>
      {goals.map((g) => {
        const sum = total(g.counts)
        return (
          <div key={g.id} className="rpt-goal rpt-grid">
            <div className="rpt-name">
              <strong>{g.name}</strong>
              <small>
                {sum
                  ? countLabel(sum, 'tentativa', 'tentativas')
                  : 'Sem tentativas'}
              </small>
            </div>
            <div>
              <span className="rpt-caption">Primeira</span>
              <Measure point={g.first} />
            </div>
            <div>
              <span className="rpt-caption">Última</span>
              <Measure point={g.last} />
            </div>
            <div>
              <span className="rpt-caption">Período</span>
              {sum ? (
                <>
                  <b>{percent(g.counts)}%</b>
                  <small>
                    {g.counts[0]} de {sum}
                  </small>
                  <span className="rpt-bar" aria-hidden="true">
                    <i style={{ width: percent(g.counts) + '%' }} />
                  </span>
                </>
              ) : (
                <span aria-label="Sem tentativas">—</span>
              )}
            </div>
          </div>
        )
      })}
      <details className="rpt-attendance">
        <summary>
          <CalendarDays size={18} />
          <span>
            {countLabel(sessions.length, 'sessão', 'sessões')} ·{' '}
            {countLabel(absences.length, 'falta', 'faltas')}
          </span>
          <ChevronDown size={18} />
        </summary>
        <h3>Sessões finalizadas</h3>
        {sessions.map((s, i) => (
          <div key={i} className="rpt-line">
            <span>{prettyDate(s.date)}</span>
            {countLabel(s.attempts, 'tentativa', 'tentativas')}
          </div>
        ))}
        <h3>Faltas</h3>
        {absences.length ? (
          absences.map((a, i) => (
            <div key={i} className="rpt-line">
              <span>{prettyDate(a.date)}</span>
              {a.status}
            </div>
          ))
        ) : (
          <p>Nenhuma falta no período.</p>
        )}
      </details>
    </section>
  )
}
function suggestion(period: Period, recipient?: Target) {
  const { sessions, goals } = period
  const attempts = sessions.reduce((n, s) => n + s.attempts, 0)
  const measured = goals.filter((g) => total(g.counts) > 0).length
  const first = goals.find((g) => g.first && g.last)
  if (first && first.last && recipient === 'Família') {
    const n = first.last.counts
    return (
      'Na última sessão com a meta “' +
      first.name +
      '”, a criança conseguiu ' +
      countLabel(n[0], 'acerto', 'acertos') +
      ' sem apoio em ' +
      countLabel(total(n), 'tentativa', 'tentativas') +
      '. No período, foram registradas tentativas em ' +
      countLabel(measured, 'meta', 'metas') +
      '.'
    )
  }
  if (first && recipient === 'Escola') {
    const list = goals
      .filter((g) => total(g.counts))
      .map((g) => '“' + g.name + '”')
      .join(', ')
    const summary = 'Nas sessões, trabalhamos ' + list + '. '
    return (
      (summary.length > 1200
        ? 'Nas sessões, trabalhamos ' +
          countLabel(measured, 'meta', 'metas') +
          '. '
        : summary) +
      'Os resultados descrevem o desempenho durante os atendimentos.'
    )
  }
  if (first && first.first && first.last && recipient === 'Médico') {
    return (
      (attempts === 1
        ? 'No período, foi registrada '
        : 'No período, foram registradas ') +
      countLabel(attempts, 'tentativa', 'tentativas') +
      '. Na meta “' +
      first.name +
      '”, o percentual de acertos sem apoio foi de ' +
      percent(first.first.counts) +
      '% na primeira medição e de ' +
      percent(first.last.counts) +
      '% na última.'
    )
  }
  return (
    'No período, ' +
    (sessions.length === 1 ? 'foi finalizada ' : 'foram finalizadas ') +
    countLabel(sessions.length, 'sessão', 'sessões') +
    ', com ' +
    countLabel(attempts, 'tentativa registrada', 'tentativas registradas') +
    ' em ' +
    countLabel(measured, 'meta', 'metas') +
    '.'
  )
}
export function ReportArchive({
  reports,
  download,
  sign,
  busy,
  revise,
}: {
  reports: Report[]
  download: ReportsProps['download']
  sign?: ReportsProps['sign']
  busy: boolean
  revise: (r: Report) => void
}) {
  return (
    <section className="rpt-card">
      <div className="rpt-line">
        <h2>Relatórios emitidos</h2>
        <Files size={21} />
      </div>
      <p className="rpt-note">
        Cada PDF mantém os dados da emissão. Ao revisar, você cria uma versão
        com os registros atuais.
      </p>
      {reports.map((r, i) => (
        <div className="rpt-entry" key={r.id}>
          <div>
            <strong>
              {r.recipient} · Versão {r.version}
            </strong>
            <p>
              {prettyDate(r.start)} a {prettyDate(r.end)}
            </p>
            <small>
              {countLabel(r.sessions.length, 'sessão', 'sessões')} · Emitido em{' '}
              {prettyDate(r.issued)} por {r.author.name}
            </small>
            {r.content?.addressee && <p>{r.content.addressee}</p>}
            <ReviewContent report={r} />
          </div>
          <div className="rpt-actions">
            <button
              className="rpt-btn"
              disabled={busy}
              onClick={() => revise(r)}
            >
              <Pencil size={16} />
              Revisar
            </button>
            {sign && (
              <button
                type="button"
                className="rpt-btn sign-action"
                aria-label={`Assinatura do relatório · ${r.recipient} · versão ${r.version} · ${prettyDate(r.start)} a ${prettyDate(r.end)}`}
                aria-haspopup="dialog"
                disabled={busy}
                onClick={() => sign(r)}
              >
                <Signature size={17} aria-hidden="true" />
                Assinatura
              </button>
            )}
            <button
              className={'rpt-btn' + (i === 0 ? ' rpt-dark' : '')}
              disabled={busy}
              onClick={() => download(r)}
            >
              <Download size={16} />
              Baixar PDF
            </button>
          </div>
        </div>
      ))}
    </section>
  )
}

export default function Reports({
  data,
  childId,
  save,
  busy,
  download,
  sign,
  registerChild,
}: ReportsProps) {
  const day = today()
  const [selected, select] = useState(
    childId ??
      data.children.find((c) => !c.archivedAt)?.id ??
      data.children[0]?.id ??
      '',
  )
  const [start, from] = useState(addDays(day, -89))
  const [end, to] = useState(day)
  const [recipient, target] = useState<Target>('Família')
  const [archive, viewArchive] = useState(false)
  const [approved, approve] = useState(false)
  const [notes, setNotes] = useState<Record<string, Draft>>({})
  const [reviewing, reviseId] = useState('')
  const [created, announce] = useState(false)
  const child = data.children.find((c) => c.id === selected)
  const scope = { childId: selected, start, end }
  const key = JSON.stringify([selected, start, end, recipient])
  const reports = (data.reports ?? [])
    .filter((r) => r.childId === selected)
    .reverse()
  const version = nextVersion(reports, scope, recipient)
  const range = useMemo(() => {
    if (!selected) return {}
    try {
      return { period: reportPeriod(data, { childId: selected, start, end }) }
    } catch (e) {
      return { problem: (e as Error).message }
    }
  }, [data, selected, start, end])
  const { period, problem } = range
  const draft = notes[key] ?? {}
  const conclusion =
    draft.conclusion ??
    (period?.sessions.length ? suggestion(period, recipient) : '')
  const update = (patch: Draft) => {
    setNotes((current) => ({
      ...current,
      [key]: { ...current[key], ...patch },
    }))
    resetReview()
  }
  function resetReview() {
    approve(false)
    announce(false)
  }
  function switchView(showArchive: boolean) {
    viewArchive(showArchive)
    resetReview()
  }
  function revise(r: Report) {
    from(r.start)
    to(r.end)
    target(r.recipient)
    const id = JSON.stringify([r.childId, r.start, r.end, r.recipient])
    // Um texto preparado a partir de totais antigos precisa usar os
    // números atuais. Conclusões personalizadas seguem disponíveis na revisão.
    const automatic =
      r.conclusion === suggestion(r, r.content ? r.recipient : undefined)
    setNotes({
      ...notes,
      [id]: {
        conclusion: automatic ? undefined : r.conclusion,
        addressee: r.content?.addressee,
        guidance: r.content?.guidance,
      },
    })
    reviseId(id)
    switchView(false)
    window.scrollTo(0, 0)
  }
  function issue(doc: Report) {
    save({ ...data, reports: [...(data.reports ?? []), doc] })
    setNotes((current) => {
      const next = { ...current }
      delete next[key]
      return next
    })
    reviseId('')
    switchView(true)
    announce(true)
    window.scrollTo(0, 0)
  }
  if (!child)
    return (
      <section className="rpt-page">
        <h1>Relatórios</h1>
        <div className="rpt-card rpt-empty">
          <h2>Nenhuma criança cadastrada</h2>
          <p>
            Cadastre uma criança e finalize a primeira sessão para emitir um
            relatório.
          </p>
          <button className="rpt-btn rpt-dark" onClick={registerChild}>
            <Plus size={18} />
            Cadastrar criança
          </button>
        </div>
      </section>
    )
  return (
    <section className="rpt-page">
      <div className="rpt-line">
        <h1>Relatórios</h1>
        {(archive || reports.length > 0) && (
          <button
            className="rpt-btn rpt-light"
            onClick={() => switchView(!archive)}
          >
            {archive ? (
              <>
                <FilePenLine size={17} />
                Preparar relatório
              </>
            ) : (
              <>
                <History size={17} />
                Emitidos ({reports.length})
              </>
            )}
          </button>
        )}
      </div>
      <div className={'rpt-filters' + (archive ? ' rpt-single' : '')}>
        <label>
          Criança
          <select
            value={selected}
            onChange={(e) => {
              select(e.target.value)
              switchView(false)
            }}
          >
            {data.children.map((c) => (
              <option value={c.id} key={c.id}>
                {c.name} · {prettyDate(c.birth)}
                {c.archivedAt ? ' · Arquivada' : ''}
              </option>
            ))}
          </select>
        </label>
        {!archive && (
          <>
            <label>
              Início
              <input
                type="date"
                value={start}
                max="9999-12-31"
                onChange={(e) => {
                  from(e.target.value)
                  resetReview()
                }}
              />
            </label>
            <label>
              Fim
              <input
                type="date"
                value={end}
                max="9999-12-31"
                onChange={(e) => {
                  to(e.target.value)
                  resetReview()
                }}
              />
            </label>
          </>
        )}
      </div>
      {archive ? (
        <>
          {created && reports.length > 0 && (
            <p className="rpt-status" role="status">
              <FileCheck2 size={18} />
              {busy
                ? 'Salvamento pendente. Aguarde a confirmação para baixar.'
                : 'Versão ' +
                  reports[0].version +
                  ' emitida para ' +
                  reports[0].recipient +
                  '. O PDF está disponível para baixar.'}
            </p>
          )}
          <ReportArchive
            reports={reports}
            sign={sign}
            busy={busy}
            download={download}
            revise={revise}
          />
        </>
      ) : problem ? (
        <p role="alert" className="rpt-card">
          {problem}
        </p>
      ) : !period?.sessions.length ? (
        <div className="rpt-card rpt-empty">
          <h2>Sem sessões finalizadas neste período</h2>
          <p>
            Altere as datas ou finalize uma evolução para incluir os resultados
            de {child.name}.
          </p>
          {!!period?.absences.length && (
            <p>
              {countLabel(
                period.absences.length,
                'falta registrada',
                'faltas registradas',
              )}
              .
            </p>
          )}
          {data.visits.some(
            (v) => v.childId === selected && v.session.closed,
          ) && (
            <button
              className="rpt-btn"
              onClick={() => {
                const days = data.visits
                  .filter((v) => v.childId === selected && v.session.closed)
                  .map((v) => v.date)
                  .sort()
                from(days[0])
                to(days.at(-1)!)
                resetReview()
              }}
            >
              Usar todas as sessões finalizadas
            </button>
          )}
        </div>
      ) : (
        <>
          <ReportModel
            recipient={recipient}
            select={(t) => {
              target(t)
              resetReview()
            }}
          />
          {reviewing === key && (
            <p className="rpt-status" role="status">
              Nova versão com os dados atuais. Confira o texto e selecione
              novamente os dados opcionais e os trechos que deseja incluir.
            </p>
          )}
          <div className="rpt-layout">
            <div className="rpt-data">
              <PeriodDetails period={period} />
              <ExtraFields
                key={key}
                data={data}
                child={child}
                start={start}
                end={end}
                recipient={recipient}
                draft={draft}
                update={update}
              />
            </div>
            <Editor
              key={key}
              data={data}
              child={child}
              start={start}
              end={end}
              recipient={recipient}
              draft={draft}
              update={update}
              conclusion={conclusion}
              approved={approved}
              approve={approve}
              version={version}
              busy={busy}
              issue={issue}
            />
          </div>
        </>
      )}
    </section>
  )
}
