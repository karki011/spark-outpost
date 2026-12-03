# Cloud chats

A cloud chat is a chat the Mac app starts on a hosted Spark (see `SPARK_RUN_PLAN.md` and `infra/hosted/README.md`). The hosted Spark runs it with its own agent, model and mode, on a fresh clone, and keeps going while the Mac sleeps. The Mac app lists it, shows it, and sends follow-ups, Stop and card answers. Mocks: `docs/design/mocks/cloud-chats-*`.

## App sign-in (hosted side)

The browser session cookie stays in the browser. The Mac app gets its own credential through a native-app flow (RFC 8252 style):

1. The API process opens a one-shot loopback listener (`calendar/cloud/loopback.ts`) on `127.0.0.1` at a random port and opens `GET /api/hosted/app/authorize?redirect_uri&state&code_challenge&code_challenge_method=S256&device` in the default browser, never the Browser pane.
2. The hosted Spark accepts only `http://127.0.0.1:<port>/hosted-spark/callback` or `http://[::1]:<port>/hosted-spark/callback` (`hosted/app-redirect.ts`), stores a pending request (`hosted_app_requests`, migration 0320: the redirect, state, challenge and a cleaned device label, 10 minutes) and sends the browser to `/connect-app/<id>`. Without a session the person signs in first; a `__Host-spark-return` cookie holding only the request id brings them back.
3. The confirmation page (`hosted/AppConnectPage.tsx`) names the computer, the Spark and the account. **Allow** and **Cancel** are JSON `POST /api/hosted/app/requests/:id`, so the guard's Origin check, `SameSite=Lax` and `frame-ancestors 'none'` apply. These two routes take the cookie only (`COOKIE_ONLY_ROUTES`), never a bearer.
4. Allow binds the request to the person and makes a one-time code (60 seconds, hash only). The browser goes to the loopback address with `code` and `state`; that redirect is the only place the code appears in a URL.
5. The app posts `code`, `code_verifier` and `redirect_uri` to `POST /api/hosted/app/token` (public, origin-free). The code is deleted as it is redeemed, so it works once; the verifier's S256 must match, the redirect must match, and the person must still be on the email lists. The answer is an opaque token.

Tokens (`hosted_app_tokens`): 32 random bytes, only the SHA-256 stored, 30 days idle and 90 days absolute, revoked by `POST /api/hosted/app/sign-out` and by `session-roles.ts` when the person leaves the lists (with their sessions). The guard reads `Authorization: Bearer` first and deletes the header; a bearer reaches only `SIGNED_IN_ROUTES`, never a page, a public route or a cookie-only route (403), a bad or expired one is 401, and the cookie header is dropped so a request can't mix both. Wrong Host is refused as before. `apps/server/test/hosted-app-sign-in.db.test.ts` enumerates every route with a bearer.

The name people see is `SPARK_NAME`, else the public host (`hosted/settings.ts`), returned by `GET /api/hosted/me`.

## The Mac side

- **Connections** (`hosted_spark_connections`, migration 0321): origin, name, email, role, status (new, connected, signed out, unreachable). The token is a keychain secret `hosted-spark:<id>` and never leaves the API process. Settings → **Hosted Spark** (`hosted-sparks/HostedSparkSection.tsx`) adds, signs in, signs out (best-effort hosted revoke, then the secret is deleted) and removes. Addresses are `https` with no path, login, query or port (`parseHostedAddress`); `SPARK_HOSTED_SPARK_LOOPBACK=true` allows `http://127.0.0.1:<port>` for tests and a local stack.
- **Status is last seen, not a gate.** An unreachable connection is still tried, and any call that goes through marks it connected again; Settings checks an unreachable Spark when it opens and offers **Check again**. Only signed out and new need a sign-in.
- **Reconnecting.** Remove keeps cloud chats with no connection; when a connection for the same origin signs in or checks, they are linked to it again. The hosted Spark decides what that account may see: anyone signed in reads, and changes are refused for an account that didn't start the chat.
- **One client** (`hosted-sparks/client.ts`): the URL is built from the saved origin and checked before the request, `redirect: 'error'`, a 15-second timeout, every answer parsed with the contract schema, and errors mapped to unreachable, signed out (401 marks the connection), refused (plain text, at most 300 characters) or unreadable.
- **Cloud chats** (`cloud_chats`, migration 0321): the hosted run id, the connection (kept as `NULL` after removal), the Spark's name and origin, a title, the local project, the repository, and the last status seen. The hosted Spark keeps the conversation; the Mac keeps no messages.

### A connection's credential

`hosted-sparks/credentials.ts` owns everything that can change a connection's token, status or sign-in flow. `service.ts` does the network calls and goes through it; nothing else writes the secret.

- **Current.** The current credential is the one token in the keychain entry `hosted-spark:<id>`. Each sign-in, cancel, sign-out and remove advances the connection's generation at once, outside the lock. A sign-in completion may install only while its generation is still the latest.
- **One lock per connection.** Every write to the secret, the status and the flow happens under that connection's lock. Network calls happen outside it: the token exchange, the account check and revocation.
- **Re-check after every await.** Inside the lock, the generation is compared again after each await before the next write. A completion whose generation moved after it wrote the secret puts the previous token back (or deletes the entry) and installs nothing.
- **Validate, then install.** A new token is checked with `GET /api/hosted/me` before it is installed. If that check fails, the new token is revoked and the previous credential stays untouched.
- **Whoever replaces a token revokes it.** A completion that installs revokes the token it replaced. Sign-out and remove revoke the token they delete. A completion that doesn't install revokes its own token. Every exit counts, including errors. Revocation is best effort: when the hosted Spark can't be reached the local copy is still gone, and sign-out and remove report `revoked: false`.
- **Status follows the credential that answered.** A check or call reads the token, makes its request outside the lock, then under the lock writes status only if that token is still current. An answer for a replaced or deleted token changes nothing.
- **Flow resets belong to their generation.** Sign-out sets the flow back to idle only if no newer sign-in has started since.
- **Relink before connected.** Cloud chats are relinked before a connection is marked connected again. If the relink fails, the status stays as it was, so the next call retries it. The hosted answer is still returned.

`apps/server/test/hosted-sparks-interleave.db.test.ts` pauses a second sign-in at the token exchange, the account check, the keychain read, the keychain write and revocation, and runs sign-out, remove, a newer sign-in or a check at each pause. It uses the hosted Spark's own token table as ground truth and checks:

- a removed connection has no secret and no live token;
- otherwise there is one live token if a secret is stored, and none if not;
- the status is connected exactly when a secret is stored;
- the flow is waiting only while a newer sign-in is pending.

### Why a table of its own

A cloud chat is not a `conversations` row. Everything that acts on a local chat reads `conversations`, `runs`, `messages`, `approvals` and `chat_queue`: the worker, the archive sweep, attention and pushes, agent tools that list chats, Ask Spark, sub-chats and workflows. A separate table keeps all of them blind to cloud chats by construction, with nothing to filter. `apps/server/test/cloud-chats.db.test.ts` checks that a started, followed-up, stopped cloud chat leaves no local conversation, run, message, approval or queue row, is not in `/api/conversations` or `/api/attention`, and survives `archiveInactive`. On the web side the open cloud chat is its own selection (`cloud-chats/cloud-selection.ts`), never a conversation id, so it never reaches `ChatView`.

### Routes (Mac only, every one `never` in `remote/never-routes.ts`)

`/api/hosted-sparks` (list, add), `/:id/sign-in` (start, cancel), `/:id/check`, `/:id/options`, `/:id/sign-out`, `DELETE /:id`; `/api/cloud-chats` (list, start), `/targets`, `/:id` (page, rename or archive, delete), `/:id/messages`, `/:id/stop`, `/:id/cards/:cardId`. Rename, archive and delete change only the local row.

### Starting

**Runs on** (`cloud-chats/RunsOnChip.tsx`) shows in a new chat's context bar only while at least one hosted Spark is saved. A target is offered when the connection is signed in, the hosted Spark can start runs, and the chat has no project or its project's origin remote (`repositoryKey`) matches a repository the hosted Spark lists; otherwise the item says why. Sending saves the cloud chat first (`start_state` starting, with its message id and task, migration 0322) and opens it, then sends the start in the background with an 11-minute timeout, since the hosted Spark may clone the repository for up to 10 minutes. The page shows "Starting on <name>…". A timeout or lost connection leaves it starting; reading the hosted view marks it started once the run exists, and after 12 minutes without one it is failed. Retry, and any repeat, sends the same ids, so the hosted Spark's idempotent start finds the same run instead of starting a second; one start per chat runs at a time. Attachments are refused with a line. The page polls every 3 seconds while working and 20 when idle, only while the window has focus.

## Not yet

Moving a chat between the Mac and the cloud, the pull request row, attention, notifications and the Dock badge, attachments, paired devices and Windows wording.
