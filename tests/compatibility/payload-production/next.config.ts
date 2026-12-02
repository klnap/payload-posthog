import { withPayload } from '@payloadcms/next/withPayload'
import { withPostHogConfig } from '@klnap/payload-posthog/next-config'
import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  trailingSlash: true,
  basePath: process.env.NEXT_BASE_PATH || undefined,
  distDir: process.env.NEXT_DIST_DIR ?? '.next',
  agentRules: false,
  turbopack: { root: process.cwd() },
}

export default withPostHogConfig(withPayload(nextConfig), {
  personalApiKey: process.env.POSTHOG_API_KEY,
  projectId: process.env.POSTHOG_PROJECT_ID,
  host: process.env.POSTHOG_HOST,
  sourcemaps: {
    enabled: process.env.POSTHOG_UPLOAD_SOURCEMAPS === 'true',
    releaseName: 'payload-posthog-production-fixture',
    releaseVersion: process.env.PH_HOSTED_RUN,
    deleteAfterUpload: true,
  },
})
