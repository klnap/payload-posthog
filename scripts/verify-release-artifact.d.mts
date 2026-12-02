export interface VerifyReleaseArtifactOptions {
  directory: string
  packageName: string
  version: string
  expectedSha256?: string
  expectedSha512?: string
  expectedRepository?: string
}

export interface VerifiedReleaseArtifact {
  filename: string
  sha256: string
  sha512: string
  sri: string
  tarballPath: string
}

export function verifyReleaseArtifact(
  options: VerifyReleaseArtifactOptions
): VerifiedReleaseArtifact
