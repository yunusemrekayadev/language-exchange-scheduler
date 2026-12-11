import type { PageServerLoad } from './$types'
import { userFor } from '#lib/server/http'
import { workspace } from '#lib/server/schedule'

export const load: PageServerLoad = async (event) => {
  const locale = event.params.locale === 'en' ? 'en' : 'tr'
  try {
    return { locale, workspace: await workspace(await userFor(event)), unavailable: false }
  } catch {
    return { locale, workspace: { profile: null, partners: [], bookings: [], availability: [] }, unavailable: true }
  }
}
