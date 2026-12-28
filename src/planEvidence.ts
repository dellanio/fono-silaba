import type { CarePlan } from './carePlans.ts'
import type { Clinic } from './clinic.ts'
import { goalHistory, inPeriod, type ProgressPoint } from './progress.ts'

function summarize(points: ProgressPoint[]) {
  if (!points.length) return null
  const first = points[0].independent
  const last = points[points.length - 1].independent
  // A variação usa os mesmos percentuais exibidos em Evolução por meta.
  const change = points.length > 1 ? { first, last, delta: last - first } : null
  const totals = { attempts: 0, independent: 0, supported: 0, errors: 0 }
  for (const point of points) {
    totals.attempts += point.attempts
    totals.independent += point.independentCount
    totals.supported += point.supportedCount
    totals.errors += point.errors
  }
  return { sessions: points.length, ...totals, change }
}

export function planEvidence(data: Clinic, plan: CarePlan, end: string) {
  const child = data.children.find((c) => c.id === plan.childId)
  const history = child ? goalHistory(data, child) : []
  const byGoal = new Map(history.map((item) => [item.id, item.points]))
  return plan.goals.map(({ goalId, name }) => ({
    goalId,
    name,
    result: summarize(inPeriod(byGoal.get(goalId) ?? [], plan.recordedOn, end)),
  }))
}
