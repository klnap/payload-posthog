import { resolve } from 'node:path'
import { postHog } from '@klnap/payload-posthog'
import { sqliteAdapter } from '@payloadcms/db-sqlite'
import { lexicalEditor } from '@payloadcms/richtext-lexical'
import { buildConfig } from 'payload'
import { Articles } from './collections/Articles'
import { Authors } from './collections/Authors'
import { Users } from './collections/Users'
import { localEmailOutbox } from './email'
import { Homepage } from './globals/Homepage'
import { SiteSettings } from './globals/SiteSettings'

export default buildConfig({
  secret: process.env.PAYLOAD_SECRET ?? '',
  db: sqliteAdapter({ client: { url: process.env.DATABASE_URL ?? 'file:./data/payload.db' } }),
  email: localEmailOutbox(),
  editor: lexicalEditor(),
  admin: {
    user: Users.slug,
    importMap: { baseDir: resolve(process.cwd(), 'src/app/(payload)/admin') },
  },
  collections: [Users, Authors, Articles],
  globals: [Homepage, SiteSettings],
  localization: { locales: ['en', 'de'], defaultLocale: 'en', fallback: true },
  typescript: { outputFile: resolve(process.cwd(), 'src/payload-types.ts') },
  plugins: [
    postHog({
      apiKey: process.env.NEXT_PUBLIC_POSTHOG_KEY || undefined,
      debug: true,
      clientOptions: {
        api_host: process.env.NEXT_PUBLIC_POSTHOG_HOST ?? 'https://us.i.posthog.com',
        capture_pageview: 'history_change',
      },
      payload: {
        identify: { properties: { name: 'name', role: 'role' } },
      },
    }),
  ],
})
