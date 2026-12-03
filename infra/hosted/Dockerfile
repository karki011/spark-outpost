FROM node:24-bookworm-slim AS deps
ENV ELECTRON_SKIP_BINARY_DOWNLOAD=1 CI=1
RUN apt-get update \
  && apt-get install --yes --no-install-recommends ca-certificates g++ git make python3 \
  && rm -rf /var/lib/apt/lists/*
RUN corepack enable
WORKDIR /app
COPY . .
RUN pnpm --filter @spark-outpost/server... install --frozen-lockfile

FROM deps AS web
RUN pnpm --filter @spark-outpost/web... install --frozen-lockfile \
  && pnpm --filter @spark-outpost/web build

FROM node:24-bookworm-slim
RUN apt-get update \
  && apt-get install --yes --no-install-recommends ca-certificates git libdbus-1-3 lsof procps \
  && rm -rf /var/lib/apt/lists/*
ENV SHELL=/bin/bash \
  SPARK_DATA_DIR=/data \
  SECRET_STORE=file \
  SECRET_FILE=/secrets/secrets.bin \
  WEB_ROOT=/app/apps/web/dist
COPY --from=deps /app /app
COPY --from=web /app/apps/web/dist /app/apps/web/dist
RUN mkdir -p /data /secrets /app/.local \
  && chown node:node /data /secrets /app/.local \
  && chmod 700 /data /secrets /app/.local
USER node
WORKDIR /app/apps/server
HEALTHCHECK --interval=5s --timeout=5s --start-period=180s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:4318/api/health',{headers:{'x-spark-token':require('node:fs').readFileSync('/app/.local/api-token','utf8')}}).then((r)=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["bash", "/app/infra/hosted/start.sh"]
