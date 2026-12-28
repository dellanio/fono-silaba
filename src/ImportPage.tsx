import { historyLabels } from './historyLabels'
import { useState, useRef, useEffect } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  ClipboardPaste,
  Download,
  FileSpreadsheet,
  FileUp,
  FlaskConical,
  LoaderCircle,
  ShieldCheck,
} from 'lucide-react'
import {
  initials,
  prettyDate,
  primaryGuardian,
  type Child,
  type Clinic,
  type ImportedHistory,
} from './clinic'
import { applyImport, previewImport, type ImportPreview } from './importRecords'
import { csvText, sampleRows, templateRows } from './importTemplates'
import { readTable, workbook } from './tabular'
import { saveBlob } from './download'

type Props = {
  data: Clinic
  target?: Child
  back: () => void
  save: (next: Clinic) => void
  openRecord: (id: string) => void
  busy: boolean
  failed: boolean
}
const sheetType =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
const count = (n: number, one: string, many: string) =>
  n + ' ' + (n === 1 ? one : many)

function templates(history: boolean, format: 'csv' | 'xlsx') {
  const rows = templateRows(history)
  const blob =
    format === 'csv'
      ? new Blob([csvText(rows)], { type: 'text/csv;charset=utf-8' })
      : new Blob([Uint8Array.from(workbook(rows)).buffer], { type: sheetType })
  saveBlob(
    blob,
    'Modelo_' + (history ? 'Historico' : 'Fichas') + '_1.0.' + format,
  )
}

function ImportHelp({ target }: { target?: Child }) {
  return (
    <aside className="kids-stack im-guide">
      <section className="kids-overview">
        <FileSpreadsheet size={27} />
        <h2>Baixar modelo</h2>
        <p>
          {target
            ? 'Use o nome e a data de nascimento da ficha em cada linha.'
            : 'O modelo contém duas fichas fictícias. Substitua as linhas de exemplo pelos dados do seu teste.'}
        </p>
        <div className="im-formats">
          <button
            className="kids-btn"
            onClick={() => templates(!!target, 'xlsx')}
          >
            <Download size={16} /> XLSX
          </button>
          <button
            className="kids-btn"
            onClick={() => templates(!!target, 'csv')}
          >
            <Download size={16} /> CSV
          </button>
        </div>
      </section>
      <section className="kids-card">
        <h2>Antes de importar</h2>
        <ul>
          {target ? (
            <li>
              Informe uma anotação por linha, com a data original. A autoria é
              opcional.
            </li>
          ) : (
            <>
              <li>
                Preencha nome da criança, nascimento, responsável e parentesco.
              </li>
              <li>
                Para várias metas ou anotações, repita os mesmos dados da ficha
                em cada linha.
              </li>
              <li>
                Para fichas existentes, abra o prontuário da criança e escolha{' '}
                <strong>Importar histórico</strong>.
              </li>
            </>
          )}
          <li>
            Use datas no formato dia/mês/ano. Mantenha apenas uma aba, com
            valores sem fórmulas.
          </li>
        </ul>
      </section>
    </aside>
  )
}

function HistoryDetails({ items }: { items: ImportedHistory[] }) {
  return (
    <>
      {items.map((note) => (
        <div className="im-statement" key={note.id}>
          <strong>
            {prettyDate(note.date)} · {note.author || 'Autoria não informada'}
          </strong>
          <p>{note.text}</p>
        </div>
      ))}
    </>
  )
}

function NewChild({
  child,
  items,
}: {
  child: Child
  items: ImportedHistory[]
}) {
  const guardian = primaryGuardian(child)
  const details = [
    ['WhatsApp', guardian.phone],
    ['E-mail', guardian.email],
    ['Escola', child.school],
    ['Queixa', child.complaint],
    ['Diagnóstico ou hipótese', child.diagnosis],
    ['Observações', child.notes],
    ...Object.entries(child.history).map(([key, value]) => [
      historyLabels[key] ?? key,
      value,
    ]),
  ]
  return (
    <details className="im-review-child">
      <summary>
        <span className="kids-monogram">{initials(child.name)}</span>
        <span>
          <strong>{child.name}</strong>
          <small>
            {prettyDate(child.birth)} · {guardian.name} ({guardian.relation})
          </small>
        </span>
        <span>
          {count(child.goals.length, 'meta', 'metas')} ·{' '}
          {count(items.length, 'anotação', 'anotações')}
        </span>
        <ChevronDown size={17} />
      </summary>
      <div className="im-details">
        {details
          .filter(([, value]) => value)
          .map(([key, value]) => (
            <p key={key}>
              <strong>{key}</strong>
              {value}
            </p>
          ))}
        {child.goals.map((g) => (
          <p key={g.id}>
            <strong>
              {g.area} · {g.name}
            </strong>
            {g.criterion}
          </p>
        ))}
        <HistoryDetails items={items} />
        {!child.goals.length &&
          !items.length &&
          !details.some(([, value]) => value) && (
            <p>Apenas os dados básicos da ficha.</p>
          )}
      </div>
    </details>
  )
}

export function ImportReview({
  preview,
  target,
  save,
  busy,
}: {
  preview: ImportPreview
  target?: Child
  save: () => void
  busy: boolean
}) {
  const [checked, tick] = useState(false)
  const [limit, show] = useState(15)
  const { issues, children, history } = preview
  if (issues.length)
    return (
      <section className="kids-card im-problems">
        <h2 role="alert">
          <CircleAlert size={22} />
          Corrija {count(issues.length, 'problema', 'problemas')}
        </h2>
        <p>Nenhum dado foi salvo. Ajuste a planilha e confira novamente.</p>
        <ul>
          {issues.slice(0, limit).map(({ line, message }, i) => (
            <li key={i}>
              <strong>Linha {line}</strong>
              {message}
            </li>
          ))}
        </ul>
        {issues.length > limit && (
          <button className="kids-btn" onClick={() => show(limit + 25)}>
            Ver mais problemas
          </button>
        )}
      </section>
    )
  const notes = new Map<string, ImportedHistory[]>()
  for (const item of history) {
    if (!notes.has(item.childId)) notes.set(item.childId, [])
    notes.get(item.childId)!.push(item)
  }
  const size = target ? history.length : children.length
  return (
    <section className="kids-card im-review">
      <h2>Confira antes de importar</h2>
      <p className="kids-help">
        {target
          ? 'As anotações ficarão no prontuário de ' + target.name + '.'
          : 'Abra cada ficha para conferir os dados, as metas e o histórico.'}
      </p>
      {target ? (
        <HistoryDetails items={history.slice(0, limit)} />
      ) : (
        children
          .slice(0, limit)
          .map((c) => (
            <NewChild key={c.id} child={c} items={notes.get(c.id) ?? []} />
          ))
      )}
      {size > limit && (
        <button className="kids-btn rec-more" onClick={() => show(limit + 25)}>
          Ver mais
        </button>
      )}
      <div className="im-agree">
        <label>
          <input
            type="checkbox"
            checked={checked}
            onChange={(e) => tick(e.target.checked)}
          />
          <span>
            Conferi os dados e o destino.{' '}
            {history.length
              ? 'As anotações importadas ficarão no histórico permanente.'
              : 'As novas fichas poderão ser arquivadas.'}
          </span>
        </label>
        <button
          className="kids-btn kids-dark"
          disabled={!checked || busy}
          onClick={save}
        >
          <Check size={18} />
          Confirmar importação
        </button>
      </div>
    </section>
  )
}
type Draft = { name: string; preview: ImportPreview }
export default function ImportPage({
  data,
  target,
  back,
  save,
  openRecord,
  busy,
  failed,
}: Props) {
  const [draft, setDraft] = useState<Draft>()
  const [done, complete] = useState(false)
  const [loading, load] = useState(false)
  const [message, warn] = useState('')
  const [source, paste] = useState('')
  const [typing, type] = useState(false)
  const [dragging, drag] = useState(false)
  const [limit, show] = useState(15)
  const input = useRef<HTMLInputElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const [revision, bump] = useState(0)
  useEffect(() => {
    if (revision) {
      heading.current?.focus({ preventScroll: true })
      window.scrollTo(0, 0)
    }
  }, [revision])
  const next = () => bump((n) => n + 1)
  const analyze = async (file: File) => {
    if (loading || done) return
    warn('')
    setDraft(undefined)
    load(true)
    try {
      const rows = await readTable(file)
      setDraft({
        name: file.name,
        preview: previewImport(data, rows, target?.id),
      })
      next()
    } catch (e) {
      warn(e instanceof Error ? e.message : 'Não foi possível ler a planilha.')
    } finally {
      load(false)
    }
  }
  const submit = () => {
    if (!draft || done || busy) return
    try {
      save(applyImport(data, draft.preview))
      complete(true)
      next()
    } catch (e) {
      warn(e instanceof Error ? e.message : 'Confira os dados da planilha.')
      next()
    }
  }
  const sample = () => {
    try {
      const bytes = workbook(sampleRows(target))
      void analyze(
        new File([Uint8Array.from(bytes).buffer], 'Exemplo_ficticio.xlsx', {
          type: sheetType,
        }),
      )
    } catch {
      warn('Não foi possível preparar o exemplo. Use o modelo para download.')
    }
  }
  const preview = draft?.preview
  const list = target ? [target] : (preview?.children ?? [])
  const stage = done ? 2 : preview ? 1 : 0
  const summary =
    preview &&
    [
      !target && count(preview.children.length, 'ficha nova', 'fichas novas'),
      count(preview.history.length, 'anotação', 'anotações'),
    ]
      .filter(Boolean)
      .join(' · ')
  return (
    <section className="kids im-page">
      <div className="kids-line">
        <button className="kids-link" onClick={back}>
          <ArrowLeft size={17} />
          {target ? 'Prontuário de ' + target.name : 'Crianças'}
        </button>
      </div>
      <div className="kids-line">
        <h1 ref={heading} tabIndex={-1}>
          {target ? 'Importar histórico' : 'Importar fichas'}
        </h1>
        <ol className="im-stages" aria-label="Etapas da importação">
          {['Arquivo', 'Conferência', 'Resultado'].map((label, i) => (
            <li key={label} aria-current={i === stage ? 'step' : undefined}>
              <span>{i < stage ? <Check size={15} /> : i + 1}</span>
              {label}
            </li>
          ))}
        </ol>
      </div>
      {target && (
        <p className="im-target">
          <strong>{target.name}</strong> · {prettyDate(target.birth)}
        </p>
      )}
      {message && (
        <div className="kids-alert" role="alert">
          {message}
        </div>
      )}
      {!draft ? (
        <div className="kids-layout">
          <section className="kids-card im-source">
            <h2>
              {target
                ? 'Adicionar anotações anteriores'
                : 'Cadastrar crianças por planilha'}
            </h2>
            <p className="kids-help">
              {target
                ? 'As anotações não geram sessões, tentativas ou cobranças.'
                : 'Os dados serão conferidos antes de criar as fichas. Use somente informações fictícias.'}
            </p>
            {typing ? (
              <div className="im-paste">
                <label>
                  Dados com cabeçalho
                  <textarea
                    rows={7}
                    value={source}
                    onChange={(e) => paste(e.target.value)}
                    placeholder="Cole as células da planilha ou o conteúdo do CSV."
                  />
                </label>
                <button
                  className="kids-btn kids-dark"
                  disabled={loading || !source.trim()}
                  onClick={() =>
                    void analyze(new File([source], 'Dados_colados.csv'))
                  }
                >
                  Conferir dados
                  <ArrowRight size={17} />
                </button>
              </div>
            ) : (
              <div
                className={'im-drop' + (dragging ? ' is-dragging' : '')}
                onDragOver={(e) => {
                  e.preventDefault()
                  drag(true)
                }}
                onDragLeave={() => drag(false)}
                onDrop={(e) => {
                  e.preventDefault()
                  drag(false)
                  const files = e.dataTransfer.files
                  if (files.length === 1) void analyze(files[0])
                  else warn('Escolha um arquivo por vez.')
                }}
              >
                <input
                  type="file"
                  ref={input}
                  accept=".csv,.xlsx"
                  hidden
                  onChange={(e) => {
                    const file = e.target.files?.[0]
                    e.target.value = ''
                    if (file) void analyze(file)
                  }}
                />
                <span className="im-file">
                  <FileUp size={32} />
                </span>
                <h3>Escolha ou solte uma planilha aqui</h3>
                <p>CSV em UTF-8 ou XLSX · Até 1 MB e 1.000 linhas</p>
                <button
                  className="kids-btn kids-dark"
                  disabled={loading}
                  onClick={() => input.current?.click()}
                >
                  Selecionar arquivo
                </button>
              </div>
            )}
            {loading && (
              <p role="status" className="im-status">
                <LoaderCircle size={18} />
                Conferindo planilha…
              </p>
            )}
            <div className="im-tools">
              <button
                className="kids-link"
                disabled={loading}
                onClick={() => {
                  type(!typing)
                  warn('')
                }}
              >
                {typing ? (
                  <>
                    <FileUp size={17} />
                    Usar arquivo
                  </>
                ) : (
                  <>
                    <ClipboardPaste size={17} />
                    Colar dados
                  </>
                )}
              </button>
              <button className="kids-link" disabled={loading} onClick={sample}>
                <FlaskConical size={17} />
                Testar com exemplo
              </button>
            </div>
          </section>
          <ImportHelp target={target} />
        </div>
      ) : !done ? (
        <>
          <div className="im-source-row kids-line">
            <div>
              <strong>{draft.name}</strong>
              {!draft.preview.issues.length && <small>{summary}</small>}
            </div>
            <button
              className="kids-btn"
              onClick={() => {
                warn('')
                setDraft(undefined)
                next()
              }}
            >
              {typing ? 'Editar dados' : 'Trocar arquivo'}
            </button>
          </div>
          <ImportReview
            target={target}
            preview={draft.preview}
            save={submit}
            busy={busy}
          />
          {!target && !draft.preview.issues.length && (
            <p className="kids-help">
              As fichas serão criadas com consentimento pendente. Confira cada
              cadastro antes de iniciar os atendimentos.
            </p>
          )}
        </>
      ) : (
        <section className="kids-card im-result">
          {failed ? (
            <p role="alert">
              O salvamento falhou. Confira o aviso do consultório antes de
              continuar.
            </p>
          ) : busy ? (
            <p role="status">Salvando a importação…</p>
          ) : (
            <>
              <div className="im-success" role="status">
                <ShieldCheck size={29} />
                <div>
                  <h2>Importação concluída</h2>
                  <p>{summary}</p>
                </div>
              </div>
              <p>
                {target
                  ? 'O histórico anterior já está disponível na linha do tempo.'
                  : 'As fichas aguardam o registro de consentimento antes do primeiro atendimento.'}
              </p>
              {list.slice(0, limit).map((c) => (
                <button
                  key={c.id}
                  className="kids-row"
                  onClick={() => openRecord(c.id)}
                >
                  <span className="kids-monogram">{initials(c.name)}</span>
                  <span>
                    <strong>{c.name}</strong>
                    <small>{prettyDate(c.birth)}</small>
                  </span>
                  <span className="im-view">Ver prontuário</span>
                  <ChevronRight size={17} />
                </button>
              ))}
              {list.length > limit && (
                <button
                  className="kids-btn rec-more"
                  onClick={() => show(limit + 25)}
                >
                  Mostrar mais fichas
                </button>
              )}
            </>
          )}
        </section>
      )}
    </section>
  )
}
