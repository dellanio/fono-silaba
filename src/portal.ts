import type { Clinic, Visit } from './clinic.ts'
import { forFamily, type Activity } from './domain.ts'

export const summaryLimit = 700
export type SharedTask = Activity & { summary?: string }

export function validSummary(text: unknown): text is string {
  return (
    typeof text === 'string' &&
    text.length <= summaryLimit &&
    text.trim() !== '' &&
    !text.includes('\0')
  )
}

// O rascunho fica só no editor até a revisão. Não inferir resultados de
// contagens nem aproveitar observações clínicas, histórico ou próximos passos.
export function summaryDraft(visit: Visit): string | undefined {
  if (!visit.session.closed) return
  const { activity, guidance } = visit.session.note
  const day = visit.date.split('-').reverse().join('/')
  const lines = []
  if (activity.trim())
    lines.push('Atividade de ' + day + ' — ' + activity.trim())
  if (guidance.trim()) lines.push('Para fazer em casa — ' + guidance.trim())
  const draft = lines.join('\n\n')
  return validSummary(draft) ? draft : ''
}

// O resumo precisa ser fornecido separadamente, nunca herdado da atividade.
export function sharedTask(activity: Activity, summary?: string): SharedTask {
  const task = forFamily(activity)
  return validSummary(summary) ? { ...task, summary: summary.trim() } : task
}

export type FamilyLink = {
  id: string
  visitId: string
  guardianId?: string
  guardianName?: string
  openedAt?: number | null
  childName: string
  professional: string
  profession: string
  task: SharedTask
  created: number
  expires: number
  revoked: boolean
  response: string | null
  respondedAt: number | null
}
export type ActivityView = Pick<
  FamilyLink,
  'childName' | 'professional' | 'profession' | 'task' | 'expires'
> & { confirmed: boolean }
export function publicActivity(link: FamilyLink): ActivityView {
  const { childName, professional, profession, task, expires, response } = link
  return {
    childName,
    professional,
    profession,
    task: sharedTask(task, task.summary),
    expires,
    confirmed: response !== null,
  }
}
export function liveLink(links: FamilyLink[], id: string, now = Date.now()) {
  return links.find((l) => l.visitId === id && !l.revoked && l.expires > now)
}
export function linkHistory(links: FamilyLink[], id: string) {
  return links.flatMap((l) =>
    l.visitId === id && l.response !== null
      ? [{ title: l.task.title, comment: l.response }]
      : [],
  )
}
export function activitiesFor(data: Clinic, visit: Visit, links: FamilyLink[]) {
  const same = data.visits
    .filter((v) => v.childId === visit.childId && v.id !== visit.id)
    .sort((a, b) => b.date.localeCompare(a.date))
  const choices = new Map<string, Activity>()
  function include(a?: Activity | null) {
    if (!a || ![a.title, a.instructions, a.frequency].every((s) => s.trim()))
      return
    const task = forFamily(a)
    choices.set(JSON.stringify(task), task)
  }
  for (const v of same) {
    for (const l of links) if (l.visitId === v.id) include(l.task)
    include(v.family.shared)
    include(v.family.activity)
  }
  return [...choices.values()]
}
