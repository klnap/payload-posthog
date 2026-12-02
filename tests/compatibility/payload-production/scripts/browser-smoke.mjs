import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const playwrightPath = process.env.PLAYWRIGHT_CORE_PATH
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
if (!playwrightPath || !executablePath) {
  throw new Error('Set PLAYWRIGHT_CORE_PATH and PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH.')
}

const { chromium } = await import(pathToFileURL(resolve(playwrightPath)).href)
const baseURL = process.env.BASE_URL ?? 'http://127.0.0.1:4180'
const withPlugin = process.env.PH_PLUGIN === '1'
const sourceMapTest = process.env.SOURCE_MAP_TEST === '1'
const browser = await chromium.launch({
  args: ['--no-sandbox'],
  executablePath,
  headless: true,
})

try {
  const context = await browser.newContext({
    colorScheme: 'light',
    locale: 'en-US',
    timezoneId: 'UTC',
  })
  const page = await context.newPage()
  const errors = []
  const hydrationErrors = []
  const failedRequests = []
  const posthogResponses = []
  const localResponses = []
  let restHeaders

  page.on('pageerror', (error) => {
    const text = error.message.slice(0, 300)
    errors.push(text)
    if (/hydration|hydrating|#418/i.test(text)) hydrationErrors.push(text)
  })
  page.on('console', (message) => {
    if (message.type() !== 'error') return
    const text = message.text().slice(0, 300)
    errors.push(text)
    if (/hydration|hydrating|#418/i.test(text)) hydrationErrors.push(text)
  })
  page.on('requestfailed', (request) => {
    const url = new URL(request.url())
    failedRequests.push({ host: url.host, path: url.pathname })
  })
  page.on('request', (request) => {
    if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/posts/') {
      restHeaders = request.headers()
    }
  })
  page.on('response', (response) => {
    const url = new URL(response.url())
    if (url.hostname === '127.0.0.1') {
      localResponses.push({ method: response.request().method(), path: url.pathname, status: response.status() })
    }
    if (url.hostname === 'posthog.com' || url.hostname.endsWith('.posthog.com')) {
      posthogResponses.push({ host: url.host, path: url.pathname, status: response.status() })
    }
  })

  await page.goto(`${baseURL}/admin/`, { waitUntil: 'domcontentloaded' })
  const email = page.locator('input[type="email"]')
  // Payload may stream the login form after the initial Admin shell has hydrated.
  await email.waitFor({ state: 'visible', timeout: 15000 }).catch(() => {})
  if (await email.count()) {
    await email.fill('admin@example.test')
    await page.locator('input[type="password"]').first().fill('synthetic-fixture-password')
    const submit = page.locator('button[type="submit"]')
    const loginResponse = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === '/api/users/login/' && response.status() === 200,
      { timeout: 15000 }
    ).catch(() => null)
    if (await submit.count()) await submit.first().click()
    else await page.getByRole('button', { name: /login/i }).click()
    await loginResponse
    await page.waitForTimeout(3000)
  }

  const loginFormVisibleAfterLogin = (await email.count()) > 0
  const loginError = await page.locator('[role="alert"]').allTextContents().catch(() => [])
  const authState = await page.evaluate(async () => {
    const response = await fetch('/api/users/me/')
    const body = await response.json().catch(() => ({}))
    return {
      authenticated: Boolean(body.user?.id),
      status: response.status,
      userId: body.user?.id ?? null,
    }
  })
  if (authState.authenticated && loginFormVisibleAfterLogin) {
    await page.goto(`${baseURL}/admin/`, { waitUntil: 'domcontentloaded' })
    await page.waitForTimeout(2000)
  }
  const loginFormVisible = (await page.locator('input[type="email"]').count()) > 0
  let identity
  let backendFailure
  let browserExceptionSent = false
  let runId
  if (withPlugin && authState.authenticated) {
    runId = `payload-posthog-hosted-${Date.now()}`
    identity = await page.evaluate(({ id, isSourceMapTest }) => {
      const posthog = window.__payloadPosthogProbe
      if (!posthog) return null
      const result = {
        distinctId: posthog.get_distinct_id(),
        sessionId: posthog.get_session_id(),
        windowId: posthog.get_property('$window_id'),
      }
      posthog.capture('payload_posthog_hosted_verification', { run_id: id })
      if (!isSourceMapTest) {
        posthog.captureException(new Error(`synthetic-browser-exception-${id}`), { run_id: id })
      }
      return result
    }, { id: runId, isSourceMapTest: sourceMapTest })
    browserExceptionSent = Boolean(identity) && !sourceMapTest
    if (identity && sourceMapTest) {
      await page.evaluate((id) => {
        window.__payloadPosthogHostedRunId = id
      }, runId)
      await page.getByRole('button', { name: /trigger source-map probe/i }).click()
      browserExceptionSent = true
    }
    backendFailure = await page.evaluate(async (id) => {
      const response = await fetch('/api/posts/', {
        body: JSON.stringify({ title: 'Synthetic rollback canary' }),
        headers: { 'Content-Type': 'application/json' },
        method: 'POST',
      })
      return { status: response.status, runId: id }
    }, runId)
    await page.waitForTimeout(12000)
  }

  const result = {
    // The form can disappear when Admin hydration fails; only Payload's /me response proves auth.
    authenticated: authState.authenticated,
    authState,
    backendFailure,
    browserExceptionSent,
    errors,
    failedRequests,
    hydrationErrors,
    identity,
    loginFormVisible,
    loginFormVisibleAfterLogin,
    loginError,
    localResponses,
    posthogResponses,
    restCorrelationHeaders: restHeaders
      ? {
          distinctId: restHeaders['x-posthog-distinct-id'] ?? null,
          sessionId: restHeaders['x-posthog-session-id'] ?? null,
          windowId: restHeaders['x-posthog-window-id'] ?? null,
        }
      : null,
    runId,
    url: page.url(),
  }
  result.verificationPassed =
    !withPlugin ||
    (authState.authenticated &&
      identity?.distinctId === `users:${authState.userId}` &&
      Boolean(identity.sessionId) &&
      browserExceptionSent &&
      backendFailure?.status === 500 &&
      restHeaders?.['x-posthog-distinct-id'] === identity.distinctId &&
      restHeaders?.['x-posthog-session-id'] === identity.sessionId &&
      Boolean(restHeaders?.['x-posthog-window-id']))
  console.log(JSON.stringify(result))
  if (!result.verificationPassed) process.exitCode = 1
  await context.close()
} finally {
  await browser.close()
}
