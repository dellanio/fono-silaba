import type { LogDemo } from './audit'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  Check,
  Download,
  FileCheck2,
  FilePenLine,
  FileSearch,
  LockKeyhole,
  X,
} from 'lucide-react'
import type { Clinic } from './clinic'
import type { DocumentRequest } from './filenames'
import { saveBlob } from './download'
import { RequestFailure } from './storage'
import {
  archivedPdf,
  confirmDocument,
  fileDigest,
  identity,
  reviewDocument,
  type Review,
  type HistoryEntry,
  type Simulation,
} from './signatures'
import './signature-dialog.css'

const formatTime = (at: number | string) =>
  new Date(at).toLocaleString('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone: 'America/Sao_Paulo',
  })
const failure = (error: unknown) =>
  error instanceof Error
    ? error.message
    : 'Não foi possível preparar o documento.'

function PdfLink({
  blob,
  name,
  children,
  className,
  onClick,
}: {
  blob: Blob
  name: string
  children: ReactNode
  className: string
  onClick?: () => void
}) {
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    const link = URL.createObjectURL(blob)
    setUrl(link)
    return () => URL.revokeObjectURL(link)
  }, [blob])
  return (
    <a
      className={'sig-btn ' + className}
      href={url}
      download={name}
      onClick={url ? onClick : undefined}
    >
      <Download size={17} aria-hidden />
      {children}
    </a>
  )
}

function CopyRow({
  copy,
  current,
  revision,
  lock,
}: {
  copy: HistoryEntry
  current: boolean
  revision: number | null
  lock: () => void
}) {
  const simulated = 'pdf' in copy
  const [status, say] = useState('')
  const [busy, working] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  async function download() {
    working(true)
    say('')
    try {
      const blob = await archivedPdf(copy, revision)
      saveBlob(
        blob,
        'Assinado_' + copy.code + '.pdf',
        file.current?.parentElement ?? document.body,
      )
    } catch (e) {
      if (e instanceof RequestFailure && e.status === 401) lock()
      else say(failure(e))
    } finally {
      working(false)
    }
  }
  async function compare(selected: File) {
    say('Conferindo o arquivo…')
    working(true)
    try {
      if (selected.size > 25 * 1024 * 1024)
        throw new Error('Selecione o PDF original de até 25 MiB.')
      say(
        (await fileDigest(selected)) === copy.digest
          ? 'Arquivo idêntico à cópia registrada.'
          : 'Arquivo diferente. Confira a versão selecionada.',
      )
    } catch (e) {
      say(failure(e))
    } finally {
      working(false)
    }
  }
  return (
    <article className="sig-copy">
      <div className="sig-row">
        <FileCheck2 size={22} aria-hidden />
        <div>
          <strong>
            {simulated
              ? 'Simulação sem assinatura'
              : 'Via assinada por ' + copy.certificate}
          </strong>
          <p>
            {formatTime(copy.at)} · {copy.code}
          </p>
        </div>
        {current && <span className="sig-tag">Atual</span>}
      </div>
      <div className="sig-actions">
        {simulated ? (
          <PdfLink
            blob={copy.pdf}
            className="sig-main"
            name={'Simulacao_' + copy.code + '.pdf'}
          >
            Baixar simulação
          </PdfLink>
        ) : (
          <button
            className="sig-btn sig-main"
            disabled={busy}
            onClick={download}
          >
            <Download size={17} aria-hidden />
            Baixar via assinada
          </button>
        )}
        <button
          className="sig-btn"
          disabled={busy}
          onClick={() => file.current?.click()}
        >
          <FileSearch size={17} aria-hidden />
          Conferir arquivo
        </button>
        <input
          ref={file}
          type="file"
          hidden
          accept="application/pdf,.pdf"
          aria-label="Selecionar PDF para comparação"
          onChange={(e) => {
            const selected = e.target.files?.[0]
            e.target.value = ''
            if (selected) void compare(selected)
          }}
        />
      </div>
      {status && <p role="status">{status}</p>}
      <details>
        <summary>Dados para conferência</summary>
        <p>
          A comparação é feita neste navegador e verifica se os arquivos são
          iguais.{' '}
          {!simulated &&
            'Para validar a assinatura e o certificado, use um leitor de PDF compatível.'}
        </p>
        <p>SHA-256 do PDF</p>
        <code>{copy.digest}</code>
        {!simulated && (
          <>
            <p>Certificado com validade até {formatTime(copy.validUntil)}</p>
            <p>SHA-256 do certificado</p>
            <code>{copy.fingerprint}</code>
          </>
        )}
      </details>
    </article>
  )
}

export default function SignatureDialog({
  log,
  data,
  item,
  revision,
  simulations,
  lock,
  close,
}: {
  data: Clinic
  item: DocumentRequest
  revision: number | null
  log?: LogDemo
  simulations: Simulation[]
  lock: () => void
  close: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const password = useRef<HTMLInputElement>(null)
  const [outdated, setOutdated] = useState(false)
  const [review, setReview] = useState<Review>()
  const [downloaded, markDownloaded] = useState(false)
  const [agreed, agree] = useState(false)
  const [busy, working] = useState(false)
  const [error, warn] = useState('')
  const [done, finish] = useState(false)
  const [attempt, retry] = useState(0)
  const { title, child, author } = identity(data, item)
  const demo = revision === null
  const proposal = review?.proposal
  useEffect(() => {
    const node = dialog.current!
    node.showModal()
    return () => node.close()
  }, [])
  useEffect(() => {
    let live = true
    setReview(undefined)
    warn('')
    markDownloaded(false)
    agree(false)
    finish(false)
    setOutdated(false)
    reviewDocument(data, item, revision, simulations)
      .then((result) => {
        if (live) setReview(result)
      })
      .catch((e) => {
        if (!live) return
        if (e instanceof RequestFailure && e.status === 401) lock()
        else {
          setOutdated(e instanceof RequestFailure && e.status === 409)
          warn(failure(e))
        }
      })
    return () => {
      live = false
    }
  }, [data, item, revision, simulations, attempt])
  async function submit() {
    if (!review || !proposal || !agreed || !downloaded || busy) return
    working(true)
    warn('')
    const value = password.current?.value ?? ''
    if (password.current) password.current.value = ''
    try {
      const copy = await confirmDocument(
        item,
        revision,
        review,
        value,
        simulations,
      )
      log?.({
        kind: 'signed',
        ref: item.id,
        childId: 'childId' in item ? item.childId : item.id,
      })
      setReview({
        sourceDigest: review.sourceDigest,
        current: copy.id,
        history: [copy, ...review.history],
      })
      finish(true)
      dialog.current?.scrollTo(0, 0)
    } catch (e) {
      if (e instanceof RequestFailure && e.status === 401) lock()
      else warn(failure(e))
    } finally {
      working(false)
    }
  }
  return (
    <dialog
      ref={dialog}
      className="sig-window"
      aria-labelledby="sig-title"
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) close()
      }}
    >
      <header className="sig-row">
        <div className="sig-icon">
          <FilePenLine size={22} aria-hidden />
        </div>
        <div>
          <p className="micro">{demo ? 'Demonstração' : 'Certificado A1'}</p>
          <h2 id="sig-title">Assinatura digital</h2>
        </div>
        <button
          className="sig-close"
          disabled={busy}
          aria-label="Fechar assinatura"
          onClick={close}
        >
          <X size={21} aria-hidden />
        </button>
      </header>
      <div className="sig-body">
        <section className="sig-summary">
          <h3>{title}</h3>
          <strong>{child}</strong>
          <p>
            {author.name} · CRFa {author.crfa}
          </p>
          {'kind' in item && (
            <p>
              <strong>Uso interno.</strong> O PDF inclui a ficha completa,
              contatos, rascunhos e observações privadas, mesmo com filtros
              ativos. Para compartilhar um resumo, use Relatórios.
            </p>
          )}
        </section>
        {demo && (
          <p>
            Esta simulação gera um PDF sem assinatura digital. As últimas 12
            simulações ficam nesta aba até você recarregar a página.
          </p>
        )}
        {!review && !error && <p role="status">Preparando a prévia…</p>}
        {review?.problem && <p role="status">{review.problem}</p>}
        {proposal && (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void submit()
            }}
            autoComplete="off"
          >
            <PdfLink
              className="sig-preview"
              blob={proposal.pdf}
              name={'Previa_' + proposal.code + '.pdf'}
              onClick={() => markDownloaded(true)}
            >
              Baixar prévia <span>{proposal.code}</span>
            </PdfLink>
            {!demo && (
              <p>
                Confira o PDF antes de assinar. A prévia vale até{' '}
                {formatTime(proposal.expires)} (Brasília). O certificado público
                pode incluir o CPF da titular.
              </p>
            )}
            <label className="sig-check">
              <input
                type="checkbox"
                disabled={!downloaded || busy}
                required
                checked={agreed}
                onChange={(e) => agree(e.target.checked)}
              />
              {demo
                ? 'Revisei a prévia e quero simular a assinatura.'
                : 'Revisei esta via e autorizo a assinatura com meu certificado.'}
            </label>
            {!demo && (
              <label className="sig-secret">
                Senha do certificado A1
                <input
                  ref={password}
                  required
                  type="password"
                  autoComplete="off"
                  disabled={!agreed || busy}
                  maxLength={512}
                  aria-describedby="sig-password-help"
                />
                <small id="sig-password-help">
                  Usada apenas nesta assinatura pelo servidor local.
                </small>
              </label>
            )}
            <button
              className="sig-btn sig-main"
              type="submit"
              disabled={!agreed || busy}
            >
              <LockKeyhole size={17} aria-hidden />
              {busy
                ? 'Preparando via…'
                : demo
                  ? 'Simular assinatura'
                  : 'Assinar PDF'}
            </button>
          </form>
        )}
        {error && (
          <div role="alert" className="sig-error">
            <p>{error}</p>
            {outdated ? (
              <button
                className="sig-btn"
                onClick={() => window.location.reload()}
              >
                Recarregar consultório
              </button>
            ) : (
              <button
                className="sig-btn"
                disabled={busy}
                onClick={() => retry((n) => n + 1)}
              >
                Atualizar prévia
              </button>
            )}
          </div>
        )}
        {done && (
          <strong className="sig-row" role="status">
            <Check size={20} aria-hidden />
            {demo ? 'Simulação concluída' : 'PDF assinado e arquivado'}
          </strong>
        )}
        {!!review?.history.length && (
          <section className="sig-history" aria-label="Histórico de cópias">
            <h3>{demo ? 'Simulações nesta aba' : 'Vias assinadas'}</h3>
            {review.history.map((copy) => (
              <CopyRow
                key={copy.id}
                copy={copy}
                current={review.current === copy.id}
                revision={revision}
                lock={lock}
              />
            ))}
          </section>
        )}
      </div>
    </dialog>
  )
}
