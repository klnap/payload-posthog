# @klnap/payload-posthog

## Introduction

Native PostHog analytics, feature flags, Session Replay, Error Tracking, Logs, and in-app customer support for Payload Admin, with automatic identification of authenticated users. The plugin connects Payload to PostHog's browser, Node, and Next.js SDKs.

## Installation

```bash
bun add @klnap/payload-posthog
# or
npm install @klnap/payload-posthog
```

## Usage

Add this call as an entry in your existing Payload `plugins` array. Find the public key in **Project settings → Project variables → Project API key**. EU example:

```ts
import { postHog } from '@klnap/payload-posthog'

postHog({
  apiKey: process.env.NEXT_PUBLIC_POSTHOG_KEY,
  clientOptions: { api_host: 'https://eu.i.posthog.com' },
  serverOptions: { host: 'https://eu.i.posthog.com' },
})
```

Payload mounts the provider automatically.

## Features and defaults

| Capability                       | Integration and setup                                                 |
| -------------------------------- | --------------------------------------------------------------------- |
| Admin pageviews                  | Automatic; native `capture_pageview` can take ownership.              |
| User identification              | Automatic for authenticated users.                                    |
| Product Analytics/autocapture    | Native; consent and settings apply.                                   |
| Session Replay                   | Native; consent and sampling apply.                                   |
| Browser errors                   | Native settings; optional override.                                   |
| Payload REST errors              | Unexpected errors only; excludes 4xx.                                 |
| Payload Logs                     | Supported Pino loggers by default.                                    |
| Feature Flags                    | Native hooks.                                                         |
| Server flag bootstrap            | Optional; server evaluation opts Admin routes into dynamic rendering. |
| Next.js request errors           | Requires instrumentation.                                             |
| Source maps                      | Optional build helper.                                                |
| Customer support (Conversations) | Off until configured; requires a server-only secret.                  |

## Customer support (Conversations)

Authenticated Payload users can contact your support team from Admin, create tickets, and exchange messages in PostHog's native widget. Your team manages tickets and replies in PostHog Support. Identity verification ties conversations to the authenticated Payload user; PostHog can show related session recordings, events, and exceptions when available. A ticket does not guarantee that a recording exists.

Enable Support and its in-app widget in **PostHog → Support → Settings**. Generate the **Identity verification secret** there and keep it in a server-only environment variable. The public project key and EU ingestion hosts are the same as the [basic setup](#usage):

```ts
import { postHog } from '@klnap/payload-posthog'

const identitySecret = process.env.POSTHOG_IDENTITY_SECRET
if (!identitySecret) throw new Error('POSTHOG_IDENTITY_SECRET is required')

postHog({
  apiKey: process.env.NEXT_PUBLIC_POSTHOG_KEY,
  clientOptions: { api_host: 'https://eu.i.posthog.com' },
  serverOptions: { host: 'https://eu.i.posthog.com' },
  payload: { conversations: { secret: identitySecret } },
})
```

The launcher is visible by default. Set `launcher: 'hidden'` when your UI owns the support button. The client-side `usePostHogConversations()` hook exposes `status` (`disabled`, `loading`, `ready`, or `unavailable`), `canOpen`, `isAvailable`, and the `open`, `close`, `show`, and `hide` methods. `canOpen` reflects verified Payload identity and configuration/consent policy; `isAvailable` reports native SDK availability. The plugin signs only the verified Payload identity and clears verification on logout and account changes. See [Conversations setup and widget behavior](./docs/observability.md#conversations) and PostHog's [Support use cases](https://posthog.com/docs/support/use-cases) and [Support troubleshooting](https://posthog.com/docs/support/troubleshooting).

## Configuration

### Configuration reference

| Option                  | Default                 | Purpose                                                                                      |
| ----------------------- | ----------------------- | -------------------------------------------------------------------------------------------- |
| `apiKey`                | None                    | Public key for telemetry; without it the plugin is inactive unless keyless debug is enabled. |
| `enabled`               | `true`                  | `false` disables.                                                                            |
| `debug`                 | `false`                 | Server diagnostics; keyless mode requires `true` and sends no telemetry.                     |
| `clientOptions`         | Plugin defaults         | Serializable native `posthog-js` options; no callbacks.                                      |
| `serverOptions`         | Native defaults         | Serializable server-only `posthog-node` options.                                             |
| `bootstrapFlags`        | Omitted                 | Server-evaluate flags; opts Admin routes into dynamic rendering.                             |
| `payload.identify`      | On; maps `email`        | Map existing user fields or disable identification.                                          |
| `payload.errorTracking` | REST on; browser native | Filter REST errors with `shouldCapture`.                                                     |
| `payload.logs`          | Supported Pino on       | Set `false` to disable; `waitUntil` is server-only.                                          |
| `payload.conversations` | Omitted/off             | Configure server-only `secret`; launcher is visible.                                         |

Example field mapping and server error filter. This intentionally skips errors without an HTTP status:

```ts
import { postHog } from '@klnap/payload-posthog'

const plugin = postHog({
  apiKey: process.env.NEXT_PUBLIC_POSTHOG_KEY,
  payload: {
    identify: { properties: { name: 'profile.fullName' } },
    errorTracking: {
      shouldCapture: ({ status }) => status !== undefined && status >= 500,
    },
  },
})
```

SDK options cross Payload's provider boundary, so `clientOptions` and `serverOptions` must be serializable; callbacks there are unsupported. `shouldCapture` and `waitUntil` run on the server. See PostHog's [JavaScript](https://posthog.com/docs/libraries/js), [Node.js](https://posthog.com/docs/libraries/node), and [Next.js](https://posthog.com/docs/libraries/next-js) docs for native options.

Use `/instrumentation` for Next.js errors and `/next-config` with optional `@posthog/nextjs-config` for source maps. Keep uploader credentials in trusted builds. EU ingestion is `https://eu.i.posthog.com`; management/upload is `https://eu.posthog.com`. See [Observability setup](./docs/observability.md#nextjs-errors-and-source-maps).

## Privacy and security

The project key is public. Personal API, source-map, Conversations, and Payload authentication credentials remain server/build-only. `serverOptions` stay server-side; the project key and `clientOptions` are browser-visible. Debug output may contain user data.

Supported outbound URLs redact query values, fragments, user-info credentials, and Payload reset/verification path tokens. Sensitive parameters and password inputs are masked by default, but other DOM text may remain visible. Consent and SDK/project settings apply; local SDK persistence may precede outbound redaction. Your app owns consent and custom telemetry. See [Replay and URL privacy](./docs/observability.md#session-replay-urls-and-credentials) and [Security](./SECURITY.md).

Server identity comes from verified Payload authentication. Browser identity/tracing headers provide correlation only; Conversations signs the authenticated identity. Use `payloadDistinctId(collection, id)` for matching server events.

## Compatibility

Requires Node.js `^24.22.3 || >=26.13.1`, Payload and `@payloadcms/ui` `>=3.94.1 <4`, Next.js `>=16.4.5 <17`, React/React DOM `^19.3.1`, `@posthog/next` `>=0.11 <1`, `posthog-js` `>=1.444 <2`, and `posthog-node` `>=6 <7`. `@posthog/nextjs-config` (`>=1.12.2 <2`) is optional for source maps. See [`package.json`](./package.json).

## Documentation

- [Observability setup and troubleshooting](./docs/observability.md)
- [Performance measurements](./docs/performance.md)
- [Migration from 0.1.1](./MIGRATING.md)
- [Security policy](./SECURITY.md) · [Changelog](./CHANGELOG.md)
- [Example application](https://github.com/klnap/payload-posthog/tree/main/example)

## License

MIT. See [LICENSE](./LICENSE).
