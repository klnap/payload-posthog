import type { PostHogOptions } from 'posthog-node'
import { PostHog } from 'posthog-node'
import { withSanitizedBeforeSend } from './error-privacy'

export function createPayloadPostHogClient(
  apiKey: string,
  serverOptions?: Partial<PostHogOptions>,
  waitUntil?: PostHogOptions['waitUntil']
): () => PostHog {
  let client: PostHog | undefined

  return () => {
    client ??= new PostHog(apiKey, {
      ...withSanitizedBeforeSend(serverOptions, 'beforeSend'),
      fetchRetryCount: serverOptions?.fetchRetryCount ?? 3,
      captureMaxRetries: serverOptions?.captureMaxRetries ?? serverOptions?.fetchRetryCount ?? 0,
      requestTimeout: serverOptions?.requestTimeout ?? 2_000,
      ...(waitUntil ? { waitUntil } : {}),
    })
    return client
  }
}
