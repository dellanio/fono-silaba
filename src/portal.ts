import type { Clinic, Visit } from './clinic.ts'
import { forFamily, type Activity } from './domain.ts'

export type FamilyLink = {
  id: string
  visitId: string
  childName: string
  professional: string
  profession: string
  task: Activity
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
    task: forFamily(task),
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
