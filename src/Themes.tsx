import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react'
import { Check, Palette, X } from 'lucide-react'
import { chooseTheme, readTheme, subscribeTheme, themes } from './themes.ts'
import './theme-picker.css'

function Options({ titleId }: { titleId: string }) {
  const current = useSyncExternalStore(subscribeTheme, readTheme, readTheme)
  return (
    <>
      <div
        className="theme-options"
        role="radiogroup"
        aria-labelledby={titleId}
        aria-describedby={titleId + '-note'}
      >
        {themes.map(({ id, colors, name }) => (
          <label className="theme-option" key={id}>
            <input
              type="radio"
              name={titleId}
              value={id}
              checked={current.id === id}
              onChange={() => chooseTheme(id)}
            />
            <span aria-hidden="true" className="theme-band">
              {colors.map((color) => (
                <span key={color} style={{ backgroundColor: color }} />
              ))}
            </span>
            <span>{name}</span>
            <span aria-hidden="true" className="theme-check">
              {current.id === id && <Check size={15} strokeWidth={2.5} />}
            </span>
          </label>
        ))}
      </div>
      <p className="theme-note" id={titleId + '-note'} role="status">
        {current.persisted
          ? 'O tema fica salvo neste navegador.'
          : 'Armazenamento indisponível. A escolha vale até recarregar a página.'}
      </p>
    </>
  )
}

export function ThemePicker({ compact = false }: { compact?: boolean }) {
  const id = useId()
  const titleId = id + '-title'
  const trigger = useRef<HTMLButtonElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    if (!open) return
    const panel = dialog.current!
    const anchor = trigger.current!
    function place() {
      const rect = anchor.getBoundingClientRect()
      const gap = 12
      const left = Math.min(
        rect.right - panel.offsetWidth,
        document.documentElement.clientWidth - panel.offsetWidth - gap,
      )
      const top = Math.min(
        rect.bottom + 8,
        window.innerHeight - panel.offsetHeight - gap,
      )
      panel.style.left = Math.max(gap, left) + 'px'
      panel.style.top = Math.max(gap, top) + 'px'
    }
    panel.showModal()
    place()
    panel
      .querySelector<HTMLInputElement>('input:checked')
      ?.focus({ preventScroll: true })
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, { passive: true })
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place)
      panel.close()
    }
  }, [open])

  if (!compact)
    return (
      <section className="theme-settings" aria-labelledby={titleId}>
        <h2 id={titleId}>Aparência</h2>
        <Options titleId={titleId} />
      </section>
    )
  return (
    <>
      <button
        className="theme-trigger"
        type="button"
        aria-label="Aparência"
        title="Aparência"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={id}
        ref={trigger}
        onClick={() => setOpen(true)}
      >
        <Palette size={21} strokeWidth={1.8} />
      </button>
      <dialog
        id={id}
        className="theme-dialog"
        aria-labelledby={titleId}
        ref={dialog}
        onClose={() => setOpen(false)}
        onClick={(e) => {
          if (e.target === e.currentTarget) e.currentTarget.close()
        }}
      >
        <div className="theme-content">
          <div className="theme-head">
            <h2 id={titleId}>Aparência</h2>
            <button
              type="button"
              aria-label="Fechar aparência"
              onClick={() => dialog.current?.close()}
            >
              <X size={19} />
            </button>
          </div>
          <Options titleId={titleId} />
        </div>
      </dialog>
    </>
  )
}
