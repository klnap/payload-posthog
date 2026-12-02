import { type ChildProcess, spawn } from 'node:child_process'
import { watch } from 'node:fs'
import { cp, mkdir, readdir, rename, rm, stat } from 'node:fs/promises'
import { join, relative } from 'node:path'

const root = process.cwd()
const source = join(root, 'src')
const stage = join(root, '.dist-development')
const output = join(root, 'dist')
let building = false
let pending = false
let timer: ReturnType<typeof setTimeout> | undefined
let stopped = false
let active: ChildProcess | undefined

async function filesIn(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true })
  const nested = await Promise.all(
    entries.map((entry) =>
      entry.isDirectory()
        ? filesIn(join(directory, entry.name))
        : Promise.resolve([join(directory, entry.name)])
    )
  )
  return nested.flat()
}

async function promote(): Promise<void> {
  await mkdir(output, { recursive: true })
  const staged = await filesIn(stage)
  const stagedRelative = new Set(staged.map((file) => relative(stage, file)))
  for (const file of staged) {
    const name = relative(stage, file)
    const target = join(output, name)
    const temporary = `${target}.next-${process.pid}`
    await mkdir(join(target, '..'), { recursive: true })
    await cp(file, temporary)
    await rename(temporary, target)
  }
  for (const file of await filesIn(output)) {
    const name = relative(output, file)
    if (!stagedRelative.has(name)) await rm(file, { force: true })
  }
}

async function run(command: string, args: string[]): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: root,
      stdio: 'inherit',
      detached: process.platform !== 'win32',
    })
    active = child
    child.once('error', reject)
    child.once('exit', (code) => {
      active = undefined
      code === 0 ? resolve() : reject(new Error(`${command} failed (${code})`))
    })
  })
}

async function build(): Promise<void> {
  if (stopped) return
  if (building) {
    pending = true
    return
  }
  building = true
  pending = false
  try {
    await rm(stage, { recursive: true, force: true })
    await run('bunx', ['tsc', '-p', 'tsconfig.build.json', '--outDir', '.dist-development'])
    await run('bunx', [
      'tsc-alias',
      '-p',
      'tsconfig.build.json',
      '--outDir',
      '.dist-development',
      '-f',
      '-fe',
      '.js',
    ])
    await promote()
    console.info('[payload-posthog] Development dist updated.')
  } catch (error) {
    console.error(
      `[payload-posthog] Build failed; preserving the last successful dist. ${String(error)}`
    )
  } finally {
    building = false
    if (pending) void build()
  }
}

function schedule(): void {
  pending = true
  clearTimeout(timer)
  timer = setTimeout(() => void build(), 150)
}

await stat(source)
if (!process.argv.includes('--no-initial')) await build()
const watcher = watch(source, { recursive: true }, (_event, file) => {
  if (file?.toString().startsWith('.')) return
  schedule()
})
console.info('[payload-posthog] Watching TypeScript and React sources.')

function stop(): void {
  stopped = true
  clearTimeout(timer)
  watcher.close()
  if (active?.pid && process.platform !== 'win32') {
    try {
      process.kill(-active.pid, 'SIGTERM')
    } catch {}
  } else active?.kill('SIGTERM')
}

process.on('SIGINT', stop)
process.on('SIGTERM', stop)
