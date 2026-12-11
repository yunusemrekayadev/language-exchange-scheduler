import { json } from '@sveltejs/kit'
import { query } from '#lib/server/db'

export async function GET() {
  try {
    await query('SELECT 1 FROM bookings LIMIT 1')
    return json({ status: 'ok' })
  } catch {
    return json({ status: 'unavailable' }, { status: 503 })
  }
}
