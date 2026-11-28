# syntax=docker/dockerfile:1.7

# Stage 1: Build TypeScript core & embedded MCP App
FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json tsconfig.json ./
RUN npm ci

COPY src ./src
COPY scripts ./scripts
COPY public ./public
RUN npm run build

# Stage 2: Minimal hardened runtime image (non-root)
FROM node:22-alpine AS runtime
WORKDIR /app

LABEL org.opencontainers.image.title="ITV Code Gate (itv-calidad)" \
      org.opencontainers.image.description="100% local, zero-account 7-station pre-push quality & security gate (CLI + MCP Server)" \
      org.opencontainers.image.source="https://github.com/20Luisma/itv-calidad" \
      org.opencontainers.image.url="https://github.com/20Luisma/itv-calidad" \
      org.opencontainers.image.licenses="MIT"

RUN apk add --no-cache git \
    && git config --system --add safe.directory '*'

ENV NODE_ENV=production

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/public ./public
COPY LICENSE README.md README.en.md SECURITY.md ./

RUN chown -R node:node /app
USER node

ENTRYPOINT ["node", "/app/dist/interfaces/cli/index.js"]
CMD ["/repo", "--fast"]
