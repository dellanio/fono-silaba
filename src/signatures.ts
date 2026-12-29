import { uid, type Clinic } from './clinic.ts'
import {
  documentKind,
  receiptNumber,
  type DocumentRequest,
} from './filenames.ts'
import { api } from './storage.ts'

type Copy = {
  id: string
  code: string
  at: number
  sourceDigest: string
  digest: string
}
export type SignedCopy = Copy & {
  certificate: string
  fingerprint: string
  validUntil: string
}
export type Simulation = Copy & { pdf: Blob; documentId: string; kind: string }
export type HistoryEntry = SignedCopy | Simulation
type Proposal = {
  code: string
  previewDigest: string
  ticket: string
  expires: number
  pdf: Blob
}
export type Review = {
  history: HistoryEntry[]
  current?: string
  sourceDigest: string
  problem?: string
  proposal?: Proposal
}
type ServerReview = Omit<Review, 'proposal'> &
  Partial<Omit<Proposal, 'pdf'>> & { previewPdf?: string }

export function identity(data: Clinic, item: DocumentRequest) {
  if ('kind' in item)
    return {
      title: 'Prontuário completo',
      child: data.children.find((c) => c.id === item.id)?.name,
      author: data.profile,
    }
  const child = item.childName
  if ('recordedOn' in item)
    return {
      title: 'Plano individual · versão ' + item.version,
      child,
      author: { name: item.professional, crfa: item.crfa },
    }
  return {
    child,
    author: item.author,
    title:
      'number' in item
        ? 'Recibo ' + receiptNumber(item.number)
        : 'Relatório para ' +
          item.recipient.toLocaleLowerCase('pt-BR') +
          ' · versão ' +
          item.version,
  }
}

export async function fileDigest(blob: Blob) {
  if (!crypto.subtle)
    throw new Error(
      'Abra o arquivo em um navegador com suporte à conferência SHA-256.',
    )
  const value = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())
  return Array.from(new Uint8Array(value), (v) =>
    v.toString(16).padStart(2, '0'),
  ).join('')
}

async function verifiedBlob(value: string, digest: string) {
  const bytes = Uint8Array.from(atob(value), (c) => c.charCodeAt(0))
  const pdf = new Blob([bytes], { type: 'application/pdf' })
  if ((await fileDigest(pdf)) !== digest)
    throw new Error('A cópia recebida diverge da original. Reabra o documento.')
  return pdf
}

export async function reviewDocument(
  data: Clinic,
  item: DocumentRequest,
  revision: number | null,
  simulations: Simulation[],
): Promise<Review> {
  const kind = documentKind(item)
  const id = item.id
  if (revision !== null) {
    const {
      history,
      current,
      sourceDigest,
      problem,
      previewDigest,
      previewPdf,
      code,
      ticket,
      expires,
    } = await api<ServerReview>('signatures/review', { revision, kind, id })
    const result = { history, current, sourceDigest, problem }
    if (current || problem) return result
    if (!previewPdf || !ticket || !expires || !code || !previewDigest)
      throw new Error('Prévia indisponível. Reabra o documento.')
    const pdf = await verifiedBlob(previewPdf, previewDigest)
    return {
      ...result,
      proposal: { code, previewDigest, ticket, expires, pdf },
    }
  }
  if (import.meta.env.MODE === 'portable' || import.meta.env.DEV) {
    const { offlineFile, simulatePdf } = await import('./offline')
    const source = await offlineFile(data, item)
    const sourceDigest = await fileDigest(source)
    const history = simulations.filter(
      (copy) => copy.documentId === id && copy.kind === kind,
    )
    const current = history.find(
      (copy) => copy.sourceDigest === sourceDigest,
    )?.id
    if (current) return { history, current, sourceDigest }
    const code = uid().slice(0, 12).toUpperCase()
    const { name, crfa } = identity(data, item).author
    const pdf = await simulatePdf(source, {
      name,
      crfa,
      code,
      date: new Date().toISOString(),
    })
    const previewDigest = await fileDigest(pdf)
    return {
      history,
      sourceDigest,
      proposal: { code, previewDigest, pdf, ticket: '', expires: 0 },
    }
  }
  throw new Error('Entre no consultório para conferir o documento.')
}

export async function confirmDocument(
  item: DocumentRequest,
  revision: number | null,
  review: Review,
  password: string,
  simulations: Simulation[],
) {
  const { proposal, sourceDigest } = review
  if (!proposal) throw new Error('Reabra a prévia.')
  const { ticket, previewDigest, pdf, code } = proposal
  if (revision !== null)
    return api<SignedCopy>('signatures/confirm', {
      revision,
      ticket,
      previewDigest,
      password,
      reviewed: true,
    })
  const copy: Simulation = {
    id: uid(),
    documentId: item.id,
    kind: documentKind(item),
    sourceDigest,
    code,
    at: Date.now(),
    pdf,
    digest: previewDigest,
  }
  simulations.unshift(copy)
  if (simulations.length > 12) simulations.pop()
  return copy
}

export async function archivedPdf(copy: HistoryEntry, revision: number | null) {
  if ('pdf' in copy) return copy.pdf
  if (revision === null)
    throw new Error('Entre no consultório para baixar a via assinada.')
  const { pdf } = await api<{ pdf: string }>('signatures/download', {
    revision,
    id: copy.id,
  })
  return verifiedBlob(pdf, copy.digest)
}
