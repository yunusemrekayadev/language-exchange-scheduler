import { defineParams } from '@sveltejs/kit/params'

export const params = defineParams({
  locale: value => value === 'tr' || value === 'en' ? value : undefined,
})
