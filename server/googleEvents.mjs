import { ApiError } from './access.mjs'

const endpoint =
  'https://www.googleapis.com/calendar/v3/calendars/primary/events'
const timeZone = 'America/Sao_Paulo'
// O pedido de resposta parcial não traz títulos, contatos ou notas de eventos.
const fields = [
  'id',
  'etag',
  'status',
  'start',
  'end',
  'transparency',
  'organizer(self)',
  'attendees(responseStatus)',
  'attendeesOmitted',
  'recurrence',
  'recurringEventId',
  'locked',
  'eventType',
  'endTimeUnspecified',
].join(',')
const minute = 60_000
const formatter = (timeZone) =>
  new Intl.DateTimeFormat('sv-SE', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  })
const clock = formatter(timeZone)
const badReply = () =>
  new ApiError(
    502,
    'O Google Agenda retornou dados incompletos. Confira a agenda novamente.',
  )
const invalid = () =>
  new ApiError(400, 'Confira os dados do horário a sincronizar.')
const isTag = (tag) => typeof tag === 'string' && /^"[!#-~]{1,512}"$/.test(tag)

function checkId(id) {
  if (typeof id !== 'string' || !/^[a-v0-9]{5,1024}$/.test(id)) throw invalid()
}

function dayStamp(date) {
  if (typeof date !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(date)) return NaN
  const ms = Date.parse(date + 'T00:00Z')
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === date
    ? ms
    : NaN
}

// Representar a hora de parede como número permite operar em minutos, mesmo
// com o processo Node rodando em um fuso diferente do consultório.
function localStamp(ms, source = clock) {
  const local = source.format(ms).replace(' ', 'T')
  return Date.parse(local + 'Z') + (((ms % 1000) + 1000) % 1000)
}

function instant(local, source = clock) {
  if (!Number.isFinite(local)) throw invalid()
  let guess = local
  for (let i = 0; i < 3; i++) {
    const offset = local - localStamp(guess, source)
    if (offset === 0) return new Date(guess).toISOString()
    guess += offset
  }
  throw invalid()
}

function timeStamp(point) {
  const raw = point?.dateTime
  if (
    typeof raw !== 'string' ||
    !Number.isFinite(dayStamp(raw.slice(0, 10))) ||
    !/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)?$/.test(
      raw,
    )
  )
    throw badReply()
  let ms
  if (/(?:Z|[+-]\d\d:\d\d)$/.test(raw)) {
    ms = Date.parse(raw)
  } else {
    // Sem offset, apenas uma zona IANA explícita dá significado ao horário.
    if (typeof point.timeZone !== 'string') throw badReply()
    try {
      const source =
        point.timeZone === timeZone ? clock : formatter(point.timeZone)
      ms = Date.parse(instant(Date.parse(raw + 'Z'), source))
    } catch {
      throw badReply()
    }
  }
  if (!Number.isFinite(ms)) throw badReply()
  return localStamp(ms)
}

function normalize(item, expectedId) {
  const id = item?.id
  if (!id || typeof id !== 'string' || (expectedId && expectedId !== id))
    throw badReply()
  if (item.status === 'cancelled') return { id, cancelled: true }
  if (!isTag(item.etag)) throw badReply()
  const allDay = !!item.start?.date
  const start = allDay ? dayStamp(item.start.date) : timeStamp(item.start)
  const end = allDay ? dayStamp(item.end?.date) : timeStamp(item.end)
  if (!(end > start)) throw badReply()
  const dateTime = new Date(start).toISOString()
  const duration = Math.ceil(end / minute) - Math.floor(start / minute)
  const date = dateTime.slice(0, 10)
  const unsafe = !!(
    allDay ||
    start % minute ||
    end % minute ||
    end > dayStamp(date) + 1440 * minute ||
    duration > 720 ||
    item.organizer?.self !== true ||
    item.attendees?.length ||
    item.attendeesOmitted ||
    item.recurrence?.length ||
    item.recurringEventId ||
    item.locked ||
    item.endTimeUnspecified ||
    (item.eventType && item.eventType !== 'default')
  )
  return {
    id,
    etag: item.etag,
    date,
    time: dateTime.slice(11, 16),
    duration,
    cancelled: false,
    transparent: item.transparency === 'transparent',
    unsafe,
  }
}

// Lista positiva de campos para nunca repassar o objeto da consulta ao Google.
function payload(slot, label) {
  if (
    !['Ocupado', 'Atendimento'].includes(label) ||
    typeof slot?.time !== 'string' ||
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(slot.time) ||
    !Number.isInteger(slot.duration) ||
    slot.duration < 1 ||
    slot.duration > 720
  )
    throw invalid()
  const [hours, minutes] = slot.time.split(':').map(Number)
  const at = hours * 60 + minutes
  if (at + slot.duration > 1440) throw invalid()
  const start = dayStamp(slot.date) + at * minute
  return {
    summary: label,
    start: { dateTime: instant(start), timeZone },
    end: { dateTime: instant(start + slot.duration * minute), timeZone },
    visibility: 'private',
    transparency: 'opaque',
    reminders: { useDefault: false, overrides: [] },
  }
}

function failure(status) {
  if (status === 401)
    return new ApiError(409, 'Reconecte a conta Google para sincronizar.')
  if (status === 403)
    return new ApiError(
      403,
      'O Google não autorizou esta operação. Confira as permissões da agenda.',
    )
  if (status === 429)
    return new ApiError(
      429,
      'Limite do Google Agenda atingido. Aguarde antes de tentar novamente.',
    )
  if ([404, 409, 410, 412].includes(status))
    return new ApiError(
      409,
      'Um evento mudou no Google Agenda. Confira as alterações novamente.',
    )
  return new ApiError(
    502,
    'Falha ao consultar o Google Agenda. Confira as alterações antes de tentar novamente.',
  )
}

export function googleEvents(accessToken, request = globalThis.fetch) {
  if (typeof accessToken !== 'string' || !accessToken || /\s/.test(accessToken))
    throw new ApiError(409, 'Reconecte a conta Google para sincronizar.')

  async function call(method, id, params, body, etag) {
    if (id !== null) checkId(id)
    const headers = { Authorization: 'Bearer ' + accessToken }
    const url = new URL(endpoint + (id ? '/' + id : ''))
    url.search = new URLSearchParams(params).toString()
    if (method === 'PATCH' || method === 'DELETE') {
      if (!isTag(etag)) throw invalid()
      headers['If-Match'] = etag
    }
    if (method !== 'GET') url.searchParams.set('sendUpdates', 'none')
    if (body) headers['Content-Type'] = 'application/json'
    try {
      const res = await request(url, {
        method,
        headers,
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
        body: body && JSON.stringify(body),
      })
      if (!res.ok) {
        if (method === 'GET' && id && [404, 410].includes(res.status))
          return null
        throw failure(res.status)
      }
      if (method === 'DELETE') return
      const result = await res.json()
      if (!result || typeof result !== 'object' || Array.isArray(result))
        throw badReply()
      return result
    } catch (error) {
      if (error instanceof ApiError) throw error
      throw failure(502)
    }
  }

  return {
    async list(from, to) {
      const timeMin = instant(dayStamp(from)),
        timeMax = instant(dayStamp(to))
      if (from >= to) throw invalid()
      const params = {
        timeMin,
        timeMax,
        timeZone,
        singleEvents: 'true',
        showDeleted: 'true',
        fields: 'nextPageToken,items(' + fields + ')',
        maxResults: '2500',
      }
      const seen = new Set()
      const ids = new Set()
      const events = []
      while (true) {
        const page = await call('GET', null, params)
        if (page.items !== undefined && !Array.isArray(page.items))
          throw badReply()
        for (const item of page.items ?? []) {
          if (events.length >= 20000 || ids.has(item?.id)) throw badReply()
          events.push(normalize(item))
          ids.add(item.id)
        }
        const token = page.nextPageToken
        if (token === undefined) return events
        if (
          typeof token !== 'string' ||
          !token ||
          seen.has(token) ||
          seen.size >= 100
        )
          throw badReply()
        seen.add(token)
        params.pageToken = token
      }
    },
    async get(id) {
      checkId(id)
      const event = await call('GET', id, { fields, timeZone })
      return event === null ? null : normalize(event, id)
    },
    async insert(id, slot, label) {
      checkId(id)
      const event = await call(
        'POST',
        null,
        { fields },
        { id, ...payload(slot, label) },
      )
      return normalize(event, id)
    },
    async patch(id, etag, slot, label) {
      checkId(id)
      const event = await call(
        'PATCH',
        id,
        { fields },
        payload(slot, label),
        etag,
      )
      return normalize(event, id)
    },
    async remove(id, etag) {
      checkId(id)
      await call('DELETE', id, {}, undefined, etag)
    },
  }
}
