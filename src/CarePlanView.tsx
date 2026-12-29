import { useState } from 'react'
import {
  ArrowLeft,
  CalendarClock,
  Check,
  Download,
  GraduationCap,
  House,
  NotebookTabs,
  Pencil,
  Plus,
  Sprout,
  Target,
  Signature,
} from 'lucide-react'
import type { DocumentRequest } from './filenames'
import {
  addDays,
  canAttend,
  prettyDate,
  today,
  type Child,
  type Clinic,
} from './clinic'
import { makeCarePlan, plansFor, type CarePlan } from './carePlans'
import PlanEvidence from './PlanEvidence.tsx'
import Editor from './RecordEditor'
import './sign-actions.css'

type Context = { data: Clinic; child: Child; save: (plan: CarePlan) => void }

export function PlanEditor({
  data,
  child,
  previous,
  close,
  save,
}: Context & {
  previous?: CarePlan
  close: () => void
}) {
  const active = child.goals.filter((g) => g.status === 'active')
  const oldGoals = new Map(previous?.goals.map((g) => [g.goalId, g]))
  const [dirty, changed] = useState(false)
  const [reviewed, markReviewed] = useState(false)
  const markChanged = () => {
    changed(true)
    markReviewed(false)
  }
  const [priority, setPriority] = useState(previous?.priority ?? '')
  const [reflection, setReflection] = useState('')
  const [family, setFamily] = useState(previous?.family ?? '')
  const [school, setSchool] = useState(previous?.school ?? '')
  const [reviewOn, setReview] = useState('')
  const [choices, choose] = useState(() =>
    active.map((goal) => {
      const old = oldGoals.get(goal.id)
      const renamed = old && (goal.name !== old.name || goal.area !== old.area)
      return {
        goal,
        included: !!old && !renamed,
        strategy: renamed ? '' : (old?.strategy ?? ''),
      }
    }),
  )
  const count = choices.filter((c) => c.included).length
  const removed = previous?.goals.filter(
    (old) =>
      !active.some(
        (g) =>
          g.id === old.goalId && g.name === old.name && g.area === old.area,
      ),
  )
  const day = today()
  const submit = () => {
    save(
      makeCarePlan(data, {
        childId: child.id,
        priority,
        reflection,
        family,
        school,
        reviewOn,
        goals: choices
          .filter((c) => c.included)
          .map((c) => ({ goalId: c.goal.id, strategy: c.strategy })),
      }),
    )
  }
  return (
    <Editor
      title={previous ? 'Revisar plano' : 'Criar plano individual'}
      action={
        previous
          ? 'Registrar versão ' + (previous.version + 1)
          : 'Registrar plano'
      }
      submit={submit}
      close={close}
      dirty={dirty}
      discardText="Descartar as alterações do plano?"
    >
      <div
        className="cp-form"
        onChange={(event) => {
          if (
            !(
              event.target instanceof HTMLInputElement &&
              event.target.name === 'confirmPlan'
            )
          )
            markChanged()
        }}
      >
        <p className="cp-child">
          <NotebookTabs size={19} />
          <strong>{child.name}</strong> · {prettyDate(day)}
        </p>
        {previous && (
          <>
            <PlanEvidence data={data} plan={previous} end={day} />
            <label>
              Balanço do período
              <textarea
                value={reflection}
                onChange={(e) => setReflection(e.target.value)}
                maxLength={800}
                rows={3}
                required
                placeholder="O que mudou? O que vale manter ou ajustar?"
              />
            </label>
          </>
        )}
        <label>
          Prioridade do plano
          <textarea
            value={priority}
            onChange={(e) => setPriority(e.target.value)}
            maxLength={600}
            required
            rows={3}
            placeholder="O que a criança vai praticar no dia a dia?"
          />
        </label>
        <fieldset>
          <legend>Metas e estratégias</legend>
          <p className="kids-help">
            Selecione as metas deste ciclo e descreva como trabalhar cada uma.
          </p>
          {removed && removed.length > 0 && (
            <p className="cp-note">
              Metas alteradas ou inativas ficaram na versão anterior. Confira a
              seleção para este ciclo.
            </p>
          )}
          {choices.map((item, i) => {
            const { goal, included, strategy } = item
            const patch = (change: Partial<typeof item>) =>
              choose((rows) =>
                rows.map((r, j) => (i === j ? { ...r, ...change } : r)),
              )
            return (
              <div
                className={'cp-option' + (included ? ' cp-selected' : '')}
                key={goal.id}
              >
                <label className="kids-check">
                  <input
                    type="checkbox"
                    checked={included}
                    onChange={(e) => patch({ included: e.target.checked })}
                  />
                  <span>
                    {goal.name}
                    <small>
                      {goal.area}
                      {goal.criterion && ' · ' + goal.criterion}
                    </small>
                  </span>
                </label>
                {included && (
                  <label>
                    Estratégia para {goal.name}
                    <textarea
                      placeholder="Descreva a atividade e os apoios previstos."
                      rows={3}
                      value={strategy}
                      onChange={(e) => patch({ strategy: e.target.value })}
                      maxLength={500}
                      required
                    />
                  </label>
                )}
              </div>
            )
          })}
          <p className="kids-help" aria-live="polite">
            {count === 1 ? '1 meta selecionada' : count + ' metas selecionadas'}
          </p>
        </fieldset>
        <fieldset>
          <legend>Orientações opcionais</legend>
          <label>
            Para a família
            <textarea
              rows={2}
              maxLength={600}
              value={family}
              onChange={(e) => setFamily(e.target.value)}
              placeholder="Como participar em casa?"
            />
          </label>
          <label>
            Para a escola
            <textarea
              rows={2}
              maxLength={600}
              value={school}
              onChange={(e) => setSchool(e.target.value)}
              placeholder="Como apoiar a criança na rotina escolar?"
            />
          </label>
        </fieldset>
        <fieldset>
          <legend>Próxima revisão</legend>
          <label>
            Data da revisão
            <input
              type="date"
              min={addDays(day, 1)}
              max="9999-12-31"
              required
              value={reviewOn}
              onChange={(e) => setReview(e.target.value)}
            />
          </label>
          <div className="cp-dates">
            {[30, 60, 90].map((days) => (
              <button
                key={days}
                type="button"
                className="kids-btn"
                aria-pressed={reviewOn === addDays(day, days)}
                onClick={() => {
                  setReview(addDays(day, days))
                  markChanged()
                }}
              >
                Em {days} dias
              </button>
            ))}
          </div>
          <p className="kids-help">
            O lembrete aparece em Hoje sete dias antes da revisão.
          </p>
        </fieldset>
        <label className="kids-check cp-confirm">
          <input
            name="confirmPlan"
            type="checkbox"
            checked={reviewed}
            onChange={(event) => markReviewed(event.target.checked)}
            required
          />
          <span>
            Conferi o plano. O texto ficará no histórico e no PDF desta versão.
            Alterações futuras geram outra versão.
          </span>
        </label>
      </div>
    </Editor>
  )
}

function Guidance({ plan }: { plan: CarePlan }) {
  return (
    <section className="kids-card cp-guidance">
      <h2>Orientações</h2>
      {plan.family && (
        <div>
          <h3>
            <House size={18} />
            Em casa
          </h3>
          <p>{plan.family}</p>
        </div>
      )}
      {plan.school && (
        <div>
          <h3>
            <GraduationCap size={20} />
            Na escola
          </h3>
          <p>{plan.school}</p>
        </div>
      )}
      <small>
        As orientações ficam no plano e no PDF. O portal da família recebe
        apenas a atividade compartilhada.
      </small>
    </section>
  )
}

function StrategyList({ plan }: { plan: CarePlan }) {
  return (
    <section className="kids-card cp-strategies">
      <h2>Metas e estratégias</h2>
      <ol>
        {plan.goals.map((goal, i) => (
          <li key={goal.goalId}>
            <span aria-hidden="true">{i + 1}</span>
            <div>
              <h3>{goal.name}</h3>
              <small>
                {goal.area}
                {goal.criterion && ' · ' + goal.criterion}
              </small>
              <p>{goal.strategy}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  )
}

type Props = Context & {
  back: () => void
  busy: boolean
  download: (plan: CarePlan) => void
  sign?: (item: DocumentRequest) => void
}
export default function CarePlanView({
  data,
  child,
  back,
  busy,
  download,
  sign,
  save,
}: Props) {
  const versions = plansFor(data, child.id)
  const latest = versions[0]
  const [selected, pick] = useState('')
  const [editing, edit] = useState(!latest && !busy)
  const [recorded, confirm] = useState(false)
  const plan = versions.find((p) => p.id === selected) ?? latest
  const current = latest === plan
  const now = today()
  const reason = !canAttend(child)
    ? 'Reative o atendimento na ficha para registrar um plano.'
    : !child.consent
      ? 'Registre o consentimento na ficha para criar uma versão.'
      : !child.goals.some((g) => g.status === 'active')
        ? 'Inclua pelo menos uma meta ativa na ficha para registrar um plano.'
        : ''
  const record = (next: CarePlan) => {
    save(next)
    pick('')
    edit(false)
    confirm(true)
    window.scrollTo(0, 0)
  }
  const start = (
    <button
      className="kids-btn kids-dark"
      disabled={busy}
      onClick={() => edit(true)}
    >
      {plan ? (
        <>
          <Pencil size={16} /> Revisar plano
        </>
      ) : (
        <>
          <Plus size={18} /> Criar plano
        </>
      )}
    </button>
  )
  return (
    <section className="kids cp-view">
      <div className="kids-line">
        <button className="kids-link" onClick={back}>
          <ArrowLeft size={17} /> Ficha de {child.name}
        </button>
        {versions.length > 1 && (
          <label className="cp-history">
            Histórico
            <select
              value={plan.id}
              onChange={(e) => {
                pick(e.target.value)
                confirm(false)
              }}
            >
              {versions.map((p) => (
                <option key={p.id} value={p.id}>
                  Versão {p.version} · {prettyDate(p.recordedOn)}
                  {p === latest ? ' · Atual' : ''}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <div className="kids-line cp-heading">
        <h1>Plano individual</h1>
        {plan && (
          <div className="kids-group">
            <button
              className="kids-btn"
              disabled={busy}
              onClick={() => download(plan)}
            >
              <Download size={17} />
              Baixar PDF
            </button>
            {sign && (
              <button
                type="button"
                className="kids-btn sign-action"
                aria-label={`Assinatura do plano individual · versão ${plan.version}`}
                aria-haspopup="dialog"
                disabled={busy}
                onClick={() => sign(plan)}
              >
                <Signature size={17} aria-hidden="true" />
                Assinatura
              </button>
            )}
            {!current ? (
              <button className="kids-btn kids-dark" onClick={() => pick('')}>
                Ver versão atual
              </button>
            ) : (
              !reason && start
            )}
          </div>
        )}
      </div>
      {recorded && !busy && (
        <p className="cp-message" role="status">
          <Check size={18} />
          Versão {plan.version} registrada.
        </p>
      )}
      {reason && <p className="cp-note">{reason}</p>}
      {!plan ? (
        <div className="kids-card kids-blank">
          <span className="cp-icon">
            <Sprout size={30} />
          </span>
          <h2>Primeiro plano de {child.name}</h2>
          <p>
            Escolha entre as metas ativas da ficha, descreva as estratégias e
            defina uma data para rever o progresso.
          </p>
          {!reason && start}
        </div>
      ) : (
        <>
          <section className="cp-banner">
            <div>
              <div className="cp-kicker">
                <Target size={18} />
                Prioridade · Versão {plan.version}
                {!current && ' · Histórico'}
              </div>
              <h2>{plan.priority}</h2>
            </div>
            <div className="cp-date">
              <CalendarClock size={24} />
              <div>
                <span>
                  {!current
                    ? 'Revisão prevista'
                    : plan.reviewOn < now
                      ? 'Revisão em atraso'
                      : plan.reviewOn === now
                        ? 'Revisão hoje'
                        : 'Próxima revisão'}
                </span>
                <strong>{prettyDate(plan.reviewOn)}</strong>
              </div>
            </div>
          </section>
          <div className="kids-layout">
            <div className="kids-stack">
              {plan.reflection && (
                <section className="kids-card">
                  <h2>Balanço do período</h2>
                  <p>{plan.reflection}</p>
                </section>
              )}
              <StrategyList plan={plan} />
              {current && (
                <section className="kids-card">
                  <PlanEvidence data={data} plan={plan} end={now} />
                </section>
              )}
            </div>
            <aside className="kids-stack">
              {(plan.family || plan.school) && <Guidance plan={plan} />}
              <section className="kids-card cp-info">
                <h2>Registro do plano</h2>
                <strong>{plan.childName}</strong>
                {plan.schoolName && <small>{plan.schoolName}</small>}
                <hr />
                <strong>{plan.professional}</strong>
                <small>
                  CRFa {plan.crfa} · {plan.office}
                </small>
                <small>Registrado em {prettyDate(plan.recordedOn)}</small>
              </section>
            </aside>
          </div>
        </>
      )}
      {editing && !reason && (
        <PlanEditor
          data={data}
          child={child}
          previous={latest}
          save={record}
          close={latest ? () => edit(false) : back}
        />
      )}
    </section>
  )
}
