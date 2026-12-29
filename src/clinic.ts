import { type Billing, allocate, validateBilling } from './billing.ts'
import { type CarePlan, validateCarePlans } from './carePlans.ts'
import { type Report, validateReports } from './reports.ts'
import { type ActivityTemplate, validateTemplates } from './activityLibrary.ts'
import { validSummary } from './portal.ts'
import { validMedia } from './media.ts'
import { revokeRemoved, validRecipients } from './recipients.ts'
import type { FamilyState } from './Family'
import { percent, total, type Activity } from './domain.ts'
import { fresh, names, type Session } from './session.ts'
import { validateSchedule, setAttendance } from './scheduling.ts'
import { archiveBlocker, canAttend } from './registration.ts'
export {
  archiveBlocker,
  canAttend,
  childStatus,
  primaryGuardian,
} from './registration.ts'

export type Profile = {
  name: string
  profession: string
  crfa: string
  office: string
  logo: string
}
export type Guardian = {
  id: string
  name: string
  relation: string
  phone: string
  email: string
  notes?: string
}
export type Consent = { guardianId: string; date: string; method: string }
export type Goal = {
  id: string
  area: string
  name: string
  criterion: string
  status: 'active' | 'paused' | 'achieved'
}
export type Child = {
  id: string
  name: string
  birth: string
  school: string
  complaint: string
  notes: string
  diagnosis?: string
  primaryGuardianId?: string
  status?: 'active' | 'paused' | 'discharged'
  createdAt?: string
  archivedAt?: string | null
  guardians: Guardian[]
  consent: Consent | null
  goals: Goal[]
  history: Record<string, string>
}
// Registros de outra origem preservam o texto e a autoria informados.
// Não são atendimentos do consultório e não criam contagens nem cobranças.
export type ImportedHistory = {
  id: string
  childId: string
  date: string
  author: string
  text: string
  importedOn: string
}
export type Visit = {
  id: string
  childId: string
  appointmentId: string | null
  date: string
  goals: Goal[]
  session: Session
  family: FamilyState
}
export type Appointment = {
  // Sem vínculo explícito, o horário pertence à titular, inclusive na base anterior.
  providerId?: string
  providerName?: string
  id: string
  childId: string
  date: string
  time: string
  duration: number
  status:
    | 'scheduled'
    | 'present'
    | 'missed'
    | 'justified'
    | 'replaced'
    | 'cancelled'
  replacementFor: string | null
}
export type Clinic = {
  importedHistory?: ImportedHistory[]
  billing?: Billing
  reports?: Report[]
  carePlans?: CarePlan[]
  activityTemplates?: ActivityTemplate[]
  profile: Profile
  children: Child[]
  appointments: Appointment[]
  visits: Visit[]
}

export const uid = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) =>
    n.toString(16).padStart(2, '0'),
  ).join('')
export const today = () =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(
    new Date(),
  )
export const prettyDate = (date: string) => date.split('-').reverse().join('/')
export function addDays(date: string, days: number) {
  const d = new Date(date + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}
export function age(birth: string) {
  const d = today()
  const years =
    Number(d.slice(0, 4)) -
    Number(birth.slice(0, 4)) -
    Number(d.slice(5) < birth.slice(5))
  return years <= 0 ? 'Menos de 1 ano' : years === 1 ? '1 ano' : years + ' anos'
}
export function initials(name: string) {
  const parts = name.trim().split(/\s+/)
  return (
    (parts[0]?.[0] || '') + (parts.length > 1 ? parts.at(-1)![0] : '')
  ).toUpperCase()
}
export function createClinic(profile: Profile): Clinic {
  return { profile, children: [], appointments: [], visits: [] }
}
export function saveChildRecord(data: Clinic, child: Child): Clinic {
  const prior = data.children.find((c) => c.id === child.id)
  const record: Child = {
    ...child,
    primaryGuardianId:
      child.primaryGuardianId === undefined
        ? (prior?.primaryGuardianId ?? child.guardians[0]?.id)
        : child.primaryGuardianId,
    status:
      child.status === undefined ? (prior?.status ?? 'active') : child.status,
  }
  if (!prior && record.createdAt === undefined) record.createdAt = today()
  const children = prior
    ? data.children.map((c) => (c.id === record.id ? record : c))
    : [...data.children, record]
  // O HTML portátil guarda o retorno dentro da visita. O servidor também
  // revoga os links independentes no mesmo salvamento, por gatilho no banco.
  const visits =
    !record.consent || !canAttend(record) || !prior?.consent
      ? data.visits.map((v) =>
          v.childId === child.id && v.family.shared && !v.family.revoked
            ? { ...v, family: { ...v.family, revoked: true } }
            : v,
        )
      : data.visits.map((v) => {
          if (v.childId !== record.id) return v
          const family = revokeRemoved(v.family, record)
          return family === v.family ? v : { ...v, family }
        })
  return { ...data, children, visits }
}
export function emptyFamily(): FamilyState {
  return {
    activity: { title: '', instructions: '', frequency: '' },
    days: 7,
    expires: null,
    revoked: false,
    response: null,
    shared: null,
    previous: [],
  }
}
export function openVisit(
  data: Clinic,
  childId: string,
  appointmentId: string | null = null,
): Visit {
  const child = data.children.find((c) => c.id === childId)
  if (!child?.consent)
    throw Error('Registre o consentimento na ficha para iniciar a sessão.')
  if (!canAttend(child)) throw Error('Reative a ficha para iniciar uma sessão.')
  const item = data.appointments.find((a) => a.id === appointmentId)
  if (
    appointmentId !== null &&
    (!item ||
      item.childId !== childId ||
      !['scheduled', 'present'].includes(item.status))
  )
    throw Error('Este horário não está disponível para a criança.')
  const previous = data.visits.find(
    (v) =>
      v.childId === childId &&
      v.appointmentId === appointmentId &&
      (appointmentId !== null || !v.session.closed),
  )
  if (previous) return previous
  const goals = child.goals
    .filter((g) => g.status === 'active')
    .map((g) => ({ ...g }))
  if (!goals.length)
    throw Error('Cadastre ou ative uma meta na ficha para iniciar a sessão.')
  return {
    id: uid(),
    childId,
    appointmentId,
    date: item?.date ?? today(),
    goals,
    session: { ...fresh(true), rows: goals.map(() => [0, 0, 0]) },
    family: emptyFamily(),
  }
}
export function updateVisit(data: Clinic, v: Visit, planId?: string): Clinic {
  const previous = data.visits.find((x) => x.id === v.id)
  if (v.session.closed && !v.session.author) {
    const { name, crfa } = data.profile
    v = { ...v, session: { ...v.session, author: { name, crfa } } }
  }
  const appointments =
    v.session.closed &&
    v.appointmentId &&
    data.appointments.find((a) => a.id === v.appointmentId)?.status !==
      'present'
      ? setAttendance(data.appointments, v.appointmentId, 'present')
      : data.appointments
  const next = {
    ...data,
    appointments,
    visits: previous
      ? data.visits.map((x) => (x.id === v.id ? v : x))
      : [...data.visits, v],
  }
  // A primeira conclusão é a única que pode debitar no fluxo clínico.
  if (
    planId &&
    v.session.closed &&
    !previous?.session.closed &&
    !v.session.versions.length
  ) {
    return allocate(next, v.id, planId)
  }
  return next
}
export function visitSeries(data: Clinic, visit: Visit, active: number) {
  const index = data.visits.findIndex((v) => v.id === visit.id)
  return data.visits
    .flatMap((v, i) => {
      if (
        v.childId !== visit.childId ||
        !v.session.closed ||
        v.date > visit.date ||
        v.id === visit.id ||
        (v.date === visit.date && index >= 0 && i > index)
      )
        return []
      const goal = v.goals.findIndex((g) => g.id === visit.goals[active].id)
      if (goal < 0) return []
      const rate = percent(v.session.rows[goal])
      return rate === null ? [] : [{ date: v.date, rate }]
    })
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-5)
}
export function example(
  profile: Profile = {
    name: 'Marina Alves',
    profession: 'Fonoaudióloga',
    office: 'Consultório Ipê',
    crfa: 'Exemplo',
    logo: '',
  },
): Clinic {
  const data = createClinic(profile)
  const d = today()
  const listed = [
    ['Lia Martins', 5, 'Ana Martins', '09:00', names],
    [
      'Caio Ramos',
      6,
      'Vera Ramos',
      '10:00',
      ['Descrever ações', 'Contar uma história'],
    ],
    ['Alice Dias', 4, 'Lucas Dias', '14:00', ['Pedir objetos', 'Imitar sons']],
    [
      'Bento Costa',
      7,
      'Júlia Costa',
      '16:00',
      ['Narrar uma sequência', 'Formar perguntas'],
    ],
  ] as const
  for (const [name, years, parent, time, goals] of listed) {
    const guardian = {
      id: uid(),
      name: parent,
      relation: parent.startsWith('Lucas') ? 'Pai' : 'Mãe',
      phone: '',
      email: '',
    }
    const child: Child = {
      id: uid(),
      name,
      birth: +d.slice(0, 4) - years + '-01-01',
      school: '',
      notes: '',
      complaint: '',
      history: {},
      createdAt: time === '09:00' ? addDays(d, -56) : d,
      archivedAt: null,
      status: 'active',
      primaryGuardianId: guardian.id,
      guardians: [guardian],
      consent:
        time === '16:00'
          ? null
          : { guardianId: guardian.id, date: d, method: 'Termo fictício' },
      goals: goals.map((g, i) => ({
        id: uid(),
        name: g,
        area: i === 2 ? 'Pragmática' : 'Linguagem',
        criterion: '',
        status: 'active',
      })),
    }
    if (!data.children.length) {
      child.school = 'Escola Jardim das Cores'
      child.complaint = 'Dificuldade para contar o que aconteceu na escola.'
      child.diagnosis =
        'Em avaliação. Observar como Lia organiza frases em situações de brincadeira.'
      child.history = {
        speech: 'Usa frases curtas para pedir ajuda ou escolher brinquedos.',
        expectation: 'Que Lia conte como foi o dia com mais detalhes.',
      }
      child.guardians.push({
        ...guardian,
        id: uid(),
        name: 'João Martins',
        relation: 'Pai',
      })
      child.guardians[0].notes = 'Prefere receber recados no fim da tarde.'
    }
    data.children.push(child)
    for (let i = 0; i < (time === '09:00' ? 4 : 1); i++)
      data.appointments.push({
        id: uid(),
        childId: child.id,
        date: addDays(d, 7 * i),
        time,
        duration: 45,
        status: 'scheduled',
        replacementFor: null,
      })
  }
  const v = openVisit(data, data.children[0].id, data.appointments[0].id)
  v.session = fresh()
  v.family.activity = {
    title: 'A sacola surpresa',
    instructions:
      'Coloquem na sacola três objetos que Lia já conhece.\nCada um tira um objeto e diz o que é.\nPassem a sacola para a próxima pessoa.',
    frequency: 'Uma vez nesta semana',
  }
  return updateVisit(data, v)
}

function requireThat(
  ok: unknown,
  msg = 'Confira os dados antes de salvar.',
): asserts ok {
  if (!ok) throw Error(msg)
}
const text = (x: unknown, max = 150, required = false) =>
  typeof x === 'string' && x.length <= max && (!required || x.trim() !== '')
function date(s: string) {
  return (
    typeof s === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(s) &&
    Number.isFinite(Date.parse(s)) &&
    addDays(s, 0) === s
  )
}
function unique(rows: { id: string }[]) {
  requireThat(
    Array.isArray(rows) &&
      rows.every(
        (r) => typeof r?.id === 'string' && /^[\w-]{1,64}$/.test(r.id),
      ) &&
      new Set(rows.map((r) => r.id)).size === rows.length,
    'Identificador inválido ou repetido.',
  )
}
// JSONB pode devolver as propriedades em outra ordem.
const equal = (a: unknown, b: unknown): boolean => {
  if (a === b) return true
  if (
    !a ||
    !b ||
    typeof a !== 'object' ||
    typeof b !== 'object' ||
    Array.isArray(a) !== Array.isArray(b)
  )
    return false
  return (
    Object.keys(a).length === Object.keys(b).length &&
    Object.keys(a).every(
      (k) => Object.hasOwn(b, k) && equal(Reflect.get(a, k), Reflect.get(b, k)),
    )
  )
}
export { date as validClinicDate, equal as sameRecord }

export function importedHistoryKey(note: ImportedHistory) {
  const content = note.text
    .normalize('NFC')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ')
  return JSON.stringify([note.childId, note.date, content])
}

function validateImportedHistory(
  data: Clinic,
  previous: Clinic | undefined,
  children: Map<string, Child>,
  now: string,
) {
  // A contagem de tentativas no navegador reaproveita as mesmas listas.
  // A restauração, que passa o mesmo consultório duas vezes, valida tudo.
  if (
    previous &&
    previous !== data &&
    previous.children === data.children &&
    previous.importedHistory === data.importedHistory
  )
    return
  const items = data.importedHistory === undefined ? [] : data.importedHistory
  const prior = previous?.importedHistory ?? []
  unique(items)
  requireThat(
    items.length >= prior.length &&
      prior.every((item, index) => equal(item, items[index])),
    'Preserve o histórico importado. As anotações existentes não podem ser alteradas ou excluídas.',
  )
  const seen = new Set<string>()
  for (const [index, item] of items.entries()) {
    const child = children.get(item.childId)
    requireThat(
      child &&
        Object.keys(item).length === 6 &&
        date(item.date) &&
        item.date >= child.birth &&
        date(item.importedOn) &&
        item.date <= item.importedOn &&
        item.importedOn <= now &&
        text(item.author) &&
        !item.author.includes('\0') &&
        text(item.text, 4000, true) &&
        !item.text.includes('\0'),
      'Confira a criança, a data, a autoria e o texto da anotação importada.',
    )
    if (previous && index >= prior.length) {
      requireThat(
        !child.archivedAt,
        'Restaure a ficha antes de importar o histórico.',
      )
      requireThat(
        item.importedOn === now,
        'Confira a data de importação do histórico.',
      )
    }
    const key = importedHistoryKey(item)
    requireThat(!seen.has(key), 'O histórico contém uma anotação repetida.')
    seen.add(key)
  }
}

function validateFamily(f: FamilyState, child: Child) {
  const activity = (a: Activity, required: boolean) =>
    text(a.title, 90, required) &&
    text(a.frequency, 100, required) &&
    text(a.instructions, 1200, required) &&
    (a.media === undefined || validMedia(a.media))
  requireThat(
    f &&
      activity(f.activity, false) &&
      [1, 3, 7, 14].includes(f.days) &&
      typeof f.revoked === 'boolean' &&
      (f.response === null || text(f.response, 300)) &&
      (f.shared === null
        ? f.expires === null
        : activity(f.shared, true) &&
          Number.isSafeInteger(f.expires) &&
          (f.shared.summary === undefined || validSummary(f.shared.summary))),
  )
  requireThat(
    validRecipients(f, child) &&
      Array.isArray(f.previous) &&
      f.previous.every((r) => text(r.title, 90) && text(r.comment, 300)),
  )
}
function validateSession(s: Session, n: number, prev?: Session) {
  const rows = s.rows
  requireThat(
    Array.isArray(rows) &&
      rows.length === n &&
      rows.every(
        (r) =>
          Array.isArray(r) &&
          r.length === 3 &&
          r.every((i) => Number.isSafeInteger(i) && i >= 0 && i <= 1000000),
      ),
    'Contagem inválida.',
  )
  requireThat(Number.isInteger(s.active) && s.active >= 0 && s.active < n)
  requireThat(
    Array.isArray(s.log) &&
      s.log.every(
        (e) =>
          Number.isInteger(e.goal) &&
          e.goal >= 0 &&
          e.goal < n &&
          [0, 1, 2].includes(e.category) &&
          [1, -1].includes(e.delta),
      ),
  )
  requireThat(
    s.note &&
      [s.note.activity, s.note.guidance, s.note.observation, s.note.next].every(
        (x) => text(x, 1800),
      ),
  )
  requireThat(
    s.closed === null ||
      (Number.isSafeInteger(s.closed) &&
        s.closed > 0 &&
        rows.some((r) => total(r) > 0)),
    'É preciso registrar tentativas antes de finalizar.',
  )
  const history = prev?.versions ?? []
  requireThat(
    Array.isArray(s.versions) &&
      equal(history, s.versions.slice(0, history.length)),
    'O histórico é permanente.',
  )
  if (prev?.closed && s.closed === null) {
    const last = s.versions.at(-1)
    requireThat(
      last &&
        text(last.reason, 250, true) &&
        s.versions.length === history.length + 1 &&
        equal(last.rows, prev.rows) &&
        equal(last.note, prev.note) &&
        last.closed === prev.closed &&
        equal(last.author, prev.author),
      'Informe o motivo e preserve a versão anterior.',
    )
  } else {
    requireThat(s.versions.length === history.length)
    if (prev?.closed)
      requireThat(
        equal({ ...s, active: 0 }, { ...prev, active: 0 }),
        'Abra uma correção para alterar a evolução finalizada.',
      )
  }
}
export function validateClinic(
  d: Clinic,
  previous?: Clinic,
  signer?: Pick<Profile, 'name' | 'crfa'>,
) {
  const p = d?.profile
  requireThat(
    p &&
      [p.name, p.profession, p.office, p.crfa].every((x) =>
        text(x, 150, true),
      ) &&
      text(p.logo, 210000) &&
      (!p.logo ||
        /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(
          p.logo,
        )),
    'Confira o perfil e o logotipo.',
  )
  validateTemplates(d.activityTemplates)
  unique(d.children)
  unique(d.appointments)
  unique(d.visits)
  const now = today()
  const children = new Map(d.children.map((c) => [c.id, c]))
  const priorChildren = new Map(previous?.children.map((c) => [c.id, c]))
  for (const c of d.children) {
    requireThat(
      text(c.name, 150, true) &&
        date(c.birth) &&
        c.birth <= now &&
        text(c.school) &&
        text(c.complaint, 1800) &&
        text(c.notes, 1800) &&
        (c.diagnosis === undefined || text(c.diagnosis, 2000)),
      'Confira nome, nascimento e dados da criança.',
    )
    const prior = priorChildren.get(c.id)
    requireThat(
      c.status === undefined
        ? prior?.status === undefined
        : ['active', 'paused', 'discharged'].includes(c.status),
      'Confira a situação da ficha.',
    )
    requireThat(
      (c.createdAt === undefined ||
        (date(c.createdAt) && c.createdAt >= c.birth && c.createdAt <= now)) &&
        (!prior || prior.createdAt === c.createdAt),
      'Confira a data de criação da ficha.',
    )
    requireThat(
      c.archivedAt === null ||
        (c.archivedAt === undefined && !prior?.archivedAt) ||
        (typeof c.archivedAt === 'string' &&
          date(c.archivedAt) &&
          c.archivedAt >= (c.createdAt ?? c.birth) &&
          c.archivedAt <= now &&
          (!prior?.archivedAt || prior.archivedAt === c.archivedAt)),
      'Confira a data de arquivamento.',
    )
    if (!canAttend(c)) {
      const reason = archiveBlocker(d, c)
      requireThat(!reason, reason)
    }
    unique(c.guardians)
    unique(c.goals)
    requireThat(
      c.guardians.length > 0 &&
        c.guardians.every(
          (g) =>
            text(g.name, 150, true) &&
            text(g.relation, 150, true) &&
            text(g.phone) &&
            text(g.email) &&
            (g.notes === undefined || text(g.notes, 500)),
        ),
      'Informe nome e parentesco de cada responsável.',
    )
    requireThat(
      c.primaryGuardianId === undefined
        ? !prior?.primaryGuardianId
        : c.guardians.some((g) => g.id === c.primaryGuardianId),
      'Selecione um responsável principal da ficha.',
    )
    const consent = c.consent
    if (consent !== null)
      requireThat(
        consent &&
          c.guardians.some((g) => g.id === consent.guardianId) &&
          text(consent.method, 150, true) &&
          date(consent.date) &&
          consent.date >= c.birth &&
          consent.date <= now,
        'Confira o responsável, a data e a forma do consentimento.',
      )
    requireThat(
      c.history &&
        typeof c.history === 'object' &&
        !Array.isArray(c.history) &&
        Object.values(c.history).every((x) => text(x, 1800)),
    )
    requireThat(
      c.goals.every(
        (g) =>
          text(g.name, 150, true) &&
          text(g.area, 150, true) &&
          text(g.criterion, 1800) &&
          ['active', 'paused', 'achieved'].includes(g.status),
      ),
      'Confira a descrição e a área das metas.',
    )
  }
  const old = new Map(previous?.visits.map((v) => [v.id, v]))
  for (const c of previous?.children ?? [])
    requireThat(
      children.has(c.id),
      'Uma ficha existente não pode ser removida.',
    )
  for (const v of d.visits) {
    const before = old.get(v.id)
    old.delete(v.id)
    const c = children.get(v.childId)
    requireThat(
      c && date(v.date) && v.date >= c.birth,
      'Confira a criança e a data da sessão.',
    )
    if (!c.consent || !canAttend(c)) {
      // Mesmo sem consentimento, é permitido encerrar o acesso simulado
      // sem alterar a atividade, a resposta ou os dados da sessão.
      const unchanged = equal(before, v)
      const legacy = !priorChildren.get(c.id)?.consent && canAttend(c)
      const revocation =
        before?.family.shared &&
        v.family.revoked &&
        equal(v, { ...before, family: { ...before.family, revoked: true } })
      requireThat(
        revocation ||
          (unchanged && (!v.family.shared || v.family.revoked || legacy)),
        c.consent
          ? 'Reative a ficha para alterar o atendimento.'
          : 'Registre o consentimento antes do atendimento.',
      )
    }
    if (before)
      requireThat(
        before.date === v.date &&
          before.childId === v.childId &&
          before.appointmentId === v.appointmentId &&
          equal(before.goals, v.goals),
        'É preciso manter as metas e o vínculo da sessão.',
      )
    else
      requireThat(
        equal(
          v.goals,
          c.goals.filter((g) => g.status === 'active'),
        ),
        'Confira as metas ativas da criança.',
      )
    requireThat(
      v.goals.length &&
        v.goals.every((g) => c.goals.some((x) => x.id === g.id)),
      'Preserve as metas usadas em atendimentos anteriores.',
    )
    validateSession(v.session, v.goals.length, before?.session)
    if (v.session.closed && !before?.session.closed)
      requireThat(
        equal(v.session.author, signer ?? { name: p.name, crfa: p.crfa }),
        'Confira a identificação profissional.',
      )
    if (!v.session.closed) requireThat(v.session.author === undefined)
    validateFamily(v.family, c)
  }
  requireThat(!old.size, 'As sessões existentes devem ser mantidas.')
  validateSchedule(
    d.appointments,
    d.children,
    d.visits,
    previous?.appointments ?? [],
    now,
  )
  validateBilling(d, previous)
  validateReports(d, previous)
  validateCarePlans(d, previous)
  validateImportedHistory(d, previous, children, now)
}
