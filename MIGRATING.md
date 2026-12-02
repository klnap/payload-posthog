# Migration from 0.1.1

Version 0.2.0 introduced a breaking, native-first Payload Admin API. This guide summarizes the changes that still matter when upgrading an older integration.

## Plugin factory and Conversations

```diff
- import { PostHog } from '@klnap/payload-posthog'
+ import { postHog } from '@klnap/payload-posthog'

- PostHog({ apiKey, payload: { support: { identitySecret } } })
+ postHog({ apiKey, payload: { conversations: { secret: identitySecret } } })
```

The factory is `postHog()`. The old `payload.support` configuration is removed. Store the Conversations identity verification secret in a server-only environment variable.

## Client exports

- `usePostHogSupport()` from `/client` became `usePostHogConversations()`.
- Support-specific status/result types became `PostHogConversationsStatus` and `PostHogConversationsControls`.
- `/support` and `/support/server` were removed. Use native `@posthog/next` Conversations APIs and the plugin's authenticated identity endpoint.
- `/admin` and `/client` remain. `/next-config` re-exports native `withPostHogConfig`.
- `/instrumentation` adds `registerPostHog` and `capturePostHogError`.

The root export remains `postHog`, `payloadDistinctId`, and `PayloadPostHogOptions`.

## Behavior changes

- Authenticated identity is `<collection>:<id>`, email maps to `email`, and logout/account changes reset the prior Payload identity.
- Browser analytics and Replay use native PostHog SDK configuration. The plugin owns route-template pageviews unless native `capture_pageview` is explicitly selected.
- Browser exceptions follow native settings unless `payload.errorTracking.browser` explicitly overrides them.
- Payload REST errors and Next.js request errors use separate integrations.
- Conversations is optional and requires server-side identity verification configuration.
- `debug: true` without a project key is identity diagnostics only; it sends no telemetry.
- URL redaction does not sanitize arbitrary event properties, Replay DOM content, exception messages, or browser-local SDK storage.

For current configuration and data boundaries, see the [README](./README.md) and [Observability guide](./docs/observability.md).

## Removed behavior

The old `guestTracking` option, authentication lifecycle events, guest-route tracking, guest Replay policy, Admin read tracking, custom Support event helpers, and Support server APIs were removed. Do not recreate them as migration steps. Use native PostHog capture APIs for application events you own.
