import { useMemo, useState } from 'react'
import {
  ArrowLeft,
  CalendarDays,
  ChevronDown,
  ClipboardList,
  Download,
  FileText,
  FileUp,
  FolderHeart,
  History,
  LockKeyhole,
  NotebookTabs,
  Search,
  Signature,
} from 'lucide-react'
import type { DocumentRequest } from './filenames'
import {
  age,
  initials,
  prettyDate,
  primaryGuardian,
  today,
  type Child,
  type Clinic,
} from './clinic'
import type { FamilyLink } from './portal'
import Editor from './RecordEditor'
import {
  categories,
  recordEntries,
  matchingEntries,
  type Category,
} from './recordTimeline'
import './sign-actions.css'

const icons = {
  session: ClipboardList,
  plan: NotebookTabs,
  imported: History,
  report: FileText,
  attendance: CalendarDays,
}
type Props = {
  data: Clinic
  child: Child
  links?: FamilyLink[]
  busy: boolean
  back: () => void
  audit?: () => void
  openImport: () => void
  download: () => void
  sign?: (item: DocumentRequest) => void
}
export default function RecordPage({
  audit,
  data,
  child,
  links,
  busy,
  back,
  openImport,
  download,
  sign,
}: Props) {
  const [search, query] = useState('')
  const [category, filter] = useState<Category>('all')
  const [limit, show] = useState(12)
  const [confirm, ask] = useState(false)
  const day = today()
  const entries = useMemo(
    () => recordEntries(data, child.id, links, day),
    [data, child.id, links, day],
  )
  const visible = matchingEntries(entries, category, search)
  const guardian = primaryGuardian(child)
  const imported = entries.filter((e) => e.type === 'imported').length
  return (
    <section className="kids rec-page">
      <div className="kids-line">
        <button className="kids-link" onClick={back}>
          <ArrowLeft size={17} />
          Ficha de {child.name}
        </button>
      </div>
      <div className="kids-line rec-title">
        <h1>Prontuário</h1>
        <div className="kids-group rec-actions">
          {audit && (
            <button className="kids-btn" onClick={audit} disabled={busy}>
              <History size={17} />
              Auditoria
            </button>
          )}
          {!child.archivedAt && (
            <button className="kids-btn" onClick={openImport} disabled={busy}>
              <FileUp size={17} />
              Importar histórico
            </button>
          )}
          {sign && (
            <button
              type="button"
              className="kids-btn sign-action"
              aria-label="Assinatura do prontuário completo"
              aria-haspopup="dialog"
              disabled={busy}
              onClick={() => sign({ kind: 'record', id: child.id })}
            >
              <Signature size={17} aria-hidden="true" />
              Assinatura
            </button>
          )}
          <button
            className="kids-btn kids-dark"
            onClick={() => ask(true)}
            disabled={busy}
          >
            <Download size={17} />
            Prontuário em PDF
          </button>
        </div>
      </div>
      <div className="rec-layout">
        <aside className="rec-aside kids-stack">
          <div className="kids-overview rec-summary">
            <div className="kids-group">
              <span className="kids-monogram">{initials(child.name)}</span>
              <div>
                <h2>{child.name}</h2>
                <small>
                  {age(child.birth)} · {prettyDate(child.birth)}
                </small>
              </div>
            </div>
            <div>
              <small>Responsável principal</small>
              <strong>{guardian.name}</strong>
              {child.school && (
                <>
                  <small>Escola</small>
                  <strong>{child.school}</strong>
                </>
              )}
              <small>Consentimento</small>
              <strong>
                {child.consent
                  ? 'Registrado em ' + prettyDate(child.consent.date)
                  : 'Pendente'}
              </strong>
              {child.archivedAt && (
                <p>Arquivada em {prettyDate(child.archivedAt)}</p>
              )}
            </div>
          </div>
          <section className="kids-card rec-private">
            <h2>
              <FolderHeart size={21} />
              Histórico anterior
            </h2>
            <p>
              {!imported
                ? 'Nenhum registro importado.'
                : imported === 1
                  ? '1 registro importado.'
                  : imported + ' registros importados.'}{' '}
              As anotações anteriores ficam separadas das tentativas e
              cobranças.
            </p>
            {imported > 0 && (
              <button
                className="kids-link"
                onClick={() => {
                  filter('imported')
                  query('')
                  show(12)
                  document.getElementById('rec-feed')?.focus()
                }}
              >
                Ver histórico importado
              </button>
            )}
          </section>
        </aside>
        <section className="kids-card rec-feed" id="rec-feed" tabIndex={-1}>
          <div className="kids-line">
            <h2>Linha do tempo</h2>
            <small role="status">
              {visible.length === 1
                ? '1 registro'
                : visible.length + ' registros'}
            </small>
          </div>
          <div className="rec-filters">
            <label className="kids-search">
              <Search size={18} />
              <input
                value={search}
                onChange={(e) => {
                  query(e.target.value)
                  show(12)
                }}
                aria-label="Buscar no prontuário"
                type="search"
                placeholder="Buscar no prontuário"
              />
            </label>
            <select
              aria-label="Tipo de registro"
              value={category}
              onChange={(e) => {
                filter(e.target.value as Category)
                show(12)
              }}
            >
              {Object.entries(categories).map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          {!visible.length && (
            <div className="kids-blank">
              <ClipboardList size={27} />
              <p>
                {entries.length
                  ? 'Nenhum registro corresponde à busca.'
                  : 'Os atendimentos e registros importados aparecerão aqui.'}
              </p>
              {!!entries.length && (
                <button
                  className="kids-btn"
                  onClick={() => {
                    filter('all')
                    query('')
                  }}
                >
                  Limpar filtros
                </button>
              )}
            </div>
          )}
          <ol className="rec-list">
            {visible.slice(0, limit).map((e) => {
              const Icon = icons[e.type]
              const heading = (
                <>
                  <span className="rec-symbol">
                    <Icon size={19} />
                  </span>
                  <span className="rec-topic">
                    <strong>{e.title}</strong>
                    <small>{e.caption}</small>
                  </span>
                  <time dateTime={e.date}>{prettyDate(e.date)}</time>
                </>
              )
              return (
                <li key={e.id} data-type={e.type}>
                  {e.details.length ? (
                    <details>
                      <summary>
                        {heading}
                        <ChevronDown size={17} />
                      </summary>
                      <dl>
                        {e.details.map(([label, text], i) => (
                          <div key={i}>
                            <dt>{label}</dt>
                            <dd>{text}</dd>
                          </div>
                        ))}
                      </dl>
                    </details>
                  ) : (
                    <div className="rec-single">{heading}</div>
                  )}
                </li>
              )
            })}
          </ol>
          {visible.length > limit && (
            <button
              className="kids-btn rec-more"
              onClick={() => show(limit + 12)}
            >
              Mostrar mais registros
            </button>
          )}
        </section>
      </div>
      {confirm && (
        <Editor
          title="Prontuário em PDF"
          dirty={false}
          action="Baixar prontuário"
          close={() => ask(false)}
          submit={() => {
            ask(false)
            download()
          }}
        >
          <div className="rec-notice">
            <LockKeyhole size={22} />
            <div>
              <strong>Documento de uso interno</strong>
              <p>
                {child.name} · {prettyDate(child.birth)}
              </p>
            </div>
          </div>
          <p>
            O arquivo reúne a ficha completa, contatos, anamnese, metas,
            histórico importado, agenda, sessões, rascunhos, correções, planos,
            relatórios e retornos da família.
          </p>
          <p className="kids-help">
            Os filtros da tela não limitam o PDF. Imagens e áudios são
            identificados em texto. Os dados financeiros ficam de fora.
          </p>
          <p>
            Guarde a cópia em local privado. Para entregar um resumo à família,
            escola ou médico, use Relatórios.
          </p>
        </Editor>
      )}
    </section>
  )
}
