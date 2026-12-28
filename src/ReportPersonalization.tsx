import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ChevronDown,
  FileCheck2,
  FileSearch,
  FileText,
  Home,
  School,
  Stethoscope,
  X,
} from 'lucide-react'
import { prettyDate, primaryGuardian, type Child, type Clinic } from './clinic'
import { percent, total } from './domain'
import {
  makeReport,
  noteLabels,
  recipients,
  reportChoices,
  reportTemplates,
  reportLogo,
  type Excerpt,
  type Report,
  type ReportOptions,
  type Recipient,
} from './reports'

export type Draft = ReportOptions & { conclusion?: string }
type Props = {
  data: Clinic
  child: Child
  start: string
  end: string
  recipient: Recipient
  draft: Draft
  update: (patch: Draft) => void
}
const icons = { Família: Home, Escola: School, Médico: Stethoscope }
export function ReportModel({
  recipient,
  select,
}: {
  recipient: Recipient
  select: (value: Recipient) => void
}) {
  return (
    <div className="rpt-model">
      <div className="rpt-targets" role="group" aria-label="Destinatário">
        {recipients.map((label) => {
          const Icon = icons[label]
          return (
            <button
              key={label}
              type="button"
              aria-pressed={label === recipient}
              onClick={() => select(label)}
            >
              <Icon size={17} />
              {label}
            </button>
          )
        })}
      </div>
      <p aria-live="polite">{reportTemplates[recipient].description}</p>
    </div>
  )
}

function matches(a: Pick<Excerpt, 'visitId' | 'field'>, b: Excerpt) {
  return a.visitId === b.visitId && a.field === b.field
}

export function ExtraFields({
  data,
  child,
  start,
  end,
  recipient,
  draft,
  update,
}: Props) {
  const all = useMemo(
    () => reportChoices(data, { childId: child.id, start, end }, recipient),
    [data, child.id, start, end, recipient],
  )
  const { excerpts = [] } = draft
  const guardian = primaryGuardian(child)
  const [open, setOpen] = useState(false)
  const [filter, setFilter] = useState('')
  const sessions = new Map(all.map((e) => [e.visitId, e.date]))
  const visible = all.filter((e) => !filter || e.visitId === filter)
  const chosen = all.filter((e) => excerpts.some((s) => matches(s, e)))
  const optional =
    recipient === 'Família'
      ? {
          key: 'includeGuardian',
          label: 'Responsável principal',
          value: guardian.name + ' · ' + guardian.relation,
        }
      : recipient === 'Escola'
        ? { key: 'includeSchool', label: 'Nome da escola', value: child.school }
        : {
            key: 'includeDiagnosis',
            label: 'Diagnóstico ou hipótese',
            value: child.diagnosis,
          }
  const flag = optional.key as
    | 'includeGuardian'
    | 'includeSchool'
    | 'includeDiagnosis'
  return (
    <section className="rpt-card rpt-extra">
      <h2>O que incluir no PDF</h2>
      <p className="rpt-note">
        Os dados abaixo são opcionais. Confira cada trecho antes de incluí-lo.
      </p>
      {optional.value?.trim() ? (
        <label className="rpt-check rpt-option">
          <input
            type="checkbox"
            checked={!!draft[flag]}
            onChange={(e) => update({ [flag]: e.target.checked })}
          />
          <span>
            {optional.label}
            <small>{optional.value}</small>
          </span>
        </label>
      ) : (
        <p className="rpt-missing">
          Preencha “{optional.label}” na ficha para incluir este dado.
        </p>
      )}
      {reportLogo(data.profile.logo) && (
        <label className="rpt-check rpt-option">
          <input
            type="checkbox"
            checked={!!draft.includeLogo}
            onChange={(e) => update({ includeLogo: e.target.checked })}
          />
          <img width="35" height="35" src={data.profile.logo} alt="" />
          Logotipo do consultório
        </label>
      )}
      {all.length ? (
        <>
          <button
            className="rpt-pick"
            aria-expanded={open}
            aria-controls="rpt-choices"
            onClick={() => setOpen(!open)}
          >
            <FileText size={18} />
            <span>Trechos das evoluções</span>
            <strong>
              {chosen.length === 1
                ? '1 selecionado'
                : chosen.length + ' selecionados'}
            </strong>
            <ChevronDown size={18} />
          </button>
          {open && (
            <div id="rpt-choices">
              <label>
                Sessões finalizadas
                <select
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                >
                  <option value="">Todas com trechos disponíveis</option>
                  {[...sessions.entries()].map(([id, date], i) => (
                    <option key={id} value={id}>
                      {prettyDate(date)} · Sessão {i + 1}
                    </option>
                  ))}
                </select>
              </label>
              <div className="rpt-choices">
                {visible.map((e) => {
                  const checked = excerpts.some((s) => matches(s, e))
                  return (
                    <label
                      className="rpt-check rpt-option"
                      key={e.visitId + e.field}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          update({
                            excerpts: checked
                              ? excerpts.filter((s) => !matches(s, e))
                              : [
                                  ...excerpts,
                                  { visitId: e.visitId, field: e.field },
                                ],
                          })
                        }
                      />
                      <span>
                        {prettyDate(e.date)} · {noteLabels[e.field]}
                        <small>{e.text}</small>
                      </span>
                    </label>
                  )
                })}
              </div>
              <div className="rpt-line">
                <button
                  className="rpt-btn"
                  disabled={!excerpts.length}
                  onClick={() => update({ excerpts: [] })}
                >
                  Limpar seleção
                </button>
                <button
                  className="rpt-btn rpt-dark"
                  onClick={() => setOpen(false)}
                >
                  Concluir seleção
                </button>
              </div>
            </div>
          )}
          {!open &&
            chosen.map((e) => (
              <p className="rpt-selected" key={e.visitId + e.field}>
                <strong>
                  {prettyDate(e.date)} · {noteLabels[e.field]}
                </strong>
                {e.text}
              </p>
            ))}
        </>
      ) : (
        <p className="rpt-missing">
          Nenhum trecho disponível para este modelo no período.
        </p>
      )}
    </section>
  )
}

function Content({ report: r }: { report: Report }) {
  const { content: c, recipient } = r
  const t = reportTemplates[recipient]
  return (
    <div className="rpt-summary">
      {c?.logo && (
        <img
          width="54"
          height="54"
          alt="Logotipo do consultório"
          src={c.logo}
        />
      )}
      <h2>{c ? t.title : 'Relatório de evolução'}</h2>
      <p>
        {recipient}
        {c?.addressee && ' · ' + c.addressee} · Versão {r.version}
      </p>
      <h3>{r.childName}</h3>
      {r.birth && <p>Nascimento em {prettyDate(r.birth)}</p>}
      {c?.guardian && (
        <p>
          Responsável principal · {c.guardian.name} ({c.guardian.relation})
        </p>
      )}
      {c?.school && <p>Escola · {c.school}</p>}
      {c?.diagnosis && <p>Diagnóstico ou hipótese · {c.diagnosis}</p>}
      <h3>
        {prettyDate(r.start)} a {prettyDate(r.end)}
      </h3>
      {r.goals.map((g) => (
        <p key={g.id}>
          <b>{g.name}</b> ·{' '}
          {total(g.counts)
            ? g.counts[0] +
              ' de ' +
              total(g.counts) +
              ' acertos sem apoio (' +
              percent(g.counts) +
              '%)' +
              (g.first && g.last
                ? ' · Primeira ' +
                  percent(g.first.counts) +
                  '% · Última ' +
                  percent(g.last.counts) +
                  '%'
                : '')
            : 'Sem tentativas'}
        </p>
      ))}
      <h3>Sessões e tentativas</h3>
      <p>
        {r.sessions
          .map((s) => prettyDate(s.date) + ' (' + s.attempts + ')')
          .join(' · ')}
      </p>
      <p>
        {r.absences.length
          ? r.absences
              .map((a) => prettyDate(a.date) + ' · ' + a.status)
              .join(', ')
          : 'Nenhuma falta.'}
      </p>
      {!!c?.excerpts.length && <h3>{t.excerpts}</h3>}
      {c?.excerpts.map((e) => (
        <p key={e.visitId + e.field}>
          <b>
            {prettyDate(e.date)} · {noteLabels[e.field]}
          </b>
          <br />
          {e.text}
        </p>
      ))}
      <h3>{c ? t.conclusion : 'Conclusão'}</h3>
      <p>{r.conclusion}</p>
      {c?.guidance && (
        <>
          <h3>{t.guidance}</h3>
          <p>{c.guidance}</p>
        </>
      )}
      <p className="rpt-sign">
        {r.author.name} · {r.author.profession} · CRFa {r.author.crfa}
        <br />
        {r.author.office} · {prettyDate(r.issued)}
      </p>
    </div>
  )
}
function Preview({ report, close }: { report: Report; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      ref={dialog}
      className="rpt-preview"
      aria-label="Conferir conteúdo do relatório"
      onCancel={close}
    >
      <div className="rpt-line">
        <b>Conferir conteúdo</b>
        <button
          type="button"
          className="rpt-btn"
          onClick={close}
          aria-label="Fechar conferência"
        >
          <X size={19} />
        </button>
      </div>
      <Content report={report} />
      <button type="button" className="rpt-btn rpt-dark" onClick={close}>
        Voltar à revisão
      </button>
    </dialog>
  )
}
export function ReviewContent({ report }: { report: Report }) {
  return (
    <details>
      <summary>Ver conteúdo emitido</summary>
      <Content report={report} />
    </details>
  )
}

type EditorProps = Props & {
  conclusion: string
  approved: boolean
  approve: (x: boolean) => void
  version: number
  busy: boolean
  issue: (r: Report) => void
}
export function Editor({
  data,
  child,
  start,
  end,
  recipient,
  draft,
  update,
  conclusion,
  approved,
  approve,
  version,
  busy,
  issue,
}: EditorProps) {
  const t = reportTemplates[recipient]
  const [preview, setPreview] = useState<Report>()
  const [error, warn] = useState('')
  function prepare(emit: boolean) {
    if (emit && (!approved || busy)) return
    try {
      const { conclusion: _, ...options } = draft
      const report = makeReport(data, {
        childId: child.id,
        start,
        end,
        recipient,
        conclusion,
        options,
      })
      if (emit) issue(report)
      else setPreview(report)
      warn('')
    } catch (e) {
      warn((e as Error).message)
    }
  }
  return (
    <aside className="rpt-editor">
      <h2>{t.title}</h2>
      <label>
        {t.address}
        <input
          type="text"
          maxLength={150}
          value={draft.addressee ?? ''}
          placeholder="Nome opcional"
          onChange={(e) => update({ addressee: e.target.value })}
        />
      </label>
      <label>
        {t.conclusion}
        <textarea
          value={conclusion}
          rows={4}
          maxLength={1800}
          required
          onChange={(e) => update({ conclusion: e.target.value })}
        />
      </label>
      <label>
        {t.guidance} (opcional)
        <textarea
          value={draft.guidance ?? ''}
          rows={3}
          maxLength={1800}
          placeholder={t.placeholder}
          onChange={(e) => update({ guidance: e.target.value })}
        />
      </label>
      <div className="rpt-meta">
        {data.profile.name} · CRFa {data.profile.crfa}
      </div>
      <button
        className="rpt-btn rpt-light"
        disabled={!conclusion.trim()}
        onClick={() => prepare(false)}
      >
        <FileSearch size={18} />
        Conferir conteúdo
      </button>
      {preview && (
        <Preview report={preview} close={() => setPreview(undefined)} />
      )}
      <label className="rpt-check">
        <input
          type="checkbox"
          checked={approved}
          onChange={(e) => approve(e.target.checked)}
        />
        Revisei a conclusão e o destinatário e conferi os dados selecionados.
      </label>
      {error && (
        <p className="rpt-warning" role="alert">
          {error}
        </p>
      )}
      <button
        className="rpt-btn rpt-dark"
        disabled={!approved || !conclusion.trim() || busy}
        onClick={() => prepare(true)}
      >
        <FileCheck2 size={18} />
        Emitir versão {version}
      </button>
      <p className="rpt-footer">
        PDF de demonstração. Nenhum envio automático.
      </p>
    </aside>
  )
}
