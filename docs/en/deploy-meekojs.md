---
source-hash: 58603f0c3903a304facac83bbdadf6000175f5ae9ea3b63b92f538bf3f474faa
---

# Deploy meekojs.com on voidcat-local

Runbook for the Meeko sites on `voidcat-local`: Docker Compose with Caddy as the proxy, behind the `voidcat-local` Cloudflare tunnel. The infrastructure (compose, proxy, deploy, rollback and backup scripts) lives in the private `voidcat-infra` repository, cloned at `/opt/voidcat` on the host; this document covers only what is specific to Meeko. Every push to `main` runs the content release and deploys the three public sites; whoever publishes to that branch authorizes the change in production. Secrets are never written in this document, the console or logs: they come from the host's root-owned files or from Woodpecker secrets.

| Domain                  | App              | Package             | Image (`<registry>/meekojs/…`) | Compose service |
| ----------------------- | ---------------- | ------------------- | ------------------------------ | --------------- |
| `meekojs.com`           | `apps/meeko`     | `meeko-site`        | `meeko`                        | `site`          |
| `www.meekojs.com`       | `apps/meeko`     | —                   | — (301 to `meekojs.com`)       | `site`          |
| `ui.meekojs.com`        | `apps/ui`        | `meeko-ui-site`     | `ui`                           | `ui`            |
| `i18n.meekojs.com`      | `apps/i18n`      | `meeko-i18n-site`   | `i18n`                         | `i18n`          |
| `dashboard.meekojs.com` | `apps/dashboard` | `meeko-dashboard`   | `dashboard`                    | `dashboard`     |
| `meeko.diegootayza.com` | static site      | —                   | `local/meekojs-legacy`         | `legacy`        |
| —                       | release          | `deploy/release.sh` | `content`                      | (one execution) |

`<registry>` is the value of the `registry_host` secret.

## How it fits together

```text
browser ─TLS─ Cloudflare ── tunnel voidcat-local (cloudflared) ── http://localhost:80 (Caddy, voidcat-edge network)
                                                                     └─ Host → service :3000 (compose project meekojs)
                                                                                └─ db: PostgreSQL 17 (internal meekojs_backend network, no port)
```

- **Images** (`deploy/Dockerfile`, a single file with one target per image):
  - `web` (`--build-arg APP=meeko|ui|i18n`): the `meeko build` output and the app's production dependencies (`pnpm deploy --prod`), on `node:24-bookworm-slim`, user `node`, `meeko start`, port 3000 and `HEALTHCHECK` against `/healthz`. About 475 MB.
  - `content`: the entire monorepo, because `docs:import` and `docs:sync` render with Vite from `docs/**`, package code (JSDoc), taxonomy and `apps/*/app/utils/navigation.ts`. Its `CMD` is `deploy/release.sh`.
  - `dashboard`: `content` plus the dashboard build. Its jobs (import, publish, health and preview) are child processes that load `meeko-docs-content` with Vite over the same tree, so the image needs the repository and the development dependencies. It does not include `.git`: the history of a file used to resolve a revision conflict (`findGitVersion`) is not available, and the detail compares only Git with the revision.
- **Health**: `GET /healthz` answers `200` with `{"status":"ok","database":"up|down|unconfigured"}` and `Cache-Control: no-store` while the process is serving (`meeko-docs-content/liveness`). The database does not decide health, because the sites degrade without it; the state travels in the body. At most one `SELECT 1` query every 5 s, in a one-connection pool with a 2 s limit.
- **Compose**: `projects/meekojs/compose.yaml` in `voidcat-infra`. Non-secret variables are in the compose file; secrets are in `/opt/voidcat/projects/meekojs/.env` (base) and `dashboard.env` (administrator), root-owned and outside git.
- **Release**: three variables pin the images: `APP_TAG` (`site`, `ui`, `i18n`), `DASHBOARD_TAG` and `LEGACY_TAG`. The current release and the history are in `/var/lib/voidcat/meekojs/`.
- **CI/CD**: `.woodpecker/web.yml`. A push to `main` runs gates and builds the images with the commit SHA in parallel. Only if both pass does it run the content release (`deploy/ci-release.sh`) and the deploy (`deploy/ci-deploy.sh`, which calls `/opt/voidcat/scripts/deploy.sh`). A **manual** pipeline on `main` with `MEEKOJS_DEPLOY=true` lets you repeat the deployment or choose `MEEKOJS_TARGETS`. GitHub Actions (`.github/workflows/ci.yml`) remains the full verification of the framework and npm; Woodpecker delivers the sites because it needs the Docker socket, the registry, the `meekojs_backend` network and the host scripts.

## Variables per app

The images already set `NODE_ENV=production`, `MEEKO_HOST=0.0.0.0` and `MEEKO_PORT=3000`.

### `apps/meeko` (meekojs.com)

| Variable                | Value                                        | Notes                                                                     |
| ----------------------- | -------------------------------------------- | ------------------------------------------------------------------------- |
| `DATABASE_URL`          | `postgresql://meekojs_app:…@db:5432/meekojs` | App role (DML only). Secret, in `.env`.                                   |
| `MEEKO_PUBLIC_ORIGIN`   | `https://meekojs.com`                        | Metrics POSTs compare `Origin` against it.                                |
| `SITE_CANONICAL_ORIGIN` | `https://meekojs.com`                        | Enables the `301` from `www.meekojs.com`. An invalid value stops startup. |
| `MEEKO_TRUST_PROXY`     | `cloudflare`                                 | See “Client IP”. Reads `CF-Connecting-IP` (Meeko 1.8).                    |
| `DOCS_METRICS`          | unset                                        | `off` disables views, searches and “Was this helpful?”.                   |

### `apps/ui` and `apps/i18n`

| Variable              | Value                                                 | Notes                                           |
| --------------------- | ----------------------------------------------------- | ----------------------------------------------- |
| `DATABASE_URL`        | the same as `apps/meeko`                              | Optional: without it, no moderation or metrics. |
| `MEEKO_PUBLIC_ORIGIN` | `https://ui.meekojs.com` / `https://i18n.meekojs.com` |                                                 |
| `MEEKO_TRUST_PROXY`   | same as `apps/meeko`                                  |                                                 |
| `DOCS_METRICS`        | unset                                                 |                                                 |

### `apps/dashboard`

| Variable                                                                           | Value                           | Notes                                                                                               |
| ---------------------------------------------------------------------------------- | ------------------------------- | --------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                                                                     | the `meekojs_app` one           | Sessions live in the same database (migrations 005, 007 and 008).                                   |
| `ADMIN_USERNAME`, `ADMIN_PASSWORD_HASH`                                            | `dashboard.env`                 | The hash comes from `pnpm -F meeko-dashboard exec meeko auth hash`. It will not start without them. |
| `MEEKO_PUBLIC_ORIGIN`                                                              | `https://dashboard.meekojs.com` |                                                                                                     |
| `DASHBOARD_ALLOWED_HOSTS`                                                          | `dashboard.meekojs.com`         | Every other host answers `421`.                                                                     |
| `MEEKO_TRUST_PROXY`                                                                | same as the sites               | Per-IP login limits depend on it.                                                                   |
| `DASHBOARD_SESSION_TTL`, `DASHBOARD_SESSION_IDLE`, `DASHBOARD_SESSION_SAMESITE`    | default `12h`, `30m`, `Strict`  | See `apps/dashboard/.env.example`.                                                                  |
| `DASHBOARD_LOGIN_IP_LIMIT`, `DASHBOARD_LOGIN_USER_LIMIT`, `DASHBOARD_LOGIN_WINDOW` | default `20`, `5`, `15m`        |                                                                                                     |

The host's `.env` uses single quotes around `ADMIN_PASSWORD_HASH`, because the hash contains `$`.

### Woodpecker secrets (repo `meekojs/meeko`)

| Secret                                                    | Source                                                                                               |
| --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `registry_host`, `registry_username`, `registry_password` | Those of the Woodpecker registry on the host.                                                        |
| `meekojs_database_url`                                    | **Owner** URL (`POSTGRES_*` from `.env`) with host `db`, for migrations. `push` and `manual` events. |

The repository is marked _trusted_ for volumes: the `images`, `release` and `deploy` steps mount the Docker socket, and `deploy` also mounts `/opt/voidcat` (read-only), `/var/lib/voidcat` and `/etc/voidcat/docker` (read-only: the credentials the server uses to pull images, so `deploy` does not receive the registry ones).

To change a secret, from the host and without printing its value (`<WOODPECKER_URL>` is Woodpecker's base URL; `<repo-id>`, the repository id):

```sh
ssh voidcat-local 'T=$(sudo cat /srv/development/shared-services/secrets/woodpecker_api_token); jq -n --arg v "<valor leído de un archivo>" "{name:\"<secreto>\", value:\$v, events:[\"push\",\"manual\"], images:[]}" | curl -fsS -X PATCH -H "Authorization: Bearer $T" -H "Content-Type: application/json" --data-binary @- <WOODPECKER_URL>/api/repos/<repo-id>/secrets/<secreto> | jq .name; unset T'
```

## Client IP

The chain is Cloudflare → cloudflared → Caddy → app, all on the host or on private Docker networks. Caddy trusts the headers from private ranges and forwards `X-Forwarded-For` and `CF-Connecting-IP`. `MEEKO_TRUST_PROXY=cloudflare` reads the reader's IP from `CF-Connecting-IP`, but only if the connection and every `X-Forwarded-For` hop come from trusted networks (`MEEKO_TRUSTED_PROXIES`; by default loopback, RFC 1918 and `fc00::/7`). Caddy only listens on `127.0.0.1`, so nobody reaches it without going through the tunnel. See [Cloudflare Tunnel and Traefik](framework.md#cloudflare-tunnel-and-traefik): the reasoning holds equally with Caddy.

Without this, every request would carry cloudflared's IP and the per-client `rateLimit`s (120 views per minute, 30 searches per minute, 10 “Was this helpful?” answers every 10 minutes and, in the dashboard, the per-IP login) would be global limits.

## Automatic deployment and manual execution

- A push to `main` runs gates, images, the content release and the deploy of `meeko`, `ui` and `i18n` (the three share `APP_TAG`, so they are deployed together). It does not publish the dashboard.
- To repeat or narrow the deployment without a push: a manual Woodpecker pipeline on `main` with `MEEKOJS_DEPLOY=true` and, if applicable, `MEEKOJS_TARGETS`.

`deploy.sh` pins the new release, pulls any missing images, recreates the containers with `docker compose up --wait` and checks the public URLs through Caddy. Caddy holds requests while the new container starts (no errors in the measurement). If a container does not become `healthy` or a URL fails, it rolls back to the previous release on its own and the step turns red.

Launch it from the Woodpecker UI (**Run pipeline**, branch `main`, variable `MEEKOJS_DEPLOY=true`) or through the API:

```sh
ssh voidcat-local 'T=$(sudo cat /srv/development/shared-services/secrets/woodpecker_api_token); curl -fsS -X POST -H "Authorization: Bearer $T" -H "Content-Type: application/json" -d "{\"branch\":\"main\",\"variables\":{\"MEEKOJS_DEPLOY\":\"true\",\"MEEKOJS_TARGETS\":\"meeko ui i18n\"}}" <WOODPECKER_URL>/api/repos/<repo-id>/pipelines | jq "{number, status}"; unset T'
```

**Verification**: the `release` and `deploy` steps green, and on the host the release and the state of each service:

```sh
ssh voidcat-local 'sudo /opt/voidcat/scripts/status.sh meekojs'
ssh voidcat-local 'sudo /opt/voidcat/scripts/compose.sh meekojs logs --since 10m site ui i18n 2>&1 | grep -iE "error|\[docs-|\[healthz\]" | tail -20'
```

## Release: migrate, import and sync

- The `release` step runs on pushes to `main` and in a manual pipeline with `MEEKOJS_DEPLOY=true`. A direct run against the production database requires confirmation.

`deploy/release.sh` applies `db:migrate` → `docs:import` → `docs:sync`, each with a 15 min limit. It is idempotent: it does not repeat migrations, the import does not touch revisions and the new snapshot is only activated if the render finishes. It runs before the deploy because migrations are additive and the running sites keep working with them.

By hand, with the commit's `content` image and the owner URL built on the host from the `.env`, without printing it:

```sh
ssh voidcat-local 'sudo sh -c ". /opt/voidcat/projects/meekojs/.env; export DATABASE_URL=postgres://\$POSTGRES_USER:\$POSTGRES_PASSWORD@db:5432/\$POSTGRES_DB; docker run --rm --network meekojs_backend --memory 3g -e DATABASE_URL <REGISTRY>/meekojs/content:<sha>"'
```

To list or activate snapshots, the same command with `node apps/meeko/scripts/snapshots.mjs list` (or `activate <id>`) at the end.

**Verification**: the output ends in `[release] done`, with `Documentation schema is ready|up to date`, `Imported documentation sources: …` and `Published N documentation records as snapshot <id>`.

## Checking each domain

Read-only; no confirmation required.

```sh
# Salud y base
for h in meekojs.com ui.meekojs.com i18n.meekojs.com; do printf '%s ' "$h"; curl -fsS "https://$h/healthz"; echo; done

# www → apex con 301, misma ruta y query
curl -sI 'https://www.meekojs.com/docs?x=1' | grep -iE '^(HTTP|location)'   # 301, location: https://meekojs.com/docs?x=1

# CSP y cabeceras
curl -sI https://meekojs.com/ | grep -iE '^(content-security-policy|x-content-type-options|referrer-policy|permissions-policy)'

# Compresión: Caddy comprime (zstd o gzip) y Cloudflare puede recomprimir con br
curl -s -o /dev/null -D - -H 'accept-encoding: br, gzip' https://meekojs.com/docs/framework | grep -i '^content-encoding'

# Páginas, sitemap, robots, llms y búsqueda
for p in / /docs /docs/reference /sitemap.xml /robots.txt /llms.txt '/api/docs/search?q=signal'; do printf '%s %s\n' "$(curl -s -o /dev/null -w '%{http_code}' "https://meekojs.com$p")" "$p"; done
curl -s https://meekojs.com/sitemap.xml | grep -c '<loc>https://meekojs.com/'

# UI e i18n
for u in https://ui.meekojs.com/ https://ui.meekojs.com/components/button https://i18n.meekojs.com/ https://i18n.meekojs.com/plurals; do printf '%s %s\n' "$(curl -s -o /dev/null -w '%{http_code}' "$u")" "$u"; done

# Dashboard: salud y redirección al login
curl -fsS https://dashboard.meekojs.com/healthz
curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' https://dashboard.meekojs.com/   # 302 a /login
```

Expected: `{"status":"ok","database":"up"}` on all three; `301` with the exact `location`; the CSP from `apps/meeko/meeko.config.ts` (`default-src 'self'`, `frame-ancestors 'none'`…) with `nosniff` and `strict-origin-when-cross-origin`; `200` on every route; the sitemap with `https://meekojs.com/` URLs. In the browser: navigate the documentation, search for `signal` in the dialog and answer “Was this helpful?” on a page (a `204`/thank-you, not a `403`).

## Rollback

- [ ] **Confirm with the user**: any manual rollback in production. The automatic one after a failed deploy does not need it.

- **Images**: go back to the last good release before it in the history. Migrations are additive, so an earlier image works with the new schema; check the CHANGELOG if a migration were not.

  ```sh
  ssh voidcat-local 'sudo /opt/voidcat/scripts/rollback.sh meekojs'
  ```

  For a specific release: `sudo /opt/voidcat/scripts/deploy.sh meekojs APP_TAG=<sha>`.

- **Content**: return to the previous snapshot without a redeploy, with `snapshots.mjs activate <id>` (see “Release”; it is the same operation as the dashboard button).
- **Database**: daily restic backup (`/opt/voidcat/scripts/backup.sh`) and weekly restore test. Restore in production (`restore.sh meekojs --live --confirm=meekojs`) only with explicit authorization, after identifying the backup.

After any rollback, repeat the domain checks and note which revision stayed active.

## The dashboard

The dashboard is in production but outside the automatic deployment: a push to `main` neither builds nor deploys its image, and `deploy/ci-common.sh` rejects the target without `MEEKOJS_DASHBOARD_READY=true`. When it changes, launch the manual pipeline with `MEEKOJS_DEPLOY=true`, `MEEKOJS_TARGETS="meeko ui i18n dashboard"` (or just `dashboard`) and `MEEKOJS_DASHBOARD_READY=true`. The `release` step applies any pending migrations first.

To change the administrator account: `pnpm -F meeko-dashboard exec meeko auth hash` locally (it asks for the password without showing it), edit `ADMIN_USERNAME` and `ADMIN_PASSWORD_HASH` in `/opt/voidcat/projects/meekojs/dashboard.env` on the host without pasting them in the chat, and recreate the service with `sudo /opt/voidcat/scripts/deploy.sh meekojs DASHBOARD_TAG=<tag actual>`.

**Verification**: `/healthz` answers, `/` redirects to `/login`, a login with a wrong password fails and the sixth attempt per user is rejected by the limit, a `Host` other than `dashboard.meekojs.com` gets `421`, responses carry `X-Robots-Tag: noindex, nofollow`, and publishing a snapshot from “Snapshots” finishes and shows up on `meekojs.com`.

## Local verification of the images

In your machine's Docker, without a database (the sites degrade and `/healthz` says `database: unconfigured`):

```sh
docker build -f deploy/Dockerfile --target web --build-arg APP=meeko -t meekojs-test/meeko:local .
docker run -d --name meekojs-test-meeko meekojs-test/meeko:local
docker exec meekojs-test-meeko node -e "fetch('http://127.0.0.1:3000/healthz').then(async (r) => console.log(r.status, await r.text()))"
docker rm -f meekojs-test-meeko && docker image rm meekojs-test/meeko:local
```
