#!/usr/bin/env bash
# Construye las imágenes de deploy/Dockerfile de los destinos indicados.
#
#   deploy/build-images.sh <revisión> <destino>…                     valida: las carga en el Docker local
#   deploy/build-images.sh <revisión> --push <prefijo> <destino>…    publica <prefijo>/<destino>:<revisión>
#
# Los destinos son las webs (`meeko`, `ui`, `i18n`), `content` (el release de contenido) y `dashboard`.
# Todos comparten la etapa `workspace` por la caché de capas del builder, así que se construyen en fila.
# Al validar, un destino que falla no detiene los demás, para ver el resultado de todos. Al publicar, el
# primer fallo detiene el script: una entrega a medias no sirve. Con --push escribe en GITHUB_OUTPUT la
# salida `images`: una línea `<destino>@<digest>` por imagen, que es lo que el servidor comprueba al
# descargarlas. Lo ejecutan .github/workflows/images.yml y .github/workflows/deliver.yml.
set -euo pipefail

revision=${1:?usage: build-images.sh <revision> [--push <prefix>] <target>...}
shift
prefix=meekojs-pr
push=false
if [[ ${1:-} == --push ]]; then
	push=true
	prefix=${2:?--push needs the image prefix}
	shift 2
fi
[[ $# -gt 0 ]] || { echo "No targets to build." >&2; exit 1; }
[[ $revision =~ ^[0-9a-f]{40}$ ]] || { echo "Invalid revision: $revision" >&2; exit 1; }

summary=${GITHUB_STEP_SUMMARY:-/dev/null}
output=${GITHUB_OUTPUT:-/dev/null}
failed=0
images=()
begun=$(date +%s)
echo "[images] building $revision"
{
	echo "Árbol construido: \`$revision\`"
	echo
	echo '| Imagen | Resultado | Duración | Tamaño o digest |'
	echo '| --- | --- | --- | --- |'
} >>"$summary"

build() {
	local name=$1 result=ok detail=- started elapsed image mode=--load
	shift
	image="$prefix/$name:$revision"
	[[ $push == true ]] && mode=--push
	started=$(date +%s)
	echo "::group::$name"
	if docker buildx build \
		--file deploy/Dockerfile \
		--label "org.opencontainers.image.revision=$revision" \
		--label "org.opencontainers.image.source=https://github.com/meekojs/meeko" \
		--tag "$image" \
		"$mode" \
		"$@" \
		.; then
		if [[ $push == true ]]; then
			detail=$(docker buildx imagetools inspect "$image" --format '{{.Manifest.Digest}}')
			[[ $detail =~ ^sha256:[0-9a-f]{64}$ ]] || { echo "No digest for $image" >&2; exit 1; }
			images+=("$name@$detail")
		else
			detail="$(($(docker image inspect --format '{{.Size}}' "$image") / 1000000)) MB"
		fi
	else
		result=failed
		failed=1
	fi
	echo "::endgroup::"
	elapsed=$(($(date +%s) - started))
	echo "[images] $name: $result in ${elapsed}s ($detail)"
	echo "| \`$name\` | $result | ${elapsed}s | $detail |" >>"$summary"
	[[ $push == false || $failed == 0 ]] || exit 1
}

for target in "$@"; do
	case $target in
		meeko | ui | i18n) build "$target" --target web --build-arg "APP=$target" ;;
		content | dashboard) build "$target" --target "$target" ;;
		*)
			echo "Unknown target: $target (meeko, ui, i18n, content or dashboard)." >&2
			exit 1
			;;
	esac
done

total=$(($(date +%s) - begun))
echo "[images] total: ${total}s"
{
	echo
	echo "Total: ${total}s"
} >>"$summary"
if [[ $push == true ]]; then
	{
		echo 'images<<IMAGES'
		printf '%s\n' "${images[@]}"
		echo 'IMAGES'
	} >>"$output"
fi
exit "$failed"
