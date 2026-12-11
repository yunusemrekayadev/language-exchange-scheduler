import assert from 'node:assert/strict'
import test from 'node:test'
import { randomUUID } from 'node:crypto'
import type { Profile, Workspace } from '../../src/lib/domain'

const base = process.env.EXCHANGE_TEST_URL ?? 'http://127.0.0.1:4189'

function command(body: object, cookie?: string, additional?: HeadersInit) {
  return fetch(base + '/api/commands', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-exchange-request': '1', ...(cookie ? { cookie } : {}), ...additional },
    body: JSON.stringify(body),
  })
}

async function person(label: string) {
  const response = await command({ action: 'profile', name: label + '-' + randomUUID().slice(0, 6), speaks: 'tr', learns: 'en', zone: 'UTC' })
  assert.equal(response.status, 201)
  const cookie = response.headers.get('set-cookie')
  assert.ok(cookie)
  assert.ok(cookie.includes('HttpOnly') && cookie.includes('SameSite=Lax'))
  const { profile } = await response.json() as { profile: Profile }
  return { profile, cookie: cookie.split(';')[0]! }
}

async function offer(cookie: string, start: string) {
  const response = await command({ action: 'offer', start, zone: 'UTC', duration: 30, topic: 'daily' }, cookie)
  assert.equal(response.status, 201)
  return (await response.json() as { id: string }).id
}

async function error(response: Response, code: string, status: number) {
  assert.equal(response.status, status)
  assert.equal((await response.json() as { code: string }).code, code)
}

async function workspace(cookie?: string) {
  const response = await fetch(base + '/api/workspace', { headers: cookie ? { cookie } : undefined })
  assert.equal(response.status, 200)
  return await response.json() as Workspace
}

const future = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString().slice(0, 16)

test('sessions are private and foreign requests cannot mutate the schedule', async () => {
  const anonymous = await workspace()
  assert.equal(anonymous.profile, null)
  assert.equal(anonymous.bookings.length, 0)
  assert.equal((await fetch(base + '/api/health')).status, 200)
  await error(await command({ action: 'book', id: randomUUID() }), 'profile_required', 401)
  await error(await command({ action: 'test' }, undefined, { 'sec-fetch-site': 'cross-site' }), 'bad_origin', 403)
  const owner = await person('Validation')
  await error(await command({ action: 'offer', start: '2027-03-14T02:30', zone: 'America/New_York', duration: 30, topic: 'daily' }, owner.cookie), 'clock_change', 422)
  const at = future(31)
  await offer(owner.cookie, at)
  await error(await command({ action: 'offer', start: at, zone: 'UTC', duration: 30, topic: 'daily' }, owner.cookie), 'slot_conflict', 409)
})

test('two simultaneous bookings on one slot leave exactly one owner and can be rebooked after cancellation', async () => {
  const [host, guestA, guestB] = await Promise.all([person('Host'), person('Guest'), person('Guest')])
  const slot = await offer(host.cookie, future(33))
  const guests = [guestA, guestB]
  const raced = await Promise.all(guests.map(guest => command({ action: 'book', id: slot }, guest.cookie)))
  assert.deepEqual(raced.map(response => response.status).sort(), [201, 409])
  const winningIndex = raced.findIndex(response => response.status === 201)
  const losingIndex = 1 - winningIndex
  await error(raced[losingIndex]!, 'slot_taken', 409)
  const { id } = await raced[winningIndex]!.json() as { id: string }
  assert.equal((await workspace(guests[winningIndex]!.cookie)).bookings[0]?.bookingId, id)
  assert.equal((await workspace(host.cookie)).bookings[0]?.bookingId, id)
  assert.equal((await workspace(guests[losingIndex]!.cookie)).bookings.length, 0)
  await error(await command({ action: 'cancel', id }, guests[losingIndex]!.cookie), 'not_found', 404)
  assert.equal((await command({ action: 'cancel', id }, host.cookie)).status, 200)
  assert.equal((await command({ action: 'book', id: slot }, guests[losingIndex]!.cookie)).status, 201)
})

test('exclusion constraints protect both booking roles and allow adjacent sessions', async () => {
  const [hostA, hostB, guest, stranger] = await Promise.all([person('Host'), person('Host'), person('Both roles'), person('Other guest')])
  const startsAt = future(48)
  const adjacent = new Date(Date.parse(startsAt + 'Z') + 30 * 60_000).toISOString().slice(0, 16)
  const [first, second, later] = await Promise.all([
    offer(hostA.cookie, startsAt), offer(hostB.cookie, startsAt), offer(hostB.cookie, adjacent),
  ])
  const raced = await Promise.all([first, second].map(id => command({ action: 'book', id }, guest.cookie)))
  assert.deepEqual(raced.map(response => response.status).sort(), [201, 409])
  await error(raced.find(response => response.status === 409)!, 'schedule_conflict', 409)
  assert.equal((await command({ action: 'book', id: later }, guest.cookie)).status, 201)
  const overlapAsHost = await offer(guest.cookie, startsAt)
  await error(await command({ action: 'book', id: overlapAsHost }, stranger.cookie), 'schedule_conflict', 409)
  assert.equal((await workspace(guest.cookie)).bookings.filter(booking => !booking.cancelled).length, 2)
})
