# Baney Family Jukebox 🎆

A self-hosted, Spotify-powered **event jukebox**. Guests join the party Wi-Fi and
request songs from their phones — **no Spotify account needed**. The backend uses
a single **host/admin Spotify account** (server-side refresh token) to search and
add approved songs to the queue. Admins moderate requests behind **Keycloak OIDC**
+ an admin-subnet guard.

Built for the **Baney Family 60th Annual 4th of July**, but fully **rebrandable**
for future events via config (`EVENT_NAME` / `EVENT_FULL_NAME`) and CSS theme
tokens (`web/src/styles/theme.css`).

> This is the application source repo (`baney-jukebox-app`). Deployment lives in
> [`baney-jukebox-cicd`](https://github.com/JoshBaneyCS/baney-jukebox-cicd) (Helm
> chart + SealedSecrets) and is wired into ArgoCD via the `codebase` repo.

---

## Architecture

- **One container.** A **Fastify** (Node 20+/TypeScript) backend serves the REST
  API **and** the built **React + Vite** SPA as static files.
- **PostgreSQL** stores requests, votes, and the lock state. Migrations run on
  boot (guarded by a Postgres advisory lock).
- **Spotify**: the server holds the host account's refresh token, mints/refreshes
  access tokens, searches, and adds approved tracks to the active device's queue
  (falling back to a playlist when there's no active device).
- **Admin auth**: Keycloak OIDC (Authorization Code flow) **plus** a source-IP /
  subnet guard. Both are required — defence in depth (the firewall is the primary
  control; see the cicd runbook).

```
server/            Fastify backend (TypeScript)
  config.ts        validated env (fails loud if required values missing)
  db/              pg pool + run-on-boot SQL migrations
  net/ip.ts        trusted-proxy-aware client IP + CIDR matching (unit tested)
  middleware/      request context, requireAdmin, TOS gate
  spotify/         token manager + search/queue/playback/fallback
  auth/oidc.ts     Keycloak discovery + code exchange + admin claim check
  routes/          health, public (guest), admin, auth
  services/        requests, votes, settings
web/               React + Vite SPA (Landing, Rules, Nickname, Search, Queue, Admin, TV)
scripts/           get-spotify-refresh-token.ts (one-time token minting)
test/              vitest (IP/spoof, Spotify mapping, OIDC admin claim)
```

### Endpoints
`GET /api/health`, `GET /api/ready`, `GET /api/config`, `GET /api/session`,
`POST /api/tos/accept`, `POST /api/session/nickname`, `GET /api/spotify/search?q=`,
`GET /api/queue`, `GET /api/playback/current`, `POST /api/requests`,
`POST /api/requests/:id/upvote`. Admin (subnet + OIDC): `GET /api/admin/me`,
`GET /api/admin/requests`, `POST /api/admin/requests/:id/{approve,reject}`,
`POST /api/admin/queue/add`, `POST /api/admin/playback/skip`,
`POST /api/admin/{lock,unlock}`, `POST /api/admin/queue/clear`. Auth:
`GET /auth/{login,callback,logout}`.

---

## Quick start (local)

### Option A — Docker Compose (closest to production)
```bash
cp .env.example .env          # fill in Spotify creds; set DEV_ADMIN_BYPASS=true for local admin
docker compose up --build
open http://localhost:8080
```

### Option B — npm (hot reload)
```bash
npm install
npm --prefix web install
# Start Postgres however you like, e.g.:
docker run -d --name bfj-pg -p 5432:5432 \
  -e POSTGRES_USER=jukebox -e POSTGRES_PASSWORD=jukebox -e POSTGRES_DB=jukebox postgres:16-alpine
cp .env.example .env           # DATABASE_URL already points at localhost:5432
npm run dev                    # Fastify :8080 + Vite :5173 (proxies /api, /auth)
```
Open the Vite dev server at <http://localhost:5173>. Set `DEV_ADMIN_BYPASS=true`
in `.env` to use `/admin` without Keycloak.

---

## Configuration

All config is environment-driven. See [`.env.example`](.env.example) for the full
list. In Kubernetes, non-secret values come from a ConfigMap and secrets from two
SealedSecrets (`baney-family-jukebox-secrets`, `baney-family-jukebox-postgres-secrets`).

| Group | Keys |
|---|---|
| Event/branding | `EVENT_NAME`, `EVENT_FULL_NAME` |
| Domains | `GUEST_DOMAIN`, `PUBLIC_DOMAIN`, `ADMIN_DOMAIN` |
| Network | `GUEST_SUBNETS`, `ADMIN_SUBNETS`, `TRUSTED_PROXY_SUBNETS` |
| Behaviour | `ALLOW_EXPLICIT`, `REQUIRE_MUSIC_TOS`, `DEV_ADMIN_BYPASS` |
| Database | `DATABASE_URL` |
| Spotify (secret) | `SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET`, `SPOTIFY_REFRESH_TOKEN`, `SPOTIFY_REDIRECT_URI`, `SPOTIFY_MARKET`, `SPOTIFY_DEVICE_ID?`, `SPOTIFY_FALLBACK_PLAYLIST_ID?` |
| Keycloak OIDC | `OIDC_ISSUER_URL`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`, `OIDC_ADMIN_GROUP`, `OIDC_REDIRECT_URI` |
| Session | `SESSION_SECRET` (≥32 chars; `openssl rand -hex 32`) |

---

## Spotify setup

1. Create an app at <https://developer.spotify.com/dashboard>; note the **Client
   ID/Secret**. The host account should be **Spotify Premium** (queue control).
2. Add a Redirect URI to the app, e.g. `http://127.0.0.1:8888/callback`.
3. Mint a refresh token (log in as the **host** account when prompted):
   ```bash
   export SPOTIFY_CLIENT_ID=... SPOTIFY_CLIENT_SECRET=...
   export SPOTIFY_REDIRECT_URI=http://127.0.0.1:8888/callback
   npx tsx scripts/get-spotify-refresh-token.ts
   ```
4. Store the printed `SPOTIFY_REFRESH_TOKEN` as a SealedSecret (see the cicd repo).
   On event day, start playback once on the target device so the queue API has an
   active device (or set `SPOTIFY_DEVICE_ID`). A `SPOTIFY_FALLBACK_PLAYLIST_ID`
   makes approvals resilient when no device is active.

## Keycloak setup (admin auth)

In realm `baneynet` (issuer `https://auth.baneynet.net/realms/baneynet`):
1. Create a **confidential** client `baney-family-jukebox` (standard flow on).
2. Valid redirect URI: `https://music-admin.apps.baneynet.net/auth/callback`
   (and `http://localhost:8080/auth/callback` for local testing).
3. Create a group or realm role named `jukebox-admins` (matches `OIDC_ADMIN_GROUP`)
   and add a **Group Membership** / role mapper to the client scope so it appears
   in the token. Add your admin users to it.
4. Put the client secret in the `OIDC_CLIENT_SECRET` SealedSecret key.

---

## Build & test
```bash
npm run build       # builds the SPA (web/dist) then the server (dist/)
npm test            # vitest: IP/spoof-prevention, Spotify mapping, OIDC admin claim
npm run typecheck   # tsc --noEmit (server)
```

## Security notes
- Guests never authenticate with Spotify and never receive Spotify tokens.
- Spotify/OIDC/session secrets are **server-side only**; never logged (auth +
  cookie headers are redacted).
- Admin requires **both** an admin subnet **and** a valid Keycloak session with
  the admin group/role. Source-IP is defence in depth, not the only control.
- Requests are rate-limited per client IP; duplicate tracks are suppressed;
  explicit tracks are filtered when `ALLOW_EXPLICIT=false`.
- No real secrets are committed. `.env` and `plain-secrets.env` are gitignored.
