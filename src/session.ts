import { adjust, total, type Entry, type Counts } from './domain.ts'
export const names = ['Nomear objetos', 'Formar frases', 'Alternar turnos']
export const labels = ['Acerto', 'Com apoio', 'Erro']
type Note = {
  activity: string
  observation: string
  guidance: string
  next: string
}
type Author = { name: string; crfa: string }
type Version = {
  author?: Author
  rows: Counts[]
  note: Note
  closed: number
  reason: string
}
export type Session = {
  author?: Author
  rows: Counts[]
  active: number
  log: Entry[]
  closed: number | null
  versions: Version[]
  note: Note
}
export function fresh(empty = false): Session {
  return {
    rows: empty
      ? [
          [0, 0, 0],
          [0, 0, 0],
          [0, 0, 0],
        ]
      : [
          [6, 2, 1],
          [4, 3, 1],
          [1, 0, 1],
        ],
    active: 0,
    log: [],
    closed: null,
    versions: [],
    note: empty
      ? { activity: '', observation: '', guidance: '', next: '' }
      : {
          activity: 'Brincadeira com objetos na sacola',
          observation:
            'Lia usou frases curtas para pedir a vez durante a brincadeira.',
          guidance: 'Repetir a brincadeira com os objetos escolhidos por Lia.',
          next: 'Retomar os turnos com os mesmos objetos.',
        },
  }
}
export function record(s: Session, e: Entry): Session {
  if (s.closed !== null) return s
  const rows = adjust(s.rows, e)
  if (rows === s.rows) return s
  return { ...s, rows, active: e.goal, log: [...s.log, e] }
}
export function undo(s: Session): Session {
  const e = s.log.at(-1)
  return !e || s.closed !== null
    ? s
    : {
        ...s,
        active: e.goal,
        rows: adjust(s.rows, { ...e, delta: e.delta === 1 ? -1 : 1 }),
        log: s.log.slice(0, -1),
      }
}
export function finish(s: Session, time: number): Session {
  return s.closed !== null || !s.rows.some((row) => total(row))
    ? s
    : { ...s, closed: time }
}
export function revise(
  s: Session,
  reason = 'Revisão da profissional',
): Session {
  if (s.closed === null) return s
  return {
    ...s,
    versions: [
      ...s.versions,
      {
        rows: s.rows,
        note: s.note,
        closed: s.closed,
        reason,
        author: s.author,
      },
    ],
    log: [],
    author: undefined,
    closed: null,
  }
}
export function saveIfCurrent(
  storage: Pick<Storage, 'getItem' | 'setItem'>,
  key: string,
  expected: string | null,
  next: string,
) {
  const current = storage.getItem(key)
  if (current === next) return true
  if (current !== expected) return false
  storage.setItem(key, next)
  return true
}
