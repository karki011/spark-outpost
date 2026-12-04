# Hosted server (headless Linux)

A container that runs Spark Outpost's API and worker on Linux with no desktop, next to PostgreSQL 17. Secrets live in one encrypted file (`SECRET_STORE=file`): a JSON map encrypted with AES-256-GCM, written atomically with mode 0600 to the `secrets` volume. The API and the worker run in the same container and both migrate the database at start.

The server runs in the `hosted` deployment mode (`SPARK_DEPLOYMENT=hosted`). It listens on `0.0.0.0` inside the container, and compose publishes it only on the host's `127.0.0.1:4318` (`SPARK_PORT` changes the host port). Put a reverse proxy with TLS, such as Caddy, in front of it at the address in `SPARK_PUBLIC_URL`. The proxy must pass the original `Host` header through.

## Sign-in

Sign-in is OpenID Connect against the team's identity provider: the authorization code flow with PKCE, state and nonce. Spark reads the issuer's discovery document when someone first signs in. It checks the ID token's signature against the issuer's published keys (RS256, PS256 or ES256), and its issuer, audience, expiry and nonce. There are no passwords.

1. Register a web application with the identity provider. Its redirect URI is `<SPARK_PUBLIC_URL>/api/hosted/callback` and it asks for `openid email profile`.
2. Set `OIDC_ISSUER` to the issuer URL exactly as the provider's discovery document names it, and `OIDC_CLIENT_ID` and `OIDC_CLIENT_SECRET` to the client's values. Leave the secret empty for a public client.
3. List who may sign in:
   - `SPARK_ADMIN_EMAILS`, required: comma-separated email addresses that sign in as admins.
   - `SPARK_ALLOWED_EMAILS`, optional: email addresses or `@domain` entries that sign in as members.
   - Nobody else may sign in, and the ID token must carry `email` with `email_verified` true. Who may sign in is only as strong as the provider's email verification, so restrict the application to your team in the provider too.

### Microsoft Entra ID

Entra ID leaves `email_verified` out of its ID tokens, so by default it turns everyone away. `OIDC_ALLOW_MISSING_EMAIL_VERIFIED=true` treats a missing claim as verified; an explicit `email_verified: false` is still refused. It is off unless you set it.

The risk: with it on, Spark trusts the `email` claim as the provider sent it. Entra's `email` is the account's mail attribute, which Entra does not check the person owns. An app open to other tenants lets someone from another tenant arrive with any email they set, including one on your lists. Use it only with a single-tenant app and the tenant's own issuer (`https://login.microsoftonline.com/<tenant-id>/v2.0`), never `common` or `organizations`, and only if you trust whoever can change mail attributes in that tenant.

### Sessions

The email lists are checked again on every request. Removing someone from the lists ends all their sessions on their next request, and moving someone onto or off `SPARK_ADMIN_EMAILS` changes their role without a new sign-in. The lists are read from the environment at start, so restart the container after changing them; at start Spark also ends the sessions of anyone no longer on them. A session lasts up to 7 days, ends after 8 hours unused, and ends at **Sign out**. The page refreshes every 15 seconds while its window has focus, and each refresh counts as use, so a Spark Run window someone keeps focused stays signed in until the 7 days are up; a window without focus asks the server for nothing, so it idles out, and refreshes as soon as it has focus again. Its cookie is `HttpOnly`, `Secure` and `SameSite=Lax`, and only a hash of it is stored.

### Spark Outpost on a Mac

Someone on the lists can connect Spark Outpost on their Mac (**Settings → Hosted Spark**) and run chats here from it. The app opens `/api/hosted/app/authorize` in their default browser with a PKCE challenge and a loopback address (`http://127.0.0.1:<port>/hosted-spark/callback`, nothing else is accepted). After sign-in, the page names the computer and asks **Allow** or **Cancel**; Allow is a same-origin request with the session cookie. Spark then sends the browser back to the loopback address with a one-time code that works once, for 60 seconds, with the matching verifier and address, and only while the person is still on the lists. The app trades it for an app token (`POST /api/hosted/app/token`). A request that nobody answers ends after 10 minutes.

The app sends the token as `Authorization: Bearer`. It reaches only the signed-in routes, never a page, a sign-in route or the confirmation page. Only a SHA-256 hash is stored (`hosted_app_tokens`). A token ends after 30 days unused, after 90 days in any case, at the app's **Sign out** (`POST /api/hosted/app/sign-out`), and when the person leaves the email lists, like a session. Set `SPARK_NAME` to the name people see in the app and on the confirmation page; without it they see the host name.

### What a signed-in person sees

After sign-in the browser opens `SPARK_PUBLIC_URL` and gets the Spark Run page, admin or member, with their name, email and **Sign out** at the top. The image builds the web app and serves it from `WEB_ROOT`. On a hosted Spark the page shows Spark Run and nothing else; the server marks the page it serves as hosted, so the app never asks for the local app's routes. A row opens its details, since there is no chat to open there. When a session ends, the page goes to sign-in at its next request.

The routes a signed-in person reaches: the Spark Run page's routes, the run routes (see [Runs](#runs)), `GET /api/hosted/me` and `POST /api/hosted/sign-out`, plus the web app's files. Every other route answers 403 until a later phase opens it, and every route but `GET /api/health` and the two sign-in routes answers 401 without a session; a page or file request without a session goes to sign-in. Requests for another host, and writes from another origin, are refused. Terminal sessions, pairing and remote control, the Browser pane, Mac control, Voice and the Mac calendar stay on the Mac.

## Runs

A signed-in person can start a run from **New run**, read it, send a follow-up, stop it and answer its ordinary cards. This is the **in-container worker** mode: the agents run inside this same container, next to the API and the worker, not in a sandbox of their own.

### What you supply

- **An AI provider key: Claude, Z.ai or both.** An admin adds it after signing in, under **AI providers** in the web app (**Add key**, **Replace**, **Remove**). The field is write-only: the key goes to the server once, is stored in the encrypted secret file (`hosted:claude`, `hosted:zai`) and is never sent back, logged or audited. A change either is recorded as an audit entry (`hosted_audit`) naming who and which provider or does not happen, kept for `AUDIT_RETENTION_DAYS` (14 by default) like the run audit. You can also save a key from inside the running container; it is read from standard input, so it never appears in the process list or the shell history:

  ```sh
  docker compose -f infra/hosted/compose.yaml exec -T spark \
    node --import tsx /app/apps/server/src/hosted/set-secret.ts claude < claude-key.txt
  ```

  Use `zai` instead of `claude` for a Z.ai key. A key saved this way shows as set on the server, without who or when, even if an admin set the earlier one. Every change of a key, here or on the page, gives it a new random id (never derived from the key); a run's next turn sees the new id and reopens its agent session with resume, so it uses the new key. An Anthropic API key (`sk-ant-api…`) is passed to Claude Code as `ANTHROPIC_API_KEY`, a Claude Code token from `claude setup-token` (`sk-ant-oat…`) as `CLAUDE_CODE_OAUTH_TOKEN`. A Z.ai key runs Claude Code against Z.ai's Anthropic endpoint (`ANTHROPIC_BASE_URL`, `ANTHROPIC_AUTH_TOKEN`), as the Mac app does. Send an empty input to remove it. Until a key is saved, **New run** says the Spark has no AI provider key.

- **Repositories, optional.** `SPARK_REPOSITORIES` takes up to 20 comma-separated `https` git addresses with no login, port, query or `..` (for example `https://github.com/acme/app.git`). Anything else stops the start and names the setting. A run works on no repository or on one of these. Spark clones it into the `work` volume the first time someone picks it, once, and links it as a project; later runs reuse the clone.
- **A git token, optional; needed to publish.** Save it the same way with `set-secret.ts git`. Spark uses it to clone and fetch a private repository and to push a run's branch. It is sent only to that repository's host, as a header in git's environment, never in a command line, a URL, a remote, a log, an audit entry or anything the agent can read. To publish it needs write access to the repository's contents and, on GitHub, to its pull requests (a fine-grained token with **Contents: read and write** and **Pull requests: read and write** on the listed repositories, or the same from a GitHub App). Without it a run that should publish keeps its changes and says the Spark has no git token.

**New run** offers an **Agent**: each provider that has a key, with its models (Claude: Default, Opus, Sonnet, Haiku; Z.ai: GLM-5.3, GLM-5.3-Flash), Claude's default first. Only the chosen provider's key goes into that run's agent; the other is never in its environment. A run, or a follow-up, on a provider whose key was removed is refused with one line. Runs use Spark's defaults at **Automatic**. Claude runs in its default mode, Auto. A Z.ai run starts in **Accept edits**, since Auto isn't offered for a keyed endpoint and a run here is unattended: it changes files without asking, and its other cards wait on the run. The agent never pushes. Spark publishes for it. The run list and the run show which agent it used. Spark Outpost's cloud chats don't pick an agent yet: they run on Claude, or on Z.ai when only Z.ai has a key.

### Who sees what

An admin sees a section list headed by the Spark's name: **Runs** and **AI providers**. A member sees only **Runs**, with no section list, and is refused the provider routes (`GET /api/spark-run/providers`, `PUT` and `DELETE /api/spark-run/providers/:provider/key`, where `:provider` is `claude` or `zai`) with 403; without a session they answer 401.

### Publishing

**New run** asks **When it finishes**: **Open a pull request** (the default when a repository is picked) or **Keep changes on the server**. The person who started the run, or an admin, can change it on the open run; it applies from the next turn that ends.

When a turn on a repository changed files and the choice is **Open a pull request**, the server, not the agent:

1. Commits the checkout's files on the run's own `spark/*` branch, with the person who started the run as the author and Spark Outpost (`spark@spark-outpost.invalid`) as the committer. The message is the run's title.
2. Pushes only that commit to that branch (`<commit>:refs/heads/spark/…`), never with force. A refused push (a branch rule, a hook, a bad token) is shown as one line and nothing else changes.
3. On GitHub (github.com, or a GitHub Enterprise Server found through its `/api/v3/meta`), opens a pull request against the branch the run started from (the repository's default branch), or updates the open one the run already has. On any other host it pushes and says no pull request was opened.

The open run shows the result as a line (Published, Pushed or Not published) with the pull request as a link, and the run list shows its pull request. A turn that changed nothing publishes nothing. A second turn adds a commit to the same branch and pull request. Stopping the run while it publishes publishes nothing more. Each publish and each change of the choice is an audit entry (`spark/hosted_run`) naming who, the outcome, the branch, the commit and the pull request number, never the task or the diff.

What it leaves out:

- Files that look like secret files, files over 100 MB and Git LFS files stop the publish with a line naming them.
- Submodules are left as they are in the base commit. A folder with its own `.git` inside the checkout is committed as plain files without its `.git`. Symbolic links are committed as links, never as what they point to. `node_modules` folders and special files are skipped.
- The repository's own git hooks are never run.
- Spark doesn't follow up on the pull request (reviews, checks, merges), and the state shown is as of the last publish.

### What an agent can reach

The image adds a second account, `spark-agent`, and every agent process runs as it through `sudo` (`infra/hosted/sudoers` lets the `node` account start processes as `spark-agent` and nothing else). Spark passes the agent an allowlisted environment plus the run's provider key, never `DATABASE_URL`, `SECRET_FILE_KEY`, `OIDC_CLIENT_SECRET`, the git token, a session token or the launch token. As `spark-agent` it cannot read `/secrets`, `/data`, `/app/.local` or the API's and worker's process environments.

A run's checkout is the agent's own: it can add, change, rename and delete anything in it, top-level files and folders included. The checkout has no `.git` in it. Its git data lives in a folder only Spark can read, and the shared clones are private to Spark too, so the agent sees the files and none of the repository's history or settings. To publish, Spark copies the checkout through a stream the agent's own `tar` writes into a private folder, reads that stream as hostile (no paths outside the copy, no `.git`, never writing through a link) and runs its own git there with an explicit git folder and work tree, no system or user config, hooks and fsmonitor off and `https` the only protocol. Nothing the agent writes in its checkout can make Spark's git run a program or reach another repository.

What it can still reach: the network (Claude's web tools follow its mode), its own provider key, and every other run's folder, since all agents share one account. Treat everyone who can sign in as able to read every run's files and to spend the key.

### Not yet

- Following up on pull requests (reviews, checks, merging) and refreshing a pull request's state after it was opened.
- One account per run: every agent can read every other run's checkout.
- Attachments, providers other than Claude and Z.ai, and Terminal sessions.
- An agent session does not survive a container restart; the next message starts a new one.

## Start it

Generate the database password and the secret file key once and keep them somewhere safe. Losing the key makes the secret file unreadable; Spark never treats an unreadable file as empty and never overwrites it.

```sh
export SPARK_DB_PASSWORD="$(openssl rand -hex 24)"
export SPARK_SECRET_FILE_KEY="$(openssl rand -base64 32)"
export SPARK_PUBLIC_URL="https://spark.example.com"
export OIDC_ISSUER="https://login.example.com/realms/team"
export OIDC_CLIENT_ID="spark"
export OIDC_CLIENT_SECRET="..."
export SPARK_ADMIN_EMAILS="you@example.com"
export SPARK_ALLOWED_EMAILS="@example.com"
docker compose -f infra/hosted/compose.yaml up --build --wait
```

`--wait` returns once the API answers its health check inside the container. Stop it with `docker compose -f infra/hosted/compose.yaml down`; the `db`, `data`, `secrets` and `work` volumes are kept.

## Settings

- `SECRET_STORE=file`, `SECRET_FILE=/secrets/secrets.bin`, `SPARK_DATA_DIR=/data` and `WEB_ROOT=/app/apps/web/dist` are set in the image.
- `SPARK_AGENT_USER`, `SPARK_AGENT_HOME` and `SPARK_WORK_DIR` name the agents' account, its home and the `work` volume; they are set in the image and only together. Without them a hosted Spark starts no runs.
- `SPARK_HOSTED_TEST_AGENT=fake` with `AGENT_RUNTIME=fake` runs a fake agent for tests. Either alone stops the start.
- `SPARK_NAME` (up to 60 characters) is the name shown in Spark Outpost and on the app confirmation page; the host name when unset.
- `OIDC_ALLOW_MISSING_EMAIL_VERIFIED` is `false` unless set to `true`; see [Microsoft Entra ID](#microsoft-entra-id) for the risk.
- `SECRET_FILE_KEY` must be base64 of exactly 32 bytes; startup fails and names the setting, never the value, when it is missing or malformed.
- `DATABASE_URL` is built from `SPARK_DB_PASSWORD`, so use a URL-safe password such as the hex one above.
- `SPARK_PUBLIC_URL` must be an `https` origin with no path. The sign-in redirect is built from it alone, never from request headers.
- A missing or malformed sign-in setting stops the start and names the setting, never a value.

CI builds the image, starts it, checks that it refuses requests without a session, that the web app is in it, and the secret file across a restart in `.github/workflows/hosted.yml`.
