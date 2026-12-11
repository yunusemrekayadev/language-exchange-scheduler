import type { Handle } from '@sveltejs/kit/hooks'

export const handle: Handle = async ({ event, resolve }) => {
  const locale = event.url.pathname.split('/')[1] === 'en' ? 'en' : 'tr'
  const response = await resolve(event, {
    transformPageChunk: ({ html }) => html.replace('%locale%', locale),
  })
  response.headers.set('X-Content-Type-Options', 'nosniff')
  response.headers.set('Referrer-Policy', 'same-origin')
  response.headers.set('X-Frame-Options', 'DENY')
  if (event.url.pathname === '/en' || event.url.pathname === '/tr' || event.url.pathname.startsWith('/api/')) {
    response.headers.set('Cache-Control', 'private, no-store')
  }
  return response
}
