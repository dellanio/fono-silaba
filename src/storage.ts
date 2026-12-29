import { type Clinic, uid, validateClinic } from './clinic.ts'

import { pilotWithRecords } from './fixtures.ts'
export type Account = { email: string; data: Clinic; revision: number }
export type Operation = { data: Clinic; opId: string; revision: number }
export type Status = {
  pending: number
  error: string
  conflict: boolean
  retryable?: boolean
  attempts?: number
}
export class RequestFailure extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}
export async function api<T>(path: string, body?: object): Promise<T> {
  let res
  try {
    res = await fetch('/api/' + path, {
      credentials: path.startsWith('portal/') ? 'omit' : 'same-origin',
      method: body ? (path === 'data' ? 'PUT' : 'POST') : 'GET',
      headers: { 'Content-Type': 'application/json', 'X-Fono': '1' },
      signal: AbortSignal.timeout(
        path.startsWith('calendar/')
          ? 120000
          : path.startsWith('signatures/')
            ? 90000
            : 18000,
      ),
      body: body ? JSON.stringify(body) : undefined,
    })
  } catch {
    if (path === 'signatures/confirm')
      throw new Error(
        'Sem resposta do servidor. Reabra o histórico antes de tentar assinar novamente.',
      )
    throw new RequestFailure('Sem conexão com o servidor local.', 0)
  }
  let value
  try {
    value = await res.json()
  } catch {
    throw new RequestFailure(
      'Não foi possível confirmar a resposta do servidor.',
      res.ok ? 0 : res.status,
    )
  }
  if (!res.ok)
    throw new RequestFailure(
      value.error || 'Não foi possível salvar.',
      res.status,
    )
  return value
}
export function changesQueue(
  revision: number,
  write: (op: Operation) => Promise<{ revision: number }>,
  report: (s: Status) => void,
) {
  const entries: (Omit<Operation, 'revision'> & { countId?: string })[] = []
  let running: Promise<void> | undefined
  let error = '',
    conflict = false,
    retryable = false,
    attempts = 0
  const update = () =>
    report({ pending: entries.length, error, conflict, retryable, attempts })
  const drain = async () => {
    while (entries.length && !error) {
      try {
        const result = await write({
          data: entries[0].data,
          opId: entries[0].opId,
          revision,
        })
        revision = result.revision
        entries.shift()
        attempts = 0
      } catch (e) {
        error =
          e instanceof Error ? e.message : 'Falha ao salvar. Tente novamente.'
        conflict = e instanceof RequestFailure && e.status === 409
        retryable =
          e instanceof RequestFailure && [0, 502, 503, 504].includes(e.status)
        attempts = retryable ? attempts + 1 : 0
      }
      update()
    }
  }
  const flush = () => {
    if (!running)
      running = drain().finally(() => {
        running = undefined
        if (entries.length && !error) void flush()
      })
    return running
  }
  return {
    add(data: Clinic, countId?: string) {
      // O primeiro item pode ter chegado ao servidor. Conservar o conteúdo e o identificador.
      if (countId && entries.length > 1 && entries.at(-1)?.countId === countId)
        entries.pop()
      entries.push({ data, opId: uid(), countId })
      update()
      if (!error) void flush()
    },
    flush,
    retry() {
      error = ''
      conflict = false
      retryable = false
      update()
      return flush()
    },
    adopt(expected: number, next: number) {
      if (
        entries.length ||
        revision !== expected ||
        !Number.isSafeInteger(next) ||
        next < expected
      )
        throw new RequestFailure(
          'A agenda foi alterada. Recarregue o consultório.',
          409,
        )
      revision = next
    },
    get revision() {
      return revision
    },
    get pending() {
      return entries.length > 0
    },
  }
}

const key = 'fono.fern.preview.15'
const conflictText =
  'Os dados foram alterados em outra aba. Salve uma cópia antes de recarregar.'
export function portable() {
  let expected: string | null = null
  let data = pilotWithRecords()
  let available = true
  try {
    expected = localStorage.getItem(key)
    if (expected) {
      const original = JSON.parse(expected)
      validateClinic(original, original)
      data = original
    }
  } catch {
    available = false
  }
  function write(next: Clinic) {
    if (!available) return
    try {
      if (localStorage.getItem(key) !== expected)
        throw new RequestFailure(conflictText, 409)
      const value = JSON.stringify(next)
      localStorage.setItem(key, value)
      expected = value
    } catch (e) {
      if (e instanceof RequestFailure) throw e
      available = false
    }
  }
  if (!expected) write(data)
  return {
    data,
    write,
    get saved() {
      return available
    },
  }
}

// Antecipar anexos e versões que encheriam a fila de gravações. Reservar espaço para
// edições, respostas e o envelope da operação no limite de 4 MiB do piloto.
function mediaSize(data: Clinic) {
  let bytes = 0
  for (const item of data.activityTemplates ?? [])
    bytes += (item.media?.image?.length ?? 0) + (item.media?.audio?.length ?? 0)
  for (const { family } of data.visits) {
    for (const task of [family.activity, family.shared])
      bytes +=
        (task?.media?.image?.length ?? 0) + (task?.media?.audio?.length ?? 0)
  }
  return bytes
}
export function checkMediaSpace(before: Clinic, after: Clinic) {
  const addedPlan =
    (after.carePlans?.length ?? 0) > (before.carePlans?.length ?? 0)
  if (!addedPlan && mediaSize(after) <= mediaSize(before)) return
  if (
    new TextEncoder().encode(JSON.stringify(after)).length >
    4 * 1024 * 1024 - 65536
  ) {
    throw Error(
      addedPlan
        ? 'O plano excede o espaço disponível no piloto. Reduza o texto ou remova anexos de modelos sem uso.'
        : 'O anexo excede o espaço disponível no piloto. Use um arquivo menor ou remova anexos de modelos sem uso.',
    )
  }
}
