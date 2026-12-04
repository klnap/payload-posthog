export const happyDomPlaygroundException = Object.freeze({
  authorizedAt: '2026-12-03T17:07:54.000Z',
  expiresAt: '2026-12-17T17:07:54.000Z',
  maximumValidityDays: 14,
  authorization:
    'The maintainer explicitly authorized a narrowly scoped exception for these two previously investigated Happy DOM advisories in the 2026-12-03 release task. No individual approver identity is asserted.',
  residualRisk:
    'The vulnerable dependency is confined to the private Payload playground. SSRF requires parsing attacker-controlled HTML containing iframe or stylesheet URLs; host code execution requires enabling Happy DOM JavaScript evaluation and processing attacker-controlled module content. Keep playground inputs trusted and synthetic, and do not move this dependency into the published package graph.',
  advisories: Object.freeze(['GHSA-834v-8h66-3h79', 'GHSA-c8p4-j97h-3vg8']),
  findings: Object.freeze({
    'GHSA-834v-8h66-3h79': Object.freeze({
      package: 'happy-dom',
      severity: 'high',
      vulnerableVersions: '>=17.0.0 <=21.0.3',
    }),
    'GHSA-c8p4-j97h-3vg8': Object.freeze({
      package: 'happy-dom',
      severity: 'high',
      vulnerableVersions: '<=20.14.6',
    }),
  }),
  dependencyPath:
    'example/payload > @payloadcms/richtext-lexical@3.94.1 > @lexical/headless@0.50.0 > happy-dom@20.14.6',
})

const vulnerableGraphMatches = ({ manifest, playgroundManifest, lock }) => {
  if (
    manifest.name !== '@klnap/payload-posthog' ||
    playgroundManifest.private !== true ||
    !Array.isArray(manifest.files) ||
    manifest.files.some((file) => file === 'example' || file.startsWith('example/'))
  ) {
    return false
  }

  const publishedDependencies = [
    manifest.dependencies,
    manifest.peerDependencies,
    manifest.optionalDependencies,
    manifest.devDependencies,
    manifest.bundleDependencies,
  ].flatMap((dependencies) =>
    Array.isArray(dependencies) ? dependencies : Object.keys(dependencies ?? {})
  )
  if (publishedDependencies.some((name) => /(?:happy-dom|lexical)/iu.test(name))) return false

  const workspaces = lock.workspaces ?? {}
  const playground = workspaces['example/payload']
  if (playground?.dependencies?.['@payloadcms/richtext-lexical'] !== '3.94.1') return false

  const lexicalWorkspaceReferences = Object.entries(workspaces).flatMap(([workspace, entry]) =>
    ['dependencies', 'devDependencies', 'optionalDependencies'].flatMap((field) =>
      entry[field]?.['@payloadcms/richtext-lexical'] ? [workspace] : []
    )
  )
  if (
    lexicalWorkspaceReferences.length !== 1 ||
    lexicalWorkspaceReferences[0] !== 'example/payload'
  ) {
    return false
  }
  const unexpectedWorkspaceReferences = Object.entries(workspaces).flatMap(([workspace, entry]) =>
    ['dependencies', 'devDependencies', 'optionalDependencies'].flatMap((field) =>
      ['@lexical/headless', 'happy-dom'].some((dependency) => entry[field]?.[dependency])
        ? [workspace]
        : []
    )
  )
  if (unexpectedWorkspaceReferences.length > 0) return false

  const packages = lock.packages ?? {}
  const lexical = packages['@payloadcms/richtext-lexical']
  const headless = packages['@lexical/headless']
  const happyDom = packages['happy-dom']
  if (
    lexical?.[0] !== '@payloadcms/richtext-lexical@3.94.1' ||
    lexical?.[2]?.dependencies?.['@lexical/headless'] !== '0.50.0' ||
    headless?.[0] !== '@lexical/headless@0.50.0' ||
    headless?.[2]?.dependencies?.['happy-dom'] !== '^20.9.0' ||
    happyDom?.[0] !== 'happy-dom@20.14.6'
  ) {
    return false
  }

  const happyDomPackages = Object.entries(packages).filter(
    ([, value]) =>
      value?.[2]?.dependencies?.['happy-dom'] || value?.[2]?.optionalDependencies?.['happy-dom']
  )
  const headlessPackages = Object.entries(packages).filter(
    ([, value]) =>
      value?.[2]?.dependencies?.['@lexical/headless'] ||
      value?.[2]?.optionalDependencies?.['@lexical/headless']
  )
  const installedVersions = (name) =>
    Object.values(packages).filter((value) => value?.[0]?.startsWith(`${name}@`))
  return (
    happyDomPackages.length === 1 &&
    happyDomPackages[0][0] === '@lexical/headless' &&
    headlessPackages.length === 1 &&
    headlessPackages[0][0] === '@payloadcms/richtext-lexical' &&
    installedVersions('happy-dom').length === 1 &&
    installedVersions('@lexical/headless').length === 1 &&
    installedVersions('@payloadcms/richtext-lexical').length === 1
  )
}

export function buildScopedAuditArgs({ now, manifest, playgroundManifest, lock }) {
  const authorizationWindowIsValid =
    Date.parse(happyDomPlaygroundException.authorizedAt) <= now &&
    now < Date.parse(happyDomPlaygroundException.expiresAt) &&
    Date.parse(happyDomPlaygroundException.expiresAt) -
      Date.parse(happyDomPlaygroundException.authorizedAt) <=
      happyDomPlaygroundException.maximumValidityDays * 24 * 60 * 60 * 1000
  const exceptionApplicable =
    authorizationWindowIsValid && vulnerableGraphMatches({ manifest, playgroundManifest, lock })
  return { args: ['audit', '--audit-level=high', '--json'], exceptionApplicable }
}

export const monacoDomPurifyException = Object.freeze({
  authorizedAt: '2026-12-04T00:00:00.000Z',
  expiresAt: '2026-12-18T00:00:00.000Z',
  maximumValidityDays: 14,
  authorization:
    'The release owner authorized a narrowly scoped, temporary exception for the two DOMPurify advisories vendored by monaco-editor in the 2026-12-04 release task. No individual approver identity is asserted.',
  residualRisk:
    'Both advisories require SAFE_FOR_TEMPLATES: true. monaco-editor 0.58.0 and 0.55.1 (the CDN copy that @monaco-editor/loader uses by default) never set that option in their sanitizer config. The published package does not depend on dompurify, monaco-editor or the Monaco loader. Keep playground editors on synthetic content. Remediation is blocked upstream: no stable monaco-editor newer than 0.58.0 vendors DOMPurify 3.5.0 or later, and a dompurify override does not reach the vendored copy.',
  advisories: Object.freeze(['GHSA-hrxw-jjj6-2g2j', 'GHSA-qm7q-q8h9-jg8q']),
  findings: Object.freeze({
    'GHSA-hrxw-jjj6-2g2j': Object.freeze({
      package: 'dompurify',
      severity: 'high',
      vulnerableVersions: '<3.5.0',
    }),
    'GHSA-qm7q-q8h9-jg8q': Object.freeze({
      package: 'dompurify',
      severity: 'moderate',
      vulnerableVersions: '<3.4.18',
    }),
  }),
  dependencyPath:
    'example/payload > @payloadcms/ui@3.94.1 > @monaco-editor/react@4.7.0 > monaco-editor@0.58.0 > dompurify@3.4.17',
})

const monacoGraphMatches = ({ manifest, playgroundManifest, lock }) => {
  if (
    manifest.name !== '@klnap/payload-posthog' ||
    playgroundManifest.private !== true ||
    !Array.isArray(manifest.files) ||
    manifest.files.some((file) => file === 'example' || file.startsWith('example/'))
  ) {
    return false
  }
  const publishedDependencies = [
    manifest.dependencies,
    manifest.peerDependencies,
    manifest.optionalDependencies,
    manifest.devDependencies,
    manifest.bundleDependencies,
  ].flatMap((dependencies) =>
    Array.isArray(dependencies) ? dependencies : Object.keys(dependencies ?? {})
  )
  if (publishedDependencies.some((name) => /(?:dompurify|monaco-editor)/iu.test(name))) return false

  const packages = lock.packages ?? {}
  const installedVersions = (name) =>
    Object.values(packages)
      .filter((value) => value?.[0]?.startsWith(`${name}@`))
      .map((value) => value[0])
      .sort()
  return (
    packages['monaco-editor']?.[0] === 'monaco-editor@0.58.0' &&
    packages['monaco-editor']?.[2]?.dependencies?.dompurify === '3.4.17' &&
    packages['monaco-editor/dompurify']?.[0] === 'dompurify@3.4.17' &&
    packages['@monaco-editor/react']?.[0] === '@monaco-editor/react@4.7.0' &&
    packages['@payloadcms/ui']?.[2]?.dependencies?.['@monaco-editor/react'] === '4.7.0' &&
    JSON.stringify(installedVersions('dompurify')) ===
      JSON.stringify(['dompurify@3.4.17', 'dompurify@3.5.0']) &&
    installedVersions('monaco-editor').length === 1
  )
}

export function buildMonacoDomPurifyExceptionApplicable({
  now,
  manifest,
  playgroundManifest,
  lock,
}) {
  return (
    Date.parse(monacoDomPurifyException.authorizedAt) <= now &&
    now < Date.parse(monacoDomPurifyException.expiresAt) &&
    Date.parse(monacoDomPurifyException.expiresAt) -
      Date.parse(monacoDomPurifyException.authorizedAt) <=
      monacoDomPurifyException.maximumValidityDays * 24 * 60 * 60 * 1000 &&
    monacoGraphMatches({ manifest, playgroundManifest, lock })
  )
}

export function evaluateScopedAuditReport({
  exceptionApplicable,
  monacoExceptionApplicable = false,
  report,
}) {
  const findings = Object.entries(report).flatMap(([packageName, entries]) =>
    Array.isArray(entries)
      ? entries.map((entry) => ({
          id: typeof entry.url === 'string' ? entry.url.split('/').at(-1) : undefined,
          package: packageName,
          severity: entry.severity,
          vulnerableVersions: entry.vulnerable_versions,
        }))
      : [{ id: undefined, package: packageName, severity: 'unknown', vulnerableVersions: '' }]
  )
  const highOrCritical = findings.filter((finding) =>
    ['high', 'critical'].includes(finding.severity)
  )
  const matchesException = (finding) => {
    const matchesSingle = (exception, applicable) => {
      const expected = exception.findings[finding.id]
      return (
        applicable &&
        expected &&
        finding.package === expected.package &&
        finding.severity === expected.severity &&
        finding.vulnerableVersions === expected.vulnerableVersions
      )
    }
    return (
      matchesSingle(happyDomPlaygroundException, exceptionApplicable) ||
      matchesSingle(monacoDomPurifyException, monacoExceptionApplicable)
    )
  }
  const blockingFindings = highOrCritical.filter((finding) => !matchesException(finding))
  const allowedAdvisories = [
    ...new Set(highOrCritical.filter(matchesException).map((finding) => finding.id)),
  ].filter((id) => !blockingFindings.some((finding) => finding.id === id))

  return {
    exceptionApplied: allowedAdvisories.length > 0,
    allowedAdvisories,
    blockingFindings,
  }
}
