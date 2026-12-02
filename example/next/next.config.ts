import { fileURLToPath } from 'node:url'
import { withPostHogConfig } from '@klnap/payload-posthog/next-config'
import type { NextConfig } from 'next'

const config: NextConfig = {
  turbopack: { root: fileURLToPath(new URL('../..', import.meta.url)) },
}

export default withPostHogConfig(config, {
  personalApiKey: process.env.POSTHOG_PERSONAL_API_KEY,
  projectId: process.env.POSTHOG_PROJECT_ID,
  host: process.env.POSTHOG_HOST,
  sourcemaps: {
    enabled: false,
    releaseName: 'payload-posthog-playground',
    deleteAfterUpload: true,
  },
})
