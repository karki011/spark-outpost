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

### What a signed-in person sees

After sign-in the browser opens `SPARK_PUBLIC_URL` and gets the Spark Run page, admin or member, with their name, email and **Sign out** at the top. The image builds the web app and serves it from `WEB_ROOT`. On a hosted Spark the page shows Spark Run and nothing else; the server marks the page it serves as hosted, so the app never asks for the local app's routes. A row opens its details, since there is no chat to open there. When a session ends, the page goes to sign-in at its next request.

The routes a signed-in person reaches: the Spark Run page's routes, `GET /api/hosted/me` and `POST /api/hosted/sign-out`, plus the web app's files. Every other route answers 403 until a later phase opens it, and every route but `GET /api/health` and the two sign-in routes answers 401 without a session; a page or file request without a session goes to sign-in. Requests for another host, and writes from another origin, are refused. Terminal sessions, pairing and remote control, the Browser pane, Mac control, Voice and the Mac calendar stay on the Mac.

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

`--wait` returns once the API answers its health check inside the container. Stop it with `docker compose -f infra/hosted/compose.yaml down`; the `db`, `data` and `secrets` volumes are kept.

## Settings

- `SECRET_STORE=file`, `SECRET_FILE=/secrets/secrets.bin`, `SPARK_DATA_DIR=/data` and `WEB_ROOT=/app/apps/web/dist` are set in the image.
- `OIDC_ALLOW_MISSING_EMAIL_VERIFIED` is `false` unless set to `true`; see [Microsoft Entra ID](#microsoft-entra-id) for the risk.
- `SECRET_FILE_KEY` must be base64 of exactly 32 bytes; startup fails and names the setting, never the value, when it is missing or malformed.
- `DATABASE_URL` is built from `SPARK_DB_PASSWORD`, so use a URL-safe password such as the hex one above.
- `SPARK_PUBLIC_URL` must be an `https` origin with no path. The sign-in redirect is built from it alone, never from request headers.
- A missing or malformed sign-in setting stops the start and names the setting, never a value.

CI builds the image, starts it, checks that it refuses requests without a session, that the web app is in it, and the secret file across a restart in `.github/workflows/hosted.yml`.
