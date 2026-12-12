import { expect, type Page } from '@playwright/test'

/** A rejected call to Social can surface only as an uncaught error, without naming the library. */
export const expectNoSocialErrors = async (page: Page) => {
  expect((await page.pageErrors()).map(error => error.stack ?? error.message)).toEqual([])
  const errors = (await page.consoleMessages()).filter(message => message.type() === 'error')
  expect(errors.map(message => message.text()).filter(text => /social|watch/i.test(text))).toEqual([])
}
