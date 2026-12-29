import type { Appointment, Child, Visit } from './clinic.ts'
import { canAttend } from './registration.ts'

type Status = Appointment['status']
export const statusName: Record<Status, string> = {
  scheduled: 'Agendada',
  present: 'Presente',
  missed: 'Falta',
  justified: 'Falta justificada',
  replaced: 'Reposta',
  cancelled: 'Cancelada',
}

// As datas são dias de calendário em São Paulo. UTC serve apenas para somar dias
// de calendário sem aplicar um segundo fuso ao horário escolhido pela pessoa.
export function plusDays(date: string, n: number) {
  const d = new Date(date + 'T00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
export function firstMonday(date: string) {
  return plusDays(date, -((new Date(date + 'T00:00Z').getUTCDay() + 6) % 7))
}

export function repeatBooking(
  slot: Omit<Appointment, 'id'>,
  weeks: number,
  uid: () => string,
) {
  if (!Number.isInteger(weeks) || weeks < 1 || weeks > 52)
    throw Error('Escolha entre 1 e 52 semanas.')
  if (slot.replacementFor && weeks !== 1)
    throw Error('A reposição vale para um único horário.')
  return Array.from({ length: weeks }, (_, i) => ({
    ...slot,
    date: plusDays(slot.date, i * 7),
    id: uid(),
  }))
}

export function setAttendance(
  rows: Appointment[],
  id: string,
  status: Status,
): Appointment[] {
  const slot = rows.find((x) => x.id === id)
  if (!slot) throw Error('O horário não foi encontrado.')
  return rows.map((x) => {
    if (x.id === id) return { ...x, status }
    if (x.id === slot.replacementFor && status === 'present')
      return { ...x, status: 'replaced' }
    return x
  })
}

export function reserved({ status }: Appointment) {
  return status === 'scheduled' || status === 'present'
}
export function orderByDate(a: Appointment, b: Appointment) {
  return a.date.localeCompare(b.date) || a.time.localeCompare(b.time)
}
function minutes(time: string) {
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3))
}
// Prefere o mesmo início da falta ou 9h. A sugestão muda com a data ou a
// recorrência somente até a profissional escolher uma hora manualmente.
export function suggestTime(
  rows: Appointment[],
  date: string,
  duration: number,
  weeks: number,
  preferred = '09:00',
) {
  if (
    !validDate(date) ||
    !Number.isInteger(weeks) ||
    weeks < 1 ||
    weeks > 52 ||
    duration <= 0
  )
    return preferred
  const dates = new Set(
    Array.from({ length: weeks }, (_, i) => plusDays(date, i * 7)),
  )
  const busy = rows.filter((a) => reserved(a) && dates.has(a.date))
  const free = (start: number) =>
    start + duration <= 1440 &&
    busy.every((a) => {
      const occupied = minutes(a.time)
      return occupied + a.duration <= start || start + duration <= occupied
    })
  if (free(minutes(preferred))) return preferred
  for (let hour = 8; hour <= 18; hour++) {
    if (free(hour * 60)) return String(hour).padStart(2, '0') + ':00'
  }
  return preferred
}
export function until(slot: Appointment) {
  const end = minutes(slot.time) + slot.duration
  return (
    String(Math.floor(end / 60)).padStart(2, '0') +
    ':' +
    String(end % 60).padStart(2, '0')
  )
}

const transitions: Record<Status, Status[]> = {
  scheduled: ['present', 'missed', 'justified', 'cancelled'],
  missed: ['justified', 'scheduled'],
  justified: ['replaced', 'scheduled', 'missed'],
  present: [],
  cancelled: [],
  replaced: [],
}
function validDate(value: string) {
  return (
    typeof value === 'string' &&
    /^\d{4}-\d\d-\d\d$/.test(value) &&
    Number.isFinite(Date.parse(value)) &&
    plusDays(value, 0) === value
  )
}

export function validateSchedule(
  appointments: Appointment[],
  children: Child[],
  visits: Visit[],
  previous: Appointment[],
  today?: string,
) {
  if (!Array.isArray(appointments)) throw Error('Agenda inválida.')
  const patients = new Map(children.map((x) => [x.id, x]))
  const old = new Map(previous.map((x) => [x.id, x]))
  const indexed = new Map<string, Appointment>()
  for (const slot of appointments) {
    if (
      !slot ||
      typeof slot.id !== 'string' ||
      !slot.id.trim() ||
      slot.id.length > 64 ||
      indexed.has(slot.id) ||
      typeof slot.status !== 'string' ||
      !Object.hasOwn(statusName, slot.status)
    )
      throw Error('Horário inválido ou duplicado.')
    if (
      (slot.providerId !== undefined || slot.providerName !== undefined) &&
      (typeof slot.providerId !== 'string' ||
        !/^[a-zA-Z0-9_-]{1,64}$/.test(slot.providerId) ||
        slot.providerId === 'own' ||
        typeof slot.providerName !== 'string' ||
        !slot.providerName.trim() ||
        slot.providerName.length > 150)
    )
      throw Error('Confira a identificação do profissional na equipe.')
    const patient = patients.get(slot.childId)
    if (!patient) throw Error('Escolha uma criança cadastrada.')
    if (
      !validDate(slot.date) ||
      slot.date < patient.birth ||
      slot.date < '1900-01-01' ||
      slot.date > '9998-12-31'
    )
      throw Error('Confira a data do horário e a data de nascimento.')
    if (
      typeof slot.time !== 'string' ||
      !/^([01]\d|2[0-3]):[0-5]\d$/.test(slot.time)
    )
      throw Error('Escolha um horário válido.')
    if (
      !Number.isInteger(slot.duration) ||
      slot.duration < 1 ||
      slot.duration > 720 ||
      minutes(slot.time) + slot.duration > 1440
    )
      throw Error('Use de 1 a 720 minutos, sem ultrapassar a meia-noite.')
    const before = old.get(slot.id)
    if (!canAttend(patient) && (!before || before.status !== slot.status))
      throw Error('Reative a ficha para agendar ou alterar um horário.')
    if (
      today &&
      slot.date > today &&
      slot.status === 'present' &&
      before?.status !== 'present'
    )
      throw Error('Confirme a presença a partir do dia do atendimento.')
    if (before) {
      if (
        before.providerId !== slot.providerId ||
        before.providerName !== slot.providerName ||
        before.childId !== slot.childId ||
        before.date !== slot.date ||
        before.time !== slot.time ||
        before.duration !== slot.duration ||
        before.replacementFor !== slot.replacementFor
      )
        throw Error(
          'Para remarcar, cancele o horário anterior e agende um novo.',
        )
      if (
        before.status !== slot.status &&
        !transitions[before.status].includes(slot.status)
      )
        throw Error('Essa mudança de presença não está disponível.')
    } else if (slot.status !== 'scheduled') {
      throw Error('Todo novo horário deve começar como agendado.')
    }
    indexed.set(slot.id, slot)
  }
  if (previous.some((x) => !indexed.has(x.id)))
    throw Error('Cancele o horário em vez de apagar o registro.')

  const booked = appointments.filter(reserved).sort(orderByDate)
  // Horários simultâneos só são possíveis com profissionais e crianças diferentes.
  const byProvider = new Map<string, Appointment>()
  const byChild = new Map<string, Appointment>()
  for (const b of booked) {
    const provider = b.providerId ?? 'own'
    const a = [byProvider.get(provider), byChild.get(b.childId)].find(
      (previous) =>
        previous && previous.date === b.date && until(previous) > b.time,
    )
    if (a)
      throw Error(
        'Conflito em ' +
          b.date.split('-').reverse().join('/') +
          ' entre os horários das ' +
          a.time +
          ' e ' +
          b.time +
          '. Escolha outro horário.',
      )
    byProvider.set(provider, b)
    byChild.set(b.childId, b)
  }

  const replacements = new Map<string, Appointment>()
  for (const slot of appointments) {
    if (slot.replacementFor === null) continue
    const source = indexed.get(slot.replacementFor)
    if (
      !source ||
      source.replacementFor !== null ||
      source.childId !== slot.childId ||
      source.providerId !== slot.providerId ||
      !['justified', 'replaced'].includes(source.status) ||
      orderByDate(source, slot) >= 0
    )
      throw Error(
        'A reposição precisa ser posterior à falta justificada da mesma criança com o mesmo profissional.',
      )
    if (!reserved(slot)) continue
    if (replacements.has(source.id))
      throw Error('Essa falta já tem uma reposição.')
    replacements.set(source.id, slot)
  }
  for (const slot of appointments) {
    if (
      (slot.status === 'replaced') !==
      (replacements.get(slot.id)?.status === 'present')
    )
      throw Error(
        'A falta só é reposta quando a reposição tem presença confirmada.',
      )
  }

  const used = new Set<string>()
  for (const v of visits) {
    if (v.appointmentId === null) continue
    const slot = indexed.get(v.appointmentId)
    if (
      !slot ||
      slot.childId !== v.childId ||
      slot.date !== v.date ||
      used.has(slot.id)
    )
      throw Error('Confira a criança, a data e o horário da sessão.')
    if (!reserved(slot))
      throw Error('Esse horário já tem uma sessão vinculada.')
    if (
      (v.session.closed !== null || v.session.versions.length) &&
      slot.status !== 'present'
    )
      throw Error('A sessão finalizada precisa ter presença confirmada.')
    used.add(slot.id)
  }
}
