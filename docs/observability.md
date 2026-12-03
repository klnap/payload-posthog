# Observability

This guide covers the Payload-specific integration. For generic analytics, Replay, Error Tracking, feature flags, and SDK options, use the official [PostHog JavaScript](https://posthog.com/docs/libraries/js), [Node.js](https://posthog.com/docs/libraries/node), and [Next.js](https://posthog.com/docs/libraries/next-js) documentation. The package options and defaults are summarized in the [README configuration reference](../README.md#configuration-reference).

## Error Tracking

Browser, Payload REST, and Next.js errors are separate capture paths.

### Browser and Payload REST errors

Without `payload.errorTracking.browser`, browser exception capture follows native `posthog-js` options and PostHog project settings. An explicit plugin value overrides the native `clientOptions.capture_exceptions` value. Expected Payload REST 4xx responses are excluded. The optional `shouldCapture` callback runs only after that exclusion and receives a possibly absent status:

```ts
import { postHog } from '@klnap/payload-posthog'

postHog({
  apiKey: process.env.NEXT_PUBLIC_POSTHOG_KEY,
  payload: {
    errorTracking: {
      shouldCapture: ({ status }) => status !== undefined && status >= 500,
    },
  },
})
```

Unexpected REST errors are captured by an appended Payload `afterError` hook. The plugin preserves the original response and does not infer failures from arbitrary Local API calls, background jobs, or application logs. Filter callbacks run on the server and are not serialized into browser props.

Server exception identity comes from authenticated `req.user`. When valid native PostHog session and window UUID headers are present, they are attached as correlation metadata. `X-POSTHOG-DISTINCT-ID` is never an identity source. The browser-provided session ID is untrusted metadata, not proof of authentication, ownership, or freshness. Direct Local API and background work have no fabricated browser context.

The native `@posthog/next` tracing header setting matches hostnames, not full origins: scheme, port, and path are ignored. Only configure hostnames where every request may receive the headers. Cross-origin APIs must allow the headers in CORS. This is native SDK behavior.

Set `payload.errorTracking.enabled: false` to disable Payload server capture. Native browser settings remain independent unless `payload.errorTracking.browser` explicitly overrides them.

### Next.js errors and source maps

Next.js instrumentation is separate from the Payload plugin. Compose these helpers with any existing instrumentation or error handler:

```ts
// instrumentation.ts
import {
  capturePostHogError,
  registerPostHog,
} from '@klnap/payload-posthog/instrumentation'

export async function register() {
  await registerPostHog()
}

export async function onRequestError(...args: Parameters<typeof capturePostHogError>) {
  await capturePostHogError(...args)
}
```

The helpers read `NEXT_PUBLIC_POSTHOG_KEY` and `NEXT_PUBLIC_POSTHOG_HOST` independently of Payload plugin options. Next.js documents [instrumentation](https://nextjs.org/docs/app/api-reference/file-conventions/instrumentation) and [`onRequestError`](https://nextjs.org/docs/app/api-reference/file-conventions/instrumentation#onrequesterror-optional).

The `./next-config` export re-exports the official `withPostHogConfig` helper. It runs during a build; it is not runtime upload infrastructure. Install the optional `@posthog/nextjs-config` peer and keep upload credentials in the trusted build environment.

```ts
// next.config.ts
import type { NextConfig } from 'next'
import { withPostHogConfig } from '@klnap/payload-posthog/next-config'

const config: NextConfig = { /* existing Next.js configuration */ }

const uploadSourceMaps = process.env.POSTHOG_UPLOAD_SOURCEMAPS === 'true'

function requiredBuildEnv(name: string): string {
  const value = process.env[name]
  if (!value) throw new Error(`${name} is required to upload PostHog source maps`)
  return value
}

const nextConfig = uploadSourceMaps
  ? withPostHogConfig(config, {
      personalApiKey: requiredBuildEnv('POSTHOG_API_KEY'),
      projectId: requiredBuildEnv('POSTHOG_PROJECT_ID'),
      host: process.env.POSTHOG_HOST, // EU management API: https://eu.posthog.com
      sourcemaps: {
        enabled: true,
        releaseName: 'payload-admin',
        deleteAfterUpload: true,
      },
    })
  : config

export default nextConfig
```

For EU Cloud, browser/server ingestion commonly uses `https://eu.i.posthog.com`; the management API host is `https://eu.posthog.com`. This example matches the production fixture: `POSTHOG_API_KEY` is a private personal API key with Error Tracking write permission, while `POSTHOG_HOST` is the management host for the build helper. Keep both out of browser configuration. Set the upload toggle only in production builds where upload is intended. A successful upload alone does not prove that hosted exceptions resolve to original frames; verify a known frame in Error Tracking. See PostHog's [Next.js source-map guide](https://posthog.com/docs/error-tracking/upload-source-maps/nextjs).

### Duplicate and expected exceptions

The Payload REST hook excludes expected 4xx errors and only observes errors that pass through Payload's REST error lifecycle. Next.js request errors are captured only when the host registers the instrumentation helper. Browser capture follows native settings unless explicitly overridden. These paths can observe related failures at different boundaries; configure only the integrations required by the application, and use the native event details to distinguish them. The plugin does not add a global deduplication cache.

## Session Replay, URLs, and credentials

Replay is native. The plugin does not override `session_recording`, sampling, consent, or project controls. The defaults come from the installed `posthog-js` and project configuration. In the verified `posthog-js` 1.455.4 implementation, `maskAllInputs` defaults to `true`, and password inputs remain masked by default. An explicit `clientOptions.session_recording` setting can take precedence over project masking; setting `maskAllInputs: false` records non-password input values and should be treated as a deliberate privacy change. Text and other DOM content can remain visible. Use native `maskTextSelector`, `blockSelector`, `ph-no-capture`, and related controls for sensitive content.

The plugin's browser redaction covers supported PostHog URL properties: query values are replaced, fragments are omitted, and credentials embedded in URL user-info are removed. Native masking of sensitive parameter names is also enabled. The parameter names remain visible. Referrer and campaign-parameter persistence are disabled by default because they can preserve previous URL data. For Payload's configured reset-token route and verification-token links, supported URL and Replay attribute redaction removes the token-bearing path segment.

These protections do not sanitize arbitrary custom event properties, person properties, every exception message, request/response body, console message, or all data stored locally by the browser SDK before outbound callbacks run. Although the native SDK supports callbacks such as `before_send`, callback-valued `clientOptions` and `serverOptions` are rejected because those objects cross Payload's serialized provider boundary. The plugin exposes no alternate callback injection point; combining it with a second native provider/client is unsupported. If the application requires its own callback, it must own the complete native client/provider integration instead of having this plugin initialize a browser client. Do not send secrets in application-generated telemetry; the host remains responsible for consent and domain-specific sensitive-content rules. The plugin does not claim universal secret detection or application-wide privacy compliance. See [PostHog Replay privacy](https://posthog.com/docs/session-replay/privacy) and [data collection](https://posthog.com/docs/privacy/data-collection).

## Logs

The plugin forwards supported Payload Pino logger configurations to native PostHog Logs. `payload.logs: false` disables forwarding. Pino's configured redaction and destination are preserved. Forwarded records retain structured fields, severity, and service name; plugin redaction covers common credential-like fields but is not universal secret detection.

`payload.logs.waitUntil` may bind buffered delivery to the host request lifecycle. The callback is server-only and should resolve the current request lifecycle each time. Do not bind a shared PostHog client to one request's context. Payload's shared logger has no verified safe request-scoped identity hook, so the plugin does not attach mutable user/session state to it. Background work must use its own context and host lifecycle.

## Identity and session correlation

The authenticated ID is `<collection>:<id>`, with collection selected from `config.admin.user` or the first authenticated Payload collection. Email maps to `email` by default. `payload.identify.properties` maps additional names to Payload paths; only strings, booleans, finite numbers, and arrays of those primitives are accepted. Nested dotted fields and projections such as `roles[].name` are supported when the data is already present on the authenticated Payload user. Credential-like paths are rejected.

Logout and account changes reset the prior Payload identity before applying the next identity. Native PostHog anonymous-to-authenticated aliasing, consent, and identity merging semantics remain in force. Server identity always comes from Payload authentication; browser distinct-ID headers cannot replace it. Session/window identifiers are correlation only and must be valid native UUIDs. No request context is shared across server requests.

A matching session ID correlates an exception with a PostHog session; it does not prove that the exception occurred while that session was being recorded. Replay only shows events within the recording's actual start/end interval. For issue-to-Replay context, keep recording active through the exception and verify the exception timestamp falls inside the playable recording timeline.

For server-side events that need the same canonical ID, use `payloadDistinctId(collection, id)` from the package root. The plugin cannot infer a browser session for Local API operations, background jobs, or application logs without request context.

## Feature flags

Use the native `@posthog/next` hooks in Admin components. Browser evaluation is available by default; `bootstrapFlags` opts into server evaluation and may make Admin requests dynamic. The bootstrap server does not automatically have the authenticated Payload user or its mapped properties; configure native bootstrap person properties when needed.

## Conversations

Conversations is disabled unless configured and requires native PostHog project support plus a server-only identity verification secret. The plugin signs only the authenticated Payload user's canonical ID; it does not accept a browser-selected identity to sign. The secret never belongs in a `NEXT_PUBLIC_*` variable.

```ts
import { postHog } from '@klnap/payload-posthog'

const verificationSecret = process.env.POSTHOG_IDENTITY_SECRET
if (!verificationSecret) throw new Error('POSTHOG_IDENTITY_SECRET is required')

postHog({
  apiKey: process.env.NEXT_PUBLIC_POSTHOG_KEY,
  payload: {
    conversations: {
      secret: verificationSecret,
      launcher: 'visible', // use 'hidden' when a consumer-owned control opens the native widget
    },
  },
})
```

When configured, the native launcher is visible by default. Set `launcher: 'hidden'` when a consumer-owned control should open the native widget. The `/client` hook, `usePostHogConversations`, manages identity verification and launcher policy only. Use `usePostHog()` from `@posthog/next` for native tickets, messages, themes, and widget methods. Logout and account changes clear verification state; late responses cannot reinstate the prior identity. Native SDK availability, consent, and project configuration still apply.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| No Admin telemetry | Confirm the public project key, `enabled !== false`, provider inclusion in the Payload build, consent, and project settings. |
| No pageviews | Ensure either the plugin's `PostHogPageView` or native `capture_pageview` owns pageviews, not both. |
| User remains anonymous | Check the authenticated collection, `config.admin.user`, `/me` response, and consent. |
| Missing Payload exception | Confirm it is an unexpected REST error handled by `afterError`; expected 4xx and Local API/background errors are outside that path. |
| Missing Next.js exception | Confirm the host's `instrumentation.ts` calls `registerPostHog` and composes `capturePostHogError`. |
| Missing Replay | Check project/SDK recording settings, consent, sampling, recorder loading, and browser network restrictions. |
| Conversations unavailable | Check project configuration, authenticated collection, secret, identity setting, endpoint route, consent, and SDK availability. |

The plugin uses native SDK batching and retries. Telemetry is best effort; it is not exactly-once and cannot guarantee delivery after abrupt process termination. Telemetry failures are isolated from Payload responses, but native SDK/network behavior still determines delivery.
