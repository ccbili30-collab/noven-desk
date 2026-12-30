import { chromium } from 'playwright-core'
import { observeWebPage } from '../scripts/observe-run.mjs'

/** Keep the suite's exact browser options. Observing a page never owns a test action. */
export async function launchTestBrowser() {
  const browser = await chromium.launch()
  browser.on('context', context => context.on('page', observeWebPage))
  return browser
}
