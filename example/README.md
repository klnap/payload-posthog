# Payload PostHog playground

Small Payload and Next.js applications for inspecting the real `@klnap/payload-posthog` integration.
Payload Admin uses synthetic users and editorial content; the standalone Next app exercises the
package's instrumentation and native Next config helper.

## Prerequisites and startup

Install Node.js `^24.22.3 || >=26.13.1` and Bun 1.4.5 or newer. No database service is required;
Payload stores its local database under `example/payload/data/`.

From the package root:

```sh
bun install
bun run dev
```

The command prepares ignored local environment files and package distribution files, regenerates
Payload's import map and types, then starts both host applications and the package watcher.

| App              | URL                           | Port                          |
| ---------------- | ----------------------------- | ----------------------------- |
| Payload Admin    | `http://localhost:3500/admin` | `POSTHOG_PAYLOAD_PORT` (3500) |
| Next diagnostics | `http://localhost:3600`       | `POSTHOG_NEXT_PORT` (3600)    |

If a port is occupied, choose a fixed free value with the corresponding variable. Startup exits with
an error when its selected port is already taken. `bun run dev:payload` and `bun run dev:next` start
one app with the shared library watcher; `bun run dev:package` starts only the watcher.

## Local package and watch mode

Both app manifests declare `workspace:*` dependencies and are registered as Bun workspaces in the
root manifest. `bun run dev` performs the initial package build before
starting apps. Subsequent TypeScript and React source changes build into a staging directory, rewrite
aliases, then atomically replace emitted files in `dist/`. A failed build leaves the last usable
distribution in place and retries after the next source change. The package has no separate style
pipeline.

## Fixtures and PostHog configuration

The first start creates `.env` files with a local Payload secret and empty PostHog keys. Seed synthetic
content and the local admin account with:

```sh
bun run seed
```

Sign in as `editor@posthog.local`; the generated password is in the ignored
`example/payload/data/admin-password.txt`. Repeated seeding does not overwrite or delete records.
Payload auth mail is kept in the ignored `example/payload/data/email-outbox/` folder for local
inspection; it is not sent to an external mail service or printed to the terminal.

Without an API key the Payload plugin runs its explicit keyless diagnostics mode and sends no
telemetry. To inspect the native PostHog Admin provider, default Payload Logs forwarding and Next
error capture, configure a dedicated non-production PostHog project in both
`example/payload/.env` and `example/next/.env.local` using `NEXT_PUBLIC_POSTHOG_KEY` and
`NEXT_PUBLIC_POSTHOG_HOST`. The key is public by design; never use a production project for synthetic
development activity. Source-map uploads are disabled, and the personal API key and project ID
remain unused. The `/api/diagnostics/error` route intentionally returns an error for inspecting
Next's error path; it is local application behavior, not a mock SDK.

## Shutdown and limitations

Press Ctrl-C to stop the selected host apps and watcher. SQLite and local credentials remain under
the ignored `example/payload/data/` directory. No Docker services or external analytics requests
start by default. PostHog ingestion with a user-provided test project is optional and is not exercised
by local verification.
