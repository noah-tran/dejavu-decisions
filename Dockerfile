# syntax=docker/dockerfile:1
FROM node:22-bookworm-slim AS builder

WORKDIR /app/mcp-server
COPY mcp-server/package.json mcp-server/package-lock.json ./
RUN npm ci
COPY mcp-server/tsconfig.json ./
COPY mcp-server/src ./src
RUN npm run build

FROM node:22-bookworm-slim AS runner

WORKDIR /app/mcp-server
ENV NODE_ENV=production
ENV DEJAVU_STORE_PATH=/data/decisions

COPY mcp-server/package.json mcp-server/package-lock.json ./
RUN npm ci --omit=dev && mkdir -p /data/decisions && chown -R node:node /app /data

COPY --from=builder --chown=node:node /app/mcp-server/dist ./dist
COPY --chown=node:node examples/decisions /data/decisions

USER node

ENTRYPOINT ["node", "/app/mcp-server/dist/index.js"]
