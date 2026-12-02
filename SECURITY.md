# Security

Report vulnerabilities privately through GitHub Security Advisories for this repository. Do not open a public issue for a security problem.

The PostHog project ingestion key is public by design. Keep personal API keys, source-map upload credentials, Conversations verification secrets, Payload auth secrets, and database credentials server-side or in the trusted build environment. Do not expose them through `NEXT_PUBLIC_*`, client options, logs, source maps, or browser-visible serialized config.

The plugin redacts supported PostHog URL properties and enables native sensitive-parameter masking. It does not detect every secret or sanitize arbitrary application telemetry. Replay masking follows the installed SDK and project configuration; secure sensitive text and fields with native masking/blocking controls. Local SDK persistence can occur before outbound redaction. Your application owns consent, retention, and domain-specific sensitive-data classification.

For the 0.4.1 release only, the private Payload playground dependency graph has a temporary exception for GHSA-c8p4-j97h-3vg8 and GHSA-834v-8h66-3h79 through Happy DOM 20.14.6. The current supported Payload/Lexical graph cannot consume the upstream Happy DOM 21.0.4 fix without an unsupported override or unrelated upgrade. These packages are not included in the published package dependency graph or npm archive. The exception expires 2026-12-16 and fails closed if the lockfile or complete audit finding set changes. The playground does not use the affected headless HTML parsing path; do not parse untrusted markup with it or enable JavaScript evaluation. The moderate esbuild advisory remains unallowlisted. See `security/exceptions/0.4.1.json` and the retained audit output for scope and evidence.

See [Replay, URLs, and credentials](./docs/observability.md#session-replay-urls-and-credentials) for the documented boundary.
