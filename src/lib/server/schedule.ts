import { createHash, randomBytes, randomInt } from 'node:crypto'
import type { QueryResultRow } from 'pg'
import { DomainError, type Booking, type Language, type MySlot, type Partner, type Profile, type Slot, type Topic, type Workspace } from '#lib/domain'
import { query, transact } from './db'

type SlotRow = Omit<Slot, 'startsAt' | 'endsAt'> & { startsAt: Date; endsAt: Date }
type DirectoryRow = Profile & { slots: Slot[] }
type BookingRow = SlotRow & Omit<Booking, keyof Slot>
type MySlotRow = SlotRow & Pick<MySlot, 'reserved'>

const profileFields = 'id, name, speaks, learns, zone, avatar'
const slotFields = 'a.id, a.host_id AS "hostId", a.starts_at AS "startsAt", a.ends_at AS "endsAt", a.topic'
const alive = 'a.withdrawn_at IS NULL AND a.starts_at > now()'

function hash(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

function convert<T extends SlotRow>(slot: T): Omit<T, 'startsAt' | 'endsAt'> & Pick<Slot, 'startsAt' | 'endsAt'> {
  return { ...slot, startsAt: slot.startsAt.toISOString(), endsAt: slot.endsAt.toISOString() }
}

function pgCode(error: unknown): string | undefined {
  return (error as { code?: string })?.code
}

export async function identity(raw: string | undefined): Promise<Profile | null> {
  if (!raw || !/^[a-f0-9]{64}$/.test(raw)) return null
  const result = await query<Profile>('SELECT ' + profileFields + ' FROM profiles WHERE token_hash = $1 AND session_expires_at > now()', [hash(raw)])
  return result.rows[0] ?? null
}

export async function createProfile(input: { name: string; speaks: Language; learns: Language; zone: string }) {
  const token = randomBytes(32).toString('hex')
  const result = await query<Profile>(
    `INSERT INTO profiles(name, speaks, learns, zone, avatar, token_hash, session_expires_at)
    VALUES ($1,$2,$3,$4,$5,$6,now() + interval '120 days') RETURNING ${profileFields}`,
    [input.name, input.speaks, input.learns, input.zone, randomInt(0, 6), hash(token)],
  )
  return { token, profile: result.rows[0]! }
}

export async function workspace(profile: Profile | null): Promise<Workspace> {
  const directory = query<DirectoryRow>(
    `SELECT p.id, p.name, p.speaks, p.learns, p.zone, p.avatar,
      (SELECT json_agg(json_build_object(
        'id', open.id, 'hostId', p.id, 'startsAt', open.starts_at, 'endsAt', open.ends_at, 'topic', open.topic
      ) ORDER BY open.starts_at) FROM LATERAL (
        SELECT a.id, a.starts_at, a.ends_at, a.topic FROM availability a
        WHERE a.host_id = p.id AND ${alive}
         AND NOT EXISTS (SELECT 1 FROM bookings b WHERE b.slot_id = a.id AND b.cancelled_at IS NULL)
         AND NOT EXISTS (SELECT 1 FROM participant_schedule s WHERE s.profile_id = p.id AND s.during && a.during)
        ORDER BY a.starts_at, a.id LIMIT 16
      ) open) AS slots
      FROM profiles p WHERE ($1::uuid IS NULL OR p.id <> $1)
      AND (p.token_hash IS NULL OR p.session_expires_at > now())
      AND EXISTS (SELECT 1 FROM availability a WHERE a.host_id = p.id AND ${alive})
      ORDER BY p.name, p.id`, [profile?.id ?? null],
  )
  const bookings = profile ? query<BookingRow>(
    `SELECT ${slotFields}, b.id AS "bookingId", other.name AS "partnerName", other.zone AS "partnerZone",
      (b.host_id = $1) AS "isHost", (b.cancelled_at IS NOT NULL) AS cancelled
      FROM bookings b JOIN availability a ON a.id = b.slot_id
      JOIN profiles other ON other.id = CASE WHEN b.host_id = $1 THEN b.guest_id ELSE b.host_id END
      WHERE (b.guest_id = $1 OR b.host_id = $1) AND a.ends_at > now() - interval '7 days'
      ORDER BY (a.starts_at > now() AND b.cancelled_at IS NULL) DESC, a.starts_at, b.id LIMIT 100`, [profile.id],
  ) : null
  const availability = profile ? query<MySlotRow>(
    `SELECT ${slotFields}, EXISTS(SELECT 1 FROM bookings b WHERE b.slot_id = a.id AND b.cancelled_at IS NULL) AS reserved
     FROM availability a WHERE a.host_id = $1 AND ${alive} ORDER BY a.starts_at, a.id`, [profile.id],
  ) : null

  const [people, sessions, ownSlots] = await Promise.all([directory, bookings, availability])
  const partners: Partner[] = people.rows.filter(person => person.slots?.length).map(person => ({
    ...person,
    slots: person.slots.map(slot => ({
      ...slot, startsAt: new Date(slot.startsAt).toISOString(), endsAt: new Date(slot.endsAt).toISOString(),
    })),
  }))
  return { profile, partners, bookings: sessions?.rows.map(convert) ?? [], availability: ownSlots?.rows.map(convert) ?? [] }
}

export async function offer(profile: Profile, startsAt: string, endsAt: string, topic: Topic) {
  try {
    const result = await query<{ id: string }>(
      'INSERT INTO availability(host_id, starts_at, ends_at, topic) VALUES ($1,$2,$3,$4) RETURNING id',
      [profile.id, startsAt, endsAt, topic],
    )
    return result.rows[0]!
  } catch (error) {
    if (pgCode(error) === '23P01') throw new DomainError('slot_conflict')
    throw error
  }
}

interface BookableSlot extends QueryResultRow {
  hostId: string
  startsAt: Date
  endsAt: Date
  active: boolean
  future: boolean
}

export async function book(slotId: string, guest: Profile) {
  try {
    return await transact(async (client) => {
      const slots = await client.query<BookableSlot>(
        `SELECT host_id AS "hostId", starts_at AS "startsAt", ends_at AS "endsAt",
         (withdrawn_at IS NULL) AS active, (starts_at > statement_timestamp()) AS future
         FROM availability WHERE id = $1 FOR UPDATE`, [slotId],
      )
      const slot = slots.rows[0]
      if (!slot || !slot.active) throw new DomainError('not_found')
      if (!slot.future) throw new DomainError('past')
      if (slot.hostId === guest.id) throw new DomainError('own_slot')
      const host = await client.query('SELECT 1 FROM profiles WHERE id = $1 AND (token_hash IS NULL OR session_expires_at > now())', [slot.hostId])
      if (!host.rowCount) throw new DomainError('unavailable')
      const booking = await client.query<{ id: string }>(
        'INSERT INTO bookings(slot_id, host_id, guest_id) VALUES ($1,$2,$3) RETURNING id', [slotId, slot.hostId, guest.id],
      )
      const id = booking.rows[0]!.id
      // Both roles share one calendar. Lock entries in UUID order to keep competing transactions consistent.
      await client.query(
        `INSERT INTO participant_schedule(booking_id, profile_id, during)
         SELECT $1, id, tstzrange($2::timestamptz, $3::timestamptz, '[)')
         FROM unnest(ARRAY[$4::uuid, $5::uuid]) AS id ORDER BY id`,
        [id, slot.startsAt, slot.endsAt, slot.hostId, guest.id],
      )
      return { id }
    })
  } catch (error) {
    if (pgCode(error) === '23505') throw new DomainError('slot_taken')
    if (pgCode(error) === '23P01') throw new DomainError('schedule_conflict')
    if (pgCode(error) === '40P01') throw new DomainError('schedule_conflict')
    throw error
  }
}

export async function cancel(bookingId: string, profile: Profile) {
  return transact(async (client) => {
    const found = await client.query<{ slotId: string }>(
      'SELECT slot_id AS "slotId" FROM bookings WHERE id = $1 AND (guest_id = $2 OR host_id = $2)', [bookingId, profile.id],
    )
    const id = found.rows[0]?.slotId
    if (!id) throw new DomainError('not_found')
    const slot = await client.query<{ future: boolean }>(
      'SELECT starts_at > statement_timestamp() AS future FROM availability WHERE id = $1 FOR UPDATE', [id],
    )
    if (!slot.rows[0]?.future) throw new DomainError('past')
    await client.query('UPDATE bookings SET cancelled_at = now() WHERE id = $1 AND cancelled_at IS NULL', [bookingId])
    await client.query('DELETE FROM participant_schedule WHERE booking_id = $1', [bookingId])
  })
}

export async function withdraw(slotId: string, profile: Profile) {
  return transact(async (client) => {
    const slot = await client.query<{ future: boolean }>(
      `SELECT starts_at > statement_timestamp() AS future FROM availability
       WHERE id = $1 AND host_id = $2 AND withdrawn_at IS NULL FOR UPDATE`, [slotId, profile.id],
    )
    if (!slot.rowCount) throw new DomainError('not_found')
    if (!slot.rows[0]?.future) throw new DomainError('past')
    const booked = await client.query('SELECT 1 FROM bookings WHERE slot_id = $1 AND cancelled_at IS NULL', [slotId])
    if (booked.rowCount) throw new DomainError('slot_taken')
    await client.query('UPDATE availability SET withdrawn_at = now() WHERE id = $1', [slotId])
  })
}
