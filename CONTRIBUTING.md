# Contributing

Use the repository's supported Bun version and preserve existing local changes. Read `AGENTS.md` before editing the plugin.

```sh
bun install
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

For focused production integration checks, see the scripts under `tests/compatibility/`. Public exports are locked by `scripts/exports-snapshot.json`; update the snapshot and tests only when intentionally changing the API.
