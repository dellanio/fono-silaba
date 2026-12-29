import { useState, useEffect, useRef } from 'react'
import type { Clinic } from './clinic'
import { createCountJournal, type CountStatus } from './countJournal'
import {
  createCountStore,
  type CountAccess,
  type CountStore,
  type StoredCount,
} from './countStore'
import { sampleCounts } from './counts'
import { api, RequestFailure, type Status, type changesQueue } from './storage'

export function useCounts(
  email: string | undefined,
  locked: boolean,
  lock: () => void,
) {
  const [status, setStatus] = useState<CountStatus>('starting')
  const [journal] = useState(() => createCountJournal(setStatus))
  const store = useRef<CountStore | null>(null)
  const scope = useRef('')
  const [items, list] = useState<StoredCount[]>([])
  const [show, display] = useState(false)
  const [attempt, retry] = useState(0)
  useEffect(() => {
    if (!email || locked) return
    let alive = true
    async function connect() {
      try {
        const access = await api<CountAccess>('counts/access', {
          email: email!,
        })
        const cache = await createCountStore(window.localStorage, access)
        const records = await cache.list()
        if (!alive) return
        store.current = cache
        scope.current = access.scope
        journal.connect(cache)
        list(records)
      } catch (e) {
        if (!alive) return
        if (e instanceof RequestFailure && e.status === 401) lock()
        else journal.unavailable()
      }
    }
    void connect()
    const resume = () => {
      if (!store.current) retry((n) => n + 1)
    }
    window.addEventListener('online', resume)
    window.addEventListener('focus', resume)
    return () => {
      alive = false
      window.removeEventListener('online', resume)
      window.removeEventListener('focus', resume)
    }
  }, [email, locked, attempt, journal])
  function open(data: Clinic) {
    if (!email) {
      const draft = sampleCounts(data)
      list(draft ? [{ at: Date.now(), key: 'demo', value: '', draft }] : [])
    }
    if (!store.current && email) retry((n) => n + 1)
    display(true)
  }
  function remove(item: StoredCount, confirmed = false) {
    if (email) {
      try {
        if (!store.current?.remove(item) && !confirmed) throw Error()
      } catch {
        if (!confirmed)
          throw Error(
            'A cópia mudou ou está indisponível. Recarregue o consultório.',
          )
        journal.unavailable()
      }
    }
    list((values) => values.filter((v) => v !== item))
  }
  async function apply(item: StoredCount, revision: number) {
    if (!email) return revision
    if (!store.current?.current(item))
      throw Error(
        'A cópia mudou ou expirou. Recarregue o consultório para conferir.',
      )
    try {
      const saved = await api<{ revision: number }>('counts/recover', {
        email,
        scope: scope.current,
        revision,
        draft: item.draft,
      })
      return saved.revision
    } catch (e) {
      if (e instanceof RequestFailure && e.status === 401) lock()
      if (e instanceof RequestFailure && e.status === 0)
        throw Error(
          'Sem confirmação. A cópia foi mantida. Reabra o consultório quando a conexão voltar.',
        )
      throw e
    }
  }
  return {
    journal,
    status,
    items,
    show,
    open,
    close: () => display(false),
    remove,
    apply,
  }
}

export function useReconnect(
  status: Status,
  writer: ReturnType<typeof changesQueue>,
  locked: boolean,
) {
  useEffect(() => {
    if (!status.retryable || locked) return
    const retry = () => {
      if (writer.pending) void writer.retry()
    }
    const wait = [3000, 6000, 12000, 24000, 30000][(status.attempts ?? 1) - 1]
    const timer = wait && window.setTimeout(retry, wait)
    window.addEventListener('online', retry)
    window.addEventListener('focus', retry)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('online', retry)
      window.removeEventListener('focus', retry)
    }
  }, [status.retryable, status.attempts, locked, writer])
}
