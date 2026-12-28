import { useEffect, useRef, useState } from 'react'
import type { FamilyLink } from './portal'
import { api, RequestFailure } from './storage'

type Result = {
  links: FamilyLink[]
  token?: string
  id?: string
  issued?: { id: string; token: string }[]
}
export type Sharing = {
  links: FamilyLink[]
  busy: boolean
  ready: boolean
  problem: string
  getUrl: (id: string) => string | undefined
  create: (
    visitId: string,
    summary?: string,
    guardianIds?: string[],
  ) => Promise<void>
  revoke: (id: string) => Promise<void>
  refresh: () => Promise<void>
}

// Os retornos têm ciclo de vida próprio. A atualização não troca o rascunho aberto.
export function useSharing(
  revision: number | null,
  paused: boolean,
  lock: (value: boolean) => void,
): Sharing | undefined {
  const [links, setLinks] = useState<FamilyLink[]>([])
  const [ready, setReady] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problem, show] = useState('')
  const issued = useRef(new Map<string, string>())
  const order = useRef(0)
  const writing = useRef(false)
  async function request(
    action: 'list' | 'create' | 'revoke',
    fields: object = {},
  ) {
    if (revision === null || paused || writing.current) return
    const ticket = ++order.current
    const change = action !== 'list'
    if (change) {
      writing.current = true
      setBusy(true)
      show('')
    }
    try {
      const result = await api<Result>('family/' + action, {
        revision,
        ...fields,
      })
      if (ticket !== order.current) return
      if (result.token && result.id) issued.current.set(result.id, result.token)
      for (const entry of result.issued ?? [])
        issued.current.set(entry.id, entry.token)
      for (const id of issued.current.keys()) {
        if (
          !result.links.some(
            (link) =>
              link.id === id && !link.revoked && link.expires > Date.now(),
          )
        )
          issued.current.delete(id)
      }
      setLinks(result.links)
      setReady(true)
      show('')
    } catch (e) {
      if (ticket !== order.current) return
      if (e instanceof RequestFailure && e.status === 401) lock(true)
      else {
        setReady(false)
        show(
          e instanceof Error
            ? e.message
            : 'Não foi possível atualizar as atividades.',
        )
      }
    } finally {
      if (change) {
        writing.current = false
        setBusy(false)
      }
    }
  }
  useEffect(() => {
    if (revision === null || paused) return
    const refresh = () => {
      if (!document.hidden) void request('list')
    }
    refresh()
    const timer = window.setInterval(refresh, 20000)
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', refresh)
      if (!writing.current) order.current++
    }
  }, [revision, paused])
  if (revision === null) return
  return {
    links,
    busy,
    ready,
    problem,
    getUrl(id) {
      const token = issued.current.get(id)
      return token
        ? new URL('/familia#' + token, location.origin).href
        : undefined
    },
    create: (visitId, summary, guardianIds) =>
      request('create', {
        visitId,
        guardianIds,
        ...(summary === undefined ? {} : { summary, summaryReviewed: true }),
      }),
    revoke: (id) => request('revoke', { id }),
    refresh: () => request('list'),
  }
}
