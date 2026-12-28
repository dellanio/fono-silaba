import { useRef, useState } from 'react'
import { Copy, ExternalLink, MessageCircle } from 'lucide-react'
import {
  prettyDate,
  primaryGuardian,
  type Appointment,
  type Child,
  type Guardian,
} from './clinic'
import {
  canRemind,
  reminderText,
  whatsappDraft,
  whatsappNumber,
} from './reminder.ts'

export default function Reminder({
  slot,
  child,
  close,
}: {
  slot: Appointment
  child: Child
  close: () => void
}) {
  const primary = primaryGuardian(child)
  const [id, choose] = useState(primary.id)
  const [text, edit] = useState(() => reminderText(slot))
  const [approved, approve] = useState<Guardian | null>(null)
  const [note, notify] = useState('')
  const field = useRef<HTMLTextAreaElement>(null)
  const guardian = child.guardians.find((g) => g.id === id)
  const number = guardian && whatsappNumber(guardian.phone)
  const confirmed = guardian === approved

  function changeText(value: string) {
    edit(value)
    approve(null)
    notify('')
  }

  async function copy() {
    if (!text.trim() || !canRemind(slot, child)) return
    try {
      await navigator.clipboard.writeText(text)
      notify('Texto copiado.')
    } catch {
      field.current?.focus()
      field.current?.select()
      notify(
        'Use a opção Copiar do dispositivo para copiar o texto selecionado.',
      )
    }
  }

  function openDraft() {
    if (!guardian || !canRemind(slot, child)) return
    const url = whatsappDraft(guardian.phone, text, confirmed)
    if (!url) return
    approve(null)
    window.open(url, '_blank', 'noopener,noreferrer')
  }

  return (
    <div className="sch-form sch-reminder">
      <p className="sch-note">
        <strong>{child.name}</strong>
        <br />
        {prettyDate(slot.date)} às {slot.time} · Horário de São Paulo
      </p>
      <label>
        Responsável
        <select
          value={id}
          onChange={(e) => {
            choose(e.target.value)
            changeText(reminderText(slot))
          }}
        >
          {!guardian && <option value="">Escolha o responsável</option>}
          {child.guardians.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name} · {g.relation}
              {g.id === primary.id && ' (principal)'}
            </option>
          ))}
        </select>
      </label>
      <div className="sch-contact" aria-live="polite">
        {number ? (
          <p className="sch-inline">
            <MessageCircle size={17} />
            WhatsApp {number.display}
          </p>
        ) : (
          <p>
            {guardian?.phone.trim()
              ? 'Confira o número brasileiro com DDD na ficha.'
              : 'Sem WhatsApp cadastrado. Informe o número com DDD na ficha.'}{' '}
            Você pode copiar o texto abaixo.
          </p>
        )}
      </div>
      <label>
        Mensagem
        <textarea
          ref={field}
          rows={4}
          value={text}
          onChange={(e) => changeText(e.target.value)}
          aria-describedby="sch-privacy"
        />
      </label>
      <p className="sch-note" id="sch-privacy">
        Evite nomes e dados clínicos.
        {number &&
          ' Ao abrir o WhatsApp, você compartilha o número e o texto com o serviço. O envio é manual.'}
      </p>
      {number && guardian && (
        <label className="sch-check">
          <input
            type="checkbox"
            disabled={!text.trim()}
            checked={confirmed}
            onChange={(e) => approve(e.target.checked ? guardian : null)}
          />
          Conferi o número de {guardian.name} e o texto da mensagem.
        </label>
      )}
      <div className="sch-reminder-actions">
        <button
          className="sch-btn"
          type="button"
          disabled={!text.trim()}
          onClick={copy}
        >
          <Copy size={16} />
          Copiar texto
        </button>
        {number && (
          <button
            className="sch-btn sch-dark"
            type="button"
            disabled={!confirmed || !text.trim()}
            onClick={openDraft}
          >
            <ExternalLink size={16} />
            Abrir WhatsApp
          </button>
        )}
      </div>
      <p className="sch-note" role="status">
        {note}
      </p>
      <button className="sch-link" type="button" onClick={close}>
        Cancelar
      </button>
    </div>
  )
}
