---
source-hash: 68106fed41c948919612d26485272b1f43a21c40277cb410ee2564f43f5bbdca
---

# Deploy meekojs.com on voidcat-local

Runbook for the Meeko sites on `voidcat-local`: Docker Compose with Caddy as the proxy, behind the `voidcat-local` Cloudflare tunnel. The infrastructure (compose, proxy, deploy, rollback and backup scripts) lives in the private `voidcat-infra` repository, cloned at `/opt/voidcat` on the host; this document covers only what is specific to Meeko. Every push to `main` runs the content release and deploys the three public sites; whoever publishes to that branch authorizes the production change. Secrets are never written in this document, the console or the logs: they come from root-owned files on the host or from Woodpecker secrets.

| Domain                  | App              | Package             | Image (`<registry>/meekojs/…`) | Compose service |
| ----------------------- | ---------------- | ------------------- | ------------------------------ | --------------- |
| `meekojs.com`           | `apps/meeko`     | `meeko-site`        | `meeko`                        | `site`          |
| `www.meekojs.com`       | `apps/meeko`     | —                   | — (301 to `meekojs.com`)       | `site`          |
| `ui.meekojs.com`        | `apps/ui`        | `meeko-ui-site`     | `ui`                           | `ui`            |
| `i18n.meekojs.com`      | `apps/i18n`      | `meeko-i18n-site`   | `i18n`                         | `i18n`          |
| `dashboard.meekojs.com` | `apps/dashboard` | `meeko-dashboard`   | `dashboard`                    | `dashboard`     |
| `meeko.diegootayza.com` | static site      | —                   | `local/meekojs-legacy`         | `legacy`        |
| —                       | release          | `deploy/release.sh` | `content`                      | (one-off run)   |

`<registry>` is the value of the `registry_host` secret.

## How it fits together

```text
browser ─TLS─ Cloudflare ── voidcat-local tunnel (cloudflared) ── http://localhost:80 (Caddy, voidcat-edge network)
                                                                   └─ Host → service :3000 (meekojs compose project)
                                                                              └─ voidcat-postgres: shared PostgreSQL 17, `meekojs` database (internal voidcat-data network, no port)
```

- **Images** (`deploy/Dockerfile`, a single file with one target per image):
  - `web` (`--build-arg APP=meeko|ui|i18n`): the `meeko build` output and the app's production dependencies (`pnpm deploy --prod`), on `node:24-bookworm-slim`, user `node`, `meeko start`, port 3000 and a `HEALTHCHECK` against `/healthz`. About 475 MB.
  - `content`: the whole monorepo, because `docs:import` and `docs:sync` render with Vite from `docs/**`, the package code (JSDoc), the taxonomy and `apps/*/app/utils/navigation.ts`. Its `CMD` is `deploy/release.sh`.
  - `dashboard`: `content` plus the dashboard build. Its jobs (import, publish, health and preview) are child processes loading `meeko-docs-content` with Vite over the same tree, so the image needs the repository and development dependencies. It does not include `.git`: file history for resolving revision conflicts (`findGitVersion`) is unavailable and the detail view compares only Git with the revision.
- **Health**: `GET /healthz` responds `200` with `{"status":"ok","database":"up|down|unconfigured"}` and `Cache-Control: no-store` while the process is serving (`meeko-docs-content/liveness`). The database does not decide health, because the sites degrade without it; the state travels in the body. At most one `SELECT 1` query every 5 s, in a one-connection pool with a 2 s limit.
- **Compose**: `projects/meekojs/compose.yaml` in `voidcat-infra`. Non-secret variables live in the compose file; secrets live in `/opt/voidcat/projects/meekojs/.env` (database) and `dashboard.env` (administrator), root-owned and outside git.
- **Release**: three variables pin the images: `APP_TAG` (`site`, `ui`, `i18n`), `DASHBOARD_TAG` and `LEGACY_TAG`. The current release and the history are in `/var/lib/voidcat/meekojs/`.
- **CI/CD**: `.woodpecker/web.yml`. A push to `main` runs the gates and builds the images with the commit SHA in parallel. Only if both pass does it run the content release (`deploy/ci-release.sh`) and the deploy (`deploy/ci-deploy.sh`, which calls `/opt/voidcat/scripts/deploy.sh`). A **manual** pipeline on `main` with `MEEKOJS_DEPLOY=true` repeats the deployment or chooses `MEEKOJS_TARGETS`. GitHub Actions (`.github/workflows/ci.yml`) remains the full verification of the framework and npm; Woodpecker delivers the sites because it needs the Docker socket, the registry, the `voidcat-data` network and the host scripts.

## Variables per app

The images already set `NODE_ENV=production`, `MEEKO_HOST=0.0.0.0` and `MEEKO_PORT=3000`.

### `apps/meeko` (meekojs.com)

| Variable                | Value                                                      | Notes                                                                     |
| ----------------------- | ---------------------------------------------------------- | ------------------------------------------------------------------------- |
| `DATABASE_URL`          | `postgresql://meekojs_app:…@voidcat-postgres:5432/meekojs` | The app role (DML only). Secret, in `.env`.                               |
| `MEEKO_PUBLIC_ORIGIN`   | `https://meekojs.com`                                      | Metrics POSTs compare `Origin` with it.                                   |
| `SITE_CANONICAL_ORIGIN` | `https://meekojs.com`                                      | Enables the `301` from `www.meekojs.com`. An invalid value stops startup. |
| `MEEKO_TRUST_PROXY`     | `cloudflare`                                               | See “Client IP”. Reads `CF-Connecting-IP` (Meeko 1.8).                    |
| `DOCS_METRICS`          | unset                                                      | `off` disables views, searches and “¿Te sirvió?”.                         |

### `apps/ui` and `apps/i18n`

| Variable              | Value                                                 | Notes                                               |
| --------------------- | ----------------------------------------------------- | --------------------------------------------------- |
| `DATABASE_URL`        | the same as `apps/meeko`                              | Optional: without it, no moderation and no metrics. |
| `MEEKO_PUBLIC_ORIGIN` | `https://ui.meekojs.com` / `https://i18n.meekojs.com` |                                                     |
| `MEEKO_TRUST_PROXY`   | same as `apps/meeko`                                  |                                                     |
| `DOCS_METRICS`        | unset                                                 |                                                     |

### `apps/dashboard`

| Variable                                                                           | Value                           | Notes                                                                                               |
| ---------------------------------------------------------------------------------- | ------------------------------- | --------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                                                                     | the `meekojs_app` URL           | Sessions live in the same database (migrations 005, 007 and 008).                                   |
| `ADMIN_USERNAME`, `ADMIN_PASSWORD_HASH`                                            | `dashboard.env`                 | The hash comes from `pnpm -F meeko-dashboard exec meeko auth hash`. Without them it does not start. |
| `MEEKO_PUBLIC_ORIGIN`                                                              | `https://dashboard.meekojs.com` |                                                                                                     |
| `DASHBOARD_ALLOWED_HOSTS`                                                          | `dashboard.meekojs.com`         | Other hosts receive `421`.                                                                          |
| `MEEKO_TRUST_PROXY`                                                                | same as the sites               | Per-IP login limits depend on it.                                                                   |
| `DASHBOARD_SESSION_TTL`, `DASHBOARD_SESSION_IDLE`, `DASHBOARD_SESSION_SAMESITE`    | defaults `12h`, `30m`, `Strict` | See `apps/dashboard/.env.example`.                                                                  |
| `DASHBOARD_LOGIN_IP_LIMIT`, `DASHBOARD_LOGIN_USER_LIMIT`, `DASHBOARD_LOGIN_WINDOW` | defaults `20`, `5`, `15m`       |                                                                                                     |

The host's `.env` quotes `ADMIN_PASSWORD_HASH` with single quotes, because the hash contains `$`.

### Woodpecker secrets (repository `meekojs/meeko`)

| Secret                                                    | Source                                                                                                               |
| --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `registry_host`, `registry_username`, `registry_password` | The Woodpecker registry's, on the host.                                                                              |
| `meekojs_database_url`                                    | The **owner** URL (`POSTGRES_*` in `.env`) with host `voidcat-postgres`, for migrations. `push` and `manual` events. |

The repository is marked _trusted_ for volumes: the `images`, `release` and `deploy` steps mount the Docker socket, and `deploy` also mounts `/opt/voidcat` (read-only), `/var/lib/voidcat` and `/etc/voidcat/docker` (read-only: the credentials the server uses to pull the images, so `deploy` does not receive the registry's).

To change a secret, from the host and without printing its value (`<WOODPECKER_URL>` is Woodpecker's base URL; `<repo-id>`, the repository id):

```sh
ssh voidcat-local 'T=$(sudo cat /srv/development/shared-services/secrets/woodpecker_api_token); jq -n --arg v "<value read from a file>" "{name:\"<secret>\", value:\$v, events:[\"push\",\"manual\"], images:[]}" | curl -fsS -X PATCH -H "Authorization: Bearer $T" -H "Content-Type: application/json" --data-binary @- <WOODPECKER_URL>/api/repos/<repo-id>/secrets/<secret> | jq .name; unset T'
```

## Client IP

The chain is Cloudflare → cloudflared → Caddy → app, all on the host or on private Docker networks. Caddy trusts the headers from private ranges and forwards `X-Forwarded-For` and `CF-Connecting-IP`. `MEEKO_TRUST_PROXY=cloudflare` reads the reader's IP from `CF-Connecting-IP`, but only if the connection and every `X-Forwarded-For` hop come from trusted networks (`MEEKO_TRUSTED_PROXIES`; by default loopback, RFC 1918 and `fc00::/7`). Caddy only listens on `127.0.0.1`, so nobody reaches it without going through the tunnel. See [Cloudflare Tunnel and Traefik](framework.md#cloudflare-tunnel-and-traefik): the reasoning holds the same with Caddy.

Without this, every request would carry cloudflared's IP and the per-client `rateLimit` values (120 views per minute, 30 searches per minute, 10 “¿Te sirvió?” responses every 10 minutes and, in the dashboard, per-IP login) would become global limits.

## Automatic deployment and manual runs

- A push to `main` runs gates, images, the content release and the deploy of `meeko`, `ui` and `i18n` (all three share `APP_TAG`, so they deploy together). It does not publish the dashboard.
- To repeat or narrow the deployment without a push: a manual Woodpecker pipeline on `main` with `MEEKOJS_DEPLOY=true` and, if needed, `MEEKOJS_TARGETS`.

`deploy.sh` pins the new release, pulls the missing images, recreates the containers with `docker compose up --wait` and checks the public URLs through Caddy. Caddy holds requests while the new container starts (no errors in the measurement). If a container does not become `healthy` or a URL fails, it returns to the previous release by itself and the step turns red.

Run it from the Woodpecker UI (**Run pipeline**, branch `main`, variable `MEEKOJS_DEPLOY=true`) or through the API:

```sh
ssh voidcat-local 'T=$(sudo cat /srv/development/shared-services/secrets/woodpecker_api_token); curl -fsS -X POST -H "Authorization: Bearer $T" -H "Content-Type: application/json" -d "{\"branch\":\"main\",\"variables\":{\"MEEKOJS_DEPLOY\":\"true\",\"MEEKOJS_TARGETS\":\"meeko ui i18n\"}}" <WOODPECKER_URL>/api/repos/<repo-id>/pipelines | jq "{number, status}"; unset T'
```

**Verification**: the `release` and `deploy` steps are green and, on the host, the release and the state of each service:

```sh
ssh voidcat-local 'sudo /opt/voidcat/scripts/status.sh meekojs'
ssh voidcat-local 'sudo /opt/voidcat/scripts/compose.sh meekojs logs --since 10m site ui i18n 2>&1 | grep -iE "error|\[docs-|\[healthz\]" | tail -20'
```

## Release: migrate, import and sync

- The `release` step runs on pushes to `main` and in a manual pipeline with `MEEKOJS_DEPLOY=true`. A direct run against the production database requires confirmation.

`deploy/release.sh` applies `db:migrate` → `docs:import` → `docs:sync`, each with a 15 min limit. It is idempotent: it does not repeat migrations, the import does not touch revisions and the new snapshot is activated only if the render finishes. It runs before the deploy because migrations are additive and the running sites keep working with them.

By hand, with the commit's `content` image and the owner URL built on the host from `.env`, without printing it:

```sh
ssh voidcat-local 'sudo sh -c ". /opt/voidcat/projects/meekojs/.env; export DATABASE_URL=postgres://\$POSTGRES_USER:\$POSTGRES_PASSWORD@voidcat-postgres:5432/\$POSTGRES_DB; docker run --rm --network voidcat-data --memory 3g -e DATABASE_URL <REGISTRY>/meekojs/content:<sha>"'
```

To list or activate snapshots, the same command with `node apps/meeko/scripts/snapshots.mjs list` (or `activate <id>`) at the end.

**Verification**: the output ends with `[release] done`, with `Documentation schema is ready|up to date`, `Imported documentation sources: …` and `Published N documentation records as snapshot <id>`.

## Checking each domain

Read-only; no confirmation needed.

```sh
# Health and database
for h in meekojs.com ui.meekojs.com i18n.meekojs.com; do printf '%s ' "$h"; curl -fsS "https://$h/healthz"; echo; done

# www → apex with 301, same path and query
curl -sI 'https://www.meekojs.com/docs?x=1' | grep -iE '^(HTTP|location)'   # 301, location: https://meekojs.com/docs?x=1

# CSP and headers
curl -sI https://meekojs.com/ | grep -iE '^(content-security-policy|x-content-type-options|referrer-policy|permissions-policy)'

# Compression: Caddy compresses (zstd or gzip) and Cloudflare may recompress with br
curl -s -o /dev/null -D - -H 'accept-encoding: br, gzip' https://meekojs.com/docs/framework | grep -i '^content-encoding'

# Pages, sitemap, robots, llms and search
for p in / /docs /docs/reference /sitemap.xml /robots.txt /llms.txt '/api/docs/search?q=signal'; do printf '%s %s\n' "$(curl -s -o /dev/null -w '%{http_code}' "https://meekojs.com$p")" "$p"; done
curl -s https://meekojs.com/sitemap.xml | grep -c '<loc>https://meekojs.com/'

# UI and i18n
for u in https://ui.meekojs.com/ https://ui.meekojs.com/components/button https://i18n.meekojs.com/ https://i18n.meekojs.com/plurals; do printf '%s %s\n' "$(curl -s -o /dev/null -w '%{http_code}' "$u")" "$u"; done

# Dashboard: health and redirect to login
curl -fsS https://dashboard.meekojs.com/healthz
curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' https://dashboard.meekojs.com/   # 302 to /login
```

Expected: `{"status":"ok","database":"up"}` on all three; `301` with the exact `location`; the CSP from `apps/meeko/meeko.config.ts` (`default-src 'self'`, `frame-ancestors 'none'`…) with `nosniff` and `strict-origin-when-cross-origin`; `200` on every route; the sitemap with `https://meekojs.com/` URLs. In the browser: browse the documentation, search `signal` in the dialog and answer “¿Te sirvió?” on a page (a `204`/thanks, not a `403`).

## Rollback

- [ ] **Confirm with the user**: any manual rollback in production. The automatic one after a failed deploy does not need it.

- **Images**: returns to the last good release before the current one in the history. Migrations are additive, so an older image works with the new schema; check the CHANGELOG if a migration were not.

  ```sh
  ssh voidcat-local 'sudo /opt/voidcat/scripts/rollback.sh meekojs'
  ```

  For a specific release: `sudo /opt/voidcat/scripts/deploy.sh meekojs APP_TAG=<sha>`.

- **Content**: return to the previous snapshot without redeploying, with `snapshots.mjs activate <id>` (see “Release”; it is the same operation as the dashboard button).
- **Database**: daily restic backup (`/opt/voidcat/scripts/backup.sh`) and a weekly restore test. Restoring in production (`restore.sh meekojs --live --confirm=meekojs`) only with explicit authorization, after identifying the backup.

After any rollback, repeat the domain check and note which revision is active.

## The dashboard

The dashboard is in production but outside automatic deployment: a push to `main` neither builds nor deploys its image, and `deploy/ci-common.sh` rejects the target without `MEEKOJS_DASHBOARD_READY=true`. When it changes, run the manual pipeline with `MEEKOJS_DEPLOY=true`, `MEEKOJS_TARGETS="meeko ui i18n dashboard"` (or only `dashboard`) and `MEEKOJS_DASHBOARD_READY=true`. The `release` step applies pending migrations first.

To change the administrator account: `pnpm -F meeko-dashboard exec meeko auth hash` locally (it prompts for the password without displaying it), edit `ADMIN_USERNAME` and `ADMIN_PASSWORD_HASH` in `/opt/voidcat/projects/meekojs/dashboard.env` on the host without pasting them into chat, and recreate the service with `sudo /opt/voidcat/scripts/deploy.sh meekojs DASHBOARD_TAG=<current tag>`.

**Verification**: `/healthz` responds, `/` redirects to `/login`, a login with a wrong password fails and the sixth per-user attempt is rate-limited, a `Host` other than `dashboard.meekojs.com` receives `421`, responses carry `X-Robots-Tag: noindex, nofollow`, and publishing a snapshot from “Snapshots” completes and appears on `meekojs.com`.

## Local image verification

On your machine's Docker, without a database (the sites degrade and `/healthz` reports `database: unconfigured`):

```sh
docker build -f deploy/Dockerfile --target web --build-arg APP=meeko -t meekojs-test/meeko:local .
docker run -d --name meekojs-test-meeko meekojs-test/meeko:local
docker exec meekojs-test-meeko node -e "fetch('http://127.0.0.1:3000/healthz').then(async (r) => console.log(r.status, await r.text()))"
docker rm -f meekojs-test-meeko && docker image rm meekojs-test/meeko:local
```
