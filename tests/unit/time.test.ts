import assert from 'node:assert/strict'
import test from 'node:test'
import { calendarEvent, fromWallTime, lengthMinutes, localDateTime, slotTimes, validZone } from '../../src/lib/domain'

test('spring gaps and fall repetitions are rejected in New York and Berlin', () => {
  for (const [value, zone] of [
    ['2027-03-14T02:30', 'America/New_York'], ['2027-11-07T01:30', 'America/New_York'],
    ['2027-03-28T02:15', 'Europe/Berlin'], ['2027-10-31T02:15', 'Europe/Berlin'],
  ] as const) {
    assert.throws(() => fromWallTime(value, zone), /clock_change/)
  }
})

test('weekday time in Istanbul and New York resolves to one UTC instant', () => {
  const instant = fromWallTime('2027-01-08T18:00', 'Europe/Istanbul')
  assert.equal(instant.toString(), '2027-01-08T15:00:00Z')
  assert.ok(instant.equals(fromWallTime('2027-01-08T10:00', 'America/New_York')))
  assert.match(localDateTime(instant.toString(), 'en', 'Europe/Istanbul'), /18:00/)
  assert.match(localDateTime(instant.toString(), 'tr', 'America/New_York'), /10:00/)
  assert.equal(validZone('Europe/Unknown'), false)
  assert.equal(validZone('UTC'), true)
  assert.throws(() => fromWallTime('2027-02-31T11:30', 'UTC'), /invalid/)
})

test('duration is measured in elapsed time across a daylight-saving change', () => {
  const slot = slotTimes('2027-03-14T01:45', 'America/New_York', 30, Date.parse('2027-03-01T00:00:00Z'))
  assert.equal(slot.startsAt, '2027-03-14T06:45:00Z')
  assert.equal(slot.endsAt, '2027-03-14T07:15:00Z')
  assert.equal(lengthMinutes(slot), 30)
  assert.throws(() => slotTimes('2027-03-14T01:45', 'America/New_York', 30, Date.parse('2027-03-15T00:00:00Z')), /date_window/)
})

test('calendar exports use UTC, escape input and fold multi-byte lines', () => {
  const slot = { id: 'first', hostId: 'host', topic: 'daily' as const, startsAt: '2027-03-14T06:45:00Z', endsAt: '2027-03-14T07:15:00Z' }
  const output = calendarEvent(slot, 'Practice, hello; world\nEND:VEVENT', new Date('2027-03-01T00:00:00Z'))
  assert.match(output, /DTSTART:20270314T064500Z\r\nDTEND:20270314T071500Z/)
  assert.ok(output.includes('SUMMARY:Practice\\, hello\\; world\\nEND:VEVENT\r\n'))
  assert.equal(output.split('\r\n').filter(line => line === 'END:VEVENT').length, 1)
  const folded = calendarEvent(slot, 'ş'.repeat(60))
  assert.ok(folded.includes('\r\n '))
  assert.ok(folded.split('\r\n').every(line => Buffer.byteLength(line) <= 75))
})
