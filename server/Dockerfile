# Etapa 1: Build TypeScript del monorepo
FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json ./
COPY server/package.json ./server/package.json
COPY tools/package.json ./tools/package.json

RUN npm ci

COPY server ./server
COPY docs ./docs
COPY tools ./tools

RUN npm run typecheck && npm run build && npm run validate:schemas

# Etapa 2: Runtime mínimo de producción
FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000

COPY package.json package-lock.json ./
COPY server/package.json ./server/package.json
COPY tools/package.json ./tools/package.json

RUN npm ci --omit=dev --workspace=@olympus/server

COPY --from=builder /app/server/dist ./server/dist
COPY --from=builder /app/server/db/init ./server/db/init
COPY --from=builder /app/docs/data ./docs/data

USER node
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD sh -c 'wget -qO- "http://127.0.0.1:${PORT:-3000}/health" || exit 1'

CMD ["node", "server/dist/bootstrap.js"]
