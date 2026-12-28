import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  ChartNoAxesCombined,
  Wallet,
  ArrowUpRight,
  CalendarPlus,
  Check,
  ChevronRight,
  CircleAlert,
  FileText,
  Home,
  Pencil,
  Play,
  Plus,
  Search,
  Trash2,
  UsersRound,
  X,
} from 'lucide-react'
import {
  age,
  archiveBlocker,
  canAttend,
  childStatus,
  initials,
  prettyDate,
  primaryGuardian,
  today,
  uid,
  type Child,
  type Consent,
  type Clinic,
  type Goal,
  type Guardian,
  type Visit,
} from './clinic'
import type { FamilyLink } from './portal'
import { activeAccesses, visitFeedback } from './recipients'
import { uncovered } from './billing'
import { summary, total } from './domain'
import { orderByDate } from './scheduling'
import './children.css'
import GoalProgress from './GoalProgress'

export type ChildrenProps = {
  data: Clinic
  childId: string | null
  create: boolean
  select: (id: string | null, create?: boolean) => void
  save: (child: Child) => void
  schedule: (id: string) => void
  start: (id: string) => void
  resume: (visitId: string) => void
  links?: FamilyLink[]
  openFamily?: (id: string) => void
  finance?: (id: string) => void
  reports?: (id: string) => void
}

const historySections = {
  birth: 'Gestação e parto',
  motor: 'Desenvolvimento motor',
  speech: 'Fala e linguagem',
  hearing: 'Audição',
  eating: 'Alimentação e hábitos orais',
  sleep: 'Sono',
  school: 'Vida escolar',
  family: 'Histórico familiar',
  expectation: 'Expectativa da família',
}
const statusLabels = {
  active: 'Ativa',
  paused: 'Pausada',
  achieved: 'Alcançada',
}
const careLabels = {
  active: 'Ativa',
  paused: 'Pausada',
  discharged: 'Alta',
}
function newGuardian(): Guardian {
  return { id: uid(), name: '', relation: '', phone: '', email: '', notes: '' }
}
function emptyChild(): Child {
  const guardian = newGuardian()
  return {
    id: uid(),
    createdAt: today(),
    status: 'active',
    archivedAt: null,
    diagnosis: '',
    name: '',
    birth: '',
    school: '',
    complaint: '',
    notes: '',
    primaryGuardianId: guardian.id,
    guardians: [guardian],
    consent: null,
    goals: [],
    history: {},
  }
}

function Directory({ data, select }: ChildrenProps) {
  const [q, setQ] = useState('')
  const [pending, setPending] = useState(false)
  const [archived, setArchived] = useState(false)
  const archiveCount = data.children.filter((c) => c.archivedAt).length
  const normalize = (s: string) =>
    s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
  const query = normalize(q.trim())
  const visible = data.children
    .filter(
      (c) =>
        !!c.archivedAt === archived &&
        (!pending || !c.consent) &&
        [c.name, ...c.guardians.map((g) => g.name)].some((name) =>
          normalize(name).includes(query),
        ),
    )
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
  return (
    <section className="kids">
      <div className="kids-line">
        <h1>Crianças</h1>
        <button
          className="kids-btn kids-dark"
          onClick={() => select(null, true)}
        >
          <Plus size={18} />
          Cadastrar criança
        </button>
      </div>
      {data.children.length === 0 ? (
        <div className="kids-card kids-blank">
          <UsersRound size={36} strokeWidth={1.4} />
          <h2>Cadastre a primeira criança</h2>
          <p>
            Comece com o nome, o nascimento e um responsável. Use apenas dados
            fictícios.
          </p>
        </div>
      ) : (
        <div className="kids-card">
          <div className="kids-line kids-filter">
            <label className="kids-search">
              <Search size={18} />
              <input
                type="search"
                placeholder="Buscar criança ou responsável"
                aria-label="Buscar criança ou responsável"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </label>
            <button
              className={'kids-btn ' + (pending ? 'kids-dark' : '')}
              aria-pressed={pending}
              onClick={() => setPending(!pending)}
            >
              {pending && <Check size={16} />} Consentimento pendente
            </button>
            <button
              className={'kids-btn ' + (archived ? 'kids-dark' : '')}
              aria-pressed={archived}
              onClick={() => setArchived(!archived)}
            >
              <Archive size={16} /> Arquivadas ({archiveCount})
            </button>
          </div>
          {!visible.length && (
            <p className="kids-blank" role="status">
              Nenhuma ficha encontrada. Altere a busca ou o filtro.
            </p>
          )}
          {visible.map((c) => {
            const n = c.goals.filter((g) => g.status === 'active').length
            return (
              <button
                key={c.id}
                className="kids-row kids-directory"
                onClick={() => select(c.id)}
              >
                <span className="kids-monogram">{initials(c.name)}</span>
                <span>
                  <strong>{c.name}</strong>
                  <small>
                    {age(c.birth)} · {prettyDate(c.birth)}
                    {!c.archivedAt &&
                      childStatus(c) !== 'active' &&
                      ' · ' + careLabels[childStatus(c)]}
                  </small>
                </span>
                <span className="kids-contact">
                  <small>Responsável principal</small>
                  {primaryGuardian(c).name}
                  {c.guardians.length > 1 && ' +' + (c.guardians.length - 1)}
                </span>
                <span
                  className={
                    'kids-label' +
                    (c.archivedAt
                      ? ' kids-muted'
                      : c.consent
                        ? ''
                        : ' kids-attention')
                  }
                >
                  {c.archivedAt
                    ? 'Arquivada em ' + prettyDate(c.archivedAt)
                    : c.consent
                      ? n === 1
                        ? '1 meta ativa'
                        : n + ' metas ativas'
                      : 'Consentimento pendente'}
                </span>
                <ChevronRight size={18} />
              </button>
            )
          })}
        </div>
      )}
    </section>
  )
}

type EditProps = {
  child: Child
  close: () => void
  save: ChildrenProps['save']
}

// O dialog nativo mantém o foco no rascunho e impede trocar de ficha por engano.
function Editor({
  title,
  action,
  dirty,
  children,
  close,
  submit,
}: {
  title: string
  action?: string
  dirty: boolean
  children: ReactNode
  close: () => void
  submit?: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [discard, ask] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    const d = ref.current!
    d.showModal()
    return () => d.close()
  }, [])
  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])
  const cancel = () => (dirty ? ask(true) : close())
  return (
    <dialog
      ref={ref}
      className="kids-editor"
      aria-labelledby="kids-title"
      onCancel={(e) => {
        e.preventDefault()
        if (discard) ask(false)
        else cancel()
      }}
    >
      <form
        autoComplete="off"
        onChange={() => setError('')}
        onSubmit={(e) => {
          e.preventDefault()
          if (discard) return
          try {
            submit?.()
          } catch (err) {
            setError(
              err instanceof Error ? err.message : 'Confira os dados da ficha.',
            )
          }
        }}
      >
        <div className="kids-line kids-head">
          <h2 id="kids-title">{title}</h2>
          <button
            type="button"
            className="kids-icon"
            aria-label="Fechar"
            onClick={cancel}
          >
            <X size={20} />
          </button>
        </div>
        <div className="kids-fields" inert={discard}>
          {children}
        </div>
        <div className="kids-foot">
          {discard ? (
            <>
              <p role="alert">Descartar as alterações desta ficha?</p>
              <div className="kids-group">
                <button
                  type="button"
                  className="kids-btn kids-warn"
                  onClick={close}
                >
                  Descartar
                </button>
                <button
                  type="button"
                  className="kids-btn kids-dark"
                  onClick={() => ask(false)}
                >
                  Continuar editando
                </button>
              </div>
            </>
          ) : (
            <>
              {error && <p role="alert">{error}</p>}
              <div className="kids-group">
                <button type="button" className="kids-btn" onClick={cancel}>
                  {action ? 'Cancelar' : 'Fechar'}
                </button>
                {action && (
                  <button className="kids-btn kids-dark" type="submit">
                    <Check size={16} /> {action}
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </form>
    </dialog>
  )
}
function Field({
  label,
  value,
  set,
  required = false,
  type = 'text',
  min,
  max,
  limit = 1800,
  readOnly = false,
}: {
  label: string
  value: string
  set: (value: string) => void
  required?: boolean
  type?: 'text' | 'date' | 'email' | 'tel' | 'area'
  min?: string
  max?: string
  limit?: number
  readOnly?: boolean
}) {
  return (
    <label>
      {label}
      {required && ' *'}
      {type === 'area' ? (
        <textarea
          rows={3}
          value={value}
          maxLength={limit}
          readOnly={readOnly}
          onChange={(e) => set(e.target.value)}
        />
      ) : (
        <input
          type={type}
          required={required}
          min={min}
          max={max}
          maxLength={150}
          pattern={required && type === 'text' ? '.*\\S.*' : undefined}
          value={value}
          onChange={(e) => set(e.target.value)}
        />
      )}
    </label>
  )
}

function ConsentFields({
  child,
  consent,
  recordConsent,
}: {
  child: Child
  consent: Consent
  recordConsent: (part: Partial<Consent>) => void
}) {
  return (
    <>
      <label>
        Responsável pelo consentimento *
        <select
          value={consent.guardianId}
          onChange={(e) => recordConsent({ guardianId: e.target.value })}
          required
        >
          {child.guardians.map((g, i) => (
            <option key={g.id} value={g.id}>
              {i + 1} · {g.name.trim() || 'Responsável'}
            </option>
          ))}
        </select>
      </label>
      <div className="kids-pair">
        <Field
          label="Data do consentimento"
          required
          type="date"
          value={consent.date}
          max={today()}
          min={child.birth}
          set={(date) => recordConsent({ date })}
        />
        <Field
          label="Forma do consentimento"
          required
          value={consent.method}
          set={(method) => recordConsent({ method })}
        />
      </div>
    </>
  )
}

function ConsentForm({ child, save, close }: EditProps) {
  const [consent, set] = useState<Consent>(() => ({
    guardianId: primaryGuardian(child).id,
    date: today(),
    method: '',
  }))
  return (
    <Editor
      title="Registrar consentimento"
      action="Salvar consentimento"
      close={close}
      dirty={
        !!consent.method ||
        consent.guardianId !== primaryGuardian(child).id ||
        consent.date !== today()
      }
      submit={() =>
        save({
          ...child,
          consent: { ...consent, method: consent.method.trim() },
        })
      }
    >
      <p className="kids-help">
        <strong>{child.name}</strong> · Registro simulado. Campos com * são
        obrigatórios.
      </p>
      <ConsentFields
        child={child}
        consent={consent}
        recordConsent={(part) => set({ ...consent, ...part })}
      />
    </Editor>
  )
}

function Registration({
  child,
  close,
  save,
  create,
  blocker = '',
}: EditProps & { create: boolean; blocker?: string }) {
  const [draft, setDraft] = useState(child)
  const update = (part: Partial<Child>) => setDraft({ ...draft, ...part })
  const { guardians, consent } = draft
  const primary = primaryGuardian(draft)
  const [authorization, change] = useState(
    () => consent || { guardianId: primary.id, date: today(), method: '' },
  )
  function removeGuardian(id: string) {
    if (primary.id === id || consent?.guardianId === id) return
    const remaining = guardians.filter((g) => g.id !== id)
    if (authorization.guardianId === id)
      change({ guardianId: primary.id, date: today(), method: '' })
    update({ guardians: remaining })
  }
  const recordConsent = (part: Partial<typeof authorization>) => {
    const record = { ...authorization, ...part }
    change(record)
    update({ consent: record })
  }
  function submit() {
    save({
      ...draft,
      status: childStatus(draft),
      primaryGuardianId: primary.id,
      diagnosis: draft.diagnosis?.trim() ?? '',
      name: draft.name.trim(),
      school: draft.school.trim(),
      guardians: guardians.map((g) => ({
        ...g,
        name: g.name.trim(),
        relation: g.relation.trim(),
        phone: g.phone.trim(),
        email: g.email.trim(),
        notes: g.notes?.trim() ?? '',
      })),
      consent: consent ? { ...consent, method: consent.method.trim() } : null,
    })
  }
  return (
    <Editor
      title={create ? 'Cadastrar criança' : 'Editar ficha'}
      action={create ? 'Salvar ficha' : 'Salvar alterações'}
      dirty={JSON.stringify(draft) !== JSON.stringify(child)}
      close={close}
      submit={submit}
    >
      <p className="kids-help">
        Use somente dados fictícios. Campos com * são obrigatórios.
      </p>
      <div className="kids-pair">
        <Field
          label="Nome da criança"
          required
          value={draft.name}
          set={(name) => update({ name })}
        />
        <Field
          label="Nascimento"
          required
          value={draft.birth}
          set={(birth) => update({ birth })}
          type="date"
          max={today()}
        />
        <Field
          label="Escola"
          value={draft.school}
          set={(school) => update({ school })}
        />
        <label>
          Situação do atendimento
          <select
            value={childStatus(draft)}
            disabled={!!blocker}
            aria-describedby={blocker ? 'kids-blocker' : undefined}
            onChange={(e) =>
              update({ status: e.target.value as Child['status'] })
            }
          >
            {Object.entries(careLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>
      {blocker && (
        <p className="kids-help" id="kids-blocker">
          Para pausar ou dar alta, resolva as pendências. {blocker}
        </p>
      )}
      {!canAttend(draft) && (
        <p role="status" className="kids-alert">
          A pausa ou alta impede novos agendamentos e sessões e revoga os links
          da família. O histórico fica disponível para consulta.
        </p>
      )}
      <details className="kids-clinical" open={!create}>
        <summary>Dados clínicos e observações</summary>
        <div className="kids-pair">
          <Field
            label="Queixa principal"
            type="area"
            value={draft.complaint}
            set={(complaint) => update({ complaint })}
          />
          <Field
            label="Diagnóstico ou hipótese"
            type="area"
            limit={2000}
            value={draft.diagnosis || ''}
            set={(diagnosis) => update({ diagnosis })}
          />
        </div>
        <Field
          label="Observações internas"
          type="area"
          value={draft.notes}
          set={(notes) => update({ notes })}
        />
        <p className="kids-help">
          O diagnóstico ou hipótese só entra no relatório médico se você
          selecionar essa opção. As observações ficam na ficha.
        </p>
      </details>
      {guardians.map((g, i) => {
        const edit = (part: Partial<Guardian>) =>
          update({
            guardians: guardians.map((v) =>
              v.id === g.id ? { ...v, ...part } : v,
            ),
          })
        return (
          <fieldset key={g.id}>
            <legend>Responsável {i + 1}</legend>
            <label className="kids-check">
              <input
                type="radio"
                name="primary-guardian"
                value={g.id}
                checked={g.id === primary.id}
                onChange={() => {
                  update({ primaryGuardianId: g.id })
                  if (!consent && !authorization.method)
                    change({ ...authorization, guardianId: g.id })
                }}
              />
              Responsável principal
            </label>
            <div className="kids-pair">
              <Field
                label="Nome do responsável"
                required
                value={g.name}
                set={(name) => edit({ name })}
              />
              <Field
                label="Parentesco"
                required
                value={g.relation}
                set={(relation) => edit({ relation })}
              />
              <Field
                label="WhatsApp"
                value={g.phone}
                set={(phone) => edit({ phone })}
                type="tel"
              />
              <Field
                label="E-mail"
                value={g.email}
                set={(email) => edit({ email })}
                type="email"
              />
            </div>
            <details>
              <summary>
                Observações privadas{g.notes?.trim() ? ' · preenchidas' : ''}
              </summary>
              <Field
                label="Observações sobre o responsável"
                type="area"
                limit={500}
                value={g.notes ?? ''}
                set={(notes) => edit({ notes })}
              />
            </details>
            {guardians.length > 1 &&
              (consent?.guardianId === g.id ? (
                <p className="kids-help">
                  Este responsável está vinculado ao consentimento.
                </p>
              ) : primary.id === g.id ? (
                <p className="kids-help">
                  Para remover este contato, escolha outro responsável
                  principal.
                </p>
              ) : (
                <button
                  type="button"
                  className="kids-link"
                  onClick={() => removeGuardian(g.id)}
                >
                  <Trash2 size={15} />
                  Remover responsável {i + 1}
                </button>
              ))}
          </fieldset>
        )
      })}
      <button
        type="button"
        className="kids-btn"
        onClick={() => update({ guardians: [...guardians, newGuardian()] })}
      >
        <Plus size={17} />
        Adicionar responsável
      </button>
      <fieldset>
        <legend>Consentimento</legend>
        <p className="kids-help">
          O responsável pelo consentimento pode ser diferente do principal.
        </p>
        <label className="kids-check">
          <input
            type="checkbox"
            checked={!!consent}
            onChange={(e) =>
              update({ consent: e.target.checked ? authorization : null })
            }
          />
          Registrar consentimento simulado
        </label>
        {consent ? (
          <ConsentFields
            child={draft}
            consent={consent}
            recordConsent={recordConsent}
          />
        ) : child.consent ? (
          <p role="status" className="kids-alert">
            Retirar o consentimento bloqueia sessões e revoga os links da
            família.
          </p>
        ) : (
          <p className="kids-help">
            Sessões e atividades para a família ficam bloqueadas até o registro.
          </p>
        )}
      </fieldset>
    </Editor>
  )
}

function HistoryForm({ child, save, close }: EditProps) {
  const [history, set] = useState(child.history)
  const [complaint, setComplaint] = useState(child.complaint)
  const readOnly = !!child.archivedAt
  return (
    <Editor
      title="Anamnese"
      action={readOnly ? undefined : 'Salvar anamnese'}
      close={close}
      dirty={complaint !== child.complaint || history !== child.history}
      submit={
        readOnly ? undefined : () => save({ ...child, history, complaint })
      }
    >
      <p className="kids-help">
        <strong>{child.name}</strong> ·{' '}
        {readOnly
          ? 'Ficha arquivada. Somente leitura.'
          : 'Salve as seções preenchidas e complete as demais depois.'}
      </p>
      <Field
        label="Queixa principal"
        type="area"
        value={complaint}
        readOnly={readOnly}
        set={setComplaint}
      />
      <div className="kids-pair">
        {Object.entries(historySections).map(([key, label]) => (
          <Field
            key={key}
            label={label}
            type="area"
            value={history[key] || ''}
            readOnly={readOnly}
            set={(value) => set({ ...history, [key]: value })}
          />
        ))}
      </div>
    </Editor>
  )
}

function GoalForm({ child, save, close, goal }: EditProps & { goal?: Goal }) {
  const [draft, set] = useState<Goal>(
    () =>
      goal || {
        id: uid(),
        name: '',
        area: '',
        criterion: '',
        status: 'active',
      },
  )
  function submit() {
    const next = {
      ...draft,
      name: draft.name.trim(),
      area: draft.area.trim(),
      criterion: draft.criterion.trim(),
    }
    save({
      ...child,
      goals: goal
        ? child.goals.map((g) => (g.id === goal.id ? next : g))
        : [...child.goals, next],
    })
  }
  return (
    <Editor
      title={goal ? 'Editar meta' : 'Nova meta'}
      action="Salvar meta"
      close={close}
      submit={submit}
      dirty={
        goal
          ? draft !== goal
          : !!(
              draft.name ||
              draft.area ||
              draft.criterion ||
              draft.status !== 'active'
            )
      }
    >
      <p className="kids-help">
        <strong>{child.name}</strong> · Campos com * são obrigatórios.
      </p>
      <Field
        label="Descrição da meta"
        required
        value={draft.name}
        set={(name) => set({ ...draft, name })}
      />
      <Field
        label="Área"
        required
        value={draft.area}
        set={(area) => set({ ...draft, area })}
      />
      <Field
        label="Critério de alcance"
        type="area"
        value={draft.criterion}
        set={(criterion) => set({ ...draft, criterion })}
      />
      <label>
        Situação
        <select
          value={draft.status}
          onChange={(e) =>
            set({ ...draft, status: e.target.value as Goal['status'] })
          }
        >
          {Object.entries(statusLabels).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <p className="kids-help">
        Apenas metas ativas entram em novas sessões. As sessões anteriores
        mantêm o que foi registrado.
      </p>
    </Editor>
  )
}

function RecordAction({
  child,
  close,
  save,
  blocker,
  reactivate,
}: EditProps & { blocker: string; reactivate: boolean }) {
  const restore = !!child.archivedAt
  const archive = !reactivate && !restore
  const title = reactivate
    ? 'Reativar atendimento'
    : restore
      ? 'Restaurar ficha'
      : 'Arquivar ficha'
  const blocked = archive && !!blocker
  const confirm = () =>
    save(
      reactivate
        ? { ...child, status: 'active' }
        : { ...child, archivedAt: archive ? today() : null },
    )
  return (
    <Editor
      title={title}
      action={blocked ? undefined : title}
      dirty={false}
      close={close}
      submit={blocked ? undefined : confirm}
    >
      <strong>{child.name}</strong>
      {blocked ? (
        <p className="kids-alert" role="alert">
          {blocker}
        </p>
      ) : archive ? (
        <>
          <p>
            A ficha vai para Arquivadas. Você poderá consultar o histórico e os
            documentos ou restaurar a ficha a qualquer momento.
          </p>
          <p className="kids-alert">
            Os links da família serão revogados. Para compartilhar novamente,
            restaure a ficha e gere novos links.
          </p>
        </>
      ) : (
        <>
          {restore ? (
            <p>
              A ficha voltará à lista de crianças com a situação{' '}
              <strong>{careLabels[childStatus(child)]}</strong>.
            </p>
          ) : (
            <p>
              Você poderá voltar a agendar atendimentos para esta criança. Para
              iniciar a sessão, confira o consentimento e as metas ativas.
            </p>
          )}
          <p className="kids-help">
            Os links revogados continuarão indisponíveis.
          </p>
        </>
      )}
    </Editor>
  )
}

function ReadVisit({ visit, close }: { visit: Visit; close: () => void }) {
  const { rows, author, note } = visit.session
  const sections = [
    [
      'Metas',
      summary(
        visit.goals.map((g) => g.name),
        rows,
      ),
    ],
    ['Atividade', note.activity],
    ['Resposta da criança', note.observation],
    ['Orientações aos responsáveis', note.guidance],
    ['Próxima sessão', note.next],
  ]
  return (
    <Editor
      title={'Evolução de ' + prettyDate(visit.date)}
      close={close}
      dirty={false}
    >
      <p className="kids-help">
        Somente leitura
        {author && ' · ' + author.name + ' · CRFa ' + author.crfa}
      </p>
      {sections.map(
        ([label, text]) =>
          text && (
            <p className="kids-detail" key={label}>
              <strong>{label}</strong>
              {text}
            </p>
          ),
      )}
    </Editor>
  )
}

type Mode =
  | 'register'
  | 'consent'
  | 'history'
  | 'goal'
  | 'archive'
  | 'reactivate'
  | null

function ChildRecord({
  child,
  data,
  select,
  schedule,
  start,
  resume,
  links = [],
  openFamily,
  finance,
  reports,
  save,
}: ChildrenProps & { child: Child }) {
  const [mode, edit] = useState<Mode>(null)
  const [goal, chooseGoal] = useState<Goal>()
  const [reading, read] = useState<Visit>()
  const props = {
    child,
    close: () => edit(null),
    save: (c: Child) => {
      save(c)
      edit(null)
    },
  }
  const active = child.goals.filter((g) => g.status === 'active').length
  const consenter = child.guardians.find(
    (g) => g.id === child.consent?.guardianId,
  )
  const attending = canAttend(child)
  const archived = !!child.archivedAt
  const status = childStatus(child)
  const blocker = archiveBlocker(data, child)
  const primary = primaryGuardian(child)
  const consented = !!child.consent && !!consenter
  const ready = attending && consented
  const visits = data.visits
    .filter((v) => v.childId === child.id)
    .reverse()
    .sort((a, b) => b.date.localeCompare(a.date))
  const pending = visits.find((v) => !v.session.closed)
  const date = today()
  const inProgress = new Set(visits.map((v) => v.appointmentId))
  const appointments = data.appointments
    .filter(
      (a) =>
        a.childId === child.id &&
        a.status === 'scheduled' &&
        a.date >= date &&
        !inProgress.has(a.id),
    )
    .sort(orderByDate)
  const historyCount =
    Object.keys(historySections).filter((k) => child.history[k]?.trim())
      .length + Number(!!child.complaint.trim())
  const add = () => {
    chooseGoal(undefined)
    edit('goal')
  }
  return (
    <section className="kids">
      <div className="kids-line">
        <button className="kids-link" onClick={() => select(null)}>
          <ArrowLeft size={17} />
          Crianças
        </button>
        {!archived && (
          <div className="kids-group kids-actions">
            <button className="kids-link" onClick={() => edit('archive')}>
              <Archive size={16} /> Arquivar ficha
            </button>
            <button className="kids-btn" onClick={() => edit('register')}>
              <Pencil size={16} />
              Editar ficha
            </button>
          </div>
        )}
      </div>
      <div className="kids-line kids-person">
        <div className="kids-group">
          <span className="kids-monogram">{initials(child.name)}</span>
          <div>
            <h1>{child.name}</h1>
            <p>
              {age(child.birth)} · {prettyDate(child.birth)}
              {' · '}
              {archived
                ? 'Situação anterior · ' + careLabels[status]
                : careLabels[status]}
              {child.createdAt &&
                ' · Cadastro em ' + prettyDate(child.createdAt)}
            </p>
          </div>
        </div>
        {attending && (
          <div className="kids-group">
            <button className="kids-btn" onClick={() => schedule(child.id)}>
              <CalendarPlus size={17} />
              Agendar
            </button>
            <button
              className="kids-btn kids-dark"
              disabled={!ready || (!active && !pending)}
              onClick={() => (pending ? resume(pending.id) : start(child.id))}
            >
              <Play size={16} />
              {pending ? 'Retomar sessão' : 'Iniciar sessão'}
            </button>
          </div>
        )}
      </div>
      {!attending ? (
        <div className="kids-line kids-alert">
          <div>
            <strong>
              {child.archivedAt
                ? 'Arquivada em ' + prettyDate(child.archivedAt)
                : status === 'paused'
                  ? 'Atendimento em pausa'
                  : 'Alta registrada'}
            </strong>
            <p>
              Agendamentos, sessões e novos links da família estão bloqueados. O
              histórico permanece disponível.
            </p>
          </div>
          <button
            className="kids-btn"
            onClick={() => edit(archived ? 'archive' : 'reactivate')}
          >
            {archived ? <ArchiveRestore size={17} /> : <Play size={16} />}
            {archived ? 'Restaurar ficha' : 'Reativar atendimento'}
          </button>
        </div>
      ) : (
        !consented && (
          <div className="kids-line kids-alert">
            <div className="kids-group">
              <CircleAlert size={20} />
              <div>
                <strong>Consentimento pendente</strong>
                <p>
                  Registre o consentimento para liberar a sessão e a atividade
                  da família.
                </p>
              </div>
            </div>
            <button className="kids-btn" onClick={() => edit('consent')}>
              Registrar consentimento
            </button>
          </div>
        )
      )}
      <div className="kids-layout">
        <div className="kids-stack">
          <section className="kids-card">
            <div className="kids-line">
              <h2>Metas</h2>
              {!archived && (
                <button className="kids-btn" onClick={add}>
                  <Plus size={16} />
                  Nova meta
                </button>
              )}
            </div>
            {!active && attending && (
              <p className="kids-help">
                {child.goals.length
                  ? 'Ative ou crie uma meta para começar uma nova sessão.'
                  : 'Crie a primeira meta para registrar tentativas durante a sessão.'}
              </p>
            )}
            {!child.goals.length && !attending && (
              <p className="kids-help">Nenhuma meta registrada.</p>
            )}
            {child.goals.map((g) => (
              <button
                key={g.id}
                className="kids-row"
                disabled={archived}
                onClick={() => {
                  chooseGoal(g)
                  edit('goal')
                }}
              >
                <span>
                  <strong>{g.name}</strong>
                  <small>
                    {g.area}
                    {g.criterion && ' · ' + g.criterion}
                  </small>
                </span>
                <span
                  className={
                    'kids-label ' + (g.status === 'active' ? '' : 'kids-muted')
                  }
                >
                  {statusLabels[g.status]}
                </span>
                {!archived && <Pencil size={16} />}
              </button>
            ))}
          </section>
          <GoalProgress key={child.id} data={data} child={child} />
          <section className="kids-card">
            <h2>Sessões</h2>
            {!visits.length && (
              <p className="kids-help">Nenhuma sessão iniciada.</p>
            )}
            {visits.map((v) => {
              const n = v.session.rows.reduce((sum, row) => sum + total(row), 0)
              const done = !!v.session.closed
              const responses = visitFeedback(v, links)
              const current = activeAccesses(links, v.id)
              const local =
                v.family.shared &&
                !v.family.revoked &&
                (v.family.expires ?? 0) > Date.now()
                  ? (v.family.recipients ?? [v.family]).filter(
                      (r) => !r.revoked,
                    )
                  : []
              const live = [...current, ...local]
              const pending = live.filter((r) => r.response === null).length
              return (
                <div key={v.id} className="kids-visit">
                  <button
                    className="kids-row"
                    disabled={!ready && !done}
                    onClick={() => (ready ? resume(v.id) : read(v))}
                  >
                    <span>
                      <strong>{prettyDate(v.date)}</strong>
                      <small>
                        {n === 1 ? '1 tentativa' : n + ' tentativas'}
                        {!ready && done && ' · Consultar evolução'}
                      </small>
                    </span>
                    <span
                      className={'kids-label' + (done ? '' : ' kids-attention')}
                    >
                      {done ? 'Finalizada' : 'Em andamento'}
                    </span>
                    <ArrowUpRight size={18} />
                  </button>
                  {ready && openFamily && (
                    <button
                      className="kids-house"
                      onClick={() => openFamily(v.id)}
                    >
                      <Home size={16} />
                      Atividade para casa
                      {live.length > 1
                        ? ' · ' +
                          (live.length - pending) +
                          ' de ' +
                          live.length +
                          ' confirmações'
                        : pending
                          ? ' · Aguardando retorno'
                          : ''}
                      <ArrowUpRight size={16} />
                    </button>
                  )}
                  {responses.map((r, i) => (
                    <p className="kids-reply" key={i}>
                      <strong>{r.guardianName ?? 'Família'} · Fizemos</strong> ·{' '}
                      {r.title}
                      {r.comment && <small>{r.comment}</small>}
                    </p>
                  ))}
                </div>
              )
            })}
          </section>
        </div>
        <aside className="kids-stack">
          <section className="kids-overview">
            {attending && (
              <div>
                <h2>
                  {appointments[0]?.date === date
                    ? 'Horário de hoje'
                    : 'Próximo horário'}
                </h2>
                {appointments[0] ? (
                  <p className="kids-next">
                    {prettyDate(appointments[0].date)} · {appointments[0].time}
                    {appointments[0].replacementFor && <small>Reposição</small>}
                  </p>
                ) : (
                  <p>Sem horário agendado</p>
                )}
              </div>
            )}
            <div>
              <h2>Responsáveis</h2>
              {child.guardians.map((g) => (
                <p key={g.id}>
                  <strong>{g.name}</strong> · {g.relation}
                  {g.id === primary.id && (
                    <span className="kids-primary">Principal</span>
                  )}
                  {g.phone && <small>{g.phone}</small>}
                  {g.email && <small>{g.email}</small>}
                  {g.notes && (
                    <small className="kids-contact-note">
                      <strong>Observações privadas</strong> · {g.notes}
                    </small>
                  )}
                </p>
              ))}
            </div>
            {consented && child.consent && (
              <div>
                <strong className="kids-group">
                  <Check size={16} />
                  Consentimento registrado
                </strong>
                <p>
                  {consenter?.name} · {prettyDate(child.consent.date)}
                </p>
                <small>{child.consent.method}</small>
              </div>
            )}
            {!consented && !attending && <div>Consentimento pendente</div>}
          </section>
          {(reports || finance) && (
            <section className="kids-card">
              {reports && (
                <button className="kids-row" onClick={() => reports(child.id)}>
                  <ChartNoAxesCombined size={20} />
                  <span>
                    <strong>Relatórios</strong>
                    <small>
                      Versões emitidas ·{' '}
                      {data.reports?.filter((r) => r.childId === child.id)
                        .length ?? 0}
                    </small>
                  </span>
                  <ChevronRight size={18} />
                </button>
              )}
              {finance && (
                <button className="kids-row" onClick={() => finance(child.id)}>
                  <Wallet size={20} />
                  <span>
                    <strong>Financeiro</strong>
                    <small>
                      Sessões sem vínculo ·{' '}
                      {
                        uncovered(data).filter((v) => v.childId === child.id)
                          .length
                      }
                    </small>
                  </span>
                  <ChevronRight size={18} />
                </button>
              )}
            </section>
          )}
          <section className="kids-card">
            <button className="kids-row" onClick={() => edit('history')}>
              <FileText size={20} />
              <span>
                <strong>Anamnese</strong>
                <small>
                  {historyCount} de {Object.keys(historySections).length + 1}{' '}
                  seções preenchidas
                </small>
              </span>
              <ChevronRight size={18} />
            </button>
            {child.school && (
              <p className="kids-detail">
                <strong>Escola</strong>
                {child.school}
              </p>
            )}
            {child.complaint && (
              <p className="kids-detail">
                <strong>Queixa principal</strong>
                {child.complaint}
              </p>
            )}
            {child.diagnosis && (
              <p className="kids-detail">
                <strong>Diagnóstico ou hipótese</strong>
                {child.diagnosis}
              </p>
            )}
            {child.notes && (
              <p className="kids-detail">
                <strong>Observações internas</strong>
                {child.notes}
              </p>
            )}
          </section>
        </aside>
      </div>
      {mode === 'register' && (
        <Registration {...props} create={false} blocker={blocker} />
      )}
      {(mode === 'archive' || mode === 'reactivate') && (
        <RecordAction
          {...props}
          reactivate={mode === 'reactivate'}
          blocker={blocker}
        />
      )}
      {reading && <ReadVisit visit={reading} close={() => read(undefined)} />}
      {mode === 'consent' && <ConsentForm {...props} />}
      {mode === 'history' && <HistoryForm {...props} />}
      {mode === 'goal' && <GoalForm {...props} goal={goal} />}
    </section>
  )
}

export default function Children(props: ChildrenProps) {
  const child = props.data.children.find((c) => c.id === props.childId)
  const [blank] = useState(emptyChild)
  if (child && !props.create)
    return <ChildRecord {...props} key={child.id} child={child} />
  return (
    <>
      <Directory {...props} />
      {props.create && (
        <Registration
          create
          child={blank}
          close={() => props.select(null)}
          save={props.save}
        />
      )}
    </>
  )
}
