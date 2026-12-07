#!/bin/sh
# Despliega las imágenes del commit con el deploy.sh de voidcat-infra (montado en /opt/voidcat):
# fija la release, recrea los contenedores, espera a su HEALTHCHECK y comprueba las URLs públicas a
# través de Caddy. Si algo falla, deploy.sh vuelve solo a la release anterior y el paso queda en rojo.
# Las tres webs públicas comparten APP_TAG y se despliegan juntas; el dashboard usa DASHBOARD_TAG.
set -eu
. deploy/ci-common.sh

: "${VOIDCAT_HOST:?VOIDCAT_HOST is required}"

# deploy.sh tira de las imágenes que falten con la sesión del cliente de Docker de este paso.
registry_login

release=""
list=$(targets)
for target in $list; do
	case "$target" in
		dashboard) var=DASHBOARD_TAG ;;
		*) var=APP_TAG ;;
	esac
	case " $release " in
		*" $var="*) ;;
		*) release="$release $var=$CI_COMMIT_SHA" ;;
	esac
done

echo "[deploy] meekojs:$release"
# shellcheck disable=SC2086 # una palabra por variable de la release
/opt/voidcat/scripts/deploy.sh meekojs $release
