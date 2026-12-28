import {
  importedHistoryKey,
  sameRecord,
  today,
  uid,
  validClinicDate,
  validateClinic,
  type Child,
  type Clinic,
  type ImportedHistory,
} from './clinic.ts'
import { whatsappNumber } from './reminder.ts'
import type { TableRow } from './tabular.ts'

export type { ImportedHistory }

const anamnesis = {
  gestacao_parto: 'birth',
  desenvolvimento_motor: 'motor',
  fala_linguagem: 'speech',
  audicao: 'hearing',
  alimentacao: 'eating',
  sono: 'sleep',
  vida_escolar: 'school',
  historico_familiar: 'family',
  expectativa_familia: 'expectation',
}
const identity = ['nome_crianca', 'nascimento'] as const
const requiredChild = [...identity, 'responsavel', 'parentesco'] as const
const noteColumns = ['data_historico', 'autor_historico', 'historico'] as const
export const historyColumns = [...identity, ...noteColumns] as const
export const importColumns = [
  ...requiredChild,
  'whatsapp',
  'email',
  'escola',
  'queixa',
  'diagnostico',
  'observacoes',
  ...Object.keys(anamnesis),
  'meta',
  'area',
  'criterio',
  ...noteColumns,
] as const

type Identity = Pick<Child, 'name' | 'birth'>
export type ImportPreview = {
  issues: { line: number; message: string }[]
  children: Child[]
  history: ImportedHistory[]
  target?: Identity & { id: string }
}

const normalize = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ')
const keyOf = ({ name, birth }: Identity) => birth + ' ' + normalize(name)
const message = (error: unknown) =>
  error instanceof Error ? error.message : 'Confira os dados da tabela.'

function readDate(value: string, field: string) {
  const iso = value.replace(/^(\d{2})\/(\d{2})\/(\d{4})$/, '$3-$2-$1')
  if (!validClinicDate(iso) || iso.startsWith('0000-'))
    throw Error('Confira ' + field + '. Use dd/mm/aaaa ou aaaa-mm-dd.')
  return iso
}

const singleLineFields = new Set([
  'nome_crianca',
  'responsavel',
  'parentesco',
  'escola',
  'autor_historico',
  'meta',
  'area',
])

function reader(headers: string[], cells: string[]) {
  if (cells.slice(headers.length).some((value) => value.trim()))
    throw Error('Há valores fora das colunas do cabeçalho.')
  const values = new Map(
    headers.map((key, i) => [key, (cells[i] ?? '').trim()]),
  )
  return (key: string, limit = 150, required = false) => {
    const value = values.get(key) ?? ''
    if (required && !value) throw Error('Preencha a coluna ' + key + '.')
    if (value.includes('\0') || value.length > limit)
      throw Error(
        'Confira a coluna ' + key + '. Use até ' + limit + ' caracteres.',
      )
    return singleLineFields.has(key) ? value.replace(/\s+/g, ' ') : value
  }
}
type Read = ReturnType<typeof reader>

function registration(read: Read) {
  const phone = read('whatsapp'),
    email = read('email')
  if (phone && !whatsappNumber(phone))
    throw Error('Confira o WhatsApp com DDD e número brasileiro.')
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))
    throw Error('Confira o e-mail do responsável.')
  const history: Child['history'] = {}
  for (const [column, section] of Object.entries(anamnesis)) {
    const text = read(column, 1800)
    if (text) history[section] = text
  }
  return {
    guardian: {
      name: read('responsavel', 150, true),
      relation: read('parentesco', 150, true),
      phone,
      email,
    },
    school: read('escola'),
    complaint: read('queixa', 1800),
    diagnosis: read('diagnostico', 2000),
    notes: read('observacoes', 1800),
    history,
  }
}

type Registration = ReturnType<typeof registration>
function childRecord(
  identity: Identity,
  fields: Registration,
  day: string,
): Child {
  const { guardian, ...details } = fields
  const primary = { ...guardian, id: uid() }
  return {
    id: uid(),
    ...identity,
    ...details,
    guardians: [primary],
    primaryGuardianId: primary.id,
    createdAt: day,
    archivedAt: null,
    status: 'active',
    consent: null,
    goals: [],
  }
}

function readGoal(read: Read) {
  const name = read('meta'),
    area = read('area'),
    criterion = read('criterio', 1800)
  if (!name && !area && !criterion) return
  if (!name || !area) throw Error('Informe a meta e a área juntas.')
  return { name, area, criterion }
}

function readHistory(read: Read, child: Child, day: string, required: boolean) {
  const rawDate = read('data_historico'),
    author = read('autor_historico'),
    text = read('historico', 4000)
  if (!required && !rawDate && !author && !text) return
  if (!rawDate || !text)
    throw Error('Preencha data_historico e historico juntos.')
  const date = readDate(rawDate, 'a data do histórico')
  if (date < child.birth || date > day)
    throw Error('A data do histórico deve ficar entre o nascimento e hoje.')
  return { id: uid(), childId: child.id, date, author, text, importedOn: day }
}

export function previewImport(
  data: Clinic,
  rows: TableRow[],
  targetId?: string,
): ImportPreview {
  const result: ImportPreview = { issues: [], children: [], history: [] }
  const top = rows[0]?.line ?? 1
  function issue(message: string, line = top) {
    result.issues.push({ line, message })
    return result
  }
  if (!rows.length)
    return issue('Inclua um cabeçalho e pelo menos uma linha de dados.')
  if (rows.length > 1001)
    return issue('Use até 1.000 linhas de dados por arquivo.')
  const target = data.children.find((c) => c.id === targetId)
  if (targetId !== undefined) {
    if (!target) return issue('A ficha escolhida não foi encontrada.')
    if (target.archivedAt)
      return issue('Restaure a ficha antes de importar o histórico.')
    result.target = { id: target.id, name: target.name, birth: target.birth }
  }
  const allowed = new Set<string>(target ? historyColumns : importColumns)
  const required = target
    ? [...identity, 'data_historico', 'historico']
    : requiredChild
  const headers = rows[0].cells.map((cell) =>
    normalize(cell).replace(/ /g, '_'),
  )
  const names = new Set<string>()
  for (const [i, key] of headers.entries()) {
    if (!key) issue('Informe o título da coluna ' + (i + 1) + '.')
    else if (!allowed.has(key))
      issue('Coluna não reconhecida neste modelo (' + key.slice(0, 70) + ').')
    else if (names.has(key)) issue('Há mais de uma coluna ' + key + '.')
    names.add(key)
  }
  const missing = required.filter((key) => !names.has(key))
  if (missing.length)
    issue('Inclua as colunas obrigatórias ' + missing.join(', ') + '.')
  if (result.issues.length) return result

  const day = today()
  const existing = new Set(data.children.map(keyOf))
  const records = new Map<string, { child: Child; fields: Registration }>()
  const notes = new Set((data.importedHistory ?? []).map(importedHistoryKey))
  const criteria = new Map<string, string>()
  for (const { line, cells } of rows.slice(1)) {
    if (cells.every((value) => !value.trim())) continue
    try {
      const read = reader(headers, cells)
      const name = read('nome_crianca', 150, true)
      const birth = readDate(read('nascimento', 150, true), 'o nascimento')
      if (birth > day)
        throw Error('O nascimento não pode ser posterior a hoje.')
      const key = keyOf({ name, birth })
      if (target && key !== keyOf(target))
        throw Error(
          'O nome e o nascimento devem corresponder à ficha escolhida.',
        )
      if (!target && existing.has(key))
        throw Error(
          'Já existe uma ficha com este nome e nascimento. Confira também as arquivadas.',
        )

      const prior = records.get(key)
      const fields = target ? undefined : registration(read)
      if (prior && !sameRecord(prior.fields, fields))
        throw Error(
          'Repita os dados da ficha e do responsável sem alterações nas linhas da mesma criança.',
        )
      const child =
        target ?? prior?.child ?? childRecord({ name, birth }, fields!, day)
      const goal = target ? undefined : readGoal(read)
      const note = readHistory(read, child, day, !!target)
      if (note && notes.has(importedHistoryKey(note)))
        throw Error(
          'Esta anotação já consta no histórico ou em outra linha do arquivo.',
        )
      if (prior && !goal && !note)
        throw Error('Ficha repetida sem uma nova meta ou anotação.')
      if (goal) {
        const goalKey = JSON.stringify([
          child.id,
          normalize(goal.name),
          normalize(goal.area),
        ])
        const criterion = criteria.get(goalKey)
        if (criterion === undefined) {
          criteria.set(goalKey, goal.criterion)
          child.goals.push({ ...goal, id: uid(), status: 'active' })
        } else if (criterion !== goal.criterion) {
          throw Error(
            'A mesma meta tem critérios diferentes. Confira o critério.',
          )
        } else if (!note) throw Error('Meta repetida sem uma nova anotação.')
      }
      if (fields && !prior) {
        result.children.push(child)
        records.set(key, { child, fields })
      }
      if (note) {
        notes.add(importedHistoryKey(note))
        result.history.push(note)
      }
    } catch (error) {
      issue(message(error), line)
    }
  }
  if (!result.issues.length) {
    try {
      applyImport(data, result)
    } catch (error) {
      issue(message(error))
    }
  }
  return result
}

export function applyImport(data: Clinic, preview: ImportPreview): Clinic {
  const { issues, children, history, target } = preview
  if (issues.length)
    throw Error('Corrija as linhas indicadas antes de importar.')
  if (!children.length && !history.length)
    throw Error('Inclua pelo menos uma linha de dados após o cabeçalho.')
  const added = new Set<string>()
  if (target) {
    const child = data.children.find((c) => c.id === target.id)
    if (
      !child ||
      child.archivedAt ||
      keyOf(child) !== keyOf(target) ||
      children.length
    )
      throw Error(
        'A ficha mudou. Confira a criança e revise o arquivo novamente.',
      )
    added.add(child.id)
  } else {
    const day = today()
    const keys = new Set(data.children.map(keyOf))
    for (const child of children) {
      const key = keyOf(child)
      if (keys.has(key))
        throw Error('Já existe uma ficha com este nome e nascimento.')
      if (
        child.consent !== null ||
        child.archivedAt ||
        child.status !== 'active' ||
        child.createdAt !== day
      )
        throw Error(
          'Confira as novas fichas. O consentimento deve ser registrado depois de importar.',
        )
      keys.add(key)
      added.add(child.id)
    }
  }
  if (history.some((record) => !added.has(record.childId)))
    throw Error('Confira a ficha de destino de cada anotação.')
  const next = { ...data }
  if (children.length) next.children = [...data.children, ...children]
  if (history.length)
    next.importedHistory = [...(data.importedHistory ?? []), ...history]
  if (
    new TextEncoder().encode(JSON.stringify(next)).length >
    4 * 1024 * 1024 - 65536
  )
    throw Error(
      'A importação ultrapassa o espaço disponível no consultório. Reduza o arquivo ou remova anexos de modelos sem uso.',
    )
  validateClinic(next, data)
  return next
}
