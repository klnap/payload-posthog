import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { appendFileSync, lstatSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import path from 'node:path'

export function verifyReleaseArtifact({
  directory,
  packageName,
  version,
  expectedSha256,
  expectedSha512,
  expectedRepository,
}) {
  const root = path.resolve(directory)
  const rootStat = lstatSync(root)
  if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) {
    throw new Error('Artifact directory must be a real directory.')
  }
  const realRoot = realpathSync(root)
  const expectedFilename = `${packageName.replace(/^@/, '').replaceAll('/', '-')}-${version}.tgz`
  const entries = readdirSync(realRoot)
  if (entries.length !== 1 || entries[0] !== expectedFilename) {
    throw new Error(`Expected exactly ${expectedFilename} in the artifact directory.`)
  }

  const tarballPath = path.join(realRoot, expectedFilename)
  const tarballStat = lstatSync(tarballPath)
  const realTarballPath = realpathSync(tarballPath)
  const relativePath = path.relative(realRoot, realTarballPath)
  if (
    !tarballStat.isFile() ||
    tarballStat.isSymbolicLink() ||
    relativePath.startsWith('..') ||
    path.isAbsolute(relativePath)
  ) {
    throw new Error(
      'Release artifact path must resolve to a regular file inside its artifact directory.'
    )
  }

  const members = execFileSync('tar', ['-tzf', realTarballPath], { encoding: 'utf8' })
    .trim()
    .split('\n')
    .filter(Boolean)
  if (
    !members.includes('package/package.json') ||
    members.some((member) => !member.startsWith('package/') || member.split('/').includes('..'))
  ) {
    throw new Error('Release tarball contains an invalid package path.')
  }

  const manifest = JSON.parse(
    execFileSync('tar', ['-xOzf', realTarballPath, 'package/package.json'], { encoding: 'utf8' })
  )
  if (manifest.name !== packageName || manifest.version !== version) {
    throw new Error('Release tarball identity does not match the requested package and version.')
  }
  if (
    manifest.private === true ||
    manifest.publishConfig?.access !== 'public' ||
    manifest.publishConfig?.registry !== 'https://registry.npmjs.org/'
  ) {
    throw new Error('Release tarball publishing metadata is not public npm configuration.')
  }
  if (expectedRepository && manifest.repository?.url !== expectedRepository) {
    throw new Error('Release tarball repository does not match this source repository.')
  }

  const bytes = readFileSync(realTarballPath)
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  const sha512 = createHash('sha512').update(bytes).digest('hex')
  if (expectedSha256 && sha256 !== expectedSha256) {
    throw new Error('Release tarball SHA-256 does not match the verified artifact.')
  }
  if (expectedSha512 && sha512 !== expectedSha512) {
    throw new Error('Release tarball SHA-512 does not match the verified artifact.')
  }

  return {
    filename: expectedFilename,
    sha256,
    sha512,
    sri: `sha512-${Buffer.from(sha512, 'hex').toString('base64')}`,
    tarballPath: realTarballPath,
  }
}

if (import.meta.main) {
  const result = verifyReleaseArtifact({
    directory: process.env.PACK_DIR,
    packageName: process.env.PACKAGE_NAME,
    version: process.env.PACKAGE_VERSION,
    expectedSha256: process.env.EXPECTED_SHA256,
    expectedSha512: process.env.EXPECTED_SHA512,
    expectedRepository: process.env.EXPECTED_REPOSITORY,
  })
  const output = process.env.GITHUB_OUTPUT
  if (output) {
    appendFileSync(
      output,
      `tarball-name=${result.filename}\nsha256=${result.sha256}\nsha512=${result.sha512}\nsri=${result.sri}\n`
    )
  }
  console.log(
    `Verified ${process.env.PACKAGE_NAME}@${process.env.PACKAGE_VERSION} release artifact.`
  )
}
