import { useEffect, useRef, useState } from 'react'
import { AudioLines, ImagePlus, Mic, Square, Trash2 } from 'lucide-react'
import {
  type ActivityMedia,
  audioLimit,
  descriptionLimit,
  imageLimit,
  validMedia,
} from './media.ts'
import './activity-media.css'

const seconds = 20
const photoTypes = ['image/jpeg', 'image/png', 'image/webp']
const voiceTypes = [
  'audio/mpeg',
  'audio/wav',
  'audio/mp4',
  'audio/webm',
  'audio/ogg',
]

function readFile(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(Error('Não foi possível ler o arquivo.'))
    reader.readAsDataURL(blob)
  })
}

async function photo(file: File) {
  if (
    !photoTypes.includes(file.type) ||
    !file.size ||
    file.size > 12 * 1024 * 1024
  )
    throw Error('Escolha uma imagem JPG, PNG ou WebP de até 12 MB.')
  // Somente os pixels redesenhados no canvas são incluídos na atividade.
  const picture = new Image()
  const url = URL.createObjectURL(file)
  try {
    picture.src = url
    await picture.decode()
    const { naturalWidth: w, naturalHeight: h } = picture
    if (!w || !h || w * h > 32000000)
      throw Error('Escolha uma imagem de até 32 megapixels.')
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d')
    if (!context) throw Error('Este navegador não consegue preparar imagens.')
    for (const side of [900, 680, 480, 320]) {
      const scale = Math.min(1, side / Math.max(w, h))
      canvas.width = Math.max(1, Math.round(w * scale))
      canvas.height = Math.max(1, Math.round(h * scale))
      context.fillStyle = '#fff'
      context.fillRect(0, 0, canvas.width, canvas.height)
      context.drawImage(picture, 0, 0, canvas.width, canvas.height)
      const jpeg = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/jpeg', 0.8),
      )
      if (jpeg && jpeg.size <= imageLimit) return readFile(jpeg)
    }
    throw Error('Escolha uma imagem mais simples ou menor.')
  } finally {
    URL.revokeObjectURL(url)
  }
}

async function voice(file: Blob) {
  if (!file.size || file.size > audioLimit)
    throw Error(
      'Escolha um áudio de até 220 KB ou faça uma gravação mais curta.',
    )
  const mime = file.type.toLowerCase().split(';')[0]
  const type =
    mime === 'audio/x-m4a'
      ? 'audio/mp4'
      : mime === 'audio/x-wav'
        ? 'audio/wav'
        : mime === 'audio/mp3'
          ? 'audio/mpeg'
          : mime
  if (!voiceTypes.includes(type))
    throw Error('Escolha um áudio MP3, WAV, M4A, WebM ou Ogg.')
  const audio = await readFile(file.slice(0, file.size, type))
  if (!validMedia({ audio }))
    throw Error('Não foi possível reconhecer o áudio. Escolha outro arquivo.')
  return audio
}

function recorderFormat() {
  if (
    typeof MediaRecorder === 'undefined' ||
    !MediaRecorder.isTypeSupported ||
    !navigator.mediaDevices?.getUserMedia
  )
    return
  return [
    'audio/webm;codecs=opus',
    'audio/ogg;codecs=opus',
    'audio/mp4',
    'audio/webm',
  ].find((t) => MediaRecorder.isTypeSupported(t))
}

export async function recordVoice(
  format: string,
  signal: AbortSignal,
  start: (stop: () => void) => void,
): Promise<Blob> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    signal.throwIfAborted()
    const recorder = new MediaRecorder(stream, {
      mimeType: format,
      audioBitsPerSecond: 32000,
    })
    const chunks: Blob[] = []
    return await new Promise<Blob>((resolve, reject) => {
      const stop = () => {
        if (recorder.state === 'recording') recorder.stop()
      }
      recorder.ondataavailable = (event) => chunks.push(event.data)
      recorder.onerror = () =>
        reject(Error('Não foi possível terminar a gravação.'))
      recorder.onstop = () =>
        resolve(new Blob(chunks, { type: recorder.mimeType || format }))
      recorder.start()
      timer = setTimeout(stop, seconds * 1000)
      signal.addEventListener(
        'abort',
        () => {
          stop()
          reject(signal.reason)
        },
        { once: true },
      )
      start(stop)
    })
  } finally {
    clearTimeout(timer)
    stream.getTracks().forEach((track) => track.stop())
  }
}

function Player({
  src,
  review = false,
  onError,
}: {
  src: string
  review?: boolean
  onError?: () => void
}) {
  return (
    <audio
      controls
      preload={review ? 'metadata' : 'none'}
      aria-label="Orientação em áudio"
      src={src}
      onError={onError}
    >
      Este navegador não oferece reprodução de áudio.
    </audio>
  )
}

export function MediaPreview({ value }: { value?: ActivityMedia }) {
  if (!validMedia(value)) return null
  return (
    <div className="media-preview">
      {value.image && (
        <img loading="lazy" src={value.image} alt={value.description} />
      )}
      {value.audio && (
        <div>
          <p>
            <AudioLines size={18} aria-hidden /> Orientação em áudio
          </p>
          <Player src={value.audio} />
        </div>
      )}
    </div>
  )
}

type Props = {
  value?: ActivityMedia
  onChange: (value: ActivityMedia | undefined) => void
  disabled?: boolean
  onBusy?: (busy: boolean) => void
}
type Draft = { image: string; description: string } | { audio: string }
type Step = 'photo' | 'audio' | 'permission' | 'recording'

export function MediaEditor({
  value: input,
  onChange,
  disabled,
  onBusy,
}: Props) {
  const value = validMedia(input) ? input : undefined
  const [step, setStep] = useState<Step | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [error, warn] = useState('')
  const [left, remaining] = useState(seconds)
  const action = useRef<AbortController | null>(null)
  const stop = useRef<(() => void) | null>(null)
  const imageFile = useRef<HTMLInputElement>(null)
  const audioFile = useRef<HTMLInputElement>(null)
  const format = recorderFormat()
  const busy = !!step || !!draft
  useEffect(() => {
    onBusy?.(busy)
    return () => {
      if (busy) onBusy?.(false)
    }
  }, [onBusy, busy])

  function clear() {
    action.current?.abort()
    action.current = null
    stop.current = null
    setStep(null)
    setDraft(null)
    warn('')
  }
  useEffect(() => () => action.current?.abort(), [])
  useEffect(() => {
    if (step !== 'recording' && step !== 'permission') return
    const interrupt = () => {
      clear()
      warn('A gravação foi cancelada ao sair da tela.')
    }
    const visibility = () => {
      if (document.hidden) interrupt()
    }
    document.addEventListener('visibilitychange', visibility)
    window.addEventListener('pagehide', interrupt)
    return () => {
      document.removeEventListener('visibilitychange', visibility)
      window.removeEventListener('pagehide', interrupt)
    }
  }, [step])
  useEffect(() => {
    if (step !== 'recording') return
    const started = Date.now()
    const timer = window.setInterval(
      () =>
        remaining(
          Math.max(0, seconds - Math.floor((Date.now() - started) / 1000)),
        ),
      250,
    )
    return () => {
      window.clearInterval(timer)
    }
  }, [step])

  async function prepare(kind: 'audio' | 'photo' | 'permission', file?: File) {
    if (disabled || busy || action.current) return
    const job = new AbortController()
    action.current = job
    warn('')
    setStep(kind)
    try {
      let next: Draft
      if (file && kind === 'photo') {
        next = { image: await photo(file), description: '' }
      } else {
        const data =
          file ??
          (await recordVoice(format!, job.signal, (finish) => {
            stop.current = finish
            remaining(seconds)
            setStep('recording')
          }))
        if (job.signal.aborted) return
        setStep('audio')
        next = { audio: await voice(data) }
      }
      if (!job.signal.aborted) setDraft(next)
    } catch (e) {
      if (!job.signal.aborted)
        warn(
          e instanceof Error && !(e instanceof DOMException)
            ? e.message
            : kind === 'permission'
              ? 'Confira o acesso ao microfone ou escolha um arquivo de áudio.'
              : 'Arquivo inválido ou incompatível. Escolha outro.',
        )
    } finally {
      if (!job.signal.aborted) {
        action.current = null
        stop.current = null
        setStep(null)
      }
    }
  }
  function attach() {
    if (disabled || !draft || error) return
    const next =
      'image' in draft
        ? { ...value, ...draft, description: draft.description.trim() }
        : { ...value, ...draft }
    if (!validMedia(next)) {
      warn('Confira o arquivo e a descrição.')
      return
    }
    onChange(next)
    clear()
  }
  return (
    <fieldset className="media-editor">
      <legend>
        Material de apoio <span>· Opcional</span>
      </legend>
      <p>
        Use ilustrações e a sua voz. Não inclua fotos, vozes ou dados de
        crianças.
      </p>
      {step && (
        <div className="media-review">
          <p role="status">
            {step === 'permission'
              ? 'Aguardando permissão para o microfone…'
              : step === 'recording'
                ? 'Gravando sua voz…'
                : 'Preparando arquivo…'}
          </p>
          <div className="media-buttons">
            {step === 'recording' && (
              <button
                type="button"
                className="media-confirm"
                onClick={() => stop.current?.()}
              >
                <Square size={16} aria-hidden /> Parar · {left} s
              </button>
            )}
            <button type="button" onClick={clear}>
              Cancelar
            </button>
          </div>
        </div>
      )}
      {draft && (
        <div className="media-review">
          {'image' in draft ? (
            <>
              <img src={draft.image} alt="Prévia da imagem selecionada" />
              <label>
                Descrição da imagem
                <textarea
                  rows={2}
                  aria-required="true"
                  maxLength={descriptionLimit}
                  value={draft.description}
                  disabled={disabled}
                  placeholder="Descreva o que aparece na imagem."
                  onChange={(e) => {
                    warn('')
                    setDraft({ ...draft, description: e.target.value })
                  }}
                />
              </label>
              <small>
                Obrigatória para quem usa leitor de tela. Até {descriptionLimit}{' '}
                caracteres.
              </small>
            </>
          ) : (
            <>
              <p>Ouça sua orientação antes de anexar.</p>
              <Player
                src={draft.audio}
                review
                onError={() =>
                  warn(
                    'Este áudio não pode ser reproduzido. Cancele e escolha outro arquivo.',
                  )
                }
              />
            </>
          )}
          <div className="media-buttons">
            <button
              type="button"
              className="media-confirm"
              disabled={
                disabled ||
                !!error ||
                ('image' in draft && !draft.description.trim())
              }
              onClick={attach}
            >
              {'image' in draft ? 'Usar imagem' : 'Usar áudio'}
            </button>
            <button type="button" onClick={clear}>
              Cancelar
            </button>
          </div>
        </div>
      )}
      {!busy && (
        <>
          {value?.image && (
            <div className="media-saved">
              <img src={value.image} alt={value.description} />
              <p>{value.description}</p>
              <div className="media-buttons">
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => {
                    warn('')
                    setDraft({
                      image: value.image!,
                      description: value.description!,
                    })
                  }}
                >
                  Editar descrição
                </button>
                <button
                  type="button"
                  className="media-remove"
                  disabled={disabled}
                  onClick={() =>
                    onChange(value.audio ? { audio: value.audio } : undefined)
                  }
                >
                  <Trash2 size={15} aria-hidden />
                  Remover imagem
                </button>
              </div>
            </div>
          )}
          {value?.audio && (
            <div className="media-saved">
              <Player src={value.audio} />
              <div className="media-buttons">
                <button
                  type="button"
                  className="media-remove"
                  disabled={disabled}
                  onClick={() =>
                    onChange(
                      value.image
                        ? { image: value.image, description: value.description }
                        : undefined,
                    )
                  }
                >
                  <Trash2 size={15} aria-hidden />
                  Remover áudio
                </button>
              </div>
            </div>
          )}
          <input
            type="file"
            ref={imageFile}
            hidden
            disabled={disabled}
            aria-label="Arquivo de imagem"
            accept={photoTypes.join(',')}
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file) void prepare('photo', file)
            }}
          />
          <input
            type="file"
            ref={audioFile}
            hidden
            disabled={disabled}
            aria-label="Arquivo de áudio"
            accept={voiceTypes.join(',') + ',.m4a,.wav'}
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file) void prepare('audio', file)
            }}
          />
          <div className="media-buttons">
            <button
              type="button"
              disabled={disabled}
              onClick={() => imageFile.current?.click()}
            >
              <ImagePlus size={18} aria-hidden />
              {value?.image ? 'Trocar imagem' : 'Anexar imagem'}
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => audioFile.current?.click()}
            >
              <AudioLines size={18} aria-hidden />
              {value?.audio ? 'Trocar áudio' : 'Anexar áudio'}
            </button>
            {format && (
              <button
                type="button"
                disabled={disabled}
                onClick={() => void prepare('permission')}
              >
                <Mic size={18} aria-hidden /> Gravar voz
              </button>
            )}
          </div>
          <small>
            JPG, PNG ou WebP até 12 MB. Áudio até 220 KB.
            {format && ' Gravação de até 20 segundos.'}
          </small>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </fieldset>
  )
}
