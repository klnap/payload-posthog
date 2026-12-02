import { describe, expect, it } from 'bun:test'
import { createPayloadAfterErrorHook, isExpectedPayloadError } from './payload-error-tracking'
import { createPayloadPostHogClient } from './posthog-client'

describe('Payload error tracking', () => {
  it('correlates with a valid browser session while taking identity only from Payload', async () => {
    const calls: unknown[][] = []
    const hook = createPayloadAfterErrorHook({
      getClient: () =>
        ({
          captureExceptionImmediate: (...args: unknown[]) => {
            calls.push(args)
            return Promise.resolve()
          },
        }) as never,
      authCollection: 'users',
    })

    await hook({
      error: new Error('synthetic'),
      req: {
        user: { id: 'trusted-user', collection: 'admins' },
        headers: new Headers({
          'x-posthog-distinct-id': 'admins:trusted-user',
          'x-posthog-session-id': '018f47b2-7c91-7abc-8def-0123456789ab',
          'x-posthog-window-id': '018f47b2-7c91-7abc-8def-0123456789ac',
        }),
      },
    } as never)

    expect(calls).toHaveLength(1)
    expect(calls[0]?.[1]).toEqual({
      distinctId: 'admins:trusted-user',
      properties: {
        source: 'payload',
        $session_id: '018f47b2-7c91-7abc-8def-0123456789ab',
        $window_id: '018f47b2-7c91-7abc-8def-0123456789ac',
      },
    })
  })

  it('omits session correlation when browser identity conflicts with the authenticated Payload user', async () => {
    const calls: unknown[][] = []
    const hook = createPayloadAfterErrorHook({
      getClient: () =>
        ({
          captureExceptionImmediate: (...args: unknown[]) => {
            calls.push(args)
            return Promise.resolve()
          },
        }) as never,
      authCollection: 'users',
    })

    await hook({
      error: new Error('synthetic'),
      req: {
        user: { id: 'trusted-user', collection: 'admins' },
        headers: new Headers({
          'x-posthog-distinct-id': 'attacker-chosen-id',
          'x-posthog-session-id': '018f47b2-7c91-7abc-8def-0123456789ab',
          'x-posthog-window-id': '018f47b2-7c91-7abc-8def-0123456789ac',
        }),
      },
    } as never)

    expect(calls[0]?.[1]).toEqual({
      distinctId: 'admins:trusted-user',
      properties: { source: 'payload' },
    })
  })

  it('omits session correlation when an authenticated request has an empty browser identity header', async () => {
    const calls: unknown[][] = []
    const hook = createPayloadAfterErrorHook({
      getClient: () =>
        ({
          captureExceptionImmediate: (...args: unknown[]) => {
            calls.push(args)
            return Promise.resolve()
          },
        }) as never,
      authCollection: 'users',
    })

    await hook({
      error: new Error('synthetic'),
      req: {
        user: { id: 'trusted-user', collection: 'admins' },
        headers: new Headers({
          'x-posthog-distinct-id': '',
          'x-posthog-session-id': '018f47b2-7c91-7abc-8def-0123456789ab',
        }),
      },
    } as never)

    expect(calls[0]?.[1]).toEqual({
      distinctId: 'admins:trusted-user',
      properties: { source: 'payload' },
    })
  })

  it('ignores malformed and oversized correlation headers', async () => {
    const calls: unknown[][] = []
    const hook = createPayloadAfterErrorHook({
      getClient: () =>
        ({
          captureExceptionImmediate: (...args: unknown[]) => {
            calls.push(args)
            return Promise.resolve()
          },
        }) as never,
    })

    await hook({
      error: new Error('synthetic'),
      req: {
        user: null,
        headers: new Headers({ 'x-posthog-session-id': 'not-a-uuid' }),
      },
    } as never)
    await hook({
      error: new Error('synthetic'),
      req: {
        user: null,
        headers: new Headers({ 'x-posthog-session-id': 'a'.repeat(1_000) }),
      },
    } as never)
    expect(calls).toHaveLength(2)
    for (const call of calls) {
      const options = call[1] as { properties: Record<string, unknown> }
      expect(options.properties).not.toHaveProperty('$session_id')
      expect(options.properties).not.toHaveProperty('$window_id')
    }
  })

  it('keeps overlapping request identities and sessions isolated', async () => {
    const calls: unknown[][] = []
    const hook = createPayloadAfterErrorHook({
      getClient: () =>
        ({
          captureExceptionImmediate: (...args: unknown[]) => {
            calls.push(args)
            return Promise.resolve()
          },
        }) as never,
    })
    const request = (userId: string, sessionId: string) =>
      hook({
        error: new Error(userId),
        req: {
          user: { id: userId, collection: 'users' },
          headers: new Headers({ 'x-posthog-session-id': sessionId }),
        },
      } as never)

    await Promise.all([
      request('user-a', '018f47b2-7c91-7abc-8def-0123456789ab'),
      request('user-b', '018f47b2-7c91-7abc-8def-0123456789ac'),
    ])

    expect(calls.map((call) => call[1])).toEqual([
      {
        distinctId: 'users:user-a',
        properties: {
          source: 'payload',
          $session_id: '018f47b2-7c91-7abc-8def-0123456789ab',
        },
      },
      {
        distinctId: 'users:user-b',
        properties: {
          source: 'payload',
          $session_id: '018f47b2-7c91-7abc-8def-0123456789ac',
        },
      },
    ])
  })

  it('suppresses expected HTTP errors', () => {
    expect(isExpectedPayloadError(Object.assign(new Error('not found'), { status: 404 }))).toBe(
      true
    )
    expect(isExpectedPayloadError(Object.assign(new Error('internal'), { status: 500 }))).toBe(
      false
    )
  })

  it('isolates the host error response when the capture filter fails', async () => {
    const hook = createPayloadAfterErrorHook({
      getClient: () => {
        throw new Error('should not create a client when the filter fails')
      },
      shouldCapture: () => {
        throw new Error('filter failure')
      },
    })

    await expect(
      hook({
        error: new Error('host error'),
        req: { user: null },
      } as never)
    ).resolves.toBeUndefined()
  })

  it('does not hold the Payload error response while PostHog is unreachable', async () => {
    const hook = createPayloadAfterErrorHook({
      getClient: createPayloadPostHogClient('phc_public', {
        // Closed local port: the capture fails or times out, and the hook must not wait for it.
        host: 'http://127.0.0.1:9',
        requestTimeout: 2_000,
      }),
    })
    const started = performance.now()
    await hook({ error: new Error('synthetic-500'), req: { user: null } } as never)
    expect(performance.now() - started).toBeLessThan(500)
  })
})
