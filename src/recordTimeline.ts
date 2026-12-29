import { prettyDate, today, type Clinic } from './clinic.ts'
import { summary, total } from './domain.ts'
import type { FamilyLink } from './portal.ts'
import { visitFeedback } from './recipients.ts'
import { noteLabels, type NoteField } from './reports.ts'
import { statusName } from './scheduling.ts'

export const categories = {
  all: 'Todos os registros',
  session: 'Sessões',
  imported: 'Histórico importado',
  plan: 'Planos individuais',
  report: 'Relatórios',
  attendance: 'Agenda',
}
export type Category = keyof typeof categories
type Entry = {
  id: string
  type: Exclude<Category, 'all'>
  date: string
  title: string
  caption: string
  details: [string, string][]
}

export function recordEntries(
  data: Clinic,
  childId: string,
  links: FamilyLink[] = [],
  day = today(),
) {
  const entries: Entry[] = []
  const seen = new Set<string>()
  for (const v of data.visits) {
    if (v.childId !== childId) continue
    if (v.appointmentId) seen.add(v.appointmentId)
    const { session: s } = v
    const n = s.rows.reduce((sum, row) => sum + total(row), 0)
    const details: [string, string][] = []
    for (const key of Object.keys(noteLabels) as NoteField[]) {
      if (s.note[key]) details.push([noteLabels[key], s.note[key]])
    }
    if (n)
      details.push([
        'Tentativas por meta',
        summary(
          v.goals.map((g) => g.name),
          s.rows,
        ),
      ])
    for (const item of visitFeedback(v, links))
      details.push([
        'Retorno da família · ' + item.title,
        [item.guardianName, item.comment || 'Fez a atividade']
          .filter(Boolean)
          .join(' · '),
      ])
    if (s.author)
      details.push(['Profissional', [s.author.name, s.author.crfa].join(' · ')])
    if (s.versions.length)
      details.push(['Correções', s.versions.map((x) => x.reason).join('\n')])
    entries.push({
      id: 'visit-' + v.id,
      type: 'session',
      date: v.date,
      title: s.closed
        ? 'Sessão finalizada'
        : s.versions.length
          ? 'Correção em andamento'
          : 'Sessão em rascunho',
      caption: [s.note.activity, n === 1 ? '1 tentativa' : n + ' tentativas']
        .filter(Boolean)
        .join(' · '),
      details,
    })
  }
  for (const item of data.importedHistory ?? []) {
    if (item.childId !== childId) continue
    entries.push({
      id: 'history-' + item.id,
      type: 'imported',
      date: item.date,
      title: 'Histórico importado',
      caption: item.author || 'Autoria não informada',
      details: [
        ['Registro original', item.text],
        ['Importado em', prettyDate(item.importedOn)],
      ],
    })
  }
  for (const p of data.carePlans ?? []) {
    if (p.childId !== childId) continue
    const details: [string, string][] = [['Prioridade', p.priority]]
    if (p.reflection) details.push(['Balanço do período', p.reflection])
    for (const g of p.goals) details.push([g.name, g.strategy])
    entries.push({
      id: 'plan-' + p.id,
      type: 'plan',
      date: p.recordedOn,
      title: 'Plano individual · Versão ' + p.version,
      caption: 'Revisão prevista para ' + prettyDate(p.reviewOn),
      details,
    })
  }
  for (const r of data.reports ?? []) {
    if (r.childId !== childId) continue
    entries.push({
      id: 'report-' + r.id,
      type: 'report',
      date: r.issued,
      title: 'Relatório · ' + r.recipient,
      caption:
        'Versão ' +
        r.version +
        ' · ' +
        prettyDate(r.start) +
        ' a ' +
        prettyDate(r.end),
      details: [['Conclusão', r.conclusion]],
    })
  }
  for (const a of data.appointments) {
    if (a.childId !== childId || a.date > day || seen.has(a.id)) continue
    entries.push({
      id: 'slot-' + a.id,
      type: 'attendance',
      date: a.date,
      title: 'Agenda · ' + statusName[a.status],
      caption:
        a.time +
        ' · ' +
        a.duration +
        ' min' +
        (a.providerName ? ' · ' + a.providerName : ''),
      details: [],
    })
  }
  return entries.sort((a, b) => b.date.localeCompare(a.date))
}
const normalize = (s: string) =>
  s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
export function matchingEntries(
  entries: Entry[],
  category: Category,
  search: string,
) {
  const term = normalize(search.trim())
  return entries.filter(
    (e) =>
      (category === 'all' || category === e.type) &&
      (!term ||
        normalize(
          [e.title, e.caption, prettyDate(e.date), ...e.details.flat()].join(
            ' ',
          ),
        ).includes(term)),
  )
}
