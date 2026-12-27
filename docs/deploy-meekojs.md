# Despliegue de meekojs.com en voidcat-local

Runbook de las webs de Meeko en `voidcat-local`: Docker Compose con Caddy como proxy, detrás del túnel de Cloudflare `voidcat-local`. La infraestructura (compose, proxy, scripts de deploy, rollback y copias) vive en el repositorio privado `voidcat-infra`, clonado en `/opt/voidcat` del host; este documento cubre solo lo propio de Meeko. Cada push a `main` ejecuta el release de contenido y despliega las tres webs públicas; quien publique en esa rama autoriza el cambio en producción. Los secretos nunca se escriben en este documento, en la consola ni en los logs: los de la base y de la API de Claude salen de los archivos de root del host, y los de la entrega, del environment `production` de GitHub.

| Dominio                 | App              | Paquete             | Imagen (`ghcr.io/meekojs/meeko/…`) | Servicio de compose |
| ----------------------- | ---------------- | ------------------- | ---------------------------------- | ------------------- |
| `meekojs.com`           | `apps/meeko`     | `meeko-site`        | `meeko`                            | `site`              |
| `www.meekojs.com`       | `apps/meeko`     | —                   | — (301 a `meekojs.com`)            | `site`              |
| `ui.meekojs.com`        | `apps/ui`        | `meeko-ui-site`     | `ui`                               | `ui`                |
| `i18n.meekojs.com`      | `apps/i18n`      | `meeko-i18n-site`   | `i18n`                             | `i18n`              |
| `dashboard.meekojs.com` | `apps/dashboard` | `meeko-dashboard`   | `dashboard`                        | `dashboard`         |
| `meeko.diegootayza.com` | sitio estático   | —                   | `local/meekojs-legacy`             | `legacy`            |
| —                       | release          | `deploy/release.sh` | `content`                          | (una ejecución)     |

## Cómo encaja

```text
navegador ─TLS─ Cloudflare ── túnel voidcat-local (cloudflared) ── http://localhost:80 (Caddy, red voidcat-edge)
                                                                     └─ Host → servicio :3000 (proyecto compose meekojs)
                                                                                └─ voidcat-postgres: PostgreSQL 17 compartido, base `meekojs` (red interna voidcat-data, sin puerto)
```

- **Imágenes** (`deploy/Dockerfile`, un solo archivo con un target por imagen). GitHub Actions las construye en runners de GitHub y las publica en GHCR como `ghcr.io/meekojs/meeko/<nombre>:<SHA>` (`meeko`, `ui`, `i18n`, `content`, `dashboard`); son paquetes públicos, así que el servidor las descarga sin credenciales:
  - `web` (`--build-arg APP=meeko|ui|i18n`): sólo la salida `bun` de `meeko build`, que lleva dentro sus dependencias, sobre `oven/bun:<versión>-slim`, usuario `bun` (uid 1000), puerto 3000 y `HEALTHCHECK` contra `/healthz`. La orden `node` de esa imagen es Bun, así que los `node …` de `voidcat-infra` y de este documento también corren en Bun.
  - `content`: el monorepo entero, porque `docs:sync` renderiza con Vite los documentos de la base con el código de los paquetes y `@meekojs/ui` instalado (JSDoc), el catálogo, la taxonomía y `apps/*/app/utils/navigation.ts`, y `docs:agent` lee ese código. Su `CMD` es `deploy/release.sh`.
  - `dashboard`: `content` más el build del dashboard. Sus trabajos (importar, publicar, salud y vista previa) son procesos hijo que cargan `meeko-docs-content` con Vite sobre el mismo árbol, así que la imagen necesita el repositorio y las dependencias de desarrollo. No incluye `.git`: el historial de un archivo para resolver un conflicto de revisiones (`findGitVersion`) no está disponible y el detalle compara solo Git con la revisión.
- **Caché de capas**: `deploy/build-images.sh` lee y escribe la caché de capas en `ghcr.io/meekojs/meeko/buildcache:<destino>` (`IMAGE_CACHE`, `IMAGE_CACHE_WRITE`). La escribe sólo `images` de `deliver.yml` (siempre sobre `main`) y la leen también las PR; es un atajo, no un requisito: escribirla no hace fallar la entrega (`ignore-error=true`), un build que falla con ella se repite una vez sin ella, y en una PR el acceso a GHCR es opcional. Requiere el builder `docker-container` (`docker/setup-buildx-action`). Dos límites: si se borra el paquete `buildcache`, puede volver a crearse privado: hoy es público y el repositorio tiene acceso (Package settings, Manage Actions access), sin el cual las PR no la leen; y `COPY . .` del `Dockerfile` invalida la capa de `bun install` con cualquier cambio del árbol, de modo que hoy sólo acierta con un árbol idéntico (una PR cuyo merge de prueba es el de `main`). No está medida: se compara `[images] total` del resumen de `images` antes y después del primer push a `main`. Para quitarla, se borran `IMAGE_CACHE` y `IMAGE_CACHE_WRITE` de los dos workflows. Para que acierte con cualquier cambio, se separaría la instalación en una capa que sólo dependa de `pnpm-lock.yaml` (`pnpm fetch`).
- **Salud**: `GET /healthz` responde `200` con `{"status":"ok","database":"up|down|unconfigured"}` y `Cache-Control: no-store` mientras el proceso atiende (`meeko-docs-content/liveness`). La base no decide la salud, porque las webs degradan sin ella; el estado viaja en el cuerpo. Como mucho una consulta `SELECT 1` cada 5 s, en un pool de una conexión con 2 s de límite.
- **Compose**: `projects/meekojs/compose.yaml` de `voidcat-infra`. Las variables no secretas están en el compose; los secretos, en `/opt/voidcat/projects/meekojs/.env` (base) y `dashboard.env` (administrador), de root y fuera de git.
- **Release**: tres variables fijan las imágenes: `APP_TAG` (`site`, `ui`, `i18n`), `DASHBOARD_TAG` y `LEGACY_TAG`. La release en curso y el historial están en `/var/lib/voidcat/meekojs/`.
- **CI/CD**: `.github/workflows/deliver.yml`. Un push a `main` ejecuta `plan` y, después, `gates` e `images` en paralelo; `deploy` solo se ejecuta si ambos pasan y todas las imágenes quedaron atestadas. `images` construye con `deploy/build-images.sh` las imágenes de los destinos y siempre `content`, y las publica con el SHA del commit; `attest` firma una atestación de procedencia por imagen (ver «Atestación de las imágenes»); `deploy` las entrega al servidor (ver «Cómo llega a producción»). En las PR, `.github/workflows/images.yml` construye las cinco imágenes sin publicarlas. `.github/workflows/ci.yml` sigue siendo la verificación completa del framework y de npm; `deliver.yml` repite solo los gates que afectan a las webs.

## Variables por app

Las imágenes ya fijan `NODE_ENV=production`, `MEEKO_HOST=0.0.0.0`, `MEEKO_PORT=3000` y `MEEKO_MONITORING_RELEASE` con el commit que construyó `deploy/build-images.sh` (`--build-arg REVISION`): es la versión (`lastRelease`) de los errores que la app envía al dashboard.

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

| Variable                                                                           | Valor                           | Notas                                                                                                                          |
| ---------------------------------------------------------------------------------- | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `DATABASE_URL`                                                                     | la de `meekojs_app`             | Las sesiones viven en la misma base (migraciones 005, 007 y 008).                                                              |
| `ADMIN_USERNAME`, `ADMIN_PASSWORD_HASH`                                            | `dashboard.env`                 | El hash sale de `bun run --cwd apps/dashboard meeko auth hash`. Sin ellos no arranca.                                          |
| `MEEKO_PUBLIC_ORIGIN`                                                              | `https://dashboard.meekojs.com` |                                                                                                                                |
| `DASHBOARD_ALLOWED_HOSTS`                                                          | `dashboard.meekojs.com`         | El resto de hosts responde `421`.                                                                                              |
| `MEEKO_TRUST_PROXY`                                                                | igual que las webs              | Los límites de login por IP dependen de ello.                                                                                  |
| `DASHBOARD_SESSION_TTL`, `DASHBOARD_SESSION_IDLE`, `DASHBOARD_SESSION_SAMESITE`    | por defecto `7d`, `8h`, `Lax`   | Ver `apps/dashboard/.env.example`.                                                                                             |
| `DASHBOARD_ALERT_URL`, `DASHBOARD_ALERT_TOKEN`                                     | `dashboard.env`                 | Opcionales, las dos o ninguna: el aviso de un error nuevo a la tarea de Claude que lo corrige. Ver `apps/dashboard/README.md`. |
| `DASHBOARD_LOGIN_IP_LIMIT`, `DASHBOARD_LOGIN_USER_LIMIT`, `DASHBOARD_LOGIN_WINDOW` | por defecto `20`, `5`, `15m`    |                                                                                                                                |

El `.env` del host usa comillas simples en `ADMIN_PASSWORD_HASH`, porque el hash contiene `$`.

## Cómo llega a producción

En el servidor no se ejecuta código del repositorio fuera de las imágenes. Los jobs `deploy` y `docs-agent` usan el environment `production` de GitHub (limitado a la rama `main`), entran en la red de Tailscale con una identidad federada OIDC (sin secreto de larga duración; etiqueta `tag:ci`) y abren SSH como `deploy-meekojs@<DELIVER_HOST>` con la clave de `DELIVER_SSH_KEY`, comprobando la clave del servidor con `DELIVER_KNOWN_HOSTS` (acción `.github/actions/voidcat-deliver`). Esa clave está restringida en el servidor a una orden forzada, `/opt/voidcat/projects/meekojs/deliver.sh` (del repositorio privado `voidcat-infra`), que sudo ejecuta como root. Acepta dos órdenes:

- `deliver <sha> <nombre>@<digest>…`: toma un cerrojo, comprueba la [atestación](#atestación-de-las-imágenes) de cada imagen, la descarga de GHCR y comprueba que su digest es el que anunció el workflow, anota el snapshot de documentación activo, ejecuta el release de contenido (la imagen `content`, cuyo `CMD` es `deploy/release.sh`, en la red interna `voidcat-data`, con la URL del rol propietario construida a partir de `/opt/voidcat/projects/meekojs/.env`) y llama a `/opt/voidcat/scripts/deploy.sh meekojs APP_TAG=<sha>` (y `DASHBOARD_TAG=<sha>` si el dashboard está entre las imágenes). Si el deploy falla, `deploy.sh` vuelve a las imágenes anteriores y `deliver.sh` reactiva el snapshot anterior.
- `docs-agent <schedule|manual|requests>` (`requests` es la del [temporizador de las peticiones](#release-migrar-importar-y-sincronizar), que pasa `--requests` en lugar de `--trigger <origen>`): ejecuta `apps/meeko/scripts/agent-docs.ts --if-configured --trigger <origen>` con la imagen `content` de la release en curso (`APP_TAG`), con un límite de una hora, en `voidcat-data` más la red `meekojs_egress`, con salida a Internet para la API de Claude.

## Atestación de las imágenes

Cada imagen de `deliver.yml` lleva una atestación firmada de procedencia (`actions/attest-build-provenance`, SLSA, firmada con Sigstore y publicada junto a la imagen en GHCR): dice que salió del workflow `deliver.yml` de `meekojs/meeko` sobre `main`, a partir de un commit concreto. El job `attest` corre después de `images` y antes de `deploy`, que lo exige: si la atestación falla no se toca producción, la entrega se detiene entera (las imágenes ya publicadas son inofensivas hasta que `deploy` las nombre). Para dejarla de exigir, se quita `attest` de `needs` de `deploy`.

Se verifica desde cualquier máquina con `gh`, sin fiarse del canal SSH:

```bash
gh attestation verify oci://ghcr.io/meekojs/meeko/meeko@sha256:<digest> \
  --repo meekojs/meeko \
  --signer-workflow meekojs/meeko/.github/workflows/deliver.yml \
  --source-ref refs/heads/main
```

El digest es el que `deliver.sh` ya recibe (`<nombre>@<digest>`). Antes de descargar nada, `deliver.sh` (repositorio `voidcat-infra`) hace la misma comprobación con cosign y exige además que el commit de la atestación sea el de la orden: sin ella no hay release ni despliegue. Consulta GHCR y Sigstore; si no responden tras tres intentos, la entrega falla con la release anterior en marcha y basta con repetirla. Si se renombra `deliver.yml`, hay que cambiar `ATTESTATION_IDENTITY` en `deliver.sh`. Las atestaciones requieren un repositorio público (o GitHub Enterprise Cloud).

## Secretos y variables

Ninguno de la base ni de la API de Claude está en GitHub. Viven en el servidor, de root y fuera de git:

| Archivo                                       | Contenido                                                                                             |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `/opt/voidcat/projects/meekojs/.env`          | Credenciales de la base (el propietario y el rol de la app) y, opcional, `DOCS_AGENT_RELEASE_TOKENS`. |
| `/opt/voidcat/projects/meekojs/dashboard.env` | `ADMIN_USERNAME`, `ADMIN_PASSWORD_HASH` y `DASHBOARD_ALERT_*` del dashboard.                          |
| `/opt/voidcat/projects/meekojs/agent.env`     | `ANTHROPIC_API_KEY` y, opcional, `DOCS_AGENT_MODEL`.                                                  |

En GitHub solo hay, en el environment `production`:

| Nombre                | Tipo     | Contenido                                                 |
| --------------------- | -------- | --------------------------------------------------------- |
| `DELIVER_SSH_KEY`     | secreto  | Clave privada de la orden forzada de entrega.             |
| `TAILSCALE_CLIENT_ID` | variable | Cliente de la identidad federada de Tailscale.            |
| `TAILSCALE_AUDIENCE`  | variable | Audiencia del token OIDC que espera ese cliente.          |
| `DELIVER_HOST`        | variable | Nombre del servidor en la red de Tailscale.               |
| `DELIVER_KNOWN_HOSTS` | variable | Línea de `known_hosts` con la clave pública del servidor. |

## IP del cliente

La cadena es Cloudflare → cloudflared → Caddy → app, todo en el host o en redes privadas de Docker. Caddy confía en las cabeceras de los rangos privados y reenvía `X-Forwarded-For` y `CF-Connecting-IP`. `MEEKO_TRUST_PROXY=cloudflare` lee la IP del lector en `CF-Connecting-IP`, pero solo si la conexión y cada salto de `X-Forwarded-For` vienen de redes de confianza (`MEEKO_TRUSTED_PROXIES`; por defecto loopback, RFC 1918 y `fc00::/7`). Caddy solo escucha en `127.0.0.1`, así que nadie llega a él sin pasar por el túnel. Véase [Cloudflare Tunnel y Traefik](https://meekojs.com/docs/framework#cloudflare-tunnel-y-traefik): el razonamiento vale igual con Caddy.

Sin esto, todas las peticiones tendrían la IP de cloudflared y los `rateLimit` por cliente (120 vistas por minuto, 30 búsquedas por minuto, 10 respuestas de «¿Te sirvió?» cada 10 minutos y, en el dashboard, el login por IP) serían límites globales.

## Despliegue automático y ejecución manual

- Un push a `main` lanza `plan`, luego `gates` e `images` en paralelo, y `deploy` solo si ambos pasan: release de contenido y deploy de `meeko`, `ui` e `i18n` (las tres comparten `APP_TAG`, así que se despliegan juntas). No publica el dashboard.
- Para repetir o acotar el despliegue sin un push, un `workflow_dispatch` sobre `main` con `action=build|deploy|docs-agent`, `targets` (por defecto `meeko ui i18n`) y `dashboard_ready`. `build` construye y publica las imágenes sin desplegar.
- Las entregas hacen cola (no se cancelan) y, con varias en espera, queda la última. El agente tiene su propia cola y el servidor serializa ambas con un cerrojo.

`deploy.sh` fija la release nueva, tira de las imágenes que falten, recrea los contenedores con `docker compose up --wait` y comprueba las URLs públicas a través de Caddy. Caddy retiene las peticiones mientras el contenedor nuevo arranca (sin errores en la medición). Si un contenedor no pasa a `healthy` o una URL falla, vuelve solo a la release anterior y el job queda en rojo.

Lanzarlo desde la pestaña **Actions** de GitHub (**Entrega → Run workflow**, rama `main`) o con `gh`:

```sh
gh workflow run deliver.yml --ref main -f action=deploy -f targets="meeko ui i18n"
```

**Verificación**: los jobs `gates`, `images` y `deploy` en verde, y en el host la release y el estado de cada servicio:

```sh
ssh voidcat-local 'sudo /opt/voidcat/scripts/status.sh meekojs'
ssh voidcat-local 'sudo /opt/voidcat/scripts/compose.sh meekojs logs --since 10m site ui i18n 2>&1 | grep -iE "error|\[docs-|\[healthz\]" | tail -20'
```

## Release: migrar, importar y sincronizar

- El release se ejecuta dentro del job `deploy` (pushes a `main` y `action=deploy` manual). Una ejecución directa contra la base de producción requiere confirmación.

`deploy/release.sh` aplica `db:migrate` → `docs:import` → `docs:seed-skill` → `docs:sync`, cada uno con un límite de 15 min, y después `docs:agent-request` si `DOCS_AGENT_RELEASE_TOKENS` está definida (abajo, «Ejecución tras una entrega»). Es idempotente: no repite migraciones, la importación no toca revisiones y el snapshot nuevo solo se activa si el render termina. Corre antes del deploy porque las migraciones son aditivas y las webs en marcha siguen funcionando con ellas.

**La base es la única fuente del texto.** Las guías, la referencia y sus traducciones viven en `docs_sources` y `docs_revisions`; el repositorio ya no tiene `docs/**` (solo quedan los documentos operativos, como este). `docs:import` trae lo que sigue viniendo de Git (el CHANGELOG del paquete y las páginas de `apps/ui` y `apps/i18n`) y nunca toca un documento de la base. `docs:seed-skill` guarda como documentos de la base (`kind = skill`) los archivos escritos a mano de `plugins/meeko/skills/meeko` que aún no tengan uno y nunca actualiza uno existente: desde el primer release el texto del skill vive en la base y el repositorio es su exportación (`bun run skill:build`). `docs:sync` renderiza los documentos de la base con el JSDoc, el catálogo y la taxonomía del código; si falta un documento que el snapshot activo muestra, la publicación falla y ese snapshot no cambia; una guía del catálogo que aún no se ha escrito se omite hasta que se crea en el dashboard («Fuentes»). Las migraciones `011` y `012` hacen la transición solas en el primer release: adoptan las fuentes de `docs/` que seguían con origen `repository` y sustituyen el bloque generado de la guía de componentes por su marcador.

**La copia de seguridad de la base es la única copia del texto.** Antes del primer release de esta versión, comprueba que la copia diaria cubre la base `meekojs` y que la última restauración de prueba terminó bien.

**Agente de mantenimiento.** `docs:agent` (`apps/meeko/scripts/agent-docs.ts`) revisa con la API de Claude lo que el código cambió desde su última ejecución, publica como revisiones del agente lo que pasa la compuerta y deja el resto como borrador para el dashboard. Nunca borra una página. No corre en `release.sh` ni con cada push, para no retrasar el deploy y para que su gasto en la API no dependa del número de pushes: lo lanza el job `docs-agent` de `.github/workflows/deliver.yml`, que corre cada día a las 09:30 UTC (sobre `main`) y no ejecuta nada más. Ese job llama a la orden `docs-agent` del servidor, que usa la imagen `content` de la release en curso. El contenedor se une a dos redes: `voidcat-data`, que es interna y solo llega a la base, y `meekojs_egress`, una red propia con salida a Internet por la que llega a la API de Claude (`deliver.sh` la crea si falta; Docker no permite mezclar la red `bridge` por defecto con una red definida por el usuario).

- La clave está en `agent.env` del servidor. Sin ella, el script termina bien sin hacer nada.
- Para lanzarlo fuera de hora: `gh workflow run deliver.yml --ref main -f action=docs-agent`, o **Run workflow** con `action=docs-agent` en GitHub.
- Para cambiar la frecuencia, edita el `cron` de `deliver.yml`.
- **Ejecuciones pedidas desde el dashboard.** El dashboard de producción no tiene la clave: su botón «Solicitar ejecución» guarda una petición en `docs_agent_run_requests` (una abierta como mucho), y la siguiente ejecución que no sea de prueba la sirve (su origen pasa a `request`): la diaria, una lanzada a mano o la del temporizador del servidor (abajo). Una petición cuyo trabajo muere queda `failed` tras `staleRunMinutes`.
- **Lo que un límite no deja terminar sigue en la ejecución siguiente.** Una ejecución que llega a su tope de turnos, tokens o publicaciones, que falla o que se interrumpe deja sus textos como borradores y la siguiente los retoma; una página que todavía no existe espera en `docs_document_drafts` y se revisa en el dashboard, en «Fuentes». El resumen del registro y `/agent/<id>` dicen qué queda.

**Ejecución tras una entrega.** Desactivada por defecto, porque gasta en la API. Con `DOCS_AGENT_RELEASE_TOKENS` en el entorno del release, `docs:agent-request` compara la API pública del código (exportaciones, componentes, CLI; no el texto de los diagnósticos) con la que el agente revisó por última vez y, si cambió, deja una petición en la misma cola que el dashboard. La sirve el temporizador de abajo, con origen `release`, cuando la imagen `content` en uso es ya la de esa entrega.

- El valor es el tope de gasto **por día** (24 h móviles) de las ejecuciones lanzadas por entregas, en tokens equivalentes de entrada: un token de salida cuenta como 5 y uno leído de la caché, como una fracción. Con `1500000` y un modelo de 4 USD por millón de tokens de entrada, son como mucho unos 6 USD al día. Un valor demasiado pequeño para una ejecución útil es un error: el release lo avisa y sigue.
- El mismo código se pide una sola vez, y no se pide nada si ya hay una petición abierta, si el tope del día está gastado o si el agente aún no ha completado ninguna ejecución.
- La ejecución diaria que encuentre la petición la sirve con sus límites de siempre.

Para activarla: añade `DOCS_AGENT_RELEASE_TOKENS=<tokens>` a `/opt/voidcat/projects/meekojs/.env`, comprueba que `deliver.sh` (repositorio `voidcat-infra`) la pasa al contenedor del release y que el temporizador de abajo está instalado. Sin el temporizador, la petición espera a la ejecución diaria. Para desactivarla, quita la variable.

**Repaso de las páginas antiguas.** Desactivado por defecto, porque gasta en la API. La ejecución diaria solo parte de lo que cambió en el código, así que una página cuyo código no cambia no se volvería a leer. Con `DOCS_AGENT_REVIEW_TOKENS` en `agent.env`, la ejecución programada va seguida de otra, con origen `review`, que repasa cuatro páginas en español: como mucho dos elegidas por los votos «no me sirvió» desde su último repaso (solo el número; los comentarios no llegan al modelo) y el resto, las que llevan más tiempo sin repasar. Las contrasta con el código, las mejora si hace falta, pone al día su traducción y anota cuáles ha cubierto (`report.reviewed` en `docs_agent_runs`); cuando ha pasado por todas, vuelve a empezar.

- Los cambios pasan por la misma compuerta y los mismos topes que los demás: lo que no pasa queda como borrador, y toda revisión publicada se puede revertir en el dashboard.
- El valor es el tope **por día** (24 h móviles) de los repasos, en la misma unidad que `DOCS_AGENT_RELEASE_TOKENS`: con `1500000` y un modelo de 4 USD por millón de tokens de entrada, son como mucho unos 6 USD al día, aparte de la ejecución diaria. Un valor demasiado pequeño hace fallar el repaso, no la ejecución diaria que va antes.
- Un repaso no cambia la referencia con la que las demás ejecuciones comparan el código ni retoma sus borradores.
- Para probarlo sin guardar nada: `docs:agent --review --dry-run`, que también gasta en la API.

Para activarlo, añade la variable a `/opt/voidcat/projects/meekojs/agent.env`, que `deliver.sh` ya pasa al contenedor; para desactivarlo, quítala.

**Temporizador de las peticiones.** `deploy/systemd/meekojs-agent-requests.timer` ejecuta en el servidor, cada cinco minutos, la orden `docs-agent requests`, que pasa `--requests` al script: sin petición pendiente termina en menos de un segundo y no llama a la API. Es un temporizador del servidor y no un `cron` de `deliver.yml` porque así no gasta minutos de Actions ni abre una conexión de Tailscale en cada consulta, y la clave no sale de donde está. Está instalado desde el 2026-12-15. Para reinstalarlo, o tras cambiar las unidades, cópialas a `/etc/systemd/system/` y activa el temporizador:

```sh
scp deploy/systemd/meekojs-agent-requests.* voidcat-local:/tmp/
ssh voidcat-local 'sudo install -o root -g root -m 644 /tmp/meekojs-agent-requests.* /etc/systemd/system/ && sudo systemctl daemon-reload && sudo systemctl enable --now meekojs-agent-requests.timer'
```

Comprueba con `systemctl list-timers meekojs-agent-requests.timer` y `journalctl -u meekojs-agent-requests`: sin peticiones dice `No run of the documentation agent is requested`. Si hay otra orden en curso, la consulta termina y la atiende la siguiente. `sudo systemctl disable --now meekojs-agent-requests.timer` lo detiene.

`DOCS_AGENT_MODEL` (en `agent.env`) cambia el modelo (por defecto `claude-opus-5-5`). Cada ejecución queda en `docs_agent_runs` con su resumen, lo que hizo con cada propuesta y los tokens que usó; el dashboard las lista en «Agente» y también puede lanzar una si su entorno tiene `ANTHROPIC_API_KEY`. Solo hay una ejecución a la vez.

A mano en el servidor, con la imagen `content` del commit y la URL del propietario construida en el host a partir del `.env`, sin imprimirla:

```sh
ssh voidcat-local 'sudo sh -c ". /opt/voidcat/projects/meekojs/.env; export DATABASE_URL=postgres://\$POSTGRES_USER:\$POSTGRES_PASSWORD@voidcat-postgres:5432/\$POSTGRES_DB; docker run --rm --network voidcat-data --memory 3g -e DATABASE_URL ghcr.io/meekojs/meeko/content:<sha>"'
```

Para listar o activar snapshots, el mismo comando con `node apps/meeko/scripts/snapshots.ts list` (o `activate <id>`) al final; para ejecutar el agente a mano, con `--env-file /opt/voidcat/projects/meekojs/agent.env`, un segundo `--network meekojs_egress` y `node apps/meeko/scripts/agent-docs.ts` al final.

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

- **Contenido**: volver al snapshot anterior sin redeploy, con `snapshots.ts activate <id>` (ver «Release»; es la misma operación que el botón del dashboard).
- **Base**: copia diaria con restic (`/opt/voidcat/scripts/backup.sh`) y prueba de restauración semanal. Restaurar en producción (`restore.sh meekojs --live --confirm=meekojs`) solo con autorización explícita, tras identificar la copia.

Después de cualquier rollback, repetir la comprobación de dominios y anotar qué revisión quedó activa.

## El dashboard

El dashboard está en producción pero fuera del despliegue automático: un push a `main` no construye ni despliega su imagen, y el job `plan` rechaza el destino sin `dashboard_ready`. Cuando cambie, lanzar `deliver.yml` a mano sobre `main` con `action=deploy`, `targets="meeko ui i18n dashboard"` (o solo `dashboard`) y `dashboard_ready=true`; por ejemplo, `gh workflow run deliver.yml --ref main -f action=deploy -f targets=dashboard -f dashboard_ready=true`. El release aplica antes las migraciones pendientes.

Para cambiar la cuenta de administrador: `bun run --cwd apps/dashboard meeko auth hash` en local (pide la contraseña sin mostrarla), editar `ADMIN_USERNAME` y `ADMIN_PASSWORD_HASH` en `/opt/voidcat/projects/meekojs/dashboard.env` del host sin pegarlos en el chat, y recrear el servicio con `sudo /opt/voidcat/scripts/deploy.sh meekojs DASHBOARD_TAG=<tag actual>`.

El servidor MCP del dashboard (`apps/dashboard/README.md`, «Claude y el dashboard») se conecta con OAuth sobre la cuenta de administrador: no hay claves que crear. Necesita `MEEKO_PUBLIC_ORIGIN` en el entorno del dashboard (producción no arranca sin ella) y la migración `023_mcp_oauth`, que aplica el release. `DASHBOARD_MCP_TOKEN` ya no se lee: si sigue en `dashboard.env`, se puede quitar.

**Verificación**: `/healthz` responde, `/` redirige a `/login`, un login con una contraseña errónea falla y el sexto intento por usuario se rechaza por límite, un `Host` distinto de `dashboard.meekojs.com` recibe `421`, las respuestas llevan `X-Robots-Tag: noindex, nofollow`, y publicar un snapshot desde «Snapshots» termina y se ve en `meekojs.com`.

## Verificación local de las imágenes

En el Docker de tu máquina, sin base (las webs degradan y `/healthz` dice `database: unconfigured`):

```sh
docker build -f deploy/Dockerfile --target web --build-arg APP=meeko -t meekojs-test/meeko:local .
docker run -d --name meekojs-test-meeko meekojs-test/meeko:local
docker exec meekojs-test-meeko bun -e "fetch('http://127.0.0.1:3000/healthz').then(async (r) => console.log(r.status, await r.text()))"
docker rm -f meekojs-test-meeko && docker image rm meekojs-test/meeko:local
```
