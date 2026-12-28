import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Check, X } from 'lucide-react'

// O dialog nativo mantém o foco no rascunho e impede trocar de ficha por engano.
export default function Editor({
  title,
  discardText = 'Descartar as alterações desta ficha?',
  action,
  dirty,
  children,
  close,
  submit,
}: {
  title: string
  discardText?: string
  action?: string
  dirty: boolean
  children: ReactNode
  close: () => void
  submit?: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [discard, ask] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    const d = ref.current!
    d.showModal()
    return () => d.close()
  }, [])
  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])
  const cancel = () => (dirty ? ask(true) : close())
  return (
    <dialog
      ref={ref}
      className="kids-editor"
      aria-labelledby="kids-title"
      onCancel={(e) => {
        e.preventDefault()
        if (discard) ask(false)
        else cancel()
      }}
    >
      <form
        autoComplete="off"
        onChange={() => setError('')}
        onSubmit={(e) => {
          e.preventDefault()
          if (discard) return
          try {
            submit?.()
          } catch (err) {
            setError(
              err instanceof Error ? err.message : 'Confira os dados da ficha.',
            )
          }
        }}
      >
        <div className="kids-line kids-head">
          <h2 id="kids-title">{title}</h2>
          <button
            type="button"
            className="kids-icon"
            aria-label="Fechar"
            onClick={cancel}
          >
            <X size={20} />
          </button>
        </div>
        <div className="kids-fields" inert={discard}>
          {children}
        </div>
        <div className="kids-foot">
          {discard ? (
            <>
              <p role="alert">{discardText}</p>
              <div className="kids-group">
                <button
                  type="button"
                  className="kids-btn kids-warn"
                  onClick={close}
                >
                  Descartar
                </button>
                <button
                  type="button"
                  className="kids-btn kids-dark"
                  onClick={() => ask(false)}
                >
                  Continuar editando
                </button>
              </div>
            </>
          ) : (
            <>
              {error && <p role="alert">{error}</p>}
              <div className="kids-group">
                <button type="button" className="kids-btn" onClick={cancel}>
                  {action ? 'Cancelar' : 'Fechar'}
                </button>
                {action && (
                  <button className="kids-btn kids-dark" type="submit">
                    <Check size={16} /> {action}
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </form>
    </dialog>
  )
}
