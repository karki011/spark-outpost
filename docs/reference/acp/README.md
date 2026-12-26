# ACP v1 schema

`schema.json` is the Agent Client Protocol v1 JSON Schema (draft 2020-12), copied on December 26, 2026 from `schema/v1/schema.json` in `@agentclientprotocol/sdk` 2.16.1. It is kept byte for byte as shipped, so Prettier skips it.

- Source: `node_modules/@agentclientprotocol/sdk/schema/v1/schema.json` (stable v1; the SDK's `schema.unstable.json` beside it adds the unstable features)
- SHA-256 prefix: `4bf14eeff3828526`
- What Spark Outpost supports is tracked in `docs/architecture/ACP_COVERAGE.md`.

To update it after an SDK upgrade, copy the new SDK's `schema/v1/schema.json` over it, update the version, date and hash above, and re-run `pnpm acp:coverage`.
