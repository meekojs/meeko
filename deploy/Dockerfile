# syntax=docker/dockerfile:1.7
#
# Imágenes de meekojs.com (docs/deploy-meekojs.md). Un solo Dockerfile para el monorepo, con un
# target por tipo de imagen. Se construye desde la raíz del repositorio; el .dockerignore que aplica
# es deploy/Dockerfile.dockerignore:
#
#   docker build -f deploy/Dockerfile --target web --build-arg APP=meeko .   # meekojs.com
#   docker build -f deploy/Dockerfile --target web --build-arg APP=ui .      # ui.meekojs.com
#   docker build -f deploy/Dockerfile --target web --build-arg APP=i18n .    # i18n.meekojs.com
#   docker build -f deploy/Dockerfile --target content .                     # release: migrar, importar y sincronizar
#   docker build -f deploy/Dockerfile --target dashboard .                   # dashboard.meekojs.com
#
# - web: sólo la salida de `meeko build` (.meeko/output/bun), que lleva dentro sus dependencias. El render de la
#   documentación no está aquí: las webs leen el snapshot de PostgreSQL.
# - content: el monorepo completo (el código de los paquetes para el JSDoc, el catálogo, la taxonomía
#   y las dependencias de desarrollo, Vite y TypeScript incluidos), porque `docs:sync` renderiza los
#   documentos de la base con esos archivos, y `docs:agent` los lee para mantenerlos. Es una imagen de
#   una sola ejecución.
# - dashboard: content más el build del dashboard. Sus trabajos de importación, publicación, salud y
#   vista previa son procesos hijo que cargan meeko-docs-content con Vite sobre el mismo árbol.

# La versión de `packageManager` del package.json raíz (scripts/deploy-dockerfile.test.ts lo comprueba). Su usuario
# `bun` tiene el uid 1000, y su orden `node` es Bun: así funcionan los `node …` de voidcat-infra.
ARG BUN=oven/bun:1.5.0
ARG BUN_RUNTIME=oven/bun:1.5.0-slim

# ---------------------------------------------------------------------------------------------------
# Sólo lo que lee `bun install`: así cambiar el código no invalida la capa de las dependencias.
FROM ${BUN} AS manifests
COPY . /src
RUN mkdir /manifests && cd /src && cp --parents package.json bun.lock bunfig.toml packages/*/package.json apps/*/package.json /manifests

# ---------------------------------------------------------------------------------------------------
# El workspace instalado y los paquetes que consumen las webs construidos.
FROM ${BUN} AS workspace
ENV CI=true
WORKDIR /repo
COPY --from=manifests /manifests ./
RUN bun install --frozen-lockfile
COPY . .
# Otra vez con el código delante: enlaza las órdenes de los paquetes del workspace, como `meeko`.
RUN bun install --frozen-lockfile
# El núcleo y la base documental, en orden topológico. UI, el editor, i18n e icon llegan de npm ya construidos. Cada módulo
# del workspace que carga una app debe estar aquí: `meeko build` lo lee de su dist (scripts/deploy-dockerfile.test.ts lo comprueba).
RUN bun run --filter @meekojs/meeko --filter meeko-docs build

# ---------------------------------------------------------------------------------------------------
# Build de una web pública en /out.
FROM workspace AS web-build
ARG APP
RUN set -eu; \
	case "${APP:-}" in \
		meeko) package=meeko-site ;; \
		ui) package=meeko-ui-site ;; \
		i18n) package=meeko-i18n-site ;; \
		*) echo "APP must be meeko, ui or i18n, not '${APP:-}'" >&2; exit 1 ;; \
	esac; \
	bun run --filter "$package" build; \
	test -f "apps/$APP/.meeko/output/bun/index.js"; \
	mkdir -p /out/.meeko/output; \
	cp -a "apps/$APP/.meeko/output/bun" /out/.meeko/output/

# ---------------------------------------------------------------------------------------------------
FROM ${BUN_RUNTIME} AS web
ENV NODE_ENV=production \
	MEEKO_HOST=0.0.0.0 \
	MEEKO_PORT=3000
# Todo pertenece a root y es de solo lectura para el proceso: el servidor no escribe en disco.
COPY --from=web-build /out /app
WORKDIR /app
USER bun
# El commit de la imagen (deploy/build-images.sh) como versión de los errores que la app envía al
# dashboard (`lastRelease`). Va después de copiar la app para no invalidar sus capas.
ARG REVISION
ENV MEEKO_MONITORING_RELEASE=${REVISION}
EXPOSE 3000
# /healthz responde 200 mientras el proceso atiende; el estado de la base va en el cuerpo y no
# decide la salud, porque las webs degradan sin ella. 127.0.0.1 y no localhost: en estas imágenes
# localhost puede resolver a ::1 y el servidor escucha en 0.0.0.0.
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=3 \
	CMD ["bun", "-e", "fetch('http://127.0.0.1:3000/healthz').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
# En forma exec: Bun recibe el SIGTERM de Docker y cierra las conexiones en curso antes de salir.
CMD ["bun", ".meeko/output/bun/index.js"]

# ---------------------------------------------------------------------------------------------------
# El monorepo para el release de contenido (deploy/release.sh) y para el dashboard.
FROM ${BUN_RUNTIME} AS content
WORKDIR /repo
COPY --from=workspace /repo /repo
# Vite puede escribir su caché junto a la raíz que carga; es lo único escribible por `bun`.
RUN mkdir -p apps/meeko/node_modules/.vite apps/dashboard/node_modules/.vite \
	&& chown -R bun:bun apps/meeko/node_modules/.vite apps/dashboard/node_modules/.vite
USER bun
# Idempotente: migraciones registradas, importación sin cambios en revisiones y un snapshot nuevo
# que solo se activa si el render termina. Necesita DATABASE_URL.
CMD ["sh", "deploy/release.sh"]

# ---------------------------------------------------------------------------------------------------
FROM workspace AS dashboard-build
# NODE_ENV=production en el build: meeko.config.ts del dashboard escucha entonces en 0.0.0.0.
RUN NODE_ENV=production bun run --filter meeko-dashboard build && test -f apps/dashboard/.meeko/output/bun/index.js

# ---------------------------------------------------------------------------------------------------
FROM content AS dashboard
USER root
COPY --from=dashboard-build /repo/apps/dashboard/.meeko /repo/apps/dashboard/.meeko
COPY --from=dashboard-build /repo/packages/docs /repo/packages/docs
ENV NODE_ENV=production \
	MEEKO_HOST=0.0.0.0 \
	MEEKO_PORT=3000
WORKDIR /repo/apps/dashboard
USER bun
# Como en `web`: la versión de los errores del propio dashboard.
ARG REVISION
ENV MEEKO_MONITORING_RELEASE=${REVISION}
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=3 \
	CMD ["bun", "-e", "fetch('http://127.0.0.1:3000/healthz').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["bun", ".meeko/output/bun/index.js"]
