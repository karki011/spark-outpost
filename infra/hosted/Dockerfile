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
  && apt-get install --yes --no-install-recommends ca-certificates git libdbus-1-3 lsof procps sudo \
  && rm -rf /var/lib/apt/lists/*
ENV SHELL=/bin/bash \
  SPARK_DATA_DIR=/data \
  SECRET_STORE=file \
  SECRET_FILE=/secrets/secrets.bin \
  WEB_ROOT=/app/apps/web/dist \
  SPARK_AGENT_USER=spark-agent \
  SPARK_AGENT_HOME=/home/spark-agent \
  SPARK_WORK_DIR=/work \
  TMPDIR=/work/tmp
COPY --from=docker:28-cli@sha256:625d9431a9f54c5a2bc90f24f0e1c3d55b1349fd857dd85035f98c2c9acbdd4d \
  /usr/local/bin/docker /usr/local/bin/docker
COPY --from=deps /app /app
COPY --from=web /app/apps/web/dist /app/apps/web/dist
COPY infra/hosted/sudoers /etc/sudoers.d/spark-agent
RUN groupadd --system spark-work \
  && useradd --system --gid spark-work --create-home --home-dir /home/spark-agent \
    --shell /bin/bash spark-agent \
  && usermod --append --groups spark-work node \
  && chmod 700 /home/spark-agent \
  && chmod 440 /etc/sudoers.d/spark-agent \
  && visudo --check --quiet \
  && printf '[safe]\n\tdirectory = *\n' > /home/spark-agent/.gitconfig \
  && chown spark-agent:spark-work /home/spark-agent/.gitconfig \
  && claude="$(ls /app/node_modules/.pnpm/@anthropic-ai+claude-agent-sdk-linux-*/node_modules/@anthropic-ai/*/claude | grep -v musl | head -n 1)" \
  && test -x "$claude" \
  && ln -s "$claude" /usr/local/bin/claude \
  && mkdir -p /data /secrets /app/.local /work/tmp \
  && chown node:node /data /secrets /app/.local \
  && chmod 700 /data /secrets /app/.local \
  && chown node:spark-work /work /work/tmp \
  && chmod 2750 /work \
  && chmod 3770 /work/tmp
USER node
WORKDIR /app/apps/server
HEALTHCHECK --interval=5s --timeout=5s --start-period=180s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:4318/api/health',{headers:{'x-spark-token':require('node:fs').readFileSync('/app/.local/api-token','utf8')}}).then((r)=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["bash", "/app/infra/hosted/start.sh"]
