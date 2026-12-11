import { json, type RequestHandler } from '@sveltejs/kit'
import { DomainError, languages, slotTimes, topics, uuidPattern, validZone, type Language, type Topic, type Duration } from '#lib/domain'
import { commandBody, respondError, setSession, userFor } from '#lib/server/http'
import { book, cancel, createProfile, offer, withdraw } from '#lib/server/schedule'

export const POST: RequestHandler = async (event) => {
  try {
    const body = await commandBody(event)
    const current = await userFor(event)
    if (body.action === 'profile') {
      if (current) throw new DomainError('profile_exists')
      const { name, speaks, learns, zone } = body
      if (typeof name !== 'string' || name.trim().length < 2 || name.trim().length > 60 || /[\x00-\x1f\x7f]/.test(name)
        || !languages.includes(speaks as Language) || !languages.includes(learns as Language)
        || speaks === learns || !validZone(zone)) throw new DomainError('invalid')
      const { token, profile } = await createProfile({ name: name.trim(), speaks: speaks as Language, learns: learns as Language, zone })
      setSession(event, token)
      return json({ profile }, { status: 201 })
    }

    if (!current) throw new DomainError('profile_required')
    if (body.action === 'offer') {
      const { start, zone, duration, topic } = body
      if (typeof start !== 'string' || !validZone(zone) || !topics.includes(topic as Topic)) throw new DomainError('invalid')
      const { startsAt, endsAt } = slotTimes(start, zone, duration as Duration)
      return json(await offer(current, startsAt, endsAt, topic as Topic), { status: 201 })
    }

    const id = body.id
    if (typeof id !== 'string' || !uuidPattern.test(id)) throw new DomainError('invalid')
    switch (body.action) {
      case 'book':
        return json(await book(id, current), { status: 201 })
      case 'cancel':
        await cancel(id, current)
        return json({ id })
      case 'withdraw':
        await withdraw(id, current)
        return json({ id })
      default:
        throw new DomainError('invalid')
    }
  } catch (error) {
    return respondError(error)
  }
}
