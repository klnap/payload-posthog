import { describe, expect, it } from 'bun:test'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { verifyReleaseArtifact } from '../scripts/verify-release-artifact.mjs'

const packageName = '@klnap/payload-posthog'
const version = '0.4.0'
const repository = 'git+https://github.com/klnap/payload-posthog.git'

async function createArtifact() {
  const root = await mkdtemp(path.join(tmpdir(), 'payload-posthog-release-artifact-'))
  const packageDir = path.join(root, 'package')
  const artifactDir = path.join(root, 'artifact')
  await mkdir(packageDir)
  await mkdir(artifactDir)
  await writeFile(
    path.join(packageDir, 'package.json'),
    JSON.stringify({
      name: packageName,
      version,
      repository: { url: repository },
      publishConfig: { access: 'public', registry: 'https://registry.npmjs.org/' },
    })
  )
  await writeFile(path.join(packageDir, 'index.js'), 'export {}\n')
  const archive = path.join(artifactDir, 'klnap-payload-posthog-0.4.0.tgz')
  const packed = spawnSync('tar', ['-czf', archive, '-C', root, 'package'], { encoding: 'utf8' })
  if (packed.status !== 0) throw new Error(packed.stderr)
  return { root, artifactDir, archive }
}

describe('release artifact verification', () => {
  it('accepts the exact public package and returns matching SHA-256 and SHA-512', async () => {
    const artifact = await createArtifact()
    try {
      const bytes = Buffer.from(await Bun.file(artifact.archive).arrayBuffer())
      const result = verifyReleaseArtifact({
        directory: artifact.artifactDir,
        packageName,
        version,
        expectedSha256: createHash('sha256').update(bytes).digest('hex'),
        expectedSha512: createHash('sha512').update(bytes).digest('hex'),
        expectedRepository: repository,
      })
      expect(result.filename).toBe('klnap-payload-posthog-0.4.0.tgz')
      expect(result.sri).toBe(`sha512-${Buffer.from(result.sha512, 'hex').toString('base64')}`)
    } finally {
      await rm(artifact.root, { recursive: true, force: true })
    }
  })

  it('rejects a conflicting artifact digest and package identity', async () => {
    const artifact = await createArtifact()
    try {
      expect(() =>
        verifyReleaseArtifact({
          directory: artifact.artifactDir,
          packageName,
          version,
          expectedSha512: '0'.repeat(128),
        })
      ).toThrow('SHA-512 does not match')
      expect(() =>
        verifyReleaseArtifact({
          directory: artifact.artifactDir,
          packageName,
          version: '0.4.1',
        })
      ).toThrow('Expected exactly klnap-payload-posthog-0.4.1.tgz')
    } finally {
      await rm(artifact.root, { recursive: true, force: true })
    }
  })

  it('rejects symlinks and extra artifacts', async () => {
    const artifact = await createArtifact()
    try {
      await writeFile(path.join(artifact.artifactDir, 'extra.tgz'), 'extra')
      expect(() =>
        verifyReleaseArtifact({ directory: artifact.artifactDir, packageName, version })
      ).toThrow('exactly klnap-payload-posthog-0.4.0.tgz')
      await rm(path.join(artifact.artifactDir, 'extra.tgz'))
      await rm(artifact.archive)
      await symlink(path.join(artifact.root, 'package', 'package.json'), artifact.archive)
      expect(() =>
        verifyReleaseArtifact({ directory: artifact.artifactDir, packageName, version })
      ).toThrow('regular file')
    } finally {
      await rm(artifact.root, { recursive: true, force: true })
    }
  })
})
