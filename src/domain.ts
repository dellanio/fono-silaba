import { validMedia, type ActivityMedia } from './media.ts'

// A ordem é a mesma dos controles de cada meta na tela de sessão.
export type Counts = [acerto: number, apoio: number, erro: number]
export type Entry = { goal: number; category: number; delta: 1 | -1 }
export type Activity = {
  title: string
  instructions: string
  frequency: string
  media?: ActivityMedia
}

export function adjust(rows: Counts[], e: Entry): Counts[] {
  const { goal, category, delta } = e
  const row = rows[goal]
  if (!Number.isInteger(goal) || goal < 0 || !row) return rows
  if (category !== 0 && category !== 1 && category !== 2) return rows
  if (delta !== 1 && delta !== -1) return rows

  const value = row[category] + delta
  if (!Number.isSafeInteger(value) || value < 0) return rows

  const next: Counts = [...row]
  next[category] = value
  const result = rows.slice()
  result[goal] = next
  return result
}

export function total([acerto, apoio, erro]: Counts): number {
  return acerto + apoio + erro
}

export function percent(row: Counts): number | null {
  const attempts = total(row)
  return attempts === 0 ? null : Math.round((row[0] * 100) / attempts)
}

export function summary(names: string[], rows: Counts[]): string {
  const lines: string[] = []
  rows.forEach((row, index) => {
    const rate = percent(row)
    if (rate === null) return
    const hits = row[0]
    const attempts = total(row)
    const name = names[index] || `Meta ${index + 1}`
    const result = `${hits} ${hits === 1 ? 'acerto' : 'acertos'} sem apoio`
    const count = `${attempts} ${attempts === 1 ? 'tentativa' : 'tentativas'}`
    lines.push(`${name} — ${result} em ${count} (${rate}%).`)
  })
  return lines.join('\n')
}

export function forFamily({
  title,
  instructions,
  frequency,
  media,
}: Activity): Activity {
  // A lista explícita evita expor novos campos privados adicionados à sessão.
  const copy: Activity = { title, instructions, frequency }
  if (validMedia(media)) copy.media = { ...media }
  return copy
}
export type Feedback = { title: string; comment: string }
export function archiveFeedback(
  previous: Feedback[],
  shared: Activity | null,
  response: string | null,
): Feedback[] {
  return shared && response !== null
    ? [{ title: shared.title, comment: response }, ...previous]
    : previous
}
