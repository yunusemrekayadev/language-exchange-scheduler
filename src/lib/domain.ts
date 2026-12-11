import { Temporal } from '@js-temporal/polyfill'

export const languages = ['en', 'tr', 'es', 'de', 'fr', 'ja'] as const
export const topics = ['daily', 'travel', 'work', 'culture'] as const
export const durations = [30, 45, 60] as const
export const zones = ['Europe/Istanbul', 'America/New_York', 'America/Chicago', 'America/Los_Angeles',
  'America/Toronto', 'America/Mexico_City', 'America/Sao_Paulo', 'Europe/London', 'Europe/Berlin', 'Europe/Paris',
  'Europe/Madrid', 'Asia/Dubai', 'Asia/Kolkata', 'Asia/Tokyo', 'Asia/Seoul', 'Australia/Sydney', 'UTC'] as const
export type Language = typeof languages[number]
export type Topic = typeof topics[number]
export type Duration = typeof durations[number]
export type Locale = 'en' | 'tr'
export type Profile = { id: string; name: string; speaks: Language; learns: Language; zone: string; avatar: number }
export type Slot = { id: string; hostId: string; startsAt: string; endsAt: string; topic: Topic }
export type Partner = Profile & { slots: Slot[] }
export type Booking = Slot & { bookingId: string; partnerName: string; partnerZone: string; isHost: boolean; cancelled: boolean }
export type MySlot = Slot & { reserved: boolean }
export type Workspace = { profile: Profile | null; partners: Partner[]; bookings: Booking[]; availability: MySlot[] }

export type DomainCode = 'invalid' | 'clock_change' | 'date_window' | 'profile_required' | 'profile_exists' |
  'slot_taken' | 'own_slot' | 'schedule_conflict' | 'slot_conflict' | 'unavailable' | 'not_found' | 'past' | 'bad_origin'

export class DomainError extends Error {
  constructor(readonly code: DomainCode) { super(code) }
}

export const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function validZone(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 80 || !/^(?:UTC|[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+)+)$/.test(value)) return false
  try {
    new Intl.DateTimeFormat('en', { timeZone: value })
    return true
  } catch {
    return false
  }
}

export function fromWallTime(value: string, zone: string): Temporal.Instant {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value) || !validZone(zone)) throw new DomainError('invalid')
  let wall: Temporal.PlainDateTime
  try {
    wall = Temporal.PlainDateTime.from(value)
  } catch {
    throw new DomainError('invalid')
  }
  try {
    return wall.toZonedDateTime(zone, { disambiguation: 'reject' }).toInstant()
  } catch {
    throw new DomainError('clock_change')
  }
}

export function slotTimes(value: string, zone: string, duration: Duration, now = Date.now()) {
  if (!durations.includes(duration)) throw new DomainError('invalid')
  const start = fromWallTime(value, zone)
  const delay = start.epochMilliseconds - now
  if (delay < 60_000 || delay > 90 * 86_400_000) throw new DomainError('date_window')
  return { startsAt: start.toString(), endsAt: start.add({ minutes: duration }).toString() }
}

export function localDateTime(value: string, locale: Locale, timeZone: string) {
  return new Intl.DateTimeFormat(locale === 'tr' ? 'tr-TR' : 'en-GB', {
    weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone,
  }).format(new Date(value))
}

export function compactTime(value: string, locale: Locale, timeZone: string) {
  return new Intl.DateTimeFormat(locale === 'tr' ? 'tr-TR' : 'en-GB', {
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone,
  }).format(new Date(value))
}

export function lengthMinutes(slot: Pick<Slot, 'startsAt' | 'endsAt'>) {
  return (Date.parse(slot.endsAt) - Date.parse(slot.startsAt)) / 60_000
}

export function calendarEvent(slot: Slot, title: string, now = new Date()) {
  const toStamp = (value: string) => new Date(value).toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z')
  const escaped = title.replace(/\\/g, '\\\\').replace(/[\r\n]+/g, '\\n').replace(/([,;])/g, '\\$1')
  const fold = (line: string) => {
    const encoder = new TextEncoder()
    let segment = ''
    let size = 0
    const parts: string[] = []
    for (const letter of line) {
      const bytes = encoder.encode(letter).length
      if (size + bytes > 75) {
        parts.push(segment)
        segment = ' '
        size = 1
      }
      segment += letter
      size += bytes
    }
    return [...parts, segment].join('\r\n')
  }
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Language Exchange Scheduler//EN', 'BEGIN:VEVENT',
    'UID:' + slot.id + '@language-exchange', 'DTSTAMP:' + toStamp(now.toISOString()), 'DTSTART:' + toStamp(slot.startsAt),
    'DTEND:' + toStamp(slot.endsAt), 'SUMMARY:' + escaped, 'END:VEVENT', 'END:VCALENDAR', ''].map(fold).join('\r\n')
}
