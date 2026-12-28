export const themes = [
  {
    id: 'menta',
    name: 'Jardim de menta',
    colors: ['#c0e9d9', '#ffceb1', '#d9d5fa'],
  },
  {
    id: 'lavanda',
    name: 'Céu de lavanda',
    colors: ['#dcd2fa', '#ffd1df', '#b9e5f2'],
  },
  {
    id: 'pessego',
    name: 'Sol de pêssego',
    colors: ['#ffd2b8', '#ffe8a5', '#badfda'],
  },
] as const

type ThemeId = (typeof themes)[number]['id']
const key = 'fono-aparencia'
const listeners = new Set<() => void>()
let current: { id: ThemeId; persisted: boolean } = {
  id: 'menta',
  persisted: true,
}

export const readTheme = () => current
export function subscribeTheme(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function update(value: string | null, persisted: boolean) {
  const id = themes.find((t) => t.id === value)?.id ?? 'menta'
  document.documentElement.dataset.theme = id
  if (id === current.id && persisted === current.persisted) return
  current = { id, persisted }
  listeners.forEach((notify) => notify())
}

function sync(event: StorageEvent) {
  if (event.key !== null && event.key !== key) return
  try {
    if (event.storageArea && event.storageArea !== window.localStorage) return
  } catch {
    return
  }
  update(event.newValue, true)
}

// A escolha é do navegador. Não entra na ficha, na fila de gravação ou no backup.
export function applyTheme() {
  if (typeof window === 'undefined') return
  window.addEventListener('storage', sync)
  try {
    update(window.localStorage.getItem(key), true)
  } catch {
    update(current.id, false)
  }
}

export function chooseTheme(id: ThemeId) {
  let saved = true
  try {
    window.localStorage.setItem(key, id)
  } catch {
    saved = false
  }
  update(id, saved)
}
