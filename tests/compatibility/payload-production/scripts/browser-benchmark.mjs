import { spawn, execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { readlinkSync } from 'node:fs'
import { appendFile, cp, lstat, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, dirname, join, resolve } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { performance } from 'node:perf_hooks'
import { createHash } from 'node:crypto'
import { createServer, request as requestHTTP } from 'node:http'

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..')
const fixtureRoot = resolve(packageRoot, 'tests/compatibility/payload-production')
const scratch = resolve(process.env.PH_BENCH_SCRATCH ?? '.test-output/payload-browser-benchmark')
const app = resolve(scratch, 'app')
const basePort = Number(process.env.PH_BENCH_PORT ?? 4190)
const receiverPort = Number(process.env.PH_BENCH_RECEIVER_PORT ?? basePort + 3)
const runCount = Number(process.env.PH_BENCH_RUNS ?? 3)
const reuseBuild = process.env.PH_BENCH_REUSE === '1'
const diagnosticOnly = process.env.PH_BENCH_DIAGNOSTIC === '1'
const diagnosticVariantId = process.env.PH_BENCH_DIAGNOSTIC_VARIANT ?? 'A'
const markerName = '.payload-posthog-browser-benchmark'
const buildMarkerName = '.payload-posthog-browser-builds.json'
const variants = [
  { id: 'A', name: 'no-telemetry', plugin: '0', native: '0' },
  { id: 'B', name: 'native-posthog', plugin: '0', native: '1' },
  { id: 'C', name: 'payload-posthog', plugin: '1', native: '0' },
]
const diagnosticVariant = variants.find(({ id }) => id === diagnosticVariantId)
if (diagnosticOnly && !diagnosticVariant) throw new Error('PH_BENCH_DIAGNOSTIC_VARIANT must be A, B, or C.')


if (!Number.isInteger(runCount) || runCount < 3 || runCount > 10) {
  throw new Error('PH_BENCH_RUNS must be an integer from 3 through 10.')
}
if (scratch === packageRoot || packageRoot.startsWith(`${scratch}/`) || scratch === homedir()) {
  throw new Error(`Refusing unsafe benchmark scratch path: ${scratch}`)
}
if (existsSync(scratch)) {
  const scratchStat = await lstat(scratch)
  const marker = resolve(scratch, markerName)
  if (!scratchStat.isDirectory() || scratchStat.isSymbolicLink()) throw new Error(`Refusing non-directory or symbolic-link scratch path: ${scratch}`)
  if (!existsSync(marker)) throw new Error(`Refusing to reuse or remove a directory without a benchmark ownership marker: ${scratch}`)
  const markerStat = await lstat(marker)
  if (!markerStat.isFile() || markerStat.isSymbolicLink() || (await readFile(marker, 'utf8')) !== 'payload-posthog browser benchmark scratch v1\n') {
    throw new Error(`Refusing to reuse or remove a directory without a valid benchmark ownership marker: ${scratch}`)
  }
  if (!reuseBuild && process.env.PH_BENCH_OVERWRITE !== '1') {
    throw new Error(`Scratch path already exists: ${scratch}. Choose PH_BENCH_SCRATCH or explicitly set PH_BENCH_OVERWRITE=1.`)
  }
}

async function run(command, args, { cwd = packageRoot, env = {}, logName } = {}) {
  const child = spawn(command, args, { cwd, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] })
  const parts = []
  child.stdout.on('data', (part) => parts.push(part))
  child.stderr.on('data', (part) => parts.push(part))
  const code = await new Promise((resolveExit, reject) => {
    child.once('error', reject)
    child.once('close', resolveExit)
  })
  const output = Buffer.concat(parts)
  if (logName) await writeFile(resolve(scratch, logName), output)
  if (code !== 0) throw new Error(`${command} ${args.join(' ')} failed (${code}); see ${resolve(scratch, logName ?? 'command.log')}`)
  return output.toString('utf8')
}

async function resolvePlaywright() {
  if (process.env.PLAYWRIGHT_CORE_PATH) {
    return import(pathToFileURL(resolve(process.env.PLAYWRIGHT_CORE_PATH)).href)
  }
  try {
    const require = createRequire(import.meta.url)
    return import(pathToFileURL(require.resolve('playwright-core')).href)
  } catch {
    for (const executableDirectory of (process.env.PATH ?? '').split(delimiter)) {
      const packageEntrypoint = resolve(executableDirectory, '..', 'playwright-core', 'index.mjs')
      if (existsSync(packageEntrypoint)) return import(pathToFileURL(packageEntrypoint).href)
    }
    throw new Error('Install Playwright Core in the repository or expose it on PATH (for example with `npx --package=playwright-core`).')
  }
}

function browserExecutable(chromium) {
  const supplied = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
  if (supplied) {
    if (!existsSync(supplied)) throw new Error(`PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH does not exist: ${supplied}`)
    return supplied
  }
  const playwrightDefault = chromium.executablePath()
  if (existsSync(playwrightDefault)) return playwrightDefault
  const browserRoot = process.env.PLAYWRIGHT_BROWSERS_PATH ?? join(homedir(), '.cache', 'ms-playwright')
  const candidates = []
  try {
    for (const dir of readdirSyncDirectories(browserRoot).filter((name) => /^chromium-/.test(name)).sort().reverse()) {
      for (const relative of ['chrome-linux64/chrome', 'chrome-linux/chrome', 'chrome-win/chrome.exe', 'chrome-mac/Chromium.app/Contents/MacOS/Chromium']) {
        const path = join(browserRoot, dir, relative)
        if (existsSync(path)) candidates.push(path)
      }
    }
  } catch {}
  if (candidates[0]) return candidates[0]
  throw new Error(`No Playwright Chromium found. Install with "playwright install chromium" or set PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH. Checked ${browserRoot}.`)
}

function readdirSyncDirectories(path) {
  return execFileSync(process.execPath, ['-e', 'const fs=require("node:fs");process.stdout.write(fs.readdirSync(process.argv[1]).filter(x=>fs.statSync(require("node:path").join(process.argv[1],x)).isDirectory()).join("\\n"))', path], { encoding: 'utf8' }).split('\n').filter(Boolean)
}

function percentile(values, p) {
  const sorted = [...values].sort((a, b) => a - b)
  if (sorted.length === 0) return null
  return Number(sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)].toFixed(2))
}

function distribution(values) {
  if (values.length === 0) return { n: 0, p50_ms: null, p95_ms: null, min_ms: null, max_ms: null }
  return { n: values.length, p50_ms: percentile(values, 0.5), p95_ms: percentile(values, 0.95), min_ms: Number(Math.min(...values).toFixed(2)), max_ms: Number(Math.max(...values).toFixed(2)) }
}

function processSamples(appRoot, serverPid) {
  try {
    const rows = execFileSync('ps', ['-eo', 'pid=,rss=,pcpu=,args='], { encoding: 'utf8' }).trim().split('\n')
    return rows.flatMap((line) => {
      const match = line.trim().match(/^(\d+)\s+(\d+)\s+([\d.]+)\s+(.*)$/)
      if (!match || (Number(match[1]) !== serverPid && !match[4].includes('next-server'))) return []
      try {
        if (readlinkSync(`/proc/${match[1]}/cwd`) !== appRoot) return []
      } catch { return [] }
      return [{ rss_kb: Number(match[2]), cpu_percent: Number(match[3]) }]
    })
  } catch { return [] }
}

const [{ chromium }] = await Promise.all([resolvePlaywright()])
const executablePath = browserExecutable(chromium)
if (!reuseBuild) {
  if (existsSync(scratch)) await rm(scratch, { recursive: true, force: true })
  await mkdir(scratch, { recursive: true })
  await writeFile(resolve(scratch, markerName), 'payload-posthog browser benchmark scratch v1\n')
  await cp(fixtureRoot, app, { recursive: true, filter: (source) => source !== resolve(fixtureRoot, 'scripts/run.mjs') })
  await cp(resolve(packageRoot, 'src/redaction'), resolve(app, 'src/redaction'), { recursive: true, filter: (source) => !source.endsWith('.test.ts') })
  const directToolsPath = resolve(app, 'components/DirectPostHogClientTools.tsx')
  const directTools = await readFile(directToolsPath, 'utf8')
  const scratchImport = directTools.replace('../../../../src/redaction/install', '../src/redaction/install')
  if (scratchImport === directTools) throw new Error('Expected the direct-native benchmark helper import to be present.')
  await writeFile(directToolsPath, scratchImport)
  await run('bun', ['run', 'build'], { logName: 'package-build.log' })
  const packedPath = resolve(scratch, 'payload-posthog.tgz')
  if (process.env.PH_BENCH_PACKAGE_ARCHIVE) {
    const archivePath = resolve(process.env.PH_BENCH_PACKAGE_ARCHIVE)
    const archiveStat = await lstat(archivePath)
    if (!archiveStat.isFile() || archiveStat.isSymbolicLink()) {
      throw new Error('PH_BENCH_PACKAGE_ARCHIVE must point to a regular, non-symlink tarball.')
    }
    const archiveHash = createHash('sha512').update(await readFile(archivePath)).digest('hex')
    if (
      !/^[a-f0-9]{128}$/.test(process.env.PH_BENCH_PACKAGE_SHA512 ?? '') ||
      archiveHash !== process.env.PH_BENCH_PACKAGE_SHA512
    ) {
      throw new Error('The supplied benchmark tarball does not match PH_BENCH_PACKAGE_SHA512.')
    }
    const manifest = JSON.parse(
      execFileSync('tar', ['-xOzf', archivePath, 'package/package.json'], { encoding: 'utf8' })
    )
    const candidate = JSON.parse(await readFile(resolve(packageRoot, 'package.json'), 'utf8'))
    if (manifest.name !== candidate.name || manifest.version !== candidate.version) {
      throw new Error('The supplied benchmark tarball does not match the candidate package identity.')
    }
    await cp(archivePath, packedPath)
  } else {
    await run('bun', ['pm', 'pack', '--filename', packedPath, '--quiet'], { logName: 'pack.log' })
  }
  await cp(packedPath, resolve(app, 'payload-posthog.tgz'))
  const fixturePackage = JSON.parse(await readFile(resolve(app, 'package.json'), 'utf8'))
  fixturePackage.scripts['generate:importmap'] = 'payload generate:importmap'
  await writeFile(resolve(app, 'package.json'), JSON.stringify(fixturePackage, null, 2))
  await rm(resolve(app, 'bun.lock'), { force: true })
  await run('bun', ['install', '--force'], { cwd: app, logName: 'install.log' })
} else {
  const markerPath = resolve(scratch, buildMarkerName)
  if (!existsSync(markerPath)) throw new Error('PH_BENCH_REUSE=1 requires a completion marker written after all three production builds and seeds.')
  const completed = JSON.parse(await readFile(markerPath, 'utf8'))
  const tarballPath = resolve(scratch, 'payload-posthog.tgz')
  const tarballHash = createHash('sha512').update(await readFile(tarballPath)).digest('hex')
  if (completed.receiverPort !== receiverPort) {
    throw new Error(
      `Reused benchmark builds require PH_BENCH_RECEIVER_PORT=${completed.receiverPort ?? 'the original build port'} because NEXT_PUBLIC_POSTHOG_HOST is embedded at build time; rebuild all variants to change it.`
    )
  }
  if (process.env.PH_BENCH_PACKAGE_ARCHIVE) {
    const archivePath = resolve(process.env.PH_BENCH_PACKAGE_ARCHIVE)
    const archiveStat = await lstat(archivePath)
    if (!archiveStat.isFile() || archiveStat.isSymbolicLink()) {
      throw new Error('PH_BENCH_PACKAGE_ARCHIVE must point to a regular, non-symlink tarball.')
    }
    const suppliedHash = createHash('sha512').update(await readFile(archivePath)).digest('hex')
    if (
      !/^[a-f0-9]{128}$/.test(process.env.PH_BENCH_PACKAGE_SHA512 ?? '') ||
      suppliedHash !== process.env.PH_BENCH_PACKAGE_SHA512 ||
      suppliedHash !== tarballHash
    ) {
      throw new Error('Reused benchmark builds do not match the supplied exact tarball identity.')
    }
  }
  if (completed.tarballSha512 !== tarballHash || JSON.stringify(completed.variants) !== JSON.stringify(variants.map(({ id }) => id))) {
    throw new Error('The saved browser benchmark builds do not match this candidate or variant matrix; rerun without PH_BENCH_REUSE=1.')
  }
  const missing = [app, resolve(app, 'node_modules'), tarballPath, ...variants.map((variant) => resolve(app, `.next-bench-${variant.id}/BUILD_ID`))].filter((path) => !existsSync(path))
  if (missing.length) throw new Error(`PH_BENCH_REUSE=1 requires a complete benchmark fixture; missing: ${missing.join(', ')}`)
}

const buildEnv = (variant, port) => ({
  NODE_ENV: 'production',
  NEXT_TELEMETRY_DISABLED: '1',
  PH_PLUGIN: variant.plugin,
  PH_NATIVE: variant.native,
  PH_BENCH_NO_CONVERSATIONS: '1',
  PH_BOOTSTRAP: 'omit',
  NEXT_DIST_DIR: `.next-bench-${variant.id}`,
  PAYLOAD_CACHE_COMPONENTS_ENABLED: 'true',
  PAYLOAD_SECRET: 'payload-production-fixture-secret-at-least-32-characters',
  DATABASE_URL: `file:${resolve(scratch, `payload-${variant.id}.sqlite`)}`,
  NEXT_PUBLIC_POSTHOG_KEY: 'phc_synthetic_browser_benchmark_key',
  NEXT_PUBLIC_POSTHOG_HOST: `http://127.0.0.1:${receiverPort}`,
  PH_LOCAL_HOST: `http://127.0.0.1:${receiverPort}`,
  PH_EVENTS_LOG: resolve(scratch, `events-${variant.id}`),
  PH_FLAGS_LOG: resolve(scratch, `flags-${variant.id}.jsonl`),
})


for (const variant of reuseBuild ? [] : variants) {
  const port = basePort + variants.indexOf(variant)
  const env = buildEnv(variant, port)
  await run('bunx', ['payload', 'generate:importmap'], { cwd: app, env, logName: `${variant.id}-importmap.log` })
  await run('bunx', ['next', 'build'], { cwd: app, env, logName: `${variant.id}-build.log` })
  await run('bun', ['scripts/seed.ts'], { cwd: app, env: { ...env, NODE_ENV: 'development' }, logName: `${variant.id}-seed.log` })
  console.log(`Production build ${variant.id} (${variant.name}) passed`)
}

if (!reuseBuild) {
  const buildRecord = { variants: variants.map(({ id }) => id), receiverPort, tarballSha512: createHash('sha512').update(await readFile(resolve(scratch, 'payload-posthog.tgz'))).digest('hex') }
  await writeFile(resolve(scratch, buildMarkerName), `${JSON.stringify(buildRecord, null, 2)}\n`)
}

const receiverLogPath = resolve(scratch, 'receiver-current.jsonl')
const posthogJsVersion = JSON.parse(await readFile(resolve(app, 'node_modules/posthog-js/package.json'), 'utf8')).version
const receiver = createServer((request, response) => {
  const chunks = []
  request.on('data', (chunk) => chunks.push(chunk))
  request.on('end', async () => {
    const body = Buffer.concat(chunks)
    await appendFile(receiverLogPath, `${JSON.stringify({ path: request.url, method: request.method, bytes: body.length })}\n`)
    const corsHeaders = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET,POST,OPTIONS', 'access-control-allow-headers': '*' }
    if (request.method === 'OPTIONS') {
      response.writeHead(200, { 'content-type': 'application/json', ...corsHeaders })
      return response.end()
    }
    const asset = request.url?.match(new RegExp(`^/static/${posthogJsVersion}/(lazy-recorder|exception-autocapture|tracing-headers)\\.js$`))?.[1]
    if (asset) {
      try {
        const bytes = await readFile(resolve(app, 'node_modules/posthog-js/dist', `${asset}.js`))
        response.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8', ...corsHeaders })
        return response.end(bytes)
      } catch {
        response.writeHead(404, { 'content-type': 'application/json', ...corsHeaders })
        return response.end(JSON.stringify({ status: 'not found' }))
      }
    }
    response.writeHead(200, { 'content-type': 'application/json', ...corsHeaders })
    if (request.url?.startsWith('/array/')) {
      return response.end(JSON.stringify({
        hasFeatureFlags: true,
        autocapture_opt_out: false,
        // Explicit local-project settings keep B and C equivalent and make short synthetic
        // benchmark sessions eligible for native Session Replay without overriding SDK controls.
        sessionRecording: { sampleRate: 1, minimumDurationMilliseconds: 0 },
      }))
    }
    if (request.url?.startsWith('/decide') || request.url?.startsWith('/flags')) {
      return response.end(JSON.stringify({ flags: {}, featureFlags: {}, feature_flag_payloads: {}, errorsWhileComputingFlags: false }))
    }
    response.end(JSON.stringify({ status: 'ok' }))
  })
})
await new Promise((resolveListen, reject) => receiver.once('error', reject).listen(receiverPort, '127.0.0.1', resolveListen))

const samples = []
const orderedRuns = diagnosticOnly
  ? [diagnosticVariant]
  : Array.from({ length: runCount + 1 }, (_, index) =>
      variants.map((_, offset) => variants[(index + offset) % variants.length])
    ).flat()
let browser
try {
  browser = await chromium.launch({ executablePath, args: ['--no-sandbox'], headless: true })
  for (const [sampleIndex, variant] of orderedRuns.entries()) {
    const port = basePort + variants.indexOf(variant)
    const env = buildEnv(variant, port)
    const server = spawn(process.execPath, [resolve(app, 'node_modules/next/dist/bin/next'), 'start', '-p', String(port)], { cwd: app, env, stdio: ['ignore', 'pipe', 'pipe'] })
    const serverExit = new Promise((resolveExit) => server.once('exit', resolveExit))
    const serverOutput = []
    server.stdout.on('data', (data) => serverOutput.push(data))
    server.stderr.on('data', (data) => serverOutput.push(data))
    const serverStats = []
    const sampler = setInterval(() => serverStats.push(...processSamples(app, server.pid)), 100)
    let context
    let diagnostic = null
    let saveDiagnostic = async () => {}
    try {
      const readyUntil = Date.now() + 45_000
      let ready = false
      let readinessStatus = null
      let readinessError = null
      while (Date.now() < readyUntil) {
        if (server.exitCode !== null) throw new Error(`${variant.name} server exited before ready: ${server.exitCode}`)
        const probe = await new Promise((resolveProbe) => {
          const request = requestHTTP({ hostname: '127.0.0.1', port, path: '/', method: 'GET' }, (response) => {
            response.resume()
            response.once('end', () => resolveProbe({ status: response.statusCode ?? null }))
          })
          request.setTimeout(3_000, () => request.destroy(new Error('readiness request timed out')))
          request.once('error', (error) => resolveProbe({ error }))
          request.end()
        })
        if ('status' in probe) {
          readinessStatus = probe.status
          readinessError = null
          if (probe.status !== null && probe.status < 500) {
            ready = true
            break
          }
        } else {
          readinessError = probe.error instanceof Error ? `${probe.error.name}:${probe.error.message}` : 'unknown error'
        }
        await new Promise((resolveWait) => setTimeout(resolveWait, 200))
      }
      if (!ready) throw new Error(`${variant.name} production server did not become ready within 45 seconds (last HTTP status: ${readinessStatus ?? 'none'}; last request error: ${readinessError ?? 'none'}).`)
      const started = Date.now()
      await writeFile(receiverLogPath, '')
      // Payload's editor actions sit below the fold at Chromium's default viewport.
      // Match the established production smoke viewport so Save Draft remains actionable.
      context = await browser.newContext({ locale: 'en-US', timezoneId: 'UTC', viewport: { width: 1440, height: 1100 } })
      await context.addInitScript(() => {
        window.__bench = { longTasks: [], cls: 0, clsEntries: [], lcp: null }
        try {
          new PerformanceObserver((list) => window.__bench.longTasks.push(...list.getEntries().map((entry) => entry.duration))).observe({ type: 'longtask', buffered: true })
          new PerformanceObserver((list) => { for (const entry of list.getEntries()) if (!entry.hadRecentInput) {
            window.__bench.cls += entry.value
            window.__bench.clsEntries.push({ value: entry.value, startTime: entry.startTime, sources: (entry.sources ?? []).map((source) => ({
              tag: source.node?.tagName ?? null,
              id: source.node?.id ?? null,
              className: typeof source.node?.className === 'string' ? source.node.className.slice(0, 120) : null,
              previousRect: source.previousRect,
              currentRect: source.currentRect,
            })) })
          } }).observe({ type: 'layout-shift', buffered: true })
          new PerformanceObserver((list) => { window.__bench.lcp = list.getEntries().at(-1)?.startTime ?? window.__bench.lcp }).observe({ type: 'largest-contentful-paint', buffered: true })
        } catch {}
      })
      const page = await context.newPage()
      diagnostic = diagnosticOnly ? { consoleErrors: [], failedRequests: [], responses: [] } : null
      if (diagnostic) {
        await context.tracing.start({ screenshots: true, snapshots: true, sources: true })
        page.on('console', (message) => {
          if (message.type() === 'error') diagnostic.consoleErrors.push(message.text().slice(0, 400))
        })
        page.on('pageerror', (error) => diagnostic.consoleErrors.push(error.message.slice(0, 400)))
        page.on('requestfailed', (request) => {
          const url = new URL(request.url())
          diagnostic.failedRequests.push({ method: request.method(), path: url.pathname, failure: request.failure()?.errorText })
        })
        page.on('response', (response) => {
          const url = new URL(response.url())
          if (url.hostname === '127.0.0.1') diagnostic.responses.push({ method: response.request().method(), path: url.pathname, status: response.status() })
        })
      }
      saveDiagnostic = async (label) => {
        if (!diagnostic) return
        const path = resolve(scratch, `diagnostic-${variant.id}-${sampleIndex + 1}-${label}.json`)
        const evidence = { state: null, consoleErrors: diagnostic.consoleErrors, failedRequests: diagnostic.failedRequests, responses: diagnostic.responses }
        await writeFile(path, JSON.stringify(evidence, null, 2))
        const statePromise = page.evaluate(() => {
          const describe = (element) => {
            const rect = element.getBoundingClientRect()
            const ancestors = []
            for (let parent = element.parentElement; parent && ancestors.length < 6; parent = parent.parentElement) {
              ancestors.push({ tag: parent.tagName, id: parent.id, className: typeof parent.className === 'string' ? parent.className.slice(0, 120) : '', hidden: parent.hidden, ariaHidden: parent.getAttribute('aria-hidden'), display: getComputedStyle(parent).display, visibility: getComputedStyle(parent).visibility })
            }
            return { tag: element.tagName, id: element.id, className: typeof element.className === 'string' ? element.className.slice(0, 160) : '', ariaHidden: element.getAttribute('aria-hidden'), rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height }, paintedTop: rect.width && rect.height ? document.elementsFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2).slice(0, 4).map((top) => ({ tag: top.tagName, id: top.id, className: typeof top.className === 'string' ? top.className.slice(0, 120) : '' })) : [], ancestors }
          }
          const button = document.querySelector('#action-save-draft')
          const rect = button?.getBoundingClientRect()
          const title = document.querySelector('input[name="title"]')
          return {
            url: location.pathname,
            readyState: document.readyState,
            activeElement: document.activeElement?.tagName ?? null,
            titleFieldPresent: Boolean(title),
            titleFieldValueLength: title instanceof HTMLInputElement ? title.value.length : null,
            saveButton: button ? {
              text: button.textContent?.trim().slice(0, 100),
              hidden: button.hasAttribute('hidden'),
              ariaHidden: button.getAttribute('aria-hidden'),
              disabled: button instanceof HTMLButtonElement ? button.disabled : null,
              className: typeof button.className === 'string' ? button.className.slice(0, 200) : null,
              display: getComputedStyle(button).display,
              visibility: getComputedStyle(button).visibility,
              rect: rect ? { x: rect.x, y: rect.y, width: rect.width, height: rect.height } : null,
              copies: [...document.querySelectorAll('#action-save-draft')].map((item) => ({ ...describe(item), disabled: item.disabled, text: item.textContent?.trim().slice(0, 80) })),
            } : null,
            formCount: document.forms.length,
            fields: [...document.querySelectorAll('input,textarea,select')].map((field) => ({
              ...describe(field),
              name: field.getAttribute('name'),
              type: field instanceof HTMLInputElement ? field.type : field.tagName.toLowerCase(),
              valueLength: 'value' in field ? String(field.value).length : null,
              disabled: 'disabled' in field ? field.disabled : null,
            })).slice(0, 40),
            buttons: [...document.querySelectorAll('button')].map((item) => ({
              text: item.textContent?.trim().replace(/\\s+/g, ' ').slice(0, 100),
              id: item.id,
              disabled: item.disabled,
              display: getComputedStyle(item).display,
              visibility: getComputedStyle(item).visibility,
            })).filter((item) => item.text || item.id).slice(-30),
          }
        })
        const state = await Promise.race([statePromise, new Promise((resolveState) => setTimeout(() => resolveState({ captureError: 'page state evaluation exceeded 5 seconds' }), 5000))]).catch((error) => ({ captureError: error.message }))
        evidence.state = state
        await writeFile(path, JSON.stringify(evidence, null, 2))
        await Promise.race([
          page.screenshot({ path: resolve(scratch, `diagnostic-${variant.id}-${sampleIndex + 1}-${label}.png`), fullPage: true }),
          new Promise((resolveScreenshot) => setTimeout(resolveScreenshot, 5000)),
        ]).catch(() => {})
        await Promise.race([
          context.tracing.stop({ path: resolve(scratch, `diagnostic-${variant.id}-${sampleIndex + 1}.zip`) }),
          new Promise((resolveTrace) => setTimeout(resolveTrace, 5000)),
        ]).catch(() => {})
      }
      const cdp = await context.newCDPSession(page)
      await cdp.send('Performance.enable')
      const cdpStart = await cdp.send('Performance.getMetrics')
      const telemetry = []
      const telemetryResponseReads = []
      page.on('request', (request) => {
        const url = new URL(request.url())
        if (url.origin === `http://127.0.0.1:${receiverPort}`) telemetry.push({ path: url.pathname, method: request.method(), request_bytes: request.postDataBuffer()?.length ?? 0, response_bytes: 0 })
      })
      page.on('response', (response) => {
        const url = new URL(response.url())
        if (url.origin !== `http://127.0.0.1:${receiverPort}`) return
        const row = telemetry.findLast((entry) => entry.path === url.pathname && entry.response_bytes === 0)
        if (row) telemetryResponseReads.push(response.body().then((body) => { row.response_bytes = body.length }).catch(() => {}))
      })
      const navStart = performance.now()
      await page.goto(`http://127.0.0.1:${port}/admin/`, { waitUntil: 'domcontentloaded' })
      const email = page.locator('input[type=email]')
      await email.waitFor({ state: 'visible', timeout: 20_000 })
      const loginForm = await page.evaluate(() => performance.getEntriesByType('navigation')[0]?.domContentLoadedEventEnd ?? 0)
      await email.fill('admin@example.test')
      await page.locator('input[type=password]').first().fill('synthetic-fixture-password')
      const login = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/users/login/' && response.status() === 200, { timeout: 20_000 })
      await page.getByRole('button', { name: /login/i }).click()
      await login
      await cdp.send('Network.enable')
      await cdp.send('Network.clearBrowserCache')
      await page.goto(`http://127.0.0.1:${port}/admin/`, { waitUntil: 'domcontentloaded' })
      const authState = await page.evaluate(async () => {
        const response = await fetch('/api/users/me/')
        const body = await response.json().catch(() => ({}))
        return { status: response.status, authenticated: Boolean(body.user?.id) }
      })
      if (!authState.authenticated) throw new Error(`Payload Admin authentication did not persist after login (${authState.status}).`)
      let sdkInitMs = null
      let clientState = null
      if (variant.id !== 'A') {
        const initStart = performance.now()
        await page.waitForFunction(() => Boolean(window.__payloadPosthogProbe), null, { timeout: 20_000 })
        sdkInitMs = performance.now() - initStart
        await page.waitForFunction(() => window.__payloadPosthogProbe.sessionRecordingStarted(), null, { timeout: 20_000 })
        clientState = await page.evaluate(() => {
          const client = window.__payloadPosthogProbe
          const captureExceptions = client.config.capture_exceptions
          return {
            capturing: client.is_capturing(),
            optedOut: client.has_opted_out_capturing(),
            captureExceptions: typeof captureExceptions === 'object' ? captureExceptions : captureExceptions ?? null,
            sessionRecording: client.config.session_recording
              ? { sampleRate: client.config.session_recording.sampleRate ?? null, minimumDurationMilliseconds: client.config.session_recording.minimumDurationMilliseconds ?? null }
              : null,
            recordingStarted: client.sessionRecordingStarted(),
          }
        })
        await page.evaluate(() => {
          const client = window.__payloadPosthogProbe
          client.capture('payload_posthog_browser_benchmark', { synthetic: true })
          client.captureException(new Error('synthetic-browser-benchmark-exception'))
        })
      }
      const coldPage = await page.evaluate(() => {
        const nav = performance.getEntriesByType('navigation')[0]
        const scripts = performance.getEntriesByType('resource').filter((entry) => entry.initiatorType === 'script')
        const ownScripts = scripts.filter((entry) => new URL(entry.name).origin === location.origin)
        const paints = Object.fromEntries(performance.getEntriesByType('paint').map((entry) => [entry.name, entry.startTime]))
        const lcp = window.__bench.lcp
        return { navigation_load_ms: nav?.loadEventEnd ?? null, script_count: scripts.length, app_script_count: ownScripts.length, app_script_transfer_bytes: ownScripts.reduce((sum, entry) => sum + entry.transferSize, 0), all_script_transfer_bytes: scripts.reduce((sum, entry) => sum + entry.transferSize, 0), paints, lcp_ms: lcp, cls: window.__bench.cls, cls_entries: window.__bench.clsEntries, long_task_count: window.__bench.longTasks.length, long_task_ms: window.__bench.longTasks.reduce((sum, value) => sum + value, 0), heap_used_bytes: performance.memory?.usedJSHeapSize ?? null }
      })
      const cdpValues = (result) => Object.fromEntries(result.metrics.map(({ name, value }) => [name, value]))
      const startCdp = cdpValues(cdpStart)
      const clientNavStart = performance.now()
      await page.goto(`http://127.0.0.1:${port}/admin/collections/posts/`, { waitUntil: 'domcontentloaded' })
      const collectionNavigationMs = performance.now() - clientNavStart
      await page.locator('a[href="/admin/collections/posts/create/"]').waitFor({ state: 'visible', timeout: 20_000 })
      const repeatedNavStart = performance.now()
      await page.goto(`http://127.0.0.1:${port}/admin/`, { waitUntil: 'domcontentloaded' })
      const repeatedNavigationMs = performance.now() - repeatedNavStart
      // Variant A has no telemetry SDK probe. The visible Admin action is the
      // application readiness signal shared by all variants.
      await page.locator('a[href="/admin/collections/posts/create/"]').waitFor({ state: 'visible', timeout: 20_000 })
      if (variant.id !== 'A') {
        await page.waitForFunction(() => Boolean(window.__payloadPosthogProbe), null, { timeout: 20_000 })
        await page.evaluate(() => window.__payloadPosthogProbe.capture('payload_posthog_browser_benchmark_navigation', { synthetic: true }))
      }
      await page.locator('a[href="/admin/collections/posts/create/"]').click()
      const titleField = page.locator('input[name="title"]')
      await titleField.waitFor({ state: 'visible', timeout: 20_000 })
      const createStart = performance.now()
      const createdTitle = `synthetic-browser-benchmark-${variant.id}-${sampleIndex}`
      await titleField.fill(createdTitle)
      await page.waitForFunction((expected) => {
        const field = [...document.querySelectorAll('input[name="title"]')].find((item) => item.getBoundingClientRect().width > 0)
        return field instanceof HTMLInputElement && field.value === expected
      }, createdTitle, { timeout: 10_000 })
      const createSaveButton = page.locator('#action-save-draft:visible').first()
      await createSaveButton.waitFor({ state: 'visible', timeout: 20_000 })
      await page.waitForFunction(() => {
        const button = [...document.querySelectorAll('#action-save-draft')].find((item) => item.getBoundingClientRect().width > 0)
        return button instanceof HTMLButtonElement && !button.disabled
      }, null, { timeout: 10_000 })
      const created = page.waitForResponse((response) => {
        const request = response.request()
        return request.method() === 'POST' && new URL(response.url()).pathname === '/api/posts/'
      }, { timeout: 20_000 }).then((response) => ({ response }), (error) => ({ error }))
      await createSaveButton.click()
      const createResult = await created
      if (createResult.error) throw createResult.error
      const createResponse = createResult.response
      if (!createResponse.ok()) throw new Error(`Synthetic benchmark document create failed: ${createResponse.status()}`)
      const documentCreateMs = performance.now() - createStart
      await page.waitForURL((url) => /^\/admin\/collections\/posts\/[0-9a-f-]+\/$/i.test(url.pathname), { timeout: 20_000 })
      // Saving a new draft opens Payload's document detail view. Use its native
      // Edit tab before measuring the update; the detail route contains a
      // read-only form and a zero-size editor subtree during the transition.
      const editLink = page.getByRole('link', { name: 'Edit', exact: true })
      await editLink.waitFor({ state: 'visible', timeout: 20_000 })
      const editHref = await editLink.getAttribute('href')
      if (!editHref) throw new Error('Payload document detail view did not expose its native Edit link.')
      const editPath = new URL(editHref, `http://127.0.0.1:${port}`).pathname
      const editNavigation = page.waitForURL((url) => url.pathname === editPath, { timeout: 20_000 })
      await editLink.click()
      await editNavigation
      const editTitleField = page.locator('input[name="title"]:visible').first()
      await editTitleField.waitFor({ state: 'visible', timeout: 20_000 })
      const updateStart = performance.now()
      const revisedTitle = `synthetic-browser-benchmark-revised-${variant.id}-${sampleIndex}`
      await editTitleField.fill(revisedTitle)
      await page.waitForFunction((expected) => {
        const field = [...document.querySelectorAll('input[name="title"]')].find((item) => item.getBoundingClientRect().width > 0)
        return field instanceof HTMLInputElement && field.value === expected
      }, revisedTitle, { timeout: 10_000 })
      const updateSaveButton = page.locator('#action-save-draft:visible').first()
      await updateSaveButton.waitFor({ state: 'visible', timeout: 20_000 })
      await page.waitForFunction(() => {
        const button = [...document.querySelectorAll('#action-save-draft')].find((item) => item.getBoundingClientRect().width > 0)
        return button instanceof HTMLButtonElement && !button.disabled
      }, null, { timeout: 10_000 })
      const updated = page.waitForResponse((response) => {
        const request = response.request()
        return ['PATCH', 'PUT'].includes(request.method()) && new URL(response.url()).pathname.startsWith('/api/posts/')
      }, { timeout: 20_000 }).then((response) => ({ response }), (error) => ({ error }))
      await updateSaveButton.click()
      const updateResult = await updated
      if (updateResult.error) throw updateResult.error
      const updateResponse = updateResult.response
      if (!updateResponse.ok()) throw new Error(`Synthetic benchmark document update failed: ${updateResponse.status()}`)
      const documentUpdateMs = performance.now() - updateStart
      const browserException = page.waitForEvent('pageerror', { timeout: 10_000 })
      await page.evaluate(() => setTimeout(() => { throw new Error('synthetic-browser-benchmark-exception') }, 0))
      await browserException
      if (variant.id !== 'A') {
        // End the synthetic browser session through the native SDK so both instrumented variants
        // get the same best-effort event and Replay flush boundary before transport is measured.
        await page.evaluate(async () => {
          const client = window.__payloadPosthogProbe
          client.stopSessionRecording()
          await client.shutdown()
        })
      }
      await Promise.all(telemetryResponseReads)
      const finalBrowser = await page.evaluate(() => {
        const scripts = performance.getEntriesByType('resource').filter((entry) => entry.initiatorType === 'script')
        const ownScripts = scripts.filter((entry) => new URL(entry.name).origin === location.origin)
        return { heap_used_bytes: performance.memory?.usedJSHeapSize ?? null, long_task_count: window.__bench.longTasks.length, long_task_ms: window.__bench.longTasks.reduce((sum, value) => sum + value, 0), cls: window.__bench.cls, script_count: scripts.length, app_script_transfer_bytes: ownScripts.reduce((sum, entry) => sum + entry.transferSize, 0), all_script_transfer_bytes: scripts.reduce((sum, entry) => sum + entry.transferSize, 0) }
      })
      const cdpAfterWorkflows = cdpValues(await cdp.send('Performance.getMetrics'))
      const receiverLines = (await readFile(receiverLogPath, 'utf8')).trim().split('\n').filter(Boolean).map((line) => JSON.parse(line))
      const receiverEndpoints = Object.fromEntries([...new Set(receiverLines.map((row) => new URL(row.path, `http://127.0.0.1:${receiverPort}`).pathname))].map((path) => {
        const endpointRequests = receiverLines.filter((row) => new URL(row.path, `http://127.0.0.1:${receiverPort}`).pathname === path)
        const postedBodies = endpointRequests.filter((row) => row.method === 'POST' && row.bytes > 0)
        return [path, { requests: endpointRequests.length, request_bytes: endpointRequests.reduce((sum, row) => sum + row.bytes, 0), post_body_requests: postedBodies.length, post_body_bytes: postedBodies.reduce((sum, row) => sum + row.bytes, 0) }]
      }))
      const pageEndpoints = Object.fromEntries([...new Set(telemetry.map((request) => request.path))].map((path) => {
        const endpointRequests = telemetry.filter((request) => request.path === path)
        const postedBodies = endpointRequests.filter((request) => request.method === 'POST' && request.request_bytes > 0)
        return [path, { requests: endpointRequests.length, post_body_requests: postedBodies.length, post_body_bytes: postedBodies.reduce((sum, request) => sum + request.request_bytes, 0) }]
      }))
      samples.push({ sample: sampleIndex + 1, variant: variant.name, warmup: !diagnosticOnly && sampleIndex < variants.length, login_dom_content_loaded_ms: Number(loginForm.toFixed(2)), sdk_probe_ready_after_dom_content_loaded_ms: sdkInitMs === null ? null : Number(sdkInitMs.toFixed(2)), posthog_client_state: variant.id !== 'A' ? clientState : null, session_recording_active: variant.id !== 'A' ? clientState.recordingStarted : null, collection_full_navigation_ms: Number(collectionNavigationMs.toFixed(2)), repeated_full_navigation_ms: Number(repeatedNavigationMs.toFixed(2)), document_create_ms: Number(documentCreateMs.toFixed(2)), document_update_ms: Number(documentUpdateMs.toFixed(2)), controlled_browser_exception: true, cold_page: coldPage, final_browser: finalBrowser, browser_runtime: { script_duration_ms: Number((((cdpAfterWorkflows.ScriptDuration ?? 0) - (startCdp.ScriptDuration ?? 0)) * 1000).toFixed(2)), task_duration_ms: Number((((cdpAfterWorkflows.TaskDuration ?? 0) - (startCdp.TaskDuration ?? 0)) * 1000).toFixed(2)) }, telemetry: { page_request_count: telemetry.length, page_request_bytes: telemetry.reduce((sum, request) => sum + request.request_bytes, 0), page_response_bytes: telemetry.reduce((sum, request) => sum + request.response_bytes, 0), page_endpoint_counts: Object.fromEntries([...new Set(telemetry.map((request) => request.path))].map((path) => [path, telemetry.filter((request) => request.path === path).length])), page_endpoints: pageEndpoints, receiver_request_count: receiverLines.length, receiver_request_bytes: receiverLines.reduce((sum, row) => sum + row.bytes, 0), receiver_endpoints: receiverEndpoints }, server: { sample_count: serverStats.length, rss_median_kb: percentile(serverStats.map((row) => row.rss_kb), 0.5), rss_peak_kb: serverStats.length ? Math.max(...serverStats.map((row) => row.rss_kb)) : null, cpu_sample_peak_percent: serverStats.length ? Math.max(...serverStats.map((row) => row.cpu_percent), 0) : null }, elapsed_ms: Number((performance.now() - navStart).toFixed(2)) })
      console.log(`${variant.id} sample ${sampleIndex + 1}/${orderedRuns.length} completed in ${Math.round((Date.now() - started) / 1000)}s`)
    } catch (error) {
      if (diagnostic && context) {
        diagnostic.runnerError = error.message
        await saveDiagnostic('failure').catch(async (captureError) => {
          await writeFile(resolve(scratch, `diagnostic-${variant.id}-${sampleIndex + 1}-failure.json`), JSON.stringify({
            runnerError: error.message,
            captureError: captureError.message,
            consoleErrors: diagnostic.consoleErrors,
            failedRequests: diagnostic.failedRequests,
            responses: diagnostic.responses,
          }, null, 2))
        })
      }
      throw error
    } finally {
      clearInterval(sampler)
      await context?.close()
      if (server.exitCode === null) server.kill('SIGTERM')
      await serverExit
      await writeFile(resolve(scratch, `server-${variant.id}-${sampleIndex + 1}.log`), Buffer.concat(serverOutput))
    }
  }
} finally {
  await browser?.close()
  await new Promise((resolveClose) => receiver.close(resolveClose))
}

const accepted = samples.filter((sample) => !sample.warmup)
const summary = Object.fromEntries(variants.map((variant) => {
  const rows = accepted.filter((sample) => sample.variant === variant.name)
  const metric = (select) => distribution(rows.map(select).filter((value) => typeof value === 'number' && Number.isFinite(value)))
  return [variant.id, { variant: variant.name, samples: rows.length, login_dom_content_loaded_ms: metric((row) => row.login_dom_content_loaded_ms), sdk_probe_ready_after_dom_content_loaded_ms: metric((row) => row.sdk_probe_ready_after_dom_content_loaded_ms), collection_full_navigation_ms: metric((row) => row.collection_full_navigation_ms), repeated_full_navigation_ms: metric((row) => row.repeated_full_navigation_ms), admin_app_script_transfer_bytes: metric((row) => row.cold_page.app_script_transfer_bytes), all_script_transfer_bytes: metric((row) => row.cold_page.all_script_transfer_bytes), final_app_script_transfer_bytes: metric((row) => row.final_browser.app_script_transfer_bytes), final_all_script_transfer_bytes: metric((row) => row.final_browser.all_script_transfer_bytes), script_duration_ms: metric((row) => row.browser_runtime.script_duration_ms), task_duration_ms: metric((row) => row.browser_runtime.task_duration_ms), long_task_ms: metric((row) => row.cold_page.long_task_ms), lcp_ms: metric((row) => row.cold_page.lcp_ms), cls: rows.map((row) => row.cold_page.cls), heap_used_bytes: rows.map((row) => row.final_browser.heap_used_bytes), page_request_counts: rows.map((row) => row.telemetry.page_request_count), page_request_bytes: rows.map((row) => row.telemetry.page_request_bytes), receiver_request_counts: rows.map((row) => row.telemetry.receiver_request_count), receiver_request_bytes: rows.map((row) => row.telemetry.receiver_request_bytes), server_rss_median_kb: metric((row) => row.server.rss_median_kb), server_cpu_sample_peak_percent: metric((row) => row.server.cpu_sample_peak_percent) }]
}))
const benchmarkTarballSha512 = createHash('sha512').update(await readFile(resolve(scratch, 'payload-posthog.tgz'))).digest('hex')
const results = { environment: { node: process.version, bun: execFileSync('bun', ['--version'], { encoding: 'utf8' }).trim(), payload: '3.94.1', next: '16.4.5', react: '19.3.1', posthogJs: '1.454.2', posthogNode: '6.2.0', browser: executablePath, packageSha512: benchmarkTarballSha512, receiverPort, samplesPerVariant: accepted.filter((sample) => sample.variant === variants[0].name).length, warmups: 1, order: orderedRuns.map((variant) => variant.id), scratch }, summary, samples }
const coverage = Object.fromEntries(variants.map((variant) => {
  const rows = accepted.filter((sample) => sample.variant === variant.name)
  return [variant.id, {
    browserAnalyticsPostBodies: rows.reduce((count, sample) => count + (sample.telemetry.page_endpoints['/e/']?.post_body_requests ?? 0), 0),
    replayPostBodies: rows.reduce((count, sample) => count + (sample.telemetry.receiver_endpoints['/s/']?.post_body_requests ?? 0), 0),
  }]
}))
const telemetryParity = ['B', 'C'].every((variant) =>
  coverage[variant].browserAnalyticsPostBodies > 0 && coverage[variant].replayPostBodies > 0
)
results.acceptance = { equivalentBrowserAnalyticsAndReplayObserved: diagnosticOnly ? null : telemetryParity, diagnosticOnly, endpointCoverage: coverage }
await writeFile(resolve(scratch, 'results.json'), `${JSON.stringify(results, null, 2)}\n`)
console.log(JSON.stringify({ environment: results.environment, summary, resultsFile: resolve(scratch, 'results.json') }, null, 2))
if (!diagnosticOnly && !telemetryParity) {
  throw new Error(`Browser telemetry parity failed: both direct-native B and plugin C must send non-empty browser analytics POST bodies (/e/) and Replay POST bodies (/s/) to the receiver; observed ${JSON.stringify(coverage)}. Raw results were retained at ${resolve(scratch, 'results.json')}.`)
}
