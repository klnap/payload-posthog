# Performance

## Production server comparison

A bounded production Payload fixture comparison measured three variants:

- **A:** Payload with no telemetry.
- **B:** Payload with direct PostHog SDK integration.
- **C:** Payload with the packed `@klnap/payload-posthog` plugin.

B and C used equivalent browser/server SDKs and controlled synthetic events against a local receiver. The fixture used Payload 3.94.1, Next.js 16.4.5, React 19.3.1, `posthog-js` 1.454.2, `posthog-node` 6.2.0, Node.js 26.13.1, SQLite, and an Intel Core i3-10105 host with 8 logical CPUs and 6.8 GiB RAM. Four accepted runs were collected per variant after a 10-request warmup. Each run measured 40 sequential authenticated `/me` requests, 80 more at concurrency 8, and 16 controlled HTTP 500 document operations. The table reports the median of run-level metrics; ranges are the minimum to maximum across the four runs.

| Metric                           |           A: no telemetry |            B: native SDKs |                 C: plugin |
| -------------------------------- | ------------------------: | ------------------------: | ------------------------: |
| Sequential `/me` p50 (ms)        |          5.50 (4.78–6.40) |          5.70 (5.14–6.44) |          5.59 (5.16–6.39) |
| Sequential `/me` p95 (ms)        |         7.50 (6.06–11.52) |         9.29 (7.79–10.86) |        10.90 (7.43–12.46) |
| Concurrent-8 `/me` p50 (ms)      |       30.11 (27.67–34.97) |       29.06 (26.67–32.85) |       29.59 (26.50–40.28) |
| Concurrent-8 `/me` p95 (ms)      |       67.63 (58.06–82.06) |       64.88 (62.13–75.79) |      64.79 (57.98–109.74) |
| Concurrent-8 throughput (req/s)  |    208.59 (172.11–229.14) |    212.60 (177.30–220.63) |    210.31 (157.55–225.79) |
| Controlled HTTP 500 p50 (ms)     |       23.27 (19.70–25.29) |       24.23 (22.81–31.18) |       24.10 (22.97–28.14) |
| Sampled process RSS median (KiB) | 237,400 (204,624–244,136) | 248,872 (216,112–260,740) | 241,102 (219,420–254,628) |

The median differences were:

| Metric                  | B−A: native cost | C−B: wrapper delta | C−A: total integration |
| ----------------------- | ---------------: | -----------------: | ---------------------: |
| Sequential `/me` p50    |         +0.20 ms |           −0.11 ms |               +0.09 ms |
| Sequential `/me` p95    |         +1.79 ms |           +1.61 ms |               +3.40 ms |
| Concurrent-8 `/me` p50  |         −1.05 ms |           +0.54 ms |               −0.52 ms |
| Concurrent-8 `/me` p95  |         −2.75 ms |           −0.09 ms |               −2.84 ms |
| Concurrent-8 throughput |      +4.01 req/s |        −2.29 req/s |            +1.72 req/s |
| Controlled HTTP 500 p50 |         +0.96 ms |           −0.14 ms |               +0.83 ms |
| Sampled RSS median      |      +11,472 KiB |         −7,770 KiB |             +3,702 KiB |

The run ranges overlap; this small experiment does not establish a stable performance difference or zero overhead. B−A includes native SDK cost; C−B is the wrapper comparison.

## Browser A/B/C measurements and limits

The latest production runner completed one warmup and five measured workflows per variant, interleaved as `A B C / B C A / C A B / A B C / B C A`, with Chromium 1255 on Node.js 26.13.1. The exact packed 0.4.0 candidate was installed in C. A is Payload without telemetry; B uses a direct `@posthog/next` provider; C uses the package. Both instrumented variants used the same SDK versions, project-style local receiver, Admin login, draft create/edit, browser exception, and recorder-active check. During measured samples B sent 15 non-empty analytics (`/e/`) POST bodies and 14 Replay (`/s/`) POST bodies; C sent 15 and 16. The endpoint gate passed for both variants.

The parity investigation found that native `posthog-js` 1.454.2 filters events when the headless test browser's user agent is classified as a bot. The plugin fixture already set `opt_out_useragent_filter: true`; the direct-SDK benchmark fixture did not. Adding the same test-only setting to B restored actual analytics and Replay delivery. This is benchmark parity configuration, not a plugin runtime change. A separate reuse-mode failure came from changing the receiver port after build: `NEXT_PUBLIC_POSTHOG_HOST` is embedded in the built client. The build marker now records and validates that port.

| Observation (five measured samples per variant)    |  A: Payload | B: direct SDK |   C: plugin |
| -------------------------------------------------- | ----------: | ------------: | ----------: |
| Same-origin Admin script transfer, median          |   306,789 B |     778,557 B |   786,192 B |
| Script execution duration, median                  |   210.06 ms |     312.58 ms |   287.75 ms |
| Browser task duration during workflow, median      |   469.39 ms |     787.63 ms |   794.17 ms |
| Collection full navigation, median                 |   128.18 ms |     131.87 ms |   163.12 ms |
| Repeated Admin full navigation, median             |    95.35 ms |     154.55 ms |   167.58 ms |
| Draft create, median                               |   118.67 ms |     148.59 ms |   153.97 ms |
| Draft update, median                               |   118.06 ms |     109.77 ms |   118.75 ms |
| SDK probe available after DOMContentLoaded, median |           — |     131.19 ms |    97.46 ms |
| Retained JS heap, median                           |   27.89 MiB |     32.24 MiB |   36.06 MiB |
| Next server RSS, median                            | 212,264 KiB |   214,028 KiB | 224,440 KiB |
| Receiver request count, median                     |           0 |            39 |          39 |
| Receiver request bytes, median                     |           0 |     662,465 B |   703,876 B |
| Non-empty `/e/` browser analytics POST bodies      |           0 |            15 |          15 |
| Non-empty `/s/` Replay POST bodies                 |           0 |            14 |          16 |

The C−B same-origin script-transfer delta is **+7,635 B (+0.98%)**. B−A is +471,768 B; C−A is +479,403 B. Resource Timing did not expose cross-origin SDK asset sizes, so these are not total JavaScript transfer figures. C−B median script execution was −24.83 ms and browser task duration was +6.54 ms; both variants' observed ranges overlap. Collection and repeated full-navigation medians were +31.25 ms and +13.03 ms in C, while create/update medians were +5.38/+8.98 ms. These are small, five-sample, full-document-navigation measurements rather than a robust estimate of client-side route transition cost.

LCP medians were 208 ms (A), 244 ms (B), and 388 ms (C), with ranges 204–220, 204–408, and 212–508 ms respectively. CLS was 0 in A, 0.00022 in every B sample, and 0.00022 in four C samples; one C sample recorded 0.191 when Payload's `template-default__wrap` shifted from full width to make room for the sidebar. This single event does not establish a plugin cause. The sample is too small and variable for Core Web Vitals attribution. Long-task totals were zero. Heap medians were 27.89, 32.24, and 36.06 MiB; sampled server RSS medians were 212,264, 214,028, and 224,440 KiB. Server CPU peaks were coarse samples (A 122–126%, B 118–126%, C 122–130%). SDK probe availability is not React hydration timing. Main-thread CPU, route-specific deferred chunk transfer, and a stable LCP/CLS comparison remain unverified.

The runner records Playwright-observed request bodies separately from all request bodies received by its local receiver. Receiver totals include recorder requests that page-level request listeners can miss. The local receiver is synthetic and not hosted PostHog. CPU sampling is coarse and server timing does not include SQL query instrumentation.

## Browser reproduction

Run `bun tests/compatibility/payload-production/scripts/browser-benchmark.mjs` from a clean checkout. It packs the exact current candidate, installs it in the isolated production consumer, creates baseline, direct-native, and plugin builds, and measures them with the same synthetic Admin workflow and a local ingestion receiver. B uses the official `@posthog/next` provider and SDK versions installed by the fixture. The isolated benchmark copies the plugin’s Payload-specific URL-redaction helper into B so its URL protections match C; both variants use the same pageview ownership, identify/reset flow, autocapture, native Replay defaults, exception capture, feature-flag provider, and controlled transport. This compares the browser integration and does not claim equivalence for server logging or Payload error hooks.

The runner clears the browser cache before the authenticated Admin measurement, then records repeated navigations with the warm cache. It uses one initial warmup per variant and writes `results.json`, raw per-run samples, the packed tarball, and build/server logs to `.test-output/payload-browser-benchmark/`. Configure `PH_BENCH_SCRATCH` for another output path, `PH_BENCH_PORT` for another three-port range, and `PH_BENCH_RUNS` for 3–10 measured repetitions per variant (one warmup per variant is added). `PH_BENCH_REUSE=1` reuses successfully created build output after a browser-runner correction; it requires the same `PH_BENCH_RECEIVER_PORT` used at build time because the client host is embedded. Existing scratch directories are preserved unless `PH_BENCH_OVERWRITE=1` is explicitly supplied. Browser automation resolves Playwright Core from the package, `PLAYWRIGHT_CORE_PATH`, or an npm-exec package directory on `PATH`; Chromium resolves from Playwright's own executable path or the standard browser cache. `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` and `PLAYWRIGHT_BROWSERS_PATH` are optional overrides. A clean environment must install Playwright Core and Chromium before running; the package does not add either as a runtime dependency. Existing scratch directories are deleted only when they contain the benchmark ownership marker.

The runner requires a production build of all three variants and should run without competing builds. Record host load with the result. It uses a fresh browser context for each sample, so the measured authenticated Admin route has a cold browser cache; repeated Admin navigation within each sample is warm-cache. The local fixture's synthetic login and receiver are not a hosted PostHog load test. Raw output is ignored from npm packaging.

The server comparison above remains historical evidence. Its raw `.test-output/perf-http*.json` samples and `perf-http.mjs` are retained locally but their original build setup was not portable. The new browser runner does not recreate those backend samples; no clean-checkout backend A/B/C command is currently provided.
