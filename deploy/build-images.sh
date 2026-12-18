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
#
# Caché de capas en el registro (opcional): con IMAGE_CACHE=<repositorio> cada destino lee la caché
# <repositorio>:<destino> (`--cache-from`), y con IMAGE_CACHE_WRITE=true, al publicar, la actualiza
# (`--cache-to`; sólo lo hace `main`, las PR únicamente leen). La caché es un atajo, nunca un requisito:
# escribirla no hace fallar la entrega (`ignore-error`) y, si un build que la usa falla, se repite una vez
# sin ella antes de darlo por fallido. Necesita un builder `docker-container` (docker/setup-buildx-action),
# que añadiría su propia procedencia como un índice: se desactiva para que el digest sea el de la imagen; la
# atestación firmada la pone deliver.yml.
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

# Una pasada de `docker buildx build`. Los argumentos son: imagen, modo (--load o --push), los de caché
# (cero o más, hasta `--`) y los propios del destino.
buildx() {
	local image=$1 mode=$2 cache=()
	shift 2
	while [[ $1 != -- ]]; do
		cache+=("$1")
		shift
	done
	shift
	docker buildx build \
		--file deploy/Dockerfile \
		--provenance=false \
		--label "org.opencontainers.image.revision=$revision" \
		--label "org.opencontainers.image.source=https://github.com/meekojs/meeko" \
		--build-arg "REVISION=$revision" \
		--tag "$image" \
		"$mode" \
		"${cache[@]}" \
		"$@" \
		.
}

build() {
	local name=$1 result=ok detail=- started elapsed image mode=--load cache=()
	shift
	image="$prefix/$name:$revision"
	[[ $push == true ]] && mode=--push
	if [[ -n ${IMAGE_CACHE:-} ]]; then
		cache=(--cache-from "type=registry,ref=$IMAGE_CACHE:$name")
		if [[ $push == true && ${IMAGE_CACHE_WRITE:-} == true ]]; then
			cache+=(--cache-to "type=registry,ref=$IMAGE_CACHE:$name,mode=max,ignore-error=true")
		fi
	fi
	started=$(date +%s)
	echo "::group::$name"
	if buildx "$image" "$mode" "${cache[@]}" -- "$@" ||
		{
			[[ ${#cache[@]} -gt 0 ]] &&
				echo "::warning::$name failed with the layer cache; building it again without it." &&
				buildx "$image" "$mode" -- "$@"
		}; then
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
