import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { BookOpen, Clock, Plus, Search, X } from 'lucide-react'
import {
  activityLimits,
  examples,
  hasActivityText,
  saveTemplate,
  searchTemplates,
  type ActivityTemplate,
} from './activityLibrary.ts'
import { uid } from './clinic.ts'
import { forFamily, type Activity } from './domain.ts'
import { MediaEditor, MediaPreview } from './ActivityMedia.tsx'
import { colorGuide } from './colorGuide'
import './activity-library.css'

type Props = {
  templates: ActivityTemplate[]
  onSave: (templates: ActivityTemplate[]) => void
  onApply: (activity: Activity) => void
  current: Activity
  disabled?: boolean
}

export default function ActivityLibrary(props: Props) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        className="family-button family-soft activity-library-open"
        aria-haspopup="dialog"
        aria-expanded={open}
        disabled={props.disabled}
        onClick={() => setOpen(true)}
      >
        <BookOpen size={19} aria-hidden="true" />
        Biblioteca de atividades
      </button>
      {open &&
        createPortal(
          <LibraryDialog {...props} onClose={() => setOpen(false)} />,
          document.body,
        )}
    </>
  )
}

export function LibraryDialog({
  templates,
  onSave,
  onApply,
  current,
  disabled,
  onClose,
}: Props & { onClose: () => void }) {
  const id = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const title = useRef<HTMLHeadingElement>(null)
  const [query, setQuery] = useState('')
  const [draft, setDraft] = useState<ActivityTemplate | null>(null)
  const [reviewed, setReviewed] = useState(false)
  const [mediaBusy, setMediaBusy] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [message, setMessage] = useState('')
  const mine = searchTemplates(templates, query)
  const [illustrated] = useState(() => {
    const media = colorGuide()
    return examples.map((e) =>
      e.id === 'exemplo-cores' && media ? { ...e, media } : e,
    )
  })
  const samples = searchTemplates(illustrated, query)
  const editing = templates.some((item) => item.id === draft?.id)

  useEffect(() => {
    dialog.current?.showModal()
  }, [])
  useEffect(() => {
    title.current?.focus()
    if (dialog.current) dialog.current.scrollTop = 0
  }, [draft?.id])

  function reset(next: ActivityTemplate | null, notice = '') {
    setDraft(next)
    setDirty(false)
    setMediaBusy(false)
    setReviewed(false)
    setMessage(notice)
  }

  function canDiscard() {
    return (
      (!dirty && !mediaBusy) || confirm('Descartar as alterações deste modelo?')
    )
  }

  function edit<K extends keyof Activity>(field: K, value: Activity[K]) {
    setDraft((current) => current && { ...current, [field]: value })
    setReviewed(false)
    setDirty(true)
    setMessage('')
  }

  function apply(item: ActivityTemplate) {
    if (
      hasActivityText(current) &&
      !confirm('Substituir a atividade atual, inclusive os anexos?')
    )
      return
    onApply(forFamily(item))
    dialog.current?.close()
  }

  function remove(item: ActivityTemplate) {
    if (
      !confirm(
        'Excluir o modelo “' +
          item.title +
          '”? As atividades já usadas serão mantidas.',
      )
    )
      return
    onSave(templates.filter((t) => t.id !== item.id))
    setMessage('Modelo excluído.')
    title.current?.focus()
  }

  function group(items: ActivityTemplate[], own: boolean) {
    if (!items.length) return null
    return (
      <section>
        <h3>{own ? 'Meus modelos' : 'Exemplos para adaptar'}</h3>
        {items.map((item) => (
          <article key={item.id}>
            <h4>{item.title}</h4>
            <p>{item.instructions}</p>
            <p className="activity-frequency">
              <Clock size={16} aria-hidden="true" />
              {item.frequency}
            </p>
            <MediaPreview value={item.media} />
            <div className="activity-actions">
              {own && (
                <>
                  <button
                    type="button"
                    className="activity-delete"
                    aria-label={'Excluir ' + item.title}
                    disabled={disabled}
                    onClick={() => remove(item)}
                  >
                    Excluir
                  </button>
                  <button
                    type="button"
                    aria-label={'Editar ' + item.title}
                    disabled={disabled}
                    onClick={() => reset(item)}
                  >
                    Editar
                  </button>
                </>
              )}
              <button
                type="button"
                className="activity-use"
                aria-label={'Usar modelo ' + item.title}
                disabled={disabled}
                onClick={() => apply(item)}
              >
                Usar modelo
              </button>
            </div>
          </article>
        ))}
      </section>
    )
  }

  return (
    <dialog
      className="activity-library"
      ref={dialog}
      aria-labelledby={id}
      onClose={onClose}
      onCancel={(e) => {
        if (!canDiscard()) e.preventDefault()
      }}
    >
      <header>
        <h2 id={id} ref={title} tabIndex={-1}>
          {draft
            ? editing
              ? 'Editar modelo'
              : 'Novo modelo'
            : 'Biblioteca de atividades'}
        </h2>
        <button
          type="button"
          aria-label="Fechar biblioteca"
          onClick={() => {
            if (canDiscard()) dialog.current?.close()
          }}
        >
          <X size={21} aria-hidden="true" />
        </button>
      </header>
      {draft ? (
        <form
          onSubmit={(e) => {
            // O formulário de envio à família é ancestral na árvore React.
            e.stopPropagation()
            e.preventDefault()
            if (disabled || mediaBusy || !reviewed) return
            try {
              onSave(saveTemplate(templates, draft, reviewed))
              setQuery('')
              reset(null, 'Modelo salvo em Meus modelos.')
            } catch (error) {
              setMessage(
                error instanceof Error ? error.message : 'Confira os campos.',
              )
            }
          }}
        >
          <p>
            Este modelo poderá ser usado com qualquer família. Escreva
            orientações gerais.
          </p>
          <label>
            Título do modelo
            <input
              required
              maxLength={activityLimits.title}
              value={draft.title}
              onChange={(e) => edit('title', e.target.value)}
            />
          </label>
          <label>
            Como brincar
            <textarea
              required
              rows={5}
              maxLength={activityLimits.instructions}
              value={draft.instructions}
              onChange={(e) => edit('instructions', e.target.value)}
            />
          </label>
          <label>
            Frequência sugerida
            <input
              required
              maxLength={activityLimits.frequency}
              value={draft.frequency}
              onChange={(e) => edit('frequency', e.target.value)}
            />
          </label>
          <MediaEditor
            value={draft.media}
            onChange={(media) => edit('media', media)}
            onBusy={setMediaBusy}
            disabled={disabled}
          />
          <label className="activity-review">
            <input
              type="checkbox"
              required
              checked={reviewed}
              disabled={disabled || mediaBusy}
              onChange={(e) => setReviewed(e.target.checked)}
            />
            Revisei o modelo e os anexos. Confirmo que não contêm nomes, dados
            clínicos, imagens ou vozes de crianças.
          </label>
          {message && <p role="alert">{message}</p>}
          <div className="activity-actions">
            <button
              type="button"
              onClick={() => {
                if (canDiscard()) reset(null)
              }}
            >
              Cancelar
            </button>
            <button
              className="activity-primary"
              type="submit"
              disabled={!reviewed || mediaBusy || disabled}
            >
              Salvar modelo
            </button>
          </div>
        </form>
      ) : (
        <>
          <p>Use uma cópia e adapte o texto antes de enviar à família.</p>
          <div className="activity-toolbar">
            <label>
              <Search size={18} aria-hidden="true" />
              <input
                type="search"
                aria-label="Buscar modelos"
                placeholder="Buscar modelos"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value)
                  setMessage('')
                }}
              />
            </label>
            <button
              type="button"
              className="activity-primary"
              disabled={disabled}
              onClick={() =>
                reset({ id: uid(), title: '', instructions: '', frequency: '' })
              }
            >
              <Plus size={18} aria-hidden="true" />
              Novo modelo
            </button>
          </div>
          <p role="status">
            {message ||
              (!mine.length && !samples.length
                ? 'Nenhum modelo encontrado.'
                : '')}
          </p>
          {group(mine, true)}
          {group(samples, false)}
        </>
      )}
    </dialog>
  )
}
