import { type ChildProcess, spawn, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { access, chmod, mkdir, readFile, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { resolve } from 'node:path'

const root = process.cwd()
const example = resolve(root, 'example')
const payloadApp = resolve(example, 'payload')
const nextApp = resolve(example, 'next')
const requested = process.argv[2]
const selected =
  requested === 'payload' ? ['payload'] : requested === 'next' ? ['next'] : ['payload', 'next']
const ports = {
  payload: Number(process.env.POSTHOG_PAYLOAD_PORT ?? 3500),
  next: Number(process.env.POSTHOG_NEXT_PORT ?? 3600),
}
const children: ChildProcess[] = []
const setupChildren = new Set<ChildProcess>()
let stopping = false

function run(command: string, args: string[], cwd: string): Promise<void> {
  return new Promise((resolveRun, reject) => {
    const child = spawn(command, args, {
      cwd,
      stdio: 'inherit',
      detached: process.platform !== 'win32',
    })
    setupChildren.add(child)
    child.once('error', reject)
    child.once('exit', (code) => {
      setupChildren.delete(child)
      code === 0 ? resolveRun() : reject(new Error(`${command} exited with code ${code}`))
    })
  })
}

async function portIsFree(port: number): Promise<void> {
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error(`Invalid local TCP port: ${port}`)
  await new Promise<void>((resolvePort, reject) => {
    const server = createServer()
    server.once('error', () =>
      reject(
        new Error(
          `Port ${port} is occupied. Stop its owner or choose a fixed port with POSTHOG_PAYLOAD_PORT / POSTHOG_NEXT_PORT.`
        )
      )
    )
    server.listen(port, '127.0.0.1', () => server.close(() => resolvePort()))
  })
}

async function ensureEnv(app: string, filename: string, placeholder?: string): Promise<void> {
  const file = resolve(app, filename)
  let current: string | undefined
  try {
    current = await readFile(file, 'utf8')
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error
  }

  if (current === undefined) {
    let content = await readFile(resolve(app, '.env.example'), 'utf8')
    if (placeholder)
      content = content.replaceAll(placeholder, randomBytes(32).toString('base64url'))
    await writeFile(file, content, { mode: 0o600 })
  } else if (placeholder && current.includes(placeholder)) {
    await writeFile(file, current.replaceAll(placeholder, randomBytes(32).toString('base64url')), {
      mode: 0o600,
    })
  }
  await chmod(file, 0o600)
}

async function ensureDependencies(): Promise<void> {
  try {
    await access(resolve(root, 'node_modules/next/package.json'))
    await access(resolve(payloadApp, 'node_modules/@klnap/payload-posthog/package.json'))
    await access(resolve(nextApp, 'node_modules/@klnap/payload-posthog/package.json'))
    return
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error
  }

  const lock = resolve(root, 'bun.lock')
  let frozen = true
  try {
    await access(lock)
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error
    frozen = false
  }
  await run('bun', frozen ? ['install', '--frozen-lockfile'] : ['install'], root)
}

async function preparePayload(): Promise<void> {
  await mkdir(resolve(payloadApp, 'data'), { recursive: true })
  await run('bun', ['run', 'importmap'], payloadApp)
  await run('bun', ['run', 'types'], payloadApp)
}

function launch(name: string, app: string, port: number): void {
  const child = spawn('bun', ['run', 'dev'], {
    cwd: app,
    stdio: 'inherit',
    detached: process.platform !== 'win32',
    env: {
      ...process.env,
      ...(name === 'payload'
        ? { POSTHOG_PAYLOAD_PORT: String(port), PAYLOAD_CONFIG_PATH: 'src/payload.config.ts' }
        : { POSTHOG_NEXT_PORT: String(port) }),
    },
  })
  children.push(child)
  child.once('exit', (code) => {
    if (!stopping && code !== 0) stop()
  })
}

function stop(): void {
  if (stopping) return
  stopping = true
  for (const child of [...setupChildren, ...children]) {
    try {
      if (process.platform !== 'win32' && child.pid) process.kill(-child.pid, 'SIGTERM')
      else child.kill('SIGTERM')
    } catch {}
  }
  const timeout = setTimeout(() => {
    for (const child of children) {
      try {
        if (process.platform !== 'win32' && child.pid) process.kill(-child.pid, 'SIGKILL')
        else child.kill('SIGKILL')
      } catch {}
    }
  }, 5000)
  timeout.unref()
}

function supportedNodeVersion(): boolean {
  const result = spawnSync('node', ['-p', 'process.versions.node'], { encoding: 'utf8' })
  if (result.status !== 0 || !result.stdout) return false
  const [major = 0, minor = 0, patch = 0] = result.stdout.trim().split('.').map(Number)
  return (
    (major === 24 && (minor > 22 || (minor === 22 && patch >= 3))) ||
    (major === 26 && (minor > 13 || (minor === 13 && patch >= 1))) ||
    major > 26
  )
}

process.on('SIGINT', stop)
process.on('SIGTERM', stop)

try {
  if (!supportedNodeVersion())
    throw new Error('This package requires Node.js 24.22.3 or Node.js 26.13.1 and newer.')
  await ensureEnv(payloadApp, '.env', 'replace-with-a-random-local-secret')
  await ensureEnv(nextApp, '.env.local')
  await ensureDependencies()
  if (selected.length === 2 && ports.payload === ports.next)
    throw new Error('The Payload and Next apps need distinct local ports.')
  if (stopping) throw new Error('Startup stopped.')
  for (const name of selected) await portIsFree(ports[name as keyof typeof ports])

  console.info('[payload-posthog] Preparing package distribution…')
  await run('bun', ['run', 'build'], root)
  if (selected.includes('payload')) await preparePayload()
  if (stopping) throw new Error('Startup stopped.')

  const watcher = spawn('bun', ['scripts/watch.ts', '--no-initial'], {
    cwd: root,
    stdio: 'inherit',
    detached: process.platform !== 'win32',
  })
  children.push(watcher)
  if (selected.includes('payload')) launch('payload', payloadApp, ports.payload)
  if (selected.includes('next')) launch('next', nextApp, ports.next)
  if (selected.includes('payload'))
    console.info(`[payload-posthog] Payload Admin: http://localhost:${ports.payload}/admin`)
  if (selected.includes('next'))
    console.info(`[payload-posthog] Next.js diagnostics: http://localhost:${ports.next}`)

  await Promise.race(
    children.map(
      (child) => new Promise<void>((resolveDone) => child.once('exit', () => resolveDone()))
    )
  )
  stop()
} catch (error) {
  const interrupted = stopping
  stop()
  if (!interrupted)
    console.error(`[payload-posthog] ${error instanceof Error ? error.message : String(error)}`)
  process.exitCode = interrupted ? 0 : 1
}
