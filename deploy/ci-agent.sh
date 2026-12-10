#!/bin/sh
# Agente de mantenimiento de la documentación contra la base de producción: ejecuta `docs:agent` con
# la imagen `content` del commit, en la red desde la que se alcanza la base. Revisa lo que el código
# cambió desde su última ejecución, publica lo que pasa la compuerta y deja el resto como borrador
# para el dashboard. No forma parte del release: lo lanza el cron `docs-agent` del pipeline, sobre el
# commit de `main` cuya imagen ya construyó su push, y su fallo no afecta a las webs.
#
# DATABASE_URL y ANTHROPIC_API_KEY llegan de los secretos del pipeline y se pasan por nombre, nunca
# como valor en los argumentos. Sin ANTHROPIC_API_KEY el script termina bien sin hacer nada
# (`--if-configured`). AGENT_TRIGGER nombra el origen en el historial: `schedule` desde el cron.
# Una ejecución sirve la que se pidió desde el dashboard, si la hay; con AGENT_REQUESTS=true (el cron
# `docs-agent-requests`) solo corre para servir una y, sin ninguna pendiente, termina sin hacer nada.
set -eu
. deploy/ci-common.sh

requests_flag=
if [ "${AGENT_REQUESTS:-}" = true ]; then
	requests_flag=--requests
fi

: "${DATABASE_URL:?DATABASE_URL is required}"
network=${MEEKOJS_DATABASE_NETWORK:-voidcat-data}
# La red de la base es interna y no sale a Internet: la API de Claude se alcanza por una segunda red.
egress_network=${MEEKOJS_EGRESS_NETWORK:-woodpecker_default}

registry_login
image="$(image_name content):$CI_COMMIT_SHA"
docker pull --quiet "$image" >/dev/null
docker run --rm \
	--name "meekojs-docs-agent-$(printf '%s' "$CI_COMMIT_SHA" | cut -c1-12)" \
	--network "$network" \
	--network "$egress_network" \
	--memory 3g \
	--env DATABASE_URL \
	--env ANTHROPIC_API_KEY \
	--env DOCS_AGENT_MODEL \
	"$image" \
	timeout "${AGENT_TIMEOUT:-3600}" node apps/meeko/scripts/agent-docs.mjs --if-configured --trigger "${AGENT_TRIGGER:-schedule}" $requests_flag
