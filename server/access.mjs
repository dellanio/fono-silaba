import { createHash } from 'node:crypto'
export const digest = (value) =>
  createHash('sha256').update(value).digest('hex')

export class ApiError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

// O piloto só escuta em loopback. Os limites ficam por servidor, sem registrar
// endereços, cookies ou chaves de compartilhamento.
export function minuteLimit(max) {
  let recent = []
  return (now) => {
    recent = recent.filter((time) => time > now - 60_000)
    if (recent.length >= max)
      throw new ApiError(
        429,
        'Muitas tentativas. Espere um minuto e tente de novo.',
      )
    recent.push(now)
  }
}
