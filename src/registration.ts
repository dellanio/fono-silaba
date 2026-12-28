import type { Child, Clinic, Guardian } from './clinic.ts'

// Na versão 0.5, a ordem era a única referência disponível para o contato principal.
export function primaryGuardian(child: Child): Guardian {
  const guardian =
    child.primaryGuardianId === undefined
      ? child.guardians[0]
      : child.guardians.find((g) => g.id === child.primaryGuardianId)
  if (!guardian) throw Error('Selecione um responsável principal da ficha.')
  return guardian
}

export function childStatus(child: Child): NonNullable<Child['status']> {
  return child.status ?? 'active'
}

// É possível agendar antes do consentimento. Sessões e links também o exigem.
export function canAttend(child: Child) {
  return !child.archivedAt && childStatus(child) === 'active'
}

export function archiveBlocker(data: Clinic, child: Child): string {
  const completed = new Set<string>()
  for (const visit of data.visits) {
    if (visit.childId !== child.id) continue
    if (!visit.session.closed)
      return 'Finalize a sessão em aberto antes de alterar a situação da ficha.'
    if (visit.appointmentId) completed.add(visit.appointmentId)
  }
  const slots = data.appointments.filter((a) => a.childId === child.id)
  if (slots.some((a) => a.status === 'present' && !completed.has(a.id)))
    return 'Finalize a evolução pendente da presença registrada na agenda.'
  if (slots.some((a) => a.status === 'scheduled'))
    return 'Confira a agenda. Registre a presença ou a falta e cancele os horários que não serão usados.'
  return ''
}
