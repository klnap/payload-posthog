import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

type Finding = { id: string; package: string; severity: string; range: string }
type Exception = {
  schemaVersion: number
  package: string
  sourceVersion: string
  releaseVersion: string
  approvedAt: string
  expiresAt: string
  maxValidityDays: number
  authorizationRecord: string
  auditBaseline: {
    command: string
    bunVersion: string
    exitCode: number
    uniqueAdvisories: number
    high: number
    moderate: number
    rawReportPath: string
    rawStderrPath: string
    rawExitCodePath: string
    rawReportSha256: string
    lockSha256: string
    compareAllFindingsExactly: boolean
  }
  publishedConsumer: {
    packageVersion: string
    tarballSha512: string
    auditPath: string
    auditExitCodePath: string
    auditSha256: string
  }
  advisories: Array<{
    id: string
    package: string
    severity: string
    installedVersion: string
    vulnerableRange: string
    fixedVersion: string
    dependencyPath: string
  }>
  sourceChangeset?: { path: string; sha256: string }
}

const root = resolve(import.meta.dir, '..')
const sha256 = (value: string | Buffer): string => createHash('sha256').update(value).digest('hex')
const assert = (condition: unknown, message: string): asserts condition => {
  if (!condition) throw new Error(message)
}
const read = (path: string): Buffer => readFileSync(resolve(root, path))
const readText = (path: string): string => read(path).toString('utf8')
const stable = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`
  if (value && typeof value === 'object') {
    return `{${Object.entries(value)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => `${JSON.stringify(key)}:${stable(item)}`)
      .join(',')}}`
  }
  return JSON.stringify(value)
}
const findings = (report: Record<string, unknown>): Finding[] => {
  const result: Finding[] = []
  for (const [packageName, entries] of Object.entries(report)) {
    assert(Array.isArray(entries), `Invalid audit entry for ${packageName}`)
    for (const entry of entries) {
      assert(entry && typeof entry === 'object', 'Invalid audit finding')
      const item = entry as Record<string, unknown>
      const id = typeof item.url === 'string' ? item.url.split('/').at(-1) : undefined
      assert(
        id && typeof item.severity === 'string' && typeof item.vulnerable_versions === 'string',
        'Audit finding is missing its advisory identity or range'
      )
      result.push({
        id,
        package: packageName,
        severity: item.severity,
        range: item.vulnerable_versions,
      })
    }
  }
  return result.sort((a, b) => a.id.localeCompare(b.id))
}
const installedVersion = (name: string, version: string): string => {
  const encoded = name.startsWith('@') ? name.replace('/', '+') : name
  const candidates = readdirSync(resolve(root, 'node_modules/.bun')).filter((entry) =>
    entry.startsWith(`${encoded}@${version}`)
  )
  assert(candidates.length === 1, `Expected one installed package path for ${name}@${version}`)
  const base = resolve(root, 'node_modules/.bun', candidates[0]!)
  const manifest = resolve(base, 'node_modules', name, 'package.json')
  assert(existsSync(manifest), `Expected installed package is missing: ${name}@${version}`)
  return (JSON.parse(readFileSync(manifest, 'utf8')) as { version: string }).version
}

try {
  const release = process.env.SECURITY_EXCEPTION_RELEASE
  assert(
    release && /^\d+\.\d+\.\d+$/u.test(release),
    'A valid release-scoped exception version is required'
  )
  const exceptionPath = resolve(root, `security/exceptions/${release}.json`)
  const exception = JSON.parse(readFileSync(exceptionPath, 'utf8')) as Exception
  assert(
    release === exception.releaseVersion,
    'The security exception is not enabled for this exact release'
  )
  assert(Bun.version === exception.auditBaseline.bunVersion, 'Bun audit version changed')
  const manifest = JSON.parse(readText('package.json')) as {
    name: string
    version: string
    files?: string[]
    dependencies?: Record<string, string>
    peerDependencies?: Record<string, string>
  }
  assert(manifest.name === exception.package, 'Package identity changed')
  assert(
    [exception.sourceVersion, exception.releaseVersion].includes(manifest.version),
    'Candidate version is outside the approved release scope'
  )

  const approvedAt = Date.parse(exception.approvedAt)
  const expiresAt = Date.parse(exception.expiresAt)
  assert(
    Number.isFinite(approvedAt) &&
      Number.isFinite(expiresAt) &&
      approvedAt <= Date.now() &&
      expiresAt > Date.now() &&
      exception.maxValidityDays === 14 &&
      expiresAt > approvedAt &&
      expiresAt - approvedAt <= 14 * 24 * 60 * 60 * 1000,
    'The release exception is expired or has an invalid validity window'
  )
  assert(
    exception.advisories
      .map(({ id }) => id)
      .sort()
      .join(',') === ['GHSA-834v-8h66-3h79', 'GHSA-c8p4-j97h-3vg8'].sort().join(',') &&
      exception.advisories.every(
        (item) =>
          item.package === 'happy-dom' &&
          item.severity === 'high' &&
          item.installedVersion === '20.14.6'
      ),
    'The exception must contain exactly the two approved Happy DOM high advisories'
  )

  const sourceChangeset = exception.sourceChangeset ?? {
    path: '.changeset/native-replay-mask.md',
    sha256: '64d4af56d68fb639a6ee5fbc7cfdad6395e47567debe292d473816473fc2aadc',
  }
  const changesetPath = resolve(root, sourceChangeset.path)
  assert(
    changesetPath.startsWith(`${resolve(root, '.changeset')}/`),
    'The release Changeset path must remain inside .changeset'
  )
  const changelog = readText('CHANGELOG.md')
  if (manifest.version === exception.sourceVersion) {
    assert(existsSync(changesetPath), 'Approved patch Changeset is missing')
    const changeset = readFileSync(changesetPath)
    assert(sha256(changeset) === sourceChangeset.sha256, 'Changeset changed')
    assert(
      changeset.toString('utf8').includes('"@klnap/payload-posthog": patch'),
      'Changeset targets another package'
    )
  } else {
    assert(
      manifest.version === exception.releaseVersion,
      'Package version is outside the approved release'
    )
    assert(!existsSync(changesetPath), 'The release Changeset must be consumed before publication')
    assert(
      changelog.includes(`## ${exception.releaseVersion}`),
      `The versioned release has no ${exception.releaseVersion} changelog entry`
    )
  }

  const lock = read('bun.lock')
  assert(
    sha256(lock) === exception.auditBaseline.lockSha256,
    'The dependency graph changed; exception no longer applies'
  )
  const lockData = Bun.JSONC.parse(lock.toString('utf8')) as {
    workspaces: Record<string, { dependencies?: Record<string, string> }>
    packages: Record<string, [string, string, { dependencies?: Record<string, string> }]>
  }
  const lockVersion = (name: string): string | undefined => {
    const value = lockData.packages[name]?.[0]
    const packageName = name.startsWith('npm/') ? name.slice(4) : name
    return typeof value === 'string' && value.startsWith(`${packageName}@`)
      ? value.slice(packageName.length + 1)
      : undefined
  }
  assert(
    lockData.workspaces['example/payload']?.dependencies?.['@payloadcms/richtext-lexical'] ===
      '3.94.1' &&
      lockVersion('@payloadcms/richtext-lexical') === '3.94.1' &&
      lockData.packages['@payloadcms/richtext-lexical']?.[2]?.dependencies?.[
        '@lexical/headless'
      ] === '0.50.0' &&
      lockVersion('@lexical/headless') === '0.50.0' &&
      lockData.packages['@lexical/headless']?.[2]?.dependencies?.['happy-dom'] === '^20.9.0' &&
      lockVersion('happy-dom') === '20.14.6',
    'The approved Payload > Lexical > Happy DOM path or version changed'
  )
  for (const [name, version] of [
    ['@payloadcms/richtext-lexical', '3.94.1'],
    ['@lexical/headless', '0.50.0'],
    ['happy-dom', '20.14.6'],
  ]) {
    assert(installedVersion(name, version) === version, `Installed version changed: ${name}`)
  }

  assert(
    !Object.keys(manifest.dependencies ?? {}).some((name) => /lexical|happy-dom/iu.test(name)) &&
      !Object.keys(manifest.peerDependencies ?? {}).some((name) =>
        /lexical|happy-dom/iu.test(name)
      ) &&
      !(manifest.files ?? []).some((file) => file === 'example' || file.startsWith('example/')),
    'The published package manifest or allowlist now includes the affected development graph'
  )
  const consumerAuditRaw = readText(exception.publishedConsumer.auditPath)
  assert(
    sha256(consumerAuditRaw) === exception.publishedConsumer.auditSha256,
    'Published consumer audit evidence changed'
  )
  assert(
    readText(exception.publishedConsumer.auditExitCodePath).trim() === '0',
    'Published consumer audit did not pass'
  )
  const consumerAudit = JSON.parse(consumerAuditRaw) as {
    metadata?: { vulnerabilities?: { total?: number; high?: number; critical?: number } }
  }
  assert(
    consumerAudit.metadata?.vulnerabilities?.total === 0 &&
      consumerAudit.metadata.vulnerabilities.high === 0 &&
      consumerAudit.metadata.vulnerabilities.critical === 0,
    'Published consumer audit reports a vulnerability'
  )

  const audit = spawnSync(process.execPath, ['audit', '--json'], { cwd: root, encoding: 'utf8' })
  const auditOutputPath = process.env.SECURITY_AUDIT_OUTPUT
  if (auditOutputPath) {
    mkdirSync(dirname(auditOutputPath), { recursive: true })
    writeFileSync(auditOutputPath, audit.stdout)
  }
  const rawBaseline = readText(exception.auditBaseline.rawReportPath)
  assert(audit.status === exception.auditBaseline.exitCode, 'Audit exit status changed')
  assert(audit.stderr === readText(exception.auditBaseline.rawStderrPath), 'Audit stderr changed')
  assert(
    sha256(audit.stdout) === exception.auditBaseline.rawReportSha256,
    'Raw audit differs from the retained baseline'
  )
  assert(
    readText(exception.auditBaseline.rawExitCodePath).trim() === '1',
    'Retained audit exit code changed'
  )
  assert(
    sha256(rawBaseline) === exception.auditBaseline.rawReportSha256,
    'Retained audit hash is invalid'
  )

  const currentFindings = findings(JSON.parse(audit.stdout) as Record<string, unknown>)
  const baselineFindings = findings(JSON.parse(rawBaseline) as Record<string, unknown>)
  assert(
    stable(currentFindings) === stable(baselineFindings) &&
      currentFindings.length === 3 &&
      currentFindings.filter((item) => item.severity === 'high').length === 2 &&
      currentFindings.filter((item) => item.severity === 'critical').length === 0 &&
      currentFindings.filter((item) => item.severity === 'moderate').length === 1 &&
      currentFindings.some(
        (item) =>
          item.id === 'GHSA-67mh-4wv8-2f99' &&
          item.package === 'esbuild' &&
          item.severity === 'moderate'
      ),
    'Unexpected audit finding; only the two approved high advisories and unchanged moderate esbuild finding are accepted'
  )
  for (const advisory of exception.advisories) {
    assert(
      currentFindings.some(
        (item) =>
          item.id === advisory.id &&
          item.package === advisory.package &&
          item.severity === advisory.severity &&
          item.range === advisory.vulnerableRange
      ),
      `Approved advisory changed: ${advisory.id}`
    )
  }

  const allow = exception.advisories
    .map(({ id }) => id)
    .sort()
    .join(',')
  if (process.env.GITHUB_OUTPUT)
    writeFileSync(process.env.GITHUB_OUTPUT, `allow-ghsas=${allow}\n`, { flag: 'a' })
  console.log(
    `Validated release-scoped audit: 2 approved high Happy DOM advisories; 1 unchanged moderate esbuild finding (not allowlisted).`
  )
  console.log(`::notice::Temporary risk exception expires ${exception.expiresAt}.`)
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
}
