#!/bin/sh
# Release de contenido de meekojs.com contra la base de DATABASE_URL, en este orden:
#
# 1. db:migrate   aplica las migraciones pendientes de packages/docs-content en una transacción.
# 2. docs:import  actualiza lo que sigue viniendo del repositorio (el CHANGELOG del paquete y las
#                 páginas de apps/ui y apps/i18n); nunca toca los documentos de la base ni revisiones.
# 3. docs:seed-skill
#                 guarda como documentos de la base los archivos escritos a mano del skill de agentes
#                 (plugins/meeko/skills/meeko) que aún no tengan uno; nunca actualiza uno que ya
#                 existe: desde el primer release la base manda y el repositorio es una exportación
#                 (`pnpm skill:build`).
# 4. docs:sync    renderiza los documentos de la base con el JSDoc, el catálogo y la taxonomía del
#                 código, y activa el snapshot nuevo en una transacción; si falla, sigue activo el
#                 anterior.
#
# El texto de las guías, de la referencia y del skill vive solo en la base: este release no lo trae
# de Git. El agente de mantenimiento (docs:agent) no corre aquí, para no retrasar el deploy:
# lo lanza el job `docs-agent` de .github/workflows/deliver.yml.
#
# Repetirlo es seguro: no aplica migraciones ya aplicadas, la importación y la siembra del skill son
# idempotentes y el snapshot nuevo tiene el mismo contenido (la base conserva los 5 últimos). Es el
# CMD de la imagen `content` de deploy/Dockerfile; en local, `sh deploy/release.sh` desde la raíz con DATABASE_URL definida.
set -eu

: "${DATABASE_URL:?DATABASE_URL is required}"
cd "$(dirname "$0")/.."

export NODE_OPTIONS="${NODE_OPTIONS:---max-old-space-size=8192}"

step() {
	name=$1
	shift
	echo "[release] $name"
	timeout "${RELEASE_STEP_TIMEOUT:-900}" node "$@"
}

step db:migrate apps/meeko/scripts/migrate-docs.mjs
step docs:import apps/meeko/scripts/import-docs.mjs
step docs:seed-skill apps/meeko/scripts/seed-skill.mjs
step docs:sync apps/meeko/scripts/sync-docs.mjs
echo "[release] done"
