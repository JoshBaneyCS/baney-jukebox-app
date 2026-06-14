# syntax=docker/dockerfile:1
# Baney Family Jukebox — single image: Fastify backend serving the built React SPA.

# ---- Stage 1: build the SPA ----
FROM node:22-bookworm-slim AS web
WORKDIR /web
COPY web/package.json web/package-lock.json* ./
RUN npm install --no-audit --no-fund
COPY web/ ./
RUN npm run build

# ---- Stage 2: build the server (TypeScript -> dist) ----
FROM node:22-bookworm-slim AS server
WORKDIR /app
COPY package.json package-lock.json* tsconfig.json ./
RUN npm install --no-audit --no-fund
COPY server/ ./server/
RUN npm run build:server

# ---- Stage 3: runtime ----
FROM node:22-bookworm-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm install --omit=dev --no-audit --no-fund && npm cache clean --force
COPY --from=server /app/dist ./dist
COPY --from=web /web/dist ./web/dist
USER node
EXPOSE 8080
# Liveness/readiness handled by Kubernetes probes against /api/health and /api/ready.
CMD ["node", "dist/index.js"]
