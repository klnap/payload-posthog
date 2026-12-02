import type { AfterErrorHook } from 'payload'
import type { PostHog } from 'posthog-node'
import { payloadDistinctId } from '../identity/payload-distinct-id'

export type PayloadErrorCaptureContext = {
  error: Error
  collection?: string
  status?: number
}

const SESSION_ID_HEADER = 'x-posthog-session-id'
const WINDOW_ID_HEADER = 'x-posthog-window-id'
const DISTINCT_ID_HEADER = 'x-posthog-distinct-id'
// Current posthog-js uses UUIDv7 session IDs; accept all RFC UUID versions for persisted
// sessions and compatible SDK configurations. A header is correlation metadata, never identity.
const POSTHOG_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

function readCorrelationId(req: { headers?: Headers }, name: string): string | undefined {
  const value = req.headers?.get(name)
  return value && value.length <= 36 && POSTHOG_ID.test(value) ? value : undefined
}

type PayloadErrorTrackingOptions = {
  getClient: () => PostHog
  /** Admin user collection, used when the request carries no authenticated collection. */
  authCollection?: string
  shouldCapture?: (context: PayloadErrorCaptureContext) => boolean | Promise<boolean>
}

export function isExpectedPayloadError(error: Error): boolean {
  const status = (error as Error & { status?: unknown }).status
  return typeof status === 'number' && status >= 400 && status < 500
}

export function createPayloadAfterErrorHook({
  getClient,
  authCollection,
  shouldCapture,
}: PayloadErrorTrackingOptions): AfterErrorHook {
  return async ({ collection, error, req }) => {
    try {
      const status = (error as Error & { status?: unknown }).status
      if (
        isExpectedPayloadError(error) ||
        (shouldCapture &&
          !(await shouldCapture({
            error,
            collection: collection?.slug,
            status: typeof status === 'number' ? status : undefined,
          })))
      ) {
        return
      }

      const client = getClient()
      // Prefer the collection the request authenticated against; fall back to the Admin user collection.
      const userId = req.user?.id
      const userCollection =
        (req.user as { collection?: string } | null)?.collection ?? authCollection
      const distinctId =
        userCollection && (typeof userId === 'string' || typeof userId === 'number')
          ? payloadDistinctId(userCollection, userId)
          : undefined
      // Only accept PostHog's bounded UUID metadata. Never use X-POSTHOG-DISTINCT-ID as
      // authentication or event identity: req.user is the authoritative Payload principal.
      const browserDistinctId = req.headers?.get(DISTINCT_ID_HEADER) ?? null
      const distinctIdMismatch =
        distinctId !== undefined && browserDistinctId !== null && browserDistinctId !== distinctId
      // A stale or forged browser identity makes its session context inconsistent. Drop the
      // correlation metadata rather than associating an authenticated server error to that session.
      const sessionId = distinctIdMismatch ? undefined : readCorrelationId(req, SESSION_ID_HEADER)
      const windowId = sessionId ? readCorrelationId(req, WINDOW_ID_HEADER) : undefined
      // Payload awaits afterError hooks before responding. Do not hold the original error response
      // for ingestion; failures are swallowed below.
      void client
        .captureExceptionImmediate(error, {
          distinctId,
          properties: {
            source: 'payload',
            ...(sessionId ? { $session_id: sessionId } : {}),
            ...(windowId ? { $window_id: windowId } : {}),
            ...(collection?.slug ? { collection: collection.slug } : {}),
            ...(typeof status === 'number' ? { status_code: status } : {}),
          },
        })
        .catch(() => {})
    } catch {
      // Error telemetry must not change the host error response.
    }
  }
}
