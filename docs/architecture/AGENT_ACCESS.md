# Agent access on a hosted Spark

An outside agent (another company bot, a CI job, an agent on another machine) can start coding runs on a hosted Spark, follow them and get the pull request link, with a token a person made. It exists only in the `hosted` deployment mode; the Mac app and paired devices are unchanged.

## Why hosted only

The Mac's API listens on loopback, and remote control admits paired browser devices behind `route-rules.ts`, where the Spark Run routes are `never`. A token there would be the first non-device principal on remote control and would run against the user's own checkouts. A hosted Spark already has signed-in people, per-run checkouts under a separate agent account, and Bearer app tokens (`CLOUD_CHATS.md`), so an agent token is a sibling of those rather than a new mechanism.

## The token

`hosted_agent_tokens` (migration 0341): the person who made it, a name, the SHA-256 of the secret, the repository ids it may use (a subset of `SPARK_REPOSITORIES`), its scopes (`run:create`, `run:read`, `run:followup`; follow-up also covers stop), whether its runs may open pull requests, and an expiry of 7, 30 or 90 days. The secret is `spark_agent_` and 43 base64url characters, shown once. Expired rows are deleted when tokens are listed or made.

- **Made and revoked** only with a cookie session (`COOKIE_ONLY_ROUTES`): `GET`, `POST /api/hosted/agent-tokens`, `DELETE /api/hosted/agent-tokens/:id`. A member sees and revokes their own; an admin sees and revokes everyone's.
- **Checked** by the hosted guard (`hosted/guard.ts`): a `Bearer spark_agent_…` header is admitted only on `AGENT_ROUTES`, every other route is 403 for it, and an app token or a session is refused on the agent routes. The token's owner is re-checked against the email lists on every request (`withCurrentRole`); a person who leaves the lists loses their agent tokens with their sessions and app tokens.

## Runs it starts

`POST /api/agent/runs` goes through `startHostedRun` with a `RunActor` of kind `agent`:

- The chat is owned by the token's person (`hosted_chat_owners.user_id`), with `agent_token_id` naming the token. Only that token reads, follows up on or stops it through the agent routes; people see it on **Runs** as their own.
- The message is stored with run source `hosted_agent`, which counts as not the user's message, like `assistant`, `workflow` and `chat` (`action-policy.ts`, `run-input.ts`). Spark action tools therefore ask, and the cards wait in the web UI.
- `publish: 'pr'` is refused unless the token allows pull requests; it maps to the run's hosted publish choice (`pull_request`), which the hosted publish step carries out as for a person's run. It never becomes message authority.
- `requestId` makes a retried start or follow-up land once: it is the run id, and the message id is derived from it.
- The audit names the token (`by: { kind: 'agent', userId, tokenId }`), never the task text.

A token never answers a card: no agent route answers one, and the card route refuses an agent token.

## Base branch

`baseBranch` (also on the hosted **New run** request) must name a branch the clone has (`refs/remotes/origin/<name>` or `refs/heads/<name>`), else 400. It is saved as the chat's `work_branch`; in a hosted checkout `chat-place.ts` treats that branch as protected, so the run starts its own `spark/*` branch from it and its pull request targets it.

## Run view

`hostedRunView` now carries `branch` (the latest published branch, else the run's own worktree branch) and `pull` (number, URL, state) from `hosted_publishes`, and feeds the pull request state into the status. The state is what the publish step recorded (`open`); merged and closed are not tracked yet. The agent view (`GET /api/agent/runs/:id`) is `{ runId, status, working, pendingCards, branch, prUrl, prState, publish, summary }`, the summary being the last reply cut to 4,000 characters.

## MCP

`POST /api/agent/mcp` is a stateless Streamable HTTP endpoint (JSON responses, `@modelcontextprotocol/sdk` 1.32.2 as pinned in `apps/server/package.json`) with `list_repositories`, `start_coding_run`, `get_run`, `send_followup` and `stop_run`, each calling the same service as the REST routes. It lives under `/api` because every other path is the web page in hosted mode. `test/hosted-agent-runs.db.test.ts` checks the tool list and a start and read over JSON-RPC.

## Callbacks

A start may carry `callbackUrl` when the token has `run:read`, since the callback carries the run view. It must be `https` on port 443, a host name (not an IP), with no login, not `localhost`, a single-label or `.local`, `.internal`, `.lan`, `.home.arpa` name, and not the Spark itself. At send time the connection resolves the host itself and refuses it when any address is loopback, private, link-local, CGNAT, multicast or an IPv4-mapped or NAT64 IPv6 form (`callback-address.ts`), so a name that later points inside is refused at connect, and redirects are not followed.

The API process sweeps `hosted_agent_callbacks` every 15 seconds (`callback-sweep.ts`) and posts one event per change: `run.needs_you` (a card waits, once per set of cards), `run.pull_request` (a pull request address appears while the run works), `run.finished`, `run.failed`, `run.stopped`. The body is `{ event, sentAt, run }` with the agent view; `X-Spark-Event` names the event and `X-Spark-Signature` is `t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<body>">`. The key is HMAC-SHA256 of the token id under one server secret (`hosted:agent-signing` in the secret store, made on first use), shown once with the token. A refused delivery retries with backoff from 30 seconds to an hour, 8 times, then that event is dropped and logged. Rows stop being swept 30 days after the start, when the chat is archived, or when the token is revoked.

## Not yet

- Pull request state after open (merged, closed) is not refreshed.
- Tokens can't be edited; make a new one.
