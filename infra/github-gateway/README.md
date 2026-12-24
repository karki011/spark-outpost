# GitHub webhook pilot

Use one isolated Worker, queue and repository per pilot. Enrollment is operator-managed. Leave the shared GitHub App disconnected and global rollout disabled.

## Delivery

GitHub sends JSON to `POST /v1/github`. The receiver verifies the raw body (up to 2 MiB) with HMAC-SHA256, matches the signed repository ID and installation, and projects a wake hint. It returns 202 after enqueue, 204 for ignored events including ping, 401 on invalid signatures and 503 on enqueue failure. A repository admin can choose pull request, review, review comment, review thread, issue comment, check run, check suite, workflow run and status events where available.

Only repository ID, up to 100 PR numbers, an optional commit SHA and a SHA-256 body fingerprint enter the queue. The full event, including potentially sensitive PR text, reaches the receiver. Do not log bodies or credentials. Leave request tracing off during the pilot. The SQLite Durable Object filters identical bodies for 24 hours, pruning expired fingerprints on the next batch. It routes by installation, repository and operator credential. Rotating it creates an empty room. Use a dedicated queue for each pilot and drain or discard it before changing scope.

The workflow opens an outbound WebSocket to `/v1/events` using a bearer token. It groups hints for 250 ms, reconciles the configured repository on connect and advances matching eligible watches in the local workspace. The existing worker fetches current GitHub state and applies the normal follow-up and approval rules. A hint cannot start an agent directly. Regular polling covers lost deliveries, offline periods and payloads with no usable PR number or tracked SHA.

## Isolated deployment

1. Use Wrangler 4.168.0. Create a dedicated queue with 600 seconds of retention. Set the Worker and both queue names in a private copy of wrangler.toml. Use a dedicated HTTPS endpoint. Keep preview URLs and logging off.
2. Deploy with a private secrets file containing numeric-string `REPO_ID`, `INSTALLATION_ID` set to `repo-hook` and distinct random 32-byte hex strings for `WEBHOOK_SECRET` and `ADMIN_TOKEN`. Use restrictive file permissions outside source control. Never reuse GitHub App secrets.
3. Create operator.json privately with the same IDs and admin token plus `origin` (trusted HTTPS origin without trailing slash). Keep this on the operator's machine. The operator can grant access directly and is responsible for verifying identity.
4. On each device run `node enroll.mjs request device.env` in a private directory using the script's absolute path. Send only the printed digest to the operator through a channel authenticated as the requesting GitHub login. Never forward device.env.
5. After confirming the sender, run `node enroll.mjs grant operator.json owner/repo login digest`. The CLI uses gh locally to verify repository ID, admin privileges and the recipient's write access. Record the returned numeric user ID and digest for revocation. GitHub credentials stay local.
6. Start the local workflow with device.env loaded privately plus `SPARK_GITHUB_GATEWAY_URL=wss://host`, `SPARK_GITHUB_GATEWAY_REPO_ID` matching REPO_ID and `SPARK_GITHUB_GATEWAY_REPO=owner/name`. Each device receives all hints for this repo. Limit 32 grants, 32 connections total and eight connections per user.
7. Add a temporary JSON pull request webhook at `/v1/github` with WEBHOOK_SECRET and TLS verification enabled. Verify a real synchronize event advances only the matching watch after initial reconciliation. Redeliver it and check for no second wake.
8. Run `node enroll.mjs revoke operator.json owner/repo numericUserId digest` for each departing device. Membership changes require manual revocation. Grants expire after 24 hours and are checked on connect and before each broadcast. Expired records are pruned at the next enrollment. Use a fresh token to renew.
9. Delete and verify removal of the hook, revoke grants, delete device files, unset all four workflow variables and restart Spark. Drain the queue before changing scope. Remove the Worker and queue when retiring the pilot.
