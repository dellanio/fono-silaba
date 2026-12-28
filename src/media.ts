export type ActivityMedia = {
  image?: string
  description?: string
  audio?: string
}

export const imageLimit = 120 * 1024
export const audioLimit = 220 * 1024
export const descriptionLimit = 160

// O mesmo formato é validado no navegador e no servidor. Não carregamos
// endereços externos nem aceitamos tipos definidos apenas pela extensão.
function validFile(value: unknown, kind: 'image' | 'audio') {
  if (typeof value !== 'string') return false
  const limit = kind === 'image' ? imageLimit : audioLimit
  const prefix =
    kind === 'image'
      ? /^data:image\/(jpeg);base64,/
      : /^data:audio\/(webm|ogg|mp4|mpeg|wav);base64,/
  const match = prefix.exec(value)
  if (!match) return false
  const body = value.slice(match[0].length)
  const padding = body.endsWith('==') ? 2 : body.endsWith('=') ? 1 : 0
  const size = (body.length / 4) * 3 - padding
  if (
    size < 3 ||
    size > limit ||
    body.length % 4 !== 0 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(body)
  )
    return false

  // Ler apenas o começo e o fim evita decodificar anexos inteiros a cada
  // alteração na ficha. Conferir também os bits de preenchimento do base64.
  const tail = atob(body.slice(-4))
  if (btoa(tail) !== body.slice(-4)) return false
  const head = atob(body.slice(0, 16))
  switch (match[1]) {
    case 'jpeg':
      return (
        head.startsWith('\xff\xd8\xff') &&
        atob(body.slice(-8)).endsWith('\xff\xd9')
      )
    case 'webm':
      return head.startsWith('\x1a\x45\xdf\xa3')
    case 'ogg':
      return head.startsWith('OggS')
    case 'mp4':
      return head.slice(4, 8) === 'ftyp'
    case 'mpeg':
      return (
        head.startsWith('ID3') ||
        (head.charCodeAt(0) === 0xff && (head.charCodeAt(1) & 0xe6) === 0xe2)
      )
    case 'wav':
      return head.startsWith('RIFF') && head.slice(8, 12) === 'WAVE'
    default:
      return false
  }
}

export function validMedia(value: unknown): value is ActivityMedia {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const media = value as ActivityMedia
  const image = Object.hasOwn(media, 'image')
  const audio = Object.hasOwn(media, 'audio')
  return (
    (image || audio) &&
    Object.hasOwn(media, 'description') === image &&
    Object.keys(media).length === (image ? 2 : 0) + (audio ? 1 : 0) &&
    (!image ||
      (validFile(media.image, 'image') &&
        typeof media.description === 'string' &&
        media.description.length <= descriptionLimit &&
        media.description.trim() !== '' &&
        !media.description.includes('\0'))) &&
    (!audio || validFile(media.audio, 'audio'))
  )
}
