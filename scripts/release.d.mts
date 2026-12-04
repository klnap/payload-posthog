// biome-ignore-all lint/suspicious/noExplicitAny: loose npm and attestation response shapes in test-facing declarations
export function verifyPublished(
  input: {
    name: string
    version: string
    sha512: string
    sourceSha: string
    repository: string
    workflowPath?: string
  },
  deps?: {
    view: (spec: string, field: string) => Promise<unknown>
    fetchJson: (url: string) => Promise<unknown>
  }
): Promise<void>
export function isTransientAuditFailure(text: string): boolean
export function auditSignatures(
  execAudit: () => Promise<{ ok: boolean; output: string }>,
  options?: { attempts?: number; sleep?: (ms: number) => Promise<void> }
): Promise<number>
export function ownPackageVerified(output: string): boolean
