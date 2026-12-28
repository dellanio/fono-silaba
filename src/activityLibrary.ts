import { forFamily, type Activity } from './domain.ts'

export type ActivityTemplate = Activity & { id: string }

export const examples: readonly ActivityTemplate[] = [
  {
    id: 'exemplo-cores',
    title: 'Caça às cores',
    instructions:
      'Escolham uma cor e procurem algo dessa cor no ambiente.\nCada pessoa mostra o que encontrou e escolhe a próxima cor.',
    frequency: 'Durante uma pausa para brincar',
  },
  {
    id: 'exemplo-historia',
    title: 'História em dupla',
    instructions:
      'Escolham um personagem e imaginem onde ele mora.\nInventem juntos uma aventura, alternando quem conta a próxima parte.',
    frequency: 'Na hora da história',
  },
  {
    id: 'exemplo-sons',
    title: 'Que som é esse?',
    instructions:
      'Façam uma pausa para ouvir os sons ao redor.\nCompartilhem o que perceberam e tentem descobrir de onde vem cada som.',
    frequency: 'Em um passeio em família',
  },
  {
    id: 'exemplo-pistas',
    title: 'Objeto misterioso',
    instructions:
      'Uma pessoa escolhe em segredo um objeto à vista e dá uma pista sobre ele.\nAs outras tentam adivinhar. Depois, troquem os papéis.',
    frequency: 'Quando quiserem brincar de adivinhar',
  },
]

export const activityLimits = { title: 90, instructions: 1200, frequency: 100 }

export function validateTemplates(items: ActivityTemplate[] | undefined) {
  // Consultórios anteriores à versão 0.7 não possuem biblioteca própria.
  if (items === undefined) return
  if (!Array.isArray(items)) throw Error('Biblioteca de atividades inválida.')
  const ids = new Set(examples.map((example) => example.id))
  for (const item of items) {
    if (
      !item ||
      typeof item !== 'object' ||
      Array.isArray(item) ||
      Object.keys(item).length !== 4 ||
      !Object.hasOwn(item, 'id') ||
      typeof item.id !== 'string' ||
      !/^[\w-]{1,64}$/.test(item.id) ||
      ids.has(item.id) ||
      !Object.entries(activityLimits).every(([field, limit]) => {
        const value = item[field as keyof Activity]
        return (
          Object.hasOwn(item, field) &&
          typeof value === 'string' &&
          value.length <= limit &&
          value.trim() !== ''
        )
      })
    )
      throw Error('Confira os campos e o identificador do modelo de atividade.')
    ids.add(item.id)
  }
}

export function saveTemplate(
  items: ActivityTemplate[],
  draft: ActivityTemplate,
  reviewed: boolean,
): ActivityTemplate[] {
  if (!reviewed) throw Error('Revise o modelo antes de salvá-lo.')
  const next = { id: draft.id, ...forFamily(draft) }
  const updated = items.some((item) => item.id === next.id)
    ? items.map((item) => (item.id === next.id ? next : item))
    : [next, ...items]
  validateTemplates(updated)
  return updated
}

const normalize = (value: string) =>
  value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

export function searchTemplates(
  items: readonly ActivityTemplate[],
  query: string,
) {
  const search = normalize(query.trim())
  return items.filter(({ title, instructions, frequency }) =>
    normalize([title, instructions, frequency].join(' ')).includes(search),
  )
}

export function hasActivityText(current: Activity) {
  return Boolean(
    current.title.trim() ||
      current.instructions.trim() ||
      current.frequency.trim(),
  )
}
