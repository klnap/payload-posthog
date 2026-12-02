import { PostHogProvider } from '@posthog/next'
import type { ReactNode } from 'react'
import { DirectPostHogClientTools } from './DirectPostHogClientTools'

const sensitiveParameters = [...new Set([
  'password', 'passwd', 'pwd', 'passphrase', 'token', 'access_token', 'refresh_token',
  'id_token', 'auth_token', 'session_token', 'reset_token', 'reset_password_token',
  'verification_token', 'invite_token', 'invitation_token', 'api_key', 'secret',
  'client_secret', 'authorization', 'code', 'otp', 'recovery_code', 'signature',
].flatMap((name) => {
  const parts = name.split('_')
  const camel = parts.map((part, index) => index === 0 ? part : `${part[0]?.toUpperCase()}${part.slice(1)}`).join('')
  const dashed = parts.join('-')
  return [name, camel, `${camel[0]?.toUpperCase()}${camel.slice(1)}`, dashed, name.toUpperCase(), dashed.toUpperCase()]
}))]

const clientOptions = {
  api_host: process.env.NEXT_PUBLIC_POSTHOG_HOST,
  capture_pageview: false,
  save_referrer: false,
  save_campaign_params: false,
  disable_capture_url_hashes: true,
  mask_personal_data_properties: true,
  custom_personal_data_properties: sensitiveParameters,
  // Match the plugin fixture's headless-browser override so synthetic benchmark
  // telemetry is not silently discarded by posthog-js' bot filter.
  opt_out_useragent_filter: true,
  tracing_headers: ['127.0.0.1'],
  disable_conversations: process.env.PH_BENCH_NO_CONVERSATIONS === '1',
}

export function DirectPostHogProvider({ children }: { children: ReactNode }) {
  if (process.env.PH_NATIVE !== '1') return children
  return (
    <PostHogProvider apiKey={process.env.NEXT_PUBLIC_POSTHOG_KEY} clientOptions={clientOptions}>
      <DirectPostHogClientTools />
      {children}
    </PostHogProvider>
  )
}
