import { Fragment, useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  FileDown,
  Files,
  Filter,
  History,
  Home,
  RefreshCw,
  ShieldCheck,
  UsersRound,
  Wallet,
  X,
} from 'lucide-react'
import { api, RequestFailure } from './storage'
import { saveBlob } from './download'
import { today, prettyDate, addDays, type Clinic } from './clinic'
import {
  actions,
  areas,
  actorRoles,
  auditDay,
  auditTime,
  auditCsv,
  maxExport,
  matchesAudit,
  pageSize,
  type Filters,
  type AuditPage as Result,
  type AuditRow,
  type DemoHistory,
} from './audit'
import './audit.css'

type Props = {
  data: Clinic
  email: string
  preview: DemoHistory | null
  childId?: string
  origin: string
  back: () => void
  lock: () => void
}
const icons = {
  access: UsersRound,
  consent: ShieldCheck,
  clinic: ClipboardList,
  agenda: CalendarDays,
  family: Home,
  documents: Files,
  finance: Wallet,
}
const format = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
})
function dateLabel(at: number, day: string) {
  const key = auditDay(at)
  return (
    (day === key ? 'Hoje · ' : addDays(day, -1) === key ? 'Ontem · ' : '') +
    format.format(at)
  )
}
function Summary({
  row,
  name,
  filter,
}: {
  row: AuditRow
  name?: string
  filter: (id: string) => void
}) {
  const [area, label] = actions[row.kind]
  const Icon = icons[area]
  const who = actorRoles[row.role]
  return (
    <details className="au-event">
      <summary>
        <time dateTime={new Date(row.at).toISOString()}>
          {auditTime(row.at).slice(0, 5)}
        </time>
        <span className={'au-symbol au-' + area}>
          <Icon size={19} aria-hidden />
        </span>
        <span className="au-line">
          <strong>{label}</strong>
          <span>{row.actor ? row.actor + ' · ' + who : who}</span>
        </span>
        {name && <span className="au-child">{name}</span>}
        <ChevronDown size={17} className="au-more" aria-hidden />
      </summary>
      <div className="au-detail">
        <p>
          {areas[area]} · {prettyDate(auditDay(row.at))} às {auditTime(row.at)}{' '}
          · Registro #{row.seq}
        </p>
        {row.target && <p>Pessoa convidada · {row.target}</p>}
        {row.recipient && <p>Destinatário do link · {row.recipient}</p>}
        {row.ref && (
          <p>
            Referência <code>{row.ref}</code>
          </p>
        )}
        {row.role === 'family' && (
          <p>
            Acesso pelo link da atividade. Não há confirmação de quem utilizou o
            dispositivo.
          </p>
        )}
        {row.childId && name && (
          <button className="au-link" onClick={() => filter(row.childId!)}>
            Filtrar por esta criança <ChevronRight size={16} />
          </button>
        )}
      </div>
    </details>
  )
}

export function Timeline({
  rows,
  names,
  filter,
}: {
  rows: AuditRow[]
  names: Map<string, string>
  filter: (id: string) => void
}) {
  const day = today()
  return (
    <div className="au-list">
      {rows.map((row, index) => (
        <Fragment key={row.seq}>
          {(!index || auditDay(row.at) !== auditDay(rows[index - 1].at)) && (
            <h3>{dateLabel(row.at, day)}</h3>
          )}
          <Summary
            row={row}
            name={names.get(row.childId ?? '')}
            filter={filter}
          />
        </Fragment>
      ))}
    </div>
  )
}
function ConfirmExport({
  total,
  close,
  submit,
}: {
  total: number
  close: () => void
  submit: (names: boolean, dialog: HTMLDialogElement) => Promise<void>
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [names, include] = useState(false)
  const [working, set] = useState(false)
  const [problem, warn] = useState('')
  useEffect(() => {
    const modal = ref.current!
    modal.showModal()
    return () => modal.close()
  }, [])
  return (
    <dialog
      className="au-modal"
      aria-labelledby="au-export"
      ref={ref}
      onCancel={(e) => (working ? e.preventDefault() : close())}
    >
      <div className="au-flex">
        <h2 id="au-export">Exportar auditoria</h2>
        <button
          className="au-link"
          aria-label="Fechar"
          disabled={working}
          onClick={close}
        >
          <X size={20} />
        </button>
      </div>
      <p>
        O CSV inclui {total === 1 ? '1 registro' : total + ' registros'} da
        seleção, com data, hora, área, ação e perfil. Guarde o arquivo em local
        privado.
      </p>
      <label>
        <input
          type="checkbox"
          checked={names}
          disabled={working}
          onChange={(e) => include(e.target.checked)}
        />{' '}
        Incluir nomes da equipe e das crianças
      </label>
      {problem && <p role="alert">{problem}</p>}
      <div className="au-flex">
        <button onClick={close} className="au-link" disabled={working}>
          Cancelar
        </button>
        <button
          className="au-button au-primary"
          disabled={working}
          onClick={async () => {
            set(true)
            try {
              await submit(names, ref.current!)
              close()
            } catch (e) {
              warn((e as Error).message)
              set(false)
            }
          }}
        >
          <FileDown size={17} />
          {working ? 'Preparando…' : 'Baixar CSV'}
        </button>
      </div>
    </dialog>
  )
}

export default function AuditPage({
  data,
  email,
  preview,
  childId,
  origin,
  back,
  lock,
}: Props) {
  const [filters, setFilters] = useState<Filters>(childId ? { childId } : {})
  const [draft, edit] = useState(filters)
  const [page, display] = useState<Result>()
  const [show, expand] = useState(false)
  const [busy, work] = useState(true)
  const [error, warn] = useState('')
  const [confirm, ask] = useState(false)
  const [notice, notify] = useState('')
  const ticket = useRef(0)
  const [reload, refresh] = useState(0)
  const children = (page?.children ?? data.children)
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
  const names = new Map(children.map((c) => [c.id, c.name]))
  const active = [
    filters.area && areas[filters.area],
    filters.role && actorRoles[filters.role],
    filters.childId && names.get(filters.childId),
    filters.start && 'De ' + prettyDate(filters.start),
    filters.end && 'Até ' + prettyDate(filters.end),
  ].filter(Boolean)
  function apply(f: Filters) {
    expand(false)
    edit(f)
    setFilters({ ...f })
    display(undefined)
    notify('')
    warn('')
    work(true)
    window.scrollTo(0, 0)
  }
  function localRows(through: number) {
    return preview!.rows.filter(
      (e) => e.seq <= through && matchesAudit(e, filters),
    )
  }
  async function request<T>(endpoint: string, args: object) {
    try {
      return await api<T>('audit/' + endpoint, { email, ...filters, ...args })
    } catch (e) {
      if (e instanceof RequestFailure && e.status === 401) lock()
      throw e
    }
  }
  async function load(previous?: Result) {
    const current = ++ticket.current
    work(true)
    warn('')
    notify('')
    try {
      const before = previous?.rows.at(-1)?.seq
      let result: Result
      if (preview) {
        const through = previous?.through ?? preview.rows[0]?.seq ?? 0
        const items = localRows(through)
        result = {
          through,
          total: items.length,
          children: data.children.map(({ id, name }) => ({ id, name })),
          rows: items
            .filter((e) => !before || e.seq < before)
            .slice(0, pageSize),
        }
      } else
        result = await request<Result>('list', {
          before,
          through: previous?.through,
        })
      if (ticket.current === current)
        display(
          previous
            ? { ...result, rows: [...previous.rows, ...result.rows] }
            : result,
        )
    } catch (e) {
      if (ticket.current === current) warn((e as Error).message)
    } finally {
      if (ticket.current === current) work(false)
    }
  }
  useEffect(() => {
    void load()
    return () => {
      ticket.current++
    }
  }, [filters, reload])
  async function download(includeNames: boolean, parent: HTMLDialogElement) {
    if (!page) return
    const csv = preview
      ? auditCsv(localRows(page.through), names, includeNames, true)
      : (
          await request<{ csv: string }>('export', {
            through: page.through,
            includeNames,
          })
        ).csv
    saveBlob(
      new Blob([csv], { type: 'text/csv;charset=utf-8' }),
      (preview ? 'Auditoria_Exemplo_' : 'Auditoria_') + today() + '.csv',
      parent,
    )
    preview?.add({ kind: includeNames ? 'auditExportNamed' : 'auditExport' })
    notify('CSV preparado. Atualize a lista para ver o registro da exportação.')
  }
  const pending = (Object.keys(draft) as (keyof Filters)[]).some(
    (k) => (draft[k] ?? '') !== (filters[k] ?? ''),
  )
  const invalid = !!draft.start && !!draft.end && draft.start > draft.end
  return (
    <section className="au" aria-labelledby="au-title">
      <button className="au-link" onClick={back}>
        <ArrowLeft size={17} />
        {origin}
      </button>
      <div className="au-flex au-heading">
        <div>
          <h1 id="au-title">Auditoria</h1>
          <p>Acessos e alterações no consultório de {data.profile.name}</p>
        </div>
        <div className="au-tools">
          <button
            className="au-button"
            disabled={busy}
            onClick={() => refresh((v) => v + 1)}
          >
            <RefreshCw size={16} />
            Atualizar
          </button>
          <button
            className="au-button au-primary"
            disabled={
              pending ||
              busy ||
              !!error ||
              !page?.total ||
              page.total > maxExport
            }
            onClick={() => ask(true)}
          >
            <FileDown size={17} />
            Exportar CSV
          </button>
        </div>
      </div>
      <div className="au-layout">
        <aside>
          <button
            className="au-button au-toggle"
            aria-expanded={show}
            aria-controls="au-filters"
            onClick={() => expand(!show)}
          >
            <Filter size={17} />
            Filtros{active.length ? ' · ' + active.length : ''}
            <ChevronDown size={18} />
          </button>
          <form
            id="au-filters"
            className={show ? 'au-shown' : ''}
            onSubmit={(e) => {
              e.preventDefault()
              if (!invalid) apply(draft)
            }}
          >
            <div className="au-flex">
              <h2>
                <Filter size={17} />
                Filtros
              </h2>
              <button
                type="button"
                className="au-link"
                onClick={() => apply({})}
              >
                Limpar
              </button>
            </div>
            <label>
              Área
              <select
                value={draft.area ?? ''}
                onChange={(e) =>
                  edit({ ...draft, area: e.target.value as Filters['area'] })
                }
              >
                <option value="">Todas as áreas</option>
                {Object.entries(areas).map(([k, v]) => (
                  <option value={k} key={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Perfil
              <select
                value={draft.role ?? ''}
                onChange={(e) =>
                  edit({ ...draft, role: e.target.value as Filters['role'] })
                }
              >
                <option value="">Todos os perfis</option>
                {Object.entries(actorRoles).map(([k, v]) => (
                  <option value={k} key={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Criança
              <select
                value={draft.childId ?? ''}
                onChange={(e) => edit({ ...draft, childId: e.target.value })}
              >
                <option value="">Todas as crianças</option>
                {children.map((c, i) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                    {(children[i - 1]?.name === c.name ||
                      children[i + 1]?.name === c.name) &&
                      ' · ' + c.id.slice(0, 8)}
                  </option>
                ))}
              </select>
            </label>
            <div className="au-dates">
              {(['start', 'end'] as const).map((k) => (
                <label key={k}>
                  {k === 'start' ? 'De' : 'Até'}
                  <input
                    type="date"
                    min="1900-01-01"
                    max="9998-12-31"
                    value={draft[k] ?? ''}
                    onChange={(e) => edit({ ...draft, [k]: e.target.value })}
                  />
                </label>
              ))}
            </div>
            {invalid && (
              <p role="alert">
                A data inicial deve vir antes ou no mesmo dia da final.
              </p>
            )}
            <button
              type="submit"
              className="au-button au-primary"
              disabled={invalid || busy}
            >
              Aplicar filtros
            </button>
          </form>
          <div className="au-help">
            <ShieldCheck size={23} />
            <strong>
              {preview ? 'Simulação nesta aba' : 'Acesso da titular'}
            </strong>
            <p>
              {preview
                ? 'Os exemplos e as ações simuladas deste histórico são reiniciados ao recarregar.'
                : 'O histórico começa na versão 1.4. Os registros não incluem anotações clínicas nem códigos de acesso.'}
            </p>
          </div>
        </aside>
        <div className="au-card" aria-busy={busy}>
          <div className="au-flex au-summary">
            <h2>
              <History size={20} />
              {page?.total === 1
                ? '1 registro'
                : page
                  ? page.total + ' registros'
                  : 'Histórico'}
            </h2>
            <span>Horário de São Paulo</span>
          </div>
          {!!active.length && (
            <div className="au-flex au-active">
              <span>{active.join(' · ')}</span>
              <button className="au-link" onClick={() => apply({})}>
                Limpar filtros
              </button>
            </div>
          )}
          {pending && (
            <p role="status" className="au-message">
              Aplique os filtros para atualizar a lista e liberar a exportação.
            </p>
          )}
          {notice && (
            <p className="au-message" role="status">
              {notice}
            </p>
          )}
          {error && (
            <p className="au-message" role="alert">
              {error}{' '}
              <button className="au-link" onClick={() => refresh((n) => n + 1)}>
                Tentar de novo
              </button>
            </p>
          )}
          {page && page.total > maxExport && (
            <p className="au-message">
              Use os filtros para exportar até 10 mil registros por arquivo.
            </p>
          )}
          {page && !page.total && !busy && (
            <div className="au-empty">
              <History size={32} />
              <h3>Nenhum registro encontrado</h3>
              <p>
                {active.length
                  ? 'Tente outro período ou limpe os filtros.'
                  : 'Os novos acessos e alterações aparecerão aqui.'}
              </p>
            </div>
          )}
          {page && (
            <Timeline
              rows={page.rows}
              names={names}
              filter={(id) => apply({ ...filters, childId: id })}
            />
          )}
          {busy && (
            <p role="status" className="au-message">
              Consultando o histórico…
            </p>
          )}
          {page && page.total > page.rows.length && (
            <button
              className="au-button au-load"
              disabled={busy}
              onClick={() => void load(page)}
            >
              Mostrar mais · {page.rows.length} de {page.total}
            </button>
          )}
        </div>
      </div>
      {confirm && page && (
        <ConfirmExport
          total={page.total}
          submit={download}
          close={() => ask(false)}
        />
      )}
    </section>
  )
}
