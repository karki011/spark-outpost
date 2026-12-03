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
- **Reconnecting.** Remove keeps cloud chats with no connection; when a connection for the same origin signs in, they are linked to it again (retried on the next call or page load if that fails). The hosted Spark decides what that account may see: anyone signed in reads, and changes are refused for an account that didn't start the chat.
- **One client** (`hosted-sparks/client.ts`): the URL is built from the saved origin and checked before the request, `redirect: 'error'`, a 15-second timeout, every answer parsed with the contract schema, and errors mapped to unreachable, signed out (401 marks the connection), refused (plain text, at most 300 characters) or unreadable.
- **Cloud chats** (`cloud_chats`, migration 0321): the hosted run id, the connection (kept as `NULL` after removal), the Spark's name and origin, a title, the local project, the repository, and the last status seen. The hosted Spark keeps the conversation; the Mac keeps no messages.

### A connection's credential

`hosted-sparks/credentials.ts` owns everything that can change a connection's token, status or sign-in flow. `service.ts` does the network calls and goes through it; nothing else writes the secret. The design is to serialize and act on what is stored, never on what an operation remembers from before it waited.

Invariants:

- **I1.** At most one token is stored per connection (the keychain entry `hosted-spark:<id>`), and every token Spark obtained that is not the stored one has had revocation attempted.
- **I2.** After a sign-out or remove completes, nothing is stored, and no sign-in completion that began before it can store anything.
- **I3.** The status and the identity always describe the stored token.
- **I4.** Of two sign-ins that both complete, the one started later is the one whose token ends up stored.

Rules:

- **One queue per connection.** Every step that reads or writes the token, the status or the flow runs in that connection's queue, one at a time: installing a sign-in, applying a check or call result, sign-out, remove and the no-token note. Network calls (the token exchange, `GET /api/hosted/me`, revocation, the call itself) and relinking cloud chats run outside it; only applying their result happens inside.
- **Install acts on what is stored.** A sign-in's new token is checked with `GET /api/hosted/me` first; if that fails it is revoked and nothing changes. In the queue, install stops and revokes its token if the row is gone, a sign-out, remove or cancel was requested after this sign-in began, or the stored token came from a sign-in started after this one. Otherwise it reads the stored token, stores its own, writes connected with its own identity, records its attempt number and marks the chats for relinking, and revokes the token it replaced once out of the queue. If the status write fails, the previous token is put back and the new one revoked. An older sign-in that finishes after a newer one has installed therefore changes nothing, and a newer one that installs second replaces and revokes the older.
- **Two numbers cross operations.** Sign-out, remove and cancel bump the connection's stop counter synchronously when requested; a sign-in records it and its own attempt number when it begins. The attempt number of the installed token is kept in memory, written by install and cleared by sign-out and remove, only inside the queue. Install compares both once, in the queue. A newer sign-in only closes the older one's loopback. After a restart the numbers are gone, and so is every sign-in in flight, so there is nothing to compare.
- **Results apply to the token that produced them.** A check or call reads the token, makes its request, then in the queue applies the result only if that token is still the stored one (`null` for the no-token note). A successful call always submits connected; it is not skipped because the row looked connected before the request.
- **Sign-out and remove capture first, delete last.** In the queue they read the stored token, write signed-out (or delete the row), then delete the secret; the captured token is revoked out of the queue. A failed status write or row delete leaves the token stored, so a retry does it all again. Once the row is deleted the captured token is revoked even if a later step fails. `revoked: true` means the revocation of the captured token succeeded, or nothing was stored.
- **Relinking is maintenance, not status.** Install sets `relink_pending` (migration 0324) with connected; relinking runs after the install, outside the queue, and clears the flag. If it fails the connection stays connected and usable, and the next call, check or page load retries it.
- **Flows.** Install shows connected only when no newer sign-in is waiting; sign-out resets the flow only when none is waiting; a failed completion shows its error only while it is still the latest sign-in and nothing was stopped since.

`apps/server/test/hosted-sparks-interleave.db.test.ts` checks this with a table: for each pair of operations (install, a second install, a check, sign-out, remove) and each await point of the first (token exchange, account check, keychain read and write, revocation), it requests the second while the first waits, then asserts each request's status, the end state each requires (no row after remove, signed out after sign-out), I1–I3 and that a stored token is the newest one exchanged (I4), using the hosted Spark's own token table as ground truth. Further tests cover a cancel during a sign-in, a failed account check, a status write, row delete or keychain delete that fails during sign-out or remove, an older sign-in for one account resuming after a newer one for another account installed, a paused relink with a newer sign-in, and a failed relink.

### Why a table of its own

A cloud chat is not a `conversations` row. Everything that acts on a local chat reads `conversations`, `runs`, `messages`, `approvals` and `chat_queue`: the worker, the archive sweep, attention and pushes, agent tools that list chats, Ask Spark, sub-chats and workflows. A separate table keeps all of them blind to cloud chats by construction, with nothing to filter. `apps/server/test/cloud-chats.db.test.ts` checks that a started, followed-up, stopped cloud chat leaves no local conversation, run, message, approval or queue row, is not in `/api/conversations` or `/api/attention`, and survives `archiveInactive`. On the web side the open cloud chat is its own selection (`cloud-chats/cloud-selection.ts`), never a conversation id, so it never reaches `ChatView`.

### Routes (Mac only, every one `never` in `remote/never-routes.ts`)

`/api/hosted-sparks` (list, add), `/:id/sign-in` (start, cancel), `/:id/check`, `/:id/options`, `/:id/sign-out`, `DELETE /:id`; `/api/cloud-chats` (list, start), `/targets`, `/:id` (page, rename or archive, delete), `/:id/messages`, `/:id/stop`, `/:id/cards/:cardId`. Rename, archive and delete change only the local row.

### Starting

**Runs on** (`cloud-chats/RunsOnChip.tsx`) shows in a new chat's context bar only while at least one hosted Spark is saved. A target is offered when the connection is signed in, the hosted Spark can start runs, and the chat has no project or its project's origin remote (`repositoryKey`) matches a repository the hosted Spark lists; otherwise the item says why. Sending saves the cloud chat first (`start_state` starting, with its message id and task, migration 0322) and opens it, then sends the start in the background with an 11-minute timeout, since the hosted Spark may clone the repository for up to 10 minutes. The page shows "Starting on <name>…". A timeout or lost connection leaves it starting; reading the hosted view marks it started once the run exists, and after 12 minutes without one it is failed. Retry, and any repeat, sends the same ids, so the hosted Spark's idempotent start finds the same run instead of starting a second; one start per chat runs at a time. The web app keeps a start's ids per chat (`cloud-selection.ts`) and drops them only after the local server has answered about that id: the chat exists (it opens), its start is still being saved (the ids stay and the send says the chat is still starting; the list answer names the ids of starts in flight as `opening`), or neither (the ids go). A send claims its chat before its first wait, so two sends never run at once. A changed message or target never drops them; the next send asks about the held id first. Attachments are refused with a line. The page polls every 3 seconds while working and 20 when idle, only while the window has focus.

## Not yet

Moving a chat between the Mac and the cloud, the pull request row, attention, notifications and the Dock badge, attachments, paired devices and Windows wording.
