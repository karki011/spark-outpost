# GitHub webhook pilot

One isolated Worker, queue, repository and trusted local Spark installation per pilot. Disabled by default. Do not point the shared GitHub App at this endpoint. This pilot has a manually provisioned device credential, with no user enrollment, per-user membership checks or automatic revocation. Use only for a repository and device you control.

## Delivery

GitHub sends JSON to `POST /v1/github`. The receiver verifies the raw body (up to 2 MiB) with HMAC-SHA256, matches the signed repository ID and installation, and projects a wake hint. It returns 202 after enqueue, 204 for ignored events including ping, 401 on invalid signatures and 503 on enqueue failure. A repository admin can choose pull request, review, review comment, review thread, issue comment, check run, check suite, workflow run and status events where available.

Only repository ID, up to 100 PR numbers, an optional commit SHA and a SHA-256 body fingerprint enter the queue. The full event, including potentially sensitive PR text, reaches the receiver. Do not log bodies or credentials. Leave request tracing off during the pilot. The SQLite Durable Object filters identical bodies for 24 hours, pruning expired fingerprints on the next batch. It routes by installation, repository and device credential. Rotation creates a new room. Use a dedicated queue for each pilot and drain or discard it before changing scope.

The workflow opens an outbound WebSocket to `/v1/events` using a bearer token. It groups hints for 250 ms, reconciles the configured repository on connect and advances matching eligible watches in the local workspace. The existing worker fetches current GitHub state and applies the normal follow-up and approval rules. A hint cannot start an agent directly. Regular polling covers lost deliveries, offline periods and payloads with no usable PR number or tracked SHA.

## Isolated test

1. From this directory use Wrangler 4.168.0. Put a numeric `REPO_ID` and `INSTALLATION_ID=repo-hook` in ignored `.dev.vars`. Generate two distinct random secrets with 32 bytes each, encoded as hex, for `WEBHOOK_SECRET` and `DEVICE_TOKEN`. An isolated GitHub App can instead use a numeric installation ID. Never use an app-wide secret for a repository hook.
2. Run `wrangler dev --local --ip 127.0.0.1 --port 18845`. For a live GitHub test put a temporary HTTPS relay in front of **only** POST /v1/github. Preserve raw bytes and the GitHub signature and event headers. Never publish the Wrangler development server or the desktop API.
3. Start a dedicated local workflow with `SPARK_GITHUB_GATEWAY_URL=ws://127.0.0.1:18845`, `SPARK_GITHUB_GATEWAY_REPO_ID` matching REPO_ID, `SPARK_GITHUB_GATEWAY_REPO=owner/name` and `SPARK_GITHUB_GATEWAY_TOKEN` matching DEVICE_TOKEN. Use a private process environment. Outside loopback, use wss. For an isolated Cloudflare deployment provision the queue and private pilot endpoint, set both IDs and secrets as Worker secrets, and use a dedicated HTTPS route. No deploy runs from CI.
4. After connect reconciliation, defer two test watches. Temporarily register a JSON repository webhook for pull requests with TLS verification and the webhook secret. Check the ping, trigger an event for one PR and confirm only that PR becomes due. Redeliver the same event and check that it stays quiet. Use a test database with no publishing worker for this check.
5. Delete the hook, verify removal, shut down the relay and revoke the pilot credentials. Remove the four workflow variables and restart to return to polling alone. No database migration or GitHub App settings change is needed.
