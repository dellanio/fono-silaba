import type { CountDraft } from './counts.ts'

export type CountAccess = { scope: string; secret: string }
export type StoredCount = {
  key: string
  value: string
  at: number
  draft: CountDraft | null
}
export const countLifetime = 24 * 60 * 60 * 1000
const prefix = 'fono.pending-counts.v1.'
const encode = new TextEncoder()
const decode = new TextDecoder()
function pack(bytes: Uint8Array) {
  let s = ''
  for (let i = 0; i < bytes.length; i += 8192)
    s += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return btoa(s)
}
function unpack(value: string) {
  return Uint8Array.from(atob(value), (c) => c.charCodeAt(0))
}

export async function createCountStore(
  storage: Storage,
  access: CountAccess,
  clock = Date.now,
) {
  const key = await crypto.subtle.importKey(
    'raw',
    unpack(access.secret),
    'AES-GCM',
    false,
    ['encrypt', 'decrypt'],
  )
  const scope = prefix + access.scope + '.'
  const params = (name: string, at: number, iv: Uint8Array<ArrayBuffer>) => ({
    name: 'AES-GCM',
    iv,
    additionalData: encode.encode(name + '|' + at),
  })
  const current = (entry: StoredCount) =>
    entry.key.startsWith(scope) &&
    entry.at + countLifetime > clock() &&
    storage.getItem(entry.key) === entry.value
  function remove(entry: StoredCount) {
    if (
      !entry.key.startsWith(scope) ||
      storage.getItem(entry.key) !== entry.value
    )
      return false
    storage.removeItem(entry.key)
    return true
  }
  async function save(id: string, draft: CountDraft, latest = () => true) {
    const name = scope + id,
      at = clock(),
      iv = crypto.getRandomValues(new Uint8Array(12))
    const encrypted = await crypto.subtle.encrypt(
      params(name, at, iv),
      key,
      encode.encode(JSON.stringify(draft)),
    )
    const value = [at, pack(iv), pack(new Uint8Array(encrypted))].join('.')
    const entry = { key: name, at, value, draft }
    // O servidor ou um toque mais recente podem terminar antes da cifra.
    if (latest()) storage.setItem(name, value)
    return entry
  }
  async function list() {
    const entries: StoredCount[] = []
    for (let i = storage.length - 1; i >= 0; i--) {
      const name = storage.key(i)
      if (!name?.startsWith(prefix)) continue
      const value = storage.getItem(name)
      if (!value) continue
      const [time, iv, bytes] = value.split('.')
      const at = Number(time)
      if (Number.isSafeInteger(at) && at + countLifetime <= clock()) {
        if (storage.getItem(name) === value) storage.removeItem(name)
        continue
      }
      if (name.startsWith(scope))
        entries.push({
          key: name,
          value,
          at: Number.isSafeInteger(at) ? at : 0,
          draft: null,
        })
      if (!Number.isSafeInteger(at) || !name.startsWith(scope)) continue
      try {
        const plain = await crypto.subtle.decrypt(
          params(name, at, unpack(iv)),
          key,
          unpack(bytes),
        )
        entries[entries.length - 1].draft = JSON.parse(decode.decode(plain))
      } catch {
        /* Uma cópia ilegível não impede consultar as demais. */
      }
    }
    return entries.sort((a, b) => b.at - a.at)
  }
  return { save, list, current, remove }
}
export type CountStore = Awaited<ReturnType<typeof createCountStore>>
