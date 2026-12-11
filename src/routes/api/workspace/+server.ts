import { json, type RequestHandler } from '@sveltejs/kit'
import { respondError, userFor } from '#lib/server/http'
import { workspace } from '#lib/server/schedule'

export const GET: RequestHandler = async (event) => {
  try {
    return json(await workspace(await userFor(event)))
  } catch (error) {
    return respondError(error)
  }
}
