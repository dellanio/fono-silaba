import {
  addDays,
  sameRecord,
  today,
  uid,
  validClinicDate,
  type Clinic,
} from './clinic.ts'
import { canAttend } from './registration.ts'

export type CarePlanInput = {
  childId: string
  reviewOn: string
  priority: string
  goals: { goalId: string; strategy: string }[]
  family: string
  school: string
  reflection: string
}

export type CarePlan = Omit<CarePlanInput, 'goals'> & {
  id: string
  version: number
  recordedOn: string
  childName: string
  schoolName: string
  professional: string
  crfa: string
  office: string
  goals: {
    goalId: string
    strategy: string
    name: string
    area: string
    criterion: string
  }[]
}

export function plansFor(data: Clinic, childId: string): CarePlan[] {
  return (data.carePlans ?? []).filter((p) => p.childId === childId).reverse()
}

export function upcomingReviews(data: Clinic, day = today()): CarePlan[] {
  const end = addDays(day, 7)
  const latest = new Map<string, CarePlan>()
  for (const plan of data.carePlans ?? []) latest.set(plan.childId, plan)
  const due: CarePlan[] = []
  for (const child of data.children) {
    const plan = latest.get(child.id)
    if (plan && plan.reviewOn <= end && child.consent && canAttend(child))
      due.push(plan)
  }
  return due.sort((a, b) => a.reviewOn.localeCompare(b.reviewOn))
}

function text(value: string, label: string, max: number, required = false) {
  if (
    typeof value !== 'string' ||
    value.includes('\0') ||
    value.length > max ||
    (required && !value.trim())
  )
    throw Error(`Confira ${label}. Use até ${max} caracteres.`)
  return value.trim()
}

function fields(input: CarePlanInput, day: string, version: number) {
  if (
    !validClinicDate(day) ||
    !validClinicDate(input.reviewOn) ||
    input.reviewOn <= day
  )
    throw Error('Escolha uma data de revisão depois do registro do plano.')
  if (!Array.isArray(input.goals) || !input.goals.length)
    throw Error('Selecione pelo menos uma meta ativa.')
  const seen = new Set<string>()
  const goals = input.goals.map((item) => {
    if (!item || typeof item.goalId !== 'string' || seen.has(item.goalId))
      throw Error('Confira as metas selecionadas e evite repetições.')
    seen.add(item.goalId)
    return {
      goalId: item.goalId,
      strategy: text(item.strategy, 'a estratégia de cada meta', 500, true),
    }
  })
  const reflection = text(
    input.reflection,
    'o balanço da revisão',
    800,
    version > 1,
  )
  if (version === 1 && reflection)
    throw Error('O balanço se aplica a partir da primeira revisão.')
  return {
    childId: input.childId,
    reviewOn: input.reviewOn,
    priority: text(input.priority, 'a prioridade do plano', 600, true),
    goals,
    family: text(input.family, 'a orientação à família', 600),
    school: text(input.school, 'a orientação à escola', 600),
    reflection,
  }
}

function snapshot(
  data: Clinic,
  input: CarePlanInput,
  day: string,
  id: string,
): CarePlan {
  const child = data.children.find((c) => c.id === input.childId)
  if (!child || !canAttend(child))
    throw Error('Escolha uma ficha ativa para registrar o plano.')
  if (!child.consent)
    throw Error('Registre o consentimento na ficha antes de criar o plano.')
  const last = plansFor(data, child.id)[0]
  if (last && day < last.recordedOn)
    throw Error('Confira a data da última versão do plano.')
  const version = (last?.version ?? 0) + 1
  const selected = fields(input, day, version)
  const active = new Map(
    child.goals.filter((g) => g.status === 'active').map((g) => [g.id, g]),
  )
  return {
    ...selected,
    id,
    version,
    recordedOn: day,
    childName: child.name,
    schoolName: child.school,
    professional: data.profile.name,
    crfa: data.profile.crfa,
    office: data.profile.office,
    goals: selected.goals.map((item) => {
      const goal = active.get(item.goalId)
      if (!goal) throw Error('Use apenas metas ativas da ficha desta criança.')
      const { name, area, criterion } = goal
      return { ...item, name, area, criterion }
    }),
  }
}

export function makeCarePlan(
  data: Clinic,
  input: CarePlanInput,
  day = today(),
): CarePlan {
  return snapshot(data, input, day, uid())
}

function validId(id: string) {
  return typeof id === 'string' && /^[\w-]{1,64}$/.test(id)
}

// Ao restaurar uma cópia não podemos comparar nomes, escola ou metas antigos
// com o cadastro de hoje. A sequência e os campos continuam verificáveis.
function validateHistory(data: Clinic, plans: CarePlan[]) {
  const children = new Set(data.children.map((child) => child.id))
  const ids = new Set<string>()
  const latest = new Map<string, CarePlan>()
  const now = today()
  for (const plan of plans) {
    const last = latest.get(plan?.childId)
    if (
      !plan ||
      !validId(plan.id) ||
      ids.has(plan.id) ||
      !children.has(plan.childId) ||
      plan.version !== (last?.version ?? 0) + 1 ||
      plan.recordedOn > now ||
      (last && plan.recordedOn < last.recordedOn)
    )
      throw Error('Confira o histórico de versões do plano.')
    fields(plan, plan.recordedOn, plan.version)
    for (const value of [
      plan.childName,
      plan.professional,
      plan.crfa,
      plan.office,
    ])
      text(value, 'a identificação do plano', 150, true)
    text(plan.schoolName, 'o nome da escola', 150)
    for (const goal of plan.goals) {
      if (!validId(goal.goalId)) throw Error('Confira a identificação da meta.')
      text(goal.name, 'a descrição da meta', 150, true)
      text(goal.area, 'a área da meta', 150, true)
      text(goal.criterion, 'o critério da meta', 1800)
    }
    latest.set(plan.childId, plan)
    ids.add(plan.id)
  }
}

export function validateCarePlans(data: Clinic, previous?: Clinic) {
  const plans = data.carePlans === undefined ? [] : data.carePlans
  if (!Array.isArray(plans)) throw Error('Confira a lista de planos.')
  if (!previous || previous === data) return validateHistory(data, plans)

  const prior = previous.carePlans ?? []
  if (
    plans.length < prior.length ||
    plans.length > prior.length + 1 ||
    prior.some((item, index) => !sameRecord(item, plans[index]))
  )
    throw Error('Preserve o histórico dos planos. Registre uma nova versão.')
  if (plans.length === prior.length) return

  const item = plans[prior.length]
  if (!item || !validId(item.id) || prior.some((p) => p.id === item.id))
    throw Error('Confira o identificador do plano.')
  const expected = snapshot(
    { ...data, carePlans: prior },
    item,
    today(),
    item.id,
  )
  if (!sameRecord(item, expected))
    throw Error(
      'O plano diverge da ficha ou da data de hoje. Revise a nova versão.',
    )
}
