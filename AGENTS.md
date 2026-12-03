# @klnap/payload-posthog

Native-first PostHog integration for Payload Admin.

Public usage and configuration are documented in [README.md](./README.md).

## Architecture

- Prefer official PostHog SDK functionality over package-specific abstractions.
- Keep Payload-specific integration logic separate from native SDK behavior.
- Keep project identity, secrets, and application-specific business events in the host application.
- Keep browser code free of server SDKs, server credentials, and server-only callbacks.
- Preserve the Payload Admin provider as the browser integration boundary.
- Do not introduce route-based telemetry gating.
- Register no Admin provider when all browser features are disabled.
- Load Conversations conditionally.
- Do not introduce additional authentication endpoints. The package owns only its authenticated Conversations identity endpoint.
- Preserve existing public entrypoints unless an API change is intentional.

## Integration contracts

- Keep ordinary observability integrations enabled by default.
- Enable native browser capture of unhandled errors, unhandled rejections, and console errors by default while preserving explicit consumer overrides.
- Preserve explicit consumer configuration and documented option precedence.
- Keep plugin-owned pageviews separate from native SDK pageviews.
- Use canonical collection-namespaced Payload identities.
- Derive trusted server identity from authenticated Payload requests.
- Reset the previous browser identity on logout and account changes.
- Keep browser exceptions, Payload REST errors, Next.js request errors, and Logs as distinct integration boundaries.
- Preserve Payload's existing error responses and logger behavior when telemetry fails.
- Keep delivery and buffering native to the PostHog SDKs.
- Do not introduce a separate telemetry pipeline.

## Privacy and security

- Never expose private keys, identity verification secrets, or server credentials to browser code.
- Never trust browser-provided identity or correlation metadata for authentication or authorization.
- Preserve credential-like identity-path rejection and prototype-related key protection.
- Preserve URL, event, and log redaction contracts.
- Use native PostHog password-only input masking by default.
- Do not introduce custom Replay input classification or masking heuristics.
- Preserve supported native consumer privacy configuration.
- Do not describe redaction or input masking as universal secret detection.
- Treat telemetry as best effort.

## Implementation

- Use strict TypeScript and existing repository conventions.
- Prefer small, focused modules with explicit browser and server boundaries.
- Avoid redundant wrappers around native SDK functionality.
- Avoid speculative abstractions and unsupported configuration.
- Preserve serializable configuration across the Payload provider boundary.
- Keep server-only callbacks on the server.
- Preserve existing consumer behavior unless the task explicitly changes it.

## Verification

Public exports live in `src/exports/` and are locked by `scripts/exports-snapshot.json`.

When changing public behavior, types, configuration, or integration boundaries:

- Add or update focused tests for the affected contracts.
- Verify relevant minimum supported dependency behavior.
- Verify browser and server import boundaries.
- Verify explicit configuration precedence and failure behavior.
- Check emitted declarations and public exports.
- Use production compatibility fixtures when unit tests cannot establish the behavior.

Relevant verification commands:

```sh
bun run lint
bun run lint:oxlint
bun run typecheck
bun run knip
bun test src
bun run check:exports
bun run build
bun run check:package
bun run check:release
```

Run the checks relevant to the change.

Use the production fixtures under `tests/compatibility/` for integration-specific verification.

Update the export snapshot only for intentional public API changes.

Do not change implementation, tests, or dependency ranges merely to make inaccurate documentation appear correct.

## Documentation

Keep README.md consistent with the implemented public API.

Document observable behavior, defaults, configuration precedence, and material limitations.

Use native SDK documentation for functionality owned by PostHog.

Keep historical performance evidence in PERFORMANCE.md.

Do not introduce additional consumer guides or duplicate documentation.
