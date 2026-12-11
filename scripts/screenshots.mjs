import { mkdir } from 'node:fs/promises'
import { chromium } from 'playwright'

const base = process.env.EXCHANGE_TEST_URL ?? 'http://127.0.0.1:4189'
const folder = 'docs/screenshots'
await mkdir(folder, { recursive: true })
const browser = await chromium.launch()
try {
  const desktop = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
  await desktop.goto(base + '/en')
  await desktop.getByRole('heading', { name: 'Find a conversation partner' }).waitFor()
  await desktop.evaluate(() => document.fonts.ready)
  await desktop.screenshot({ path: folder + '/directory-en.png', fullPage: true })
  await desktop.getByRole('button', { name: 'See times · Maya Chen' }).click()
  await desktop.getByText('Partner’s time · New York').waitFor()
  await desktop.screenshot({ path: folder + '/booking-en.png' })

  const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
  await mobile.goto(base + '/tr')
  await mobile.getByRole('heading', { name: 'Konuşma partneri bulun' }).waitFor()
  await mobile.evaluate(() => document.fonts.ready)
  await mobile.screenshot({ path: folder + '/directory-tr-mobile.png', fullPage: true })
} finally {
  await browser.close()
}
