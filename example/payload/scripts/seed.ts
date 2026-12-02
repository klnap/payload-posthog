import { randomBytes } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { getPayload } from 'payload'
import config from '../src/payload.config'

const data = resolve(process.cwd(), 'data')
await mkdir(data, { recursive: true })
const passwordPath = resolve(data, 'admin-password.txt')
let password: string
try {
  password = await readFile(passwordPath, 'utf8')
} catch {
  password = randomBytes(24).toString('base64url')
  await writeFile(passwordPath, password, { mode: 0o600, flag: 'wx' }).catch(() => undefined)
  password = await readFile(passwordPath, 'utf8')
}

const payload = await getPayload({ config })
try {
  const users = await payload.find({
    collection: 'users',
    where: { email: { equals: 'editor@posthog.local' } },
    limit: 1,
  })
  if (users.docs.length === 0) {
    await payload.create({
      collection: 'users',
      data: { email: 'editor@posthog.local', password, name: 'Taylor Example', role: 'admin' },
    })
    process.stdout.write(
      'Created editor@posthog.local. Its local password is in example/payload/data/admin-password.txt.\n'
    )
  }

  let author = await payload.find({
    collection: 'authors',
    where: { email: { equals: 'sam@posthog.local' } },
    limit: 1,
  })
  if (author.docs.length === 0) {
    const created = await payload.create({
      collection: 'authors',
      locale: 'en',
      data: {
        name: 'Sam Rivera',
        email: 'sam@posthog.local',
        bio: 'Writes about product teams and humane software.',
      },
    })
    author = { ...author, docs: [created] }
  }
  const article = await payload.find({
    collection: 'articles',
    where: { slug: { equals: 'local-product-notes' } },
    limit: 1,
  })
  if (article.docs.length === 0) {
    await payload.create({
      collection: 'articles',
      locale: 'en',
      data: {
        title: 'Local product notes',
        slug: 'local-product-notes',
        summary: 'Synthetic content for inspecting Payload Admin identity and error diagnostics.',
        author: author.docs[0]!.id,
        stage: 'published',
        publishedAt: new Date().toISOString(),
      },
    })
  }
  await payload.updateGlobal({
    slug: 'site-settings',
    data: { siteName: 'PostHog Playground', supportEmail: 'support@posthog.local' },
  })
  await payload.updateGlobal({
    slug: 'homepage',
    locale: 'en',
    data: { title: 'A local editorial workspace' },
  })
  process.stdout.write('Synthetic records are present. No records were deleted or overwritten.\n')
} finally {
  await payload.destroy()
}
