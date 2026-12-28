import { canAttend, prettyDate, type Appointment, type Child } from './clinic.ts'

// A agenda armazena o dia e a hora locais, sem deslocamento UTC.
const clock = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

export function canRemind(slot: Appointment, child: Child, now = new Date()) {
  const { year, month, day, hour, minute } = Object.fromEntries(
    clock.formatToParts(now).map(({ type, value }) => [type, value]),
  )
  return (
    slot.childId === child.id &&
    slot.status === 'scheduled' &&
    canAttend(child) &&
    !!child.consent &&
    `${slot.date} ${slot.time}` > `${year}-${month}-${day} ${hour}:${minute}`
  )
}

export function reminderText({ date, time }: Pick<Appointment, 'date' | 'time'>) {
  return `Olá! Passando para lembrar do nosso horário em ${prettyDate(date)} às ${time} (horário de São Paulo). Pode confirmar, por favor?`
}

// O prefixo do país é opcional. O DDD 55 também é válido por si só.
const ddd =
  /^(?:1[1-9]|2[12478]|3[1-578]|4[1-9]|5[1345]|6[1-9]|7[134579]|[89][1-9])$/

export function whatsappNumber(phone: string) {
  const match = phone
    .trim()
    .replace(/[ \u00a0]/g, '')
    .match(
      /^(?:\+?55[.-]?)?(?:\((\d{2})\)|(\d{2}))[.-]?(9\d{4}|[2-5]\d{3})[.-]?(\d{4})$/,
    )
  if (!match) return null
  const area = match[1] || match[2]
  if (!ddd.test(area)) return null
  return {
    digits: '55' + area + match[3] + match[4],
    display: `+55 (${area}) ${match[3]}-${match[4]}`,
  }
}

export function whatsappDraft(phone: string, message: string, confirmed: boolean) {
  const number = whatsappNumber(phone)
  if (!confirmed || !number || !message.trim()) return null
  const query = new URLSearchParams({ text: message })
  return `https://wa.me/${number.digits}?${query}`
}
