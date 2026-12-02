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
   - Nobody else may sign in, and the ID token must carry `email` with `email_verified` true. A provider that leaves `email_verified` out, as Microsoft Entra ID does by default, turns everyone away until it is configured to send it. Who may sign in is only as strong as the provider's email verification, so restrict the application to your team in the provider too.

The roles are recomputed at every sign-in, so removing someone from a list takes effect at their next sign-in. A session lasts up to 7 days, ends after 8 hours unused, and ends at **Sign out** (`POST /api/hosted/sign-out`). Its cookie is `HttpOnly`, `Secure` and `SameSite=Lax`, and only a hash of it is stored.

What a signed-in person reaches today, admin or member: the Spark Run page's routes, `GET /api/hosted/me` and sign-out. Every other route answers 403 until a later phase opens it, and every route but `GET /api/health` and the two sign-in routes answers 401 without a session. Requests for another host, and writes from another origin, are refused. Terminal sessions, pairing and remote control, the Browser pane, Mac control, Voice and the Mac calendar stay on the Mac.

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

- `SECRET_STORE=file`, `SECRET_FILE=/secrets/secrets.bin` and `SPARK_DATA_DIR=/data` are set in the image.
- `SECRET_FILE_KEY` must be base64 of exactly 32 bytes; startup fails and names the setting, never the value, when it is missing or malformed.
- `DATABASE_URL` is built from `SPARK_DB_PASSWORD`, so use a URL-safe password such as the hex one above.
- `SPARK_PUBLIC_URL` must be an `https` origin with no path. The sign-in redirect is built from it alone, never from request headers.
- A missing or malformed sign-in setting stops the start and names the setting, never a value.

CI builds the image, starts it, checks that it refuses requests without a session and checks the secret file across a restart in `.github/workflows/hosted.yml`.
