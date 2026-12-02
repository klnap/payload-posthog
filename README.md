# @klnap/payload-posthog

Native PostHog observability for Payload CMS Admin. The plugin connects Payload identity and server errors to PostHog while using PostHog's own browser, Node, and Next.js SDKs.

## Install

```sh
bun add @klnap/payload-posthog
# or: npm install @klnap/payload-posthog
```

Requires Node.js `^24.22.3 || >=26.13.1`. Peer dependencies: Payload and `@payloadcms/ui` 3.94+, Next.js 16.4+, React 19.3+, `@posthog/next` 0.11, `posthog-js` 1.444+, and `posthog-node` 6. `@posthog/nextjs-config` 1.12+ is optional unless you upload source maps. See [`package.json`](./package.json) for exact ranges.

## Configure

Add the plugin to the existing Payload config. The project key is public; the EU example sets the regional ingestion host for both browser and Payload server events.

```ts
import { buildConfig } from 'payload'
import { postHog } from '@klnap/payload-posthog'

export default buildConfig({
  // collections, secret, database, and other existing config
  plugins: [
    postHog({
      apiKey: process.env.NEXT_PUBLIC_POSTHOG_KEY,
      clientOptions: { api_host: 'https://eu.i.posthog.com' },
      serverOptions: { host: 'https://eu.i.posthog.com' },
    }),
  ],
})
```

The provider is added to Payload Admin automatically. No custom Admin layout or second PostHog provider is needed. Without `apiKey`, the plugin is inactive. To enable keyless identity diagnostics, set `debug: true`; omitting the key alone does not enable diagnostics, and keyless debug sends no telemetry.

## Defaults and ownership

- **Admin pageviews:** Captures route-template pageviews through `@posthog/next`. Set `clientOptions.capture_pageview` to `true` to transfer ownership to the native SDK, or `false` to disable automatic pageviews. Use one owner.
- **Autocapture, Replay, browser exceptions, and consent:** Initializes the native browser SDK without replacing its collection mechanisms. SDK options, consent, sampling, and PostHog project settings determine capture. The plugin does not override `session_recording` defaults.
- **Feature flags:** Native browser evaluation is available through `@posthog/next`; server bootstrap is optional via `bootstrapFlags`.
- **Payload identity and REST exceptions:** Enabled by default for authenticated Payload users and unexpected REST errors. `payload.identify.enabled` and `payload.errorTracking.enabled` can disable these paths.
- **Payload Logs:** Forwards supported Payload Pino loggers to PostHog Logs. `payload.logs: false` disables forwarding.
- **Next.js request errors and source maps:** Separate native integrations; see [Observability](./docs/observability.md).
- **Conversations:** Disabled unless configured; requires PostHog setup and a server-only identity verification secret.

Native SDK settings and project settings remain authoritative unless a documented plugin option explicitly overrides them. Generic PostHog features are accessed through the native SDK; this package adds no alternate analytics or flag API.

## Configuration reference

- **`apiKey`** — Required to activate telemetry. This is the public project ingestion key. Without a key, the plugin is inactive unless keyless `debug` is enabled.
- **`enabled`** — Defaults to `true`; `false` registers no integrations.
- **`debug`** — Defaults to `false`; prints server-side identity/configuration diagnostics, which may contain personal data. With no key, it sends no telemetry.
- **`clientOptions`** — Native serializable `posthog-js` options. Package defaults set pageview ownership, URL handling, and sensitive parameter masking; supported explicit native options take precedence.
- **`serverOptions`** — Native serializable `posthog-node` options.
- **`bootstrapFlags`** — Omitted by default, leaving evaluation in the browser. A boolean or native bootstrap config opts into server bootstrap.
- **`payload.identify`** — Enabled by default for authenticated Payload users; maps `email` by default. `enabled: false` disables identity; `properties` maps safe fields already on the user.
- **`payload.errorTracking`** — Enabled by default for unexpected Payload REST errors. `browser` explicitly overrides browser exception capture; server-only `shouldCapture` runs after expected 4xx suppression.
- **`payload.logs`** — Enabled by default for supported Payload Pino loggers. Set `false` to disable; server-only `waitUntil` can bind buffered delivery to the host request lifecycle.
- **`payload.conversations`** — Omitted by default, so Conversations is disabled. When configured, requires a server-only verification `secret`; the launcher defaults to `visible`.

Functions in `clientOptions` and `serverOptions` are rejected because those options cross the Payload provider boundary. This includes native `before_send`/`beforeSend` callbacks; the plugin does not provide a separate callback registry. The server-only `payload.errorTracking.shouldCapture` and `payload.logs.waitUntil` callbacks are supported. Native SDK configuration and PostHog project settings control features the plugin does not override, including consent, Replay eligibility, and sampling. See [Observability](./docs/observability.md) for the data boundaries and integration details.

## Identity

The plugin identifies authenticated users with a stable namespaced ID such as `users:123`; the collection comes from `config.admin.user` or the first authenticated Payload collection. The server derives identity from verified `req.user`. Browser tracing headers are untrusted correlation metadata and never establish server identity.

Email maps to the PostHog `email` person property. Additional person properties map safe dotted paths or projections over arrays already populated on the authenticated Payload user. Credential-like paths are rejected; the plugin does not fetch relationships. See [Identity and correlation](./docs/observability.md#identity-and-session-correlation).

## Next.js errors and source maps

Add `registerPostHog` and `capturePostHogError` to your existing `instrumentation.ts`, composing any existing handler. Source maps use the official `@posthog/nextjs-config` build helper. Upload credentials and the Conversations secret are server/build-only; only the project ingestion key belongs in browser-visible config. Setup and regional host details are in [Observability](./docs/observability.md#nextjs-errors-and-source-maps).

## Privacy and security

The plugin redacts supported PostHog URL properties, removes URL fragments, disables referrer/campaign persistence by default, and enables native sensitive-parameter masking. It does not sanitize arbitrary custom event properties, application content, every exception string, or all values saved by the SDK locally. Replay DOM masking follows the installed `posthog-js` defaults and consumer/project configuration; use native selectors and blocking controls for sensitive content. Applications remain responsible for consent and domain-specific data classification. Details and limits: [Replay, URLs, and credentials](./docs/observability.md#session-replay-urls-and-credentials) and [SECURITY.md](./SECURITY.md).

## Optional Conversations

Conversations requires native project support and a server-only identity verification secret. The plugin signs only the authenticated Payload user's identity; use native PostHog APIs for conversations, messages, and themes. See the [Conversations guidance](./docs/observability.md#conversations) for launcher ownership and account-switch behavior.

## Compatibility and performance

The supported version ranges are declared in [`package.json`](./package.json). In a five-sample production browser comparison with equivalent analytics and Replay POST delivery, the plugin added 7,635 bytes (0.98%) of same-origin Admin script transfer over direct SDK integration. Timing ranges overlap for most measures; the sample is too small to establish a stable runtime difference. Existing server measurements found no consistent material wrapper overhead. See [Performance](./docs/performance.md) for the method and limits.

## More

- [Observability setup, privacy, and troubleshooting](./docs/observability.md)
- [Performance measurements](./docs/performance.md)
- [Migration from 0.1.1](./MIGRATING.md)
- [Playground source](https://github.com/klnap/payload-posthog/tree/main/example)
- [Contributing](https://github.com/klnap/payload-posthog/blob/main/CONTRIBUTING.md)
- [Changelog](./CHANGELOG.md)
