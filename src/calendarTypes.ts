export type CalendarLabel = 'Atendimento' | 'Ocupado'
export type CalendarTime = { date: string; time: string; duration: number }
export type CalendarRow = {
  appointmentId: string
  action: 'send' | 'update' | 'remove' | 'move' | 'cancel' | 'conflict'
  local: CalendarTime
  remote?: CalendarTime
  reason?: string
  newLabel?: CalendarLabel
}
export type CalendarPreview = {
  rows: CalendarRow[]
  unchanged: number
  ticket: string
}
export type CalendarStatus = {
  configured: boolean
  connected: boolean
  label: CalendarLabel
  lastSync: number | null
  busy: CalendarTime[]
}
export type CalendarController = CalendarStatus & {
  demo: boolean
  pending: boolean
  error: string
  notice: string
  preview: CalendarPreview | null
  connect: () => void
  disconnect: () => void
  review: (label: CalendarLabel) => void
  apply: () => void
  clear: () => void
  simulate: () => void
}
