# Despliegue de meekojs.com en voidcat-local

Runbook de las webs de Meeko en `voidcat-local`: Docker Compose con Caddy como proxy, detrás del túnel de Cloudflare `voidcat-local`. La infraestructura (compose, proxy, scripts de deploy, rollback y copias) vive en el repositorio privado `voidcat-infra`, clonado en `/opt/voidcat` del host; este documento cubre solo lo propio de Meeko. Cada push a `main` ejecuta el release de contenido y despliega las tres webs públicas; quien publique en esa rama autoriza el cambio en producción. Los secretos nunca se escriben en este documento, en la consola ni en los logs: salen de los archivos de root del host o de los secretos de Woodpecker.

| Dominio                 | App              | Paquete             | Imagen (`<registry>/meekojs/…`) | Servicio de compose |
| ----------------------- | ---------------- | ------------------- | ------------------------------- | ------------------- |
| `meekojs.com`           | `apps/meeko`     | `meeko-site`        | `meeko`                         | `site`              |
| `www.meekojs.com`       | `apps/meeko`     | —                   | — (301 a `meekojs.com`)         | `site`              |
| `ui.meekojs.com`        | `apps/ui`        | `meeko-ui-site`     | `ui`                            | `ui`                |
| `i18n.meekojs.com`      | `apps/i18n`      | `meeko-i18n-site`   | `i18n`                          | `i18n`              |
| `dashboard.meekojs.com` | `apps/dashboard` | `meeko-dashboard`   | `dashboard`                     | `dashboard`         |
| `meeko.diegootayza.com` | sitio estático   | —                   | `local/meekojs-legacy`          | `legacy`            |
| —                       | release          | `deploy/release.sh` | `content`                       | (una ejecución)     |

`<registry>` es el valor del secreto `registry_host`.

## Cómo encaja

```text
navegador ─TLS─ Cloudflare ── túnel voidcat-local (cloudflared) ── http://localhost:80 (Caddy, red voidcat-edge)
                                                                     └─ Host → servicio :3000 (proyecto compose meekojs)
                                                                                └─ voidcat-postgres: PostgreSQL 17 compartido, base `meekojs` (red interna voidcat-data, sin puerto)
```

- **Imágenes** (`deploy/Dockerfile`, un solo archivo con un target por imagen):
  - `web` (`--build-arg APP=meeko|ui|i18n`): la salida de `meeko build` y las dependencias de producción de la app (`pnpm deploy --prod`), sobre `node:24-bookworm-slim`, usuario `node`, `meeko start`, puerto 3000 y `HEALTHCHECK` contra `/healthz`. Unos 475 MB.
  - `content`: el monorepo entero, porque `docs:sync` renderiza con Vite los documentos de la base con el código de los paquetes (JSDoc), el catálogo, la taxonomía y `apps/*/app/utils/navigation.ts`, y `docs:agent` lee ese código. Su `CMD` es `deploy/release.sh`.
  - `dashboard`: `content` más el build del dashboard. Sus trabajos (importar, publicar, salud y vista previa) son procesos hijo que cargan `meeko-docs-content` con Vite sobre el mismo árbol, así que la imagen necesita el repositorio y las dependencias de desarrollo. No incluye `.git`: el historial de un archivo para resolver un conflicto de revisiones (`findGitVersion`) no está disponible y el detalle compara solo Git con la revisión.
- **Salud**: `GET /healthz` responde `200` con `{"status":"ok","database":"up|down|unconfigured"}` y `Cache-Control: no-store` mientras el proceso atiende (`meeko-docs-content/liveness`). La base no decide la salud, porque las webs degradan sin ella; el estado viaja en el cuerpo. Como mucho una consulta `SELECT 1` cada 5 s, en un pool de una conexión con 2 s de límite.
- **Compose**: `projects/meekojs/compose.yaml` de `voidcat-infra`. Las variables no secretas están en el compose; los secretos, en `/opt/voidcat/projects/meekojs/.env` (base) y `dashboard.env` (administrador), de root y fuera de git.
- **Release**: tres variables fijan las imágenes: `APP_TAG` (`site`, `ui`, `i18n`), `DASHBOARD_TAG` y `LEGACY_TAG`. La release en curso y el historial están en `/var/lib/voidcat/meekojs/`.
- **CI/CD**: `.woodpecker/web.yml`. Un push a `main` ejecuta gates y construye las imágenes con el SHA del commit en paralelo. Solo si ambos pasan hace el release de contenido (`deploy/ci-release.sh`) y el deploy (`deploy/ci-deploy.sh`, que llama a `/opt/voidcat/scripts/deploy.sh`). Un pipeline **manual** sobre `main` con `MEEKOJS_DEPLOY=true` permite repetir el despliegue o elegir `MEEKOJS_TARGETS`. GitHub Actions (`.github/workflows/ci.yml`) sigue siendo la verificación completa del framework y de npm; Woodpecker entrega las webs porque necesita el socket de Docker, el registry, la red `voidcat-data` y los scripts del host.

## Variables por app

Las imágenes ya fijan `NODE_ENV=production`, `MEEKO_HOST=0.0.0.0` y `MEEKO_PORT=3000`.

### `apps/meeko` (meekojs.com)

| Variable                | Valor                                                      | Notas                                                                        |
| ----------------------- | ---------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `DATABASE_URL`          | `postgresql://meekojs_app:…@voidcat-postgres:5432/meekojs` | Rol de la app (solo DML). Secreto, en `.env`.                                |
| `MEEKO_PUBLIC_ORIGIN`   | `https://meekojs.com`                                      | Los POST de métricas comparan `Origin` con él.                               |
| `SITE_CANONICAL_ORIGIN` | `https://meekojs.com`                                      | Activa el `301` de `www.meekojs.com`. Un valor inválido detiene el arranque. |
| `MEEKO_TRUST_PROXY`     | `cloudflare`                                               | Ver «IP del cliente». Lee `CF-Connecting-IP` (Meeko 1.8).                    |
| `DOCS_METRICS`          | sin definir                                                | `off` desactiva vistas, búsquedas y «¿Te sirvió?».                           |

### `apps/ui` y `apps/i18n`

| Variable              | Valor                                                 | Notas                                           |
| --------------------- | ----------------------------------------------------- | ----------------------------------------------- |
| `DATABASE_URL`        | la misma que `apps/meeko`                             | Opcional: sin ella, sin moderación ni métricas. |
| `MEEKO_PUBLIC_ORIGIN` | `https://ui.meekojs.com` / `https://i18n.meekojs.com` |                                                 |
| `MEEKO_TRUST_PROXY`   | igual que `apps/meeko`                                |                                                 |
| `DOCS_METRICS`        | sin definir                                           |                                                 |

### `apps/dashboard`

| Variable                                                                           | Valor                              | Notas                                                                                 |
| ---------------------------------------------------------------------------------- | ---------------------------------- | ------------------------------------------------------------------------------------- |
| `DATABASE_URL`                                                                     | la de `meekojs_app`                | Las sesiones viven en la misma base (migraciones 005, 007 y 008).                     |
| `ADMIN_USERNAME`, `ADMIN_PASSWORD_HASH`                                            | `dashboard.env`                    | El hash sale de `pnpm -F meeko-dashboard exec meeko auth hash`. Sin ellos no arranca. |
| `MEEKO_PUBLIC_ORIGIN`                                                              | `https://dashboard.meekojs.com`    |                                                                                       |
| `DASHBOARD_ALLOWED_HOSTS`                                                          | `dashboard.meekojs.com`            | El resto de hosts responde `421`.                                                     |
| `MEEKO_TRUST_PROXY`                                                                | igual que las webs                 | Los límites de login por IP dependen de ello.                                         |
| `DASHBOARD_SESSION_TTL`, `DASHBOARD_SESSION_IDLE`, `DASHBOARD_SESSION_SAMESITE`    | por defecto `12h`, `30m`, `Strict` | Ver `apps/dashboard/.env.example`.                                                    |
| `DASHBOARD_LOGIN_IP_LIMIT`, `DASHBOARD_LOGIN_USER_LIMIT`, `DASHBOARD_LOGIN_WINDOW` | por defecto `20`, `5`, `15m`       |                                                                                       |

El `.env` del host usa comillas simples en `ADMIN_PASSWORD_HASH`, porque el hash contiene `$`.

### Secretos de Woodpecker (repo `meekojs/meeko`)

| Secreto                                                   | Origen                                                                                                           |
| --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `registry_host`, `registry_username`, `registry_password` | Los del registry de Woodpecker en el host.                                                                       |
| `meekojs_database_url`                                    | URL del **propietario** (`POSTGRES_*` del `.env`) con host `voidcat-postgres`, para las migraciones y el agente. |
| `meekojs_anthropic_api_key`                               | Clave de la API de Claude para el agente de la documentación. Solo evento `cron`.                                |

Los cuatro primeros llevan los eventos `push`, `manual` y `cron`.

El repositorio está marcado _trusted_ para volúmenes: los pasos `images`, `release` y `deploy` montan el socket de Docker, y `deploy` además `/opt/voidcat` (solo lectura), `/var/lib/voidcat` y `/etc/voidcat/docker` (solo lectura: las credenciales con las que el servidor tira de las imágenes, así que `deploy` no recibe las del registry).

Para cambiar un secreto, desde el host y sin imprimir su valor (`<WOODPECKER_URL>` es la URL base de Woodpecker; `<repo-id>`, el id del repositorio):

```sh
ssh voidcat-local 'T=$(sudo cat /srv/development/shared-services/secrets/woodpecker_api_token); jq -n --arg v "<valor leído de un archivo>" "{name:\"<secreto>\", value:\$v, events:[\"push\",\"manual\"], images:[]}" | curl -fsS -X PATCH -H "Authorization: Bearer $T" -H "Content-Type: application/json" --data-binary @- <WOODPECKER_URL>/api/repos/<repo-id>/secrets/<secreto> | jq .name; unset T'
```

## IP del cliente

La cadena es Cloudflare → cloudflared → Caddy → app, todo en el host o en redes privadas de Docker. Caddy confía en las cabeceras de los rangos privados y reenvía `X-Forwarded-For` y `CF-Connecting-IP`. `MEEKO_TRUST_PROXY=cloudflare` lee la IP del lector en `CF-Connecting-IP`, pero solo si la conexión y cada salto de `X-Forwarded-For` vienen de redes de confianza (`MEEKO_TRUSTED_PROXIES`; por defecto loopback, RFC 1918 y `fc00::/7`). Caddy solo escucha en `127.0.0.1`, así que nadie llega a él sin pasar por el túnel. Véase [Cloudflare Tunnel y Traefik](framework.md#cloudflare-tunnel-y-traefik): el razonamiento vale igual con Caddy.

Sin esto, todas las peticiones tendrían la IP de cloudflared y los `rateLimit` por cliente (120 vistas por minuto, 30 búsquedas por minuto, 10 respuestas de «¿Te sirvió?» cada 10 minutos y, en el dashboard, el login por IP) serían límites globales.

## Despliegue automático y ejecución manual

- Un push a `main` lanza gates, imágenes, release de contenido y deploy de `meeko`, `ui` e `i18n` (las tres comparten `APP_TAG`, así que se despliegan juntas). No publica el dashboard.
- Para repetir o acotar el despliegue sin un push: un pipeline manual de Woodpecker sobre `main` con `MEEKOJS_DEPLOY=true` y, si procede, `MEEKOJS_TARGETS`.

`deploy.sh` fija la release nueva, tira de las imágenes que falten, recrea los contenedores con `docker compose up --wait` y comprueba las URLs públicas a través de Caddy. Caddy retiene las peticiones mientras el contenedor nuevo arranca (sin errores en la medición). Si un contenedor no pasa a `healthy` o una URL falla, vuelve solo a la release anterior y el paso queda en rojo.

Lanzarlo desde la UI de Woodpecker (**Run pipeline**, rama `main`, variable `MEEKOJS_DEPLOY=true`) o por API:

```sh
ssh voidcat-local 'T=$(sudo cat /srv/development/shared-services/secrets/woodpecker_api_token); curl -fsS -X POST -H "Authorization: Bearer $T" -H "Content-Type: application/json" -d "{\"branch\":\"main\",\"variables\":{\"MEEKOJS_DEPLOY\":\"true\",\"MEEKOJS_TARGETS\":\"meeko ui i18n\"}}" <WOODPECKER_URL>/api/repos/<repo-id>/pipelines | jq "{number, status}"; unset T'
```

**Verificación**: los pasos `release` y `deploy` en verde, y en el host la release y el estado de cada servicio:

```sh
ssh voidcat-local 'sudo /opt/voidcat/scripts/status.sh meekojs'
ssh voidcat-local 'sudo /opt/voidcat/scripts/compose.sh meekojs logs --since 10m site ui i18n 2>&1 | grep -iE "error|\[docs-|\[healthz\]" | tail -20'
```

## Release: migrar, importar y sincronizar

- El paso `release` se ejecuta en los pushes a `main` y en un pipeline manual con `MEEKOJS_DEPLOY=true`. Una ejecución directa contra la base de producción requiere confirmación.

`deploy/release.sh` aplica `db:migrate` → `docs:import` → `docs:seed-skill` → `docs:sync`, cada uno con un límite de 15 min. Es idempotente: no repite migraciones, la importación no toca revisiones y el snapshot nuevo solo se activa si el render termina. Corre antes del deploy porque las migraciones son aditivas y las webs en marcha siguen funcionando con ellas.

**La base es la única fuente del texto.** Las guías, la referencia y sus traducciones viven en `docs_sources` y `docs_revisions`; el repositorio ya no tiene `docs/**` (solo quedan los documentos operativos, como este). `docs:import` trae lo que sigue viniendo de Git (el CHANGELOG del paquete y las páginas de `apps/ui` y `apps/i18n`) y nunca toca un documento de la base. `docs:seed-skill` guarda como documentos de la base (`kind = skill`) los archivos escritos a mano de `plugins/meeko/skills/meeko` que aún no tengan uno y nunca actualiza uno existente: desde el primer release el texto del skill vive en la base y el repositorio es su exportación (`pnpm skill:build`). `docs:sync` renderiza los documentos de la base con el JSDoc, el catálogo y la taxonomía del código; si falta un documento que el catálogo espera, el render falla y el snapshot activo no cambia. Las migraciones `011` y `012` hacen la transición solas en el primer release: adoptan las fuentes de `docs/` que seguían con origen `repository` y sustituyen el bloque generado de la guía de componentes por su marcador.

**La copia de seguridad de la base es la única copia del texto.** Antes del primer release de esta versión, comprueba que la copia diaria cubre la base `meekojs` y que la última restauración de prueba terminó bien.

**Agente de mantenimiento.** `docs:agent` (`apps/meeko/scripts/agent-docs.mjs`) revisa con la API de Claude lo que el código cambió desde su última ejecución, publica como revisiones del agente lo que pasa la compuerta y deja el resto como borrador para el dashboard. Nunca borra una página. No está en `release.sh` ni corre con cada push, para no retrasar el deploy y para que su gasto en la API no dependa del número de pushes: lo lanza el cron `docs-agent` de Woodpecker (diario, sobre `main`), que ejecuta solo el paso `docs-agent` de `.woodpecker/web.yml`. Ese paso llama a `deploy/ci-agent.sh` con la imagen `content` que el push del commit ya construyó; si esa imagen no existe, el paso falla sin tocar nada. El contenedor se une a dos redes: `voidcat-data`, que es interna y sólo llega a la base, y `woodpecker_default`, por la que sale a la API de Claude.

- La clave está en el secreto `meekojs_anthropic_api_key`. Sin ella, el script termina bien sin hacer nada.
- Los secretos que usa el paso (`registry_*`, `meekojs_database_url` y la clave) llevan el evento `cron`; sin él, Woodpecker no se los entrega al pipeline del cron.
- Para lanzarlo fuera de hora, ejecuta el cron desde la UI de Woodpecker (**Settings → Crons → Run**) o con `POST <WOODPECKER_URL>/api/repos/<repo-id>/cron/<cron-id>`.
- Para cambiar la frecuencia, edita el cron en la UI; el pipeline no la fija.
- **Ejecuciones pedidas desde el dashboard.** El dashboard de producción no tiene la clave: su botón «Solicitar ejecución» guarda una petición en `docs_agent_run_requests` (una abierta como mucho). Cualquier ejecución del cron que no sea de prueba la sirve si está pendiente (su origen pasa a `request`), y el cron `docs-agent-requests` ejecuta el paso del mismo nombre con `AGENT_REQUESTS=true` (`docs:agent --requests`), que sólo llama a la API si hay una petición. Ese cron hay que crearlo en la UI de Woodpecker sobre `main` (por ejemplo, `*/10 * * * *`); sin él, la petición espera al cron diario. Una petición cuyo trabajo muere queda `failed` tras `staleRunMinutes`.

`DOCS_AGENT_MODEL` cambia el modelo (por defecto `claude-opus-5-5`). Cada ejecución queda en `docs_agent_runs` con su resumen, lo que hizo con cada propuesta y los tokens que usó; el dashboard las lista en «Agente» y también puede lanzar una si su entorno tiene `ANTHROPIC_API_KEY`. Solo hay una ejecución a la vez.

A mano, con la imagen `content` del commit y la URL del propietario construida en el host a partir del `.env`, sin imprimirla:

```sh
ssh voidcat-local 'sudo sh -c ". /opt/voidcat/projects/meekojs/.env; export DATABASE_URL=postgres://\$POSTGRES_USER:\$POSTGRES_PASSWORD@voidcat-postgres:5432/\$POSTGRES_DB; docker run --rm --network voidcat-data --memory 3g -e DATABASE_URL <REGISTRY>/meekojs/content:<sha>"'
```

Para listar o activar snapshots, el mismo comando con `node apps/meeko/scripts/snapshots.mjs list` (o `activate <id>`) al final; para ejecutar el agente a mano, con `-e ANTHROPIC_API_KEY`, un segundo `--network woodpecker_default` y `node apps/meeko/scripts/agent-docs.mjs` al final.

**Verificación**: la salida termina en `[release] done`, con `Documentation schema is ready|up to date`, `Imported documentation sources: …` y `Published N documentation records as snapshot <id>`.

## Comprobación de cada dominio

Solo lectura; no requiere confirmación.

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

Esperado: `{"status":"ok","database":"up"}` en las tres; `301` con la `location` exacta; la CSP de `apps/meeko/meeko.config.ts` (`default-src 'self'`, `frame-ancestors 'none'`…) con `nosniff` y `strict-origin-when-cross-origin`; `200` en todas las rutas; el sitemap con URLs de `https://meekojs.com/`. En el navegador: navegar por la documentación, buscar `signal` en el diálogo y responder «¿Te sirvió?» en una página (un `204`/agradecimiento, no un `403`).

## Rollback

- [ ] **Confirmar con el usuario**: cualquier rollback manual en producción. El automático de un deploy fallido no lo necesita.

- **Imágenes**: vuelve a la última release correcta anterior del historial. Las migraciones son aditivas, así que una imagen anterior funciona con el esquema nuevo; comprobarlo en el CHANGELOG si una migración no lo fuera.

  ```sh
  ssh voidcat-local 'sudo /opt/voidcat/scripts/rollback.sh meekojs'
  ```

  Para una release concreta: `sudo /opt/voidcat/scripts/deploy.sh meekojs APP_TAG=<sha>`.

- **Contenido**: volver al snapshot anterior sin redeploy, con `snapshots.mjs activate <id>` (ver «Release»; es la misma operación que el botón del dashboard).
- **Base**: copia diaria con restic (`/opt/voidcat/scripts/backup.sh`) y prueba de restauración semanal. Restaurar en producción (`restore.sh meekojs --live --confirm=meekojs`) solo con autorización explícita, tras identificar la copia.

Después de cualquier rollback, repetir la comprobación de dominios y anotar qué revisión quedó activa.

## El dashboard

El dashboard está en producción pero fuera del despliegue automático: un push a `main` no construye ni despliega su imagen, y `deploy/ci-common.sh` rechaza el destino sin `MEEKOJS_DASHBOARD_READY=true`. Cuando cambie, lanzar el pipeline manual con `MEEKOJS_DEPLOY=true`, `MEEKOJS_TARGETS="meeko ui i18n dashboard"` (o solo `dashboard`) y `MEEKOJS_DASHBOARD_READY=true`. El paso `release` aplica antes las migraciones pendientes.

Para cambiar la cuenta de administrador: `pnpm -F meeko-dashboard exec meeko auth hash` en local (pide la contraseña sin mostrarla), editar `ADMIN_USERNAME` y `ADMIN_PASSWORD_HASH` en `/opt/voidcat/projects/meekojs/dashboard.env` del host sin pegarlos en el chat, y recrear el servicio con `sudo /opt/voidcat/scripts/deploy.sh meekojs DASHBOARD_TAG=<tag actual>`.

**Verificación**: `/healthz` responde, `/` redirige a `/login`, un login con una contraseña errónea falla y el sexto intento por usuario se rechaza por límite, un `Host` distinto de `dashboard.meekojs.com` recibe `421`, las respuestas llevan `X-Robots-Tag: noindex, nofollow`, y publicar un snapshot desde «Snapshots» termina y se ve en `meekojs.com`.

## Verificación local de las imágenes

En el Docker de tu máquina, sin base (las webs degradan y `/healthz` dice `database: unconfigured`):

```sh
docker build -f deploy/Dockerfile --target web --build-arg APP=meeko -t meekojs-test/meeko:local .
docker run -d --name meekojs-test-meeko meekojs-test/meeko:local
docker exec meekojs-test-meeko node -e "fetch('http://127.0.0.1:3000/healthz').then(async (r) => console.log(r.status, await r.text()))"
docker rm -f meekojs-test-meeko && docker image rm meekojs-test/meeko:local
```
