import { json, type RequestEvent } from '@sveltejs/kit'
import { DomainError, type DomainCode } from '#lib/domain'
import { identity } from './schedule'

export const sessionCookie = 'exchange_session'
export const userFor = (event: Pick<RequestEvent, 'cookies'>) => identity(event.cookies.get(sessionCookie))

export function setSession(event: RequestEvent, token: string) {
  event.cookies.set(sessionCookie, token, {
    path: '/', httpOnly: true, sameSite: 'lax',
    secure: process.env.COOKIE_SECURE === undefined ? event.url.protocol === 'https:' : process.env.COOKIE_SECURE === 'true',
    maxAge: 120 * 86400,
  })
}

export async function commandBody(event: RequestEvent): Promise<Record<string, unknown>> {
  const source = event.request.headers.get('sec-fetch-site')
  const origin = event.request.headers.get('origin')
  if (event.request.headers.get('x-exchange-request') !== '1' || (source && source !== 'same-origin')
    || (origin && origin !== event.url.origin)) throw new DomainError('bad_origin')
  const contentType = event.request.headers.get('content-type')?.split(';')[0]
  if (contentType !== 'application/json') throw new DomainError('invalid')
  const input: unknown = await event.request.json().catch(() => null)
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new DomainError('invalid')
  return input as Record<string, unknown>
}

const status: Record<DomainCode, number> = {
  invalid: 422, clock_change: 422, date_window: 422, profile_required: 401, profile_exists: 409,
  slot_taken: 409, own_slot: 409, schedule_conflict: 409, slot_conflict: 409, unavailable: 409,
  not_found: 404, past: 409, bad_origin: 403,
}

export function respondError(error: unknown) {
  if (error instanceof DomainError) return json({ code: error.code }, { status: status[error.code] })
  console.error('Scheduler request failed', { code: (error as { code?: string })?.code })
  return json({ code: 'server' }, { status: 503 })
}
