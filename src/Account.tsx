import { ThemePicker } from './Themes.tsx'
import { useState, type FormEvent } from 'react'
import {
  ArrowRight,
  AudioLines,
  ImagePlus,
  Download,
  LogOut,
  RotateCcw,
  UsersRound,
  History,
  Check,
  X,
} from 'lucide-react'
import { createClinic, validateClinic, type Profile } from './clinic'
import { api, type Account } from './storage'
const blank: Profile = {
  name: '',
  profession: 'Fonoaudióloga',
  office: '',
  crfa: '',
  logo: '',
}
export function Brand({ logo }: { logo?: string }) {
  return (
    <div className="brand">
      {logo ? (
        <img className="co-logo" alt="" src={logo} />
      ) : (
        <span className="brand-mark">
          <AudioLines size={23} />
        </span>
      )}
      <div>
        <strong>Fono infantil</strong>
        <div className="micro">Demonstração</div>
      </div>
    </div>
  )
}
function Fields({ value, set }: { value: Profile; set: (p: Profile) => void }) {
  const [imageError, report] = useState('')
  const labels = {
    name: 'Nome profissional',
    profession: 'Profissão',
    crfa: 'CRFa',
    office: 'Consultório',
  }
  return (
    <>
      {(Object.keys(labels) as (keyof typeof labels)[]).map((k) => (
        <label key={k}>
          {labels[k]}
          <input
            required
            maxLength={150}
            value={value[k]}
            onChange={(e) => set({ ...value, [k]: e.target.value })}
          />
        </label>
      ))}
      <div className="co-upload">
        {value.logo ? (
          <>
            <img className="co-logo" alt="Logo atual" src={value.logo} />
            <button
              type="button"
              className="action light"
              onClick={() => set({ ...value, logo: '' })}
            >
              <X size={18} />
              Remover logo
            </button>
          </>
        ) : (
          <label>
            <ImagePlus size={18} /> Adicionar logo opcional
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={async (e) => {
                const f = e.target.files?.[0]
                if (!f) return
                e.target.value = ''
                report('')
                try {
                  if (
                    f.size > 5000000 ||
                    !['image/jpeg', 'image/png', 'image/webp'].includes(f.type)
                  )
                    throw Error()
                  const img = await createImageBitmap(f)
                  const cv = document.createElement('canvas')
                  const ratio = Math.min(
                    1,
                    160 / Math.max(img.height, img.width),
                  )
                  cv.width = Math.max(1, Math.round(img.width * ratio))
                  cv.height = Math.max(1, Math.round(img.height * ratio))
                  cv.getContext('2d')!.drawImage(img, 0, 0, cv.width, cv.height)
                  img.close()
                  set({ ...value, logo: cv.toDataURL('image/png') })
                } catch {
                  report('Escolha uma imagem PNG, JPEG ou WebP de até 5 MB.')
                }
              }}
            />
          </label>
        )}
        {imageError && <span role="alert">{imageError}</span>}
      </div>
    </>
  )
}
export function SignIn({ enter }: { enter: (a: Account) => void }) {
  const [signup, toggle] = useState(false)
  const [profile, set] = useState(blank)
  const [desk, reception] = useState(false)
  const [error, report] = useState('')
  const [busy, wait] = useState(false)
  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    report('')
    wait(true)
    try {
      if (signup) validateClinic(createClinic(profile))
      const body = {
        email: form.get('email'),
        password: form.get('password'),
        profile: signup ? profile : undefined,
      }
      enter(await api<Account>(signup ? 'register' : 'login', body))
    } catch (e) {
      report((e as Error).message)
    } finally {
      wait(false)
    }
  }
  return (
    <main className="co-auth">
      <div className="co-authbox">
        <Brand />
        <h1>{signup ? 'Criar conta local' : 'Entrar no consultório'}</h1>
        <p>
          Ambiente de teste neste computador. Use apenas dados fictícios e uma
          senha exclusiva para a demonstração.
        </p>
        <form className="co-form" onSubmit={send} key={String(signup)}>
          <label>
            E-mail
            <input
              required
              autoComplete="username"
              type="email"
              name="email"
              placeholder="nome@exemplo.com"
              maxLength={200}
            />
          </label>
          <label>
            Senha
            <input
              required
              type="password"
              minLength={10}
              maxLength={256}
              autoComplete={signup ? 'new-password' : 'current-password'}
              name="password"
              placeholder="Pelo menos 10 caracteres"
            />
          </label>
          {signup && (
            <>
              <label className="co-reception">
                <input
                  type="checkbox"
                  checked={desk}
                  onChange={(e) => {
                    const on = e.target.checked
                    reception(on)
                    set({
                      ...profile,
                      profession: on ? 'Recepção' : blank.profession,
                      crfa: on ? 'Não se aplica' : '',
                    })
                  }}
                />
                Cadastro para recepção
              </label>
              {desk ? (
                <>
                  <label>
                    Nome
                    <input
                      value={profile.name}
                      onChange={(e) =>
                        set({ ...profile, name: e.target.value })
                      }
                      required
                      maxLength={150}
                    />
                  </label>
                  <label>
                    Consultório
                    <input
                      value={profile.office}
                      onChange={(e) =>
                        set({ ...profile, office: e.target.value })
                      }
                      required
                      maxLength={150}
                    />
                  </label>
                  <small>
                    Depois de entrar, abra Equipe e use o código enviado pela
                    titular.
                  </small>
                </>
              ) : (
                <Fields value={profile} set={set} />
              )}
            </>
          )}
          {error && (
            <p className="co-error" role="alert">
              {error}
            </p>
          )}
          <button className="action dark" disabled={busy}>
            {busy ? 'Aguarde…' : signup ? 'Criar conta' : 'Entrar'}
            <ArrowRight size={18} />
          </button>
          <button
            className="action light"
            type="button"
            disabled={busy}
            onClick={() => {
              toggle(!signup)
              report('')
            }}
          >
            {signup ? 'Já tenho uma conta' : 'Criar conta de teste'}
          </button>
        </form>
      </div>
    </main>
  )
}
export function Settings({
  recover,
  audit,
  team,
  profile,
  email,
  save,
  logout,
  reset,
  exportData,
  saving,
}: {
  profile: Profile
  email: string
  save: (p: Profile) => void
  logout: () => Promise<void>
  reset: () => void
  team?: () => void
  recover?: () => void
  audit?: () => void
  exportData?: () => void
  saving: boolean
}) {
  const [draft, set] = useState(profile)
  const [message, show] = useState('')
  return (
    <div className="co-settings">
      <h1>Meu consultório</h1>
      <ThemePicker />
      <div className="co-profile">
        <form
          className="co-form"
          onChange={() => show('')}
          onSubmit={(e) => {
            e.preventDefault()
            try {
              save(draft)
              show('Perfil atualizado.')
            } catch (e) {
              show((e as Error).message)
            }
          }}
        >
          <Fields value={draft} set={set} />
          <button className="action dark" disabled={saving}>
            <Check size={18} />
            Salvar perfil
          </button>
          {message && <p role="status">{message}</p>}
        </form>
        <div>
          <h2>{email || 'Prévia sem login'}</h2>
          <p>
            {email
              ? 'Seu consultório está no servidor deste computador.'
              : 'As alterações ficam neste navegador quando o armazenamento local está disponível. Para testar contas separadas, execute o servidor incluído no projeto.'}
          </p>
          <p>
            Use somente informações fictícias.{' '}
            {email
              ? 'O link de teste da família abre somente neste computador.'
              : 'Nesta prévia, o retorno da família é simulado.'}
          </p>
          {team && (
            <button className="action light" disabled={saving} onClick={team}>
              <UsersRound size={18} />
              Equipe e convites
            </button>
          )}
          {audit && (
            <button className="action light" disabled={saving} onClick={audit}>
              <History size={18} />
              Auditoria
            </button>
          )}
          {recover && (
            <button
              className="action light"
              disabled={saving}
              onClick={recover}
            >
              <RotateCcw size={17} />
              {email ? 'Recuperar contagem' : 'Simular recuperação'}
            </button>
          )}
          {exportData && (
            <>
              <p>
                A cópia inclui todas as fichas e os documentos emitidos. Guarde
                o ZIP em local privado.
              </p>
              <button
                className="action dark"
                disabled={saving}
                onClick={exportData}
              >
                <Download size={17} /> Exportar dados e PDFs
              </button>
            </>
          )}
          {email ? (
            <button
              className="action light"
              disabled={saving}
              onClick={() => void logout().catch((e) => show(e.message))}
            >
              <LogOut size={17} />
              Sair da conta
            </button>
          ) : (
            <button
              className="action light"
              disabled={saving}
              onClick={() => {
                if (
                  confirm(
                    'Substituir as alterações desta prévia pelos dados fictícios iniciais?',
                  )
                )
                  reset()
              }}
            >
              <RotateCcw size={17} />
              Restaurar exemplo
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
