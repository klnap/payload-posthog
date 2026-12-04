import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import {
  buildMonacoDomPurifyExceptionApplicable,
  buildScopedAuditArgs,
  evaluateScopedAuditReport,
  happyDomPlaygroundException,
  monacoDomPurifyException,
} from './scoped-security-audit-policy.mjs'

const root = resolve(import.meta.dirname, '..')
const manifest = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'))
const playgroundManifest = JSON.parse(
  readFileSync(resolve(root, 'example/payload/package.json'), 'utf8')
)
const lock = Bun.JSONC.parse(readFileSync(resolve(root, 'bun.lock'), 'utf8'))
const { args, exceptionApplicable } = buildScopedAuditArgs({
  now: Date.now(),
  manifest,
  playgroundManifest,
  lock,
})
const monacoExceptionApplicable = buildMonacoDomPurifyExceptionApplicable({
  now: Date.now(),
  manifest,
  playgroundManifest,
  lock,
})

const result = spawnSync('bun', args, { cwd: root, encoding: 'utf8' })
if (result.error) throw result.error

let report
try {
  report = JSON.parse(result.stdout ?? '')
} catch {
  process.stderr.write('Bun audit did not return valid JSON; failing the security gate.\n')
  process.exitCode = 1
}

const decision = report
  ? evaluateScopedAuditReport({ exceptionApplicable, monacoExceptionApplicable, report })
  : { exceptionApplied: false, allowedAdvisories: [], blockingFindings: [] }

if (decision.exceptionApplied) {
  process.stderr.write(`Residual risk: ${happyDomPlaygroundException.residualRisk}\n`)
  if (monacoExceptionApplicable) {
    process.stderr.write(`Residual risk: ${monacoDomPurifyException.residualRisk}\n`)
  }
  process.stderr.write(
    `Applying the temporary exceptions only to ${decision.allowedAdvisories.join(', ')} (Happy DOM through ${happyDomPlaygroundException.expiresAt}, DOMPurify through ${monacoDomPurifyException.expiresAt}); all other high and critical findings remain blocking.\n`
  )
} else if (!exceptionApplicable) {
  process.stderr.write(
    'The Happy DOM exception is expired or its exact private-playground dependency graph changed; no findings are excepted.\n'
  )
}

const auditOutputPath = process.env.SECURITY_AUDIT_OUTPUT
if (auditOutputPath) {
  mkdirSync(dirname(auditOutputPath), { recursive: true })
  writeFileSync(auditOutputPath, result.stdout ?? '')
}

const githubOutputPath = process.env.GITHUB_OUTPUT
if (githubOutputPath) {
  const allowList = decision.allowedAdvisories.join(',')
  writeFileSync(githubOutputPath, `allow-ghsas=${allowList}\n`, { flag: 'a' })
}

process.stdout.write(result.stdout ?? '')
if (result.stderr) process.stderr.write(result.stderr)

const auditFailureExplainedByException =
  result.status === 1 &&
  decision.exceptionApplied &&
  decision.blockingFindings.length === 0 &&
  decision.allowedAdvisories.length > 0
if (
  decision.blockingFindings.length > 0 ||
  (result.status !== 0 && !auditFailureExplainedByException)
) {
  process.exitCode = result.status || 1
}
