type DependencyMap = Record<string, string>

export declare const happyDomPlaygroundException: Readonly<{
  authorizedAt: string
  expiresAt: string
  maximumValidityDays: number
  authorization: string
  residualRisk: string
  advisories: readonly string[]
  findings: Readonly<
    Record<string, { package: string; severity: string; vulnerableVersions: string }>
  >
  dependencyPath: string
}>

export declare function buildScopedAuditArgs(input: {
  now: number
  manifest: {
    name: string
    version?: string
    files?: string[]
    dependencies?: DependencyMap
    peerDependencies?: DependencyMap
    optionalDependencies?: DependencyMap
    devDependencies?: DependencyMap
    bundleDependencies?: DependencyMap | string[]
  }
  playgroundManifest: { private?: boolean }
  lock: unknown
}): { args: string[]; exceptionApplicable: boolean }

export declare function evaluateScopedAuditReport(input: {
  exceptionApplicable: boolean
  report: Record<string, Array<Record<string, unknown>>>
}): {
  exceptionApplied: boolean
  allowedAdvisories: string[]
  blockingFindings: Array<{
    id: string | undefined
    package: string
    severity: unknown
    vulnerableVersions: unknown
  }>
}
