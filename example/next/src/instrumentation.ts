import { capturePostHogError, registerPostHog } from '@klnap/payload-posthog/instrumentation'
import type { Instrumentation } from 'next'

export async function register(): Promise<void> {
  if (process.env.NEXT_PUBLIC_POSTHOG_KEY) await registerPostHog()
}

export async function onRequestError(...args: Parameters<Instrumentation.onRequestError>) {
  if (process.env.NEXT_PUBLIC_POSTHOG_KEY) await capturePostHogError(...args)
}
