import { uid, sameRecord, type Clinic, type Visit } from './clinic.ts'
import { prepareCounts, tally, type CountDraft } from './counts.ts'
import type { CountStore, StoredCount } from './countStore.ts'

type Pending = {
  id: string
  draft: CountDraft
  last: Visit
  item?: StoredCount
  task?: Promise<void>
  error?: boolean
}
export type CountStatus =
  | 'starting'
  | 'ready'
  | 'writing'
  | 'saved'
  | 'unavailable'

// Uma entrada por aba e atendimento. Uma confirmação antiga nunca apaga uma contagem mais nova.
export function createCountJournal(report: (status: CountStatus) => void) {
  const pending = new Map<string, Pending>()
  let store: CountStore | undefined
  let sending: Clinic | undefined
  let failed = false
  function status() {
    const active = [...pending.values()]
    report(
      failed || active.some((p) => p.error)
        ? 'unavailable'
        : !store
          ? 'starting'
          : !active.length
            ? 'ready'
            : active.every((p) => p.item?.draft === p.draft)
              ? 'saved'
              : 'writing',
    )
  }
  function persist(p: Pending) {
    const draft = p.draft
    const current = () => pending.get(draft.id) === p && p.draft === draft
    if (store) {
      p.task = store
        .save(p.id, draft, current)
        .then((item) => {
          if (current()) {
            p.item = item
            p.error = false
            status()
          }
        })
        .catch(() => {
          if (current()) {
            p.error = true
            status()
          }
        })
    }
    status()
  }
  function connect(value: CountStore) {
    store = value
    failed = false
    for (const p of pending.values()) persist(p)
    status()
  }
  function capture(original: Visit | null, last: Visit) {
    const old = pending.get(last.id)
    const transit = sending?.visits.find(
      (v) => v.id === last.id && !v.session.closed,
    )
    if (old) {
      old.last = last
      old.draft = {
        ...old.draft,
        sent: transit ? tally(transit) : null,
        latest: tally(last),
      }
      persist(old)
    } else {
      const p = {
        id: uid(),
        draft: prepareCounts(original, last, transit),
        last,
      }
      pending.set(last.id, p)
      persist(p)
    }
  }
  function begin(data: Clinic) {
    sending = data
    for (const p of pending.values()) {
      const next = data.visits.find((v) => v.id === p.last.id)
      if (!next || next.session.closed) continue
      const sent = tally(next)
      if (
        sameRecord(sent, p.draft.sent) ||
        (sameRecord(sent, p.draft.latest) && !p.draft.sent)
      )
        continue
      p.draft = { ...p.draft, sent }
      persist(p)
    }
  }
  function confirm(data: Clinic) {
    sending = undefined
    if (!pending.size) return
    for (const [id, p] of pending) {
      const saved = data.visits.find((v) => v.id === id)
      if (!saved) continue
      if (saved === p.last) {
        pending.delete(id)
        try {
          if (p.item) store?.remove(p.item)
        } catch {
          failed = true
        }
      } else if (!saved.session.closed) {
        p.draft = { ...p.draft, base: tally(saved), sent: null }
        persist(p)
      }
    }
    status()
  }
  return {
    connect,
    capture,
    begin,
    confirm,
    unavailable() {
      failed = true
      status()
    },
    async settled() {
      await Promise.all([...pending.values()].map((p) => p.task))
    },
  }
}
