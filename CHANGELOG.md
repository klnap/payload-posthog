# Changelog

## 0.4.6

### Patch Changes

- ea05064: Include log forwarding, feature flags and support in package discovery and clarify the pre-1.0 maintenance notice.

## 0.4.5

### Patch Changes

- b832586: Document that telemetry starts once `apiKey` is set, including Session Replay defaults, and correct the scope of `NEXT_PUBLIC_POSTHOG_HOST`, which also applies to Next.js request-error capture.

## 0.4.4

### Patch Changes

- e4b9f35: Clarify README browser and server ingestion host configuration, browser exception-capture defaults when `clientOptions.capture_exceptions` is set, and opt-out switches for default integrations. Add a README contents list.

## 0.4.3

### Patch Changes

- 79d3112: Use native Session Replay masking with password-only input masking by default. Enable native browser console error capture by default alongside unhandled errors and promise rejections. Consolidate consumer documentation and remove redundant documentation files.

## 0.4.2

### Patch Changes

- 3f6fd19: Rewrite the README as concise consumer documentation and correct the typed source-map and instrumentation examples.

## 0.4.1

### Patch Changes

- 7f0e6a4: Preserve native Session Replay masking defaults and supported consumer configuration when normalizing PostHog client options.

## 0.4.0

### Minor Changes

- Forward native Payload Pino logs to PostHog Logs.

## 0.3.0

### Minor Changes

- 0ec417b: Require `posthog-node` 6 and use its current exception-capture API. Update outdated PostHog SDK and development dependency versions.

## 0.2.1

### Patch Changes

- 74a11c9: Improve the README with clearer feature coverage, simpler installation and configuration examples, composable Next.js instrumentation, production source-map upload guidance, separate ingestion and management API hosts, and consistent environment examples.

## 0.2.0

### Minor Changes

- 26c5af3: Replace the original API with a native-first Payload Admin integration for PostHog. The release adds authenticated identity mapping, browser and Payload Error Tracking, native Feature Flags with optional bootstrap, Session Replay privacy defaults, authenticated Conversations, and keyed or keyless diagnostics.

  This release renames `PostHog()` to `postHog()`, replaces `payload.support` and `usePostHogSupport()` with the Conversations API, and removes guest tracking, authentication lifecycle events, Admin read tracking, and support-specific subpaths.

## [0.1.1] - 2026-11-25

Released through GitHub Actions with npm provenance. The code is unchanged from 0.1.0.

## [0.1.0] - 2026-11-25

- Initial release: native PostHog integration for Payload Admin, built on `@posthog/next`. Covers identity, authentication lifecycle events, guest routes, Session Replay rules for guests, authenticated Support, and source-map upload.
