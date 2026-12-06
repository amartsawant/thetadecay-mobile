# The app's server as one container, for Railway (amar, 6 Dec 2026) or any host that runs a
# Dockerfile. Build from the repo root: docker build -f apps/api/Dockerfile .
# On start it applies pending migrations (forward-only), then serves on $PORT.
FROM node:24-slim
ENV NODE_ENV=production
RUN corepack enable
WORKDIR /app

# Only what the server needs: the workspace files and the two packages it imports.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY packages/config/package.json packages/config/
COPY apps/api/package.json apps/api/
RUN pnpm install --frozen-lockfile --prod --filter "@optiq/api..."

COPY packages/shared packages/shared
COPY packages/config packages/config
COPY apps/api apps/api

USER node
WORKDIR /app/apps/api
CMD ["sh", "-c", "node --import tsx src/db/migrate.ts && API_PORT=${PORT:-4000} exec node --import tsx src/index.ts"]
