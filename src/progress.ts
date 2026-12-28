import type { Appointment, Child, Clinic, Visit } from './clinic.ts'
import { total } from './domain.ts'

export type ProgressPoint = {
  visitId: string
  date: string
  attempts: number
  errors: number
  independentCount: number
  supportedCount: number
  independent: number
  supported: number
}
type Series = { id: string; name: string; points: ProgressPoint[] }

const hour = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

// A data já é um dia civil de São Paulo. A primeira finalização ordena
// atendimentos avulsos do mesmo dia mesmo após uma correção.
export function orderedVisits(visits: Visit[], slots: Appointment[]) {
  const time = new Map(slots.map((a) => [a.id, a.time]))
  const originalClose = (v: Visit) =>
    v.session.versions[0]?.closed ?? v.session.closed!
  const clock = (v: Visit) =>
    time.get(v.appointmentId ?? '') ?? hour.format(originalClose(v))
  return visits
    .filter((v) => v.session.closed !== null)
    .sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        clock(a).localeCompare(clock(b)) ||
        originalClose(a) - originalClose(b),
    )
}

export function goalHistory(data: Clinic, child: Child) {
  const series = new Map<string, Series>()
  for (const { id, name } of child.goals)
    series.set(id, { id, name, points: [] })

  const belongs = (x: { childId: string }) => x.childId === child.id
  const visits = orderedVisits(
    data.visits.filter(belongs),
    data.appointments.filter(belongs),
  )
  for (const visit of visits) {
    visit.goals.forEach(({ id, name }, index) => {
      const row = visit.session.rows[index]
      const attempts = total(row)
      if (!attempts) return
      // A linha é da meta na posição salva na sessão, não da ficha atual.
      const goal = series.get(id) ?? { id, name, points: [] }
      if (!series.has(id)) series.set(id, goal)
      const [independentCount, supportedCount, errors] = row
      goal.points.push({
        visitId: visit.id,
        date: visit.date,
        attempts,
        errors,
        independentCount,
        supportedCount,
        independent: Math.round((independentCount * 100) / attempts),
        supported: Math.round((supportedCount * 100) / attempts),
      })
    })
  }
  return [...series.values()]
}

export function inPeriod(points: ProgressPoint[], start: string, end: string) {
  return points.filter(
    (p) => (!start || p.date >= start) && (!end || p.date <= end),
  )
}
