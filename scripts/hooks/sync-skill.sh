#!/bin/sh
# Copia los skills del repositorio (`meeko`, el del plugin, y `meeko-feedback`, el de
# las incidencias) a las carpetas que cada persona declara en su configuración local
# de git, para que una copia instalada fuera del repositorio no se quede atrás. El
# nombre de la carpeta dice qué skill recibe:
#
#   git config --add meeko.skillDir /mnt/c/Users/<usuario>/.claude/skills/meeko
#   git config --add meeko.skillDir /mnt/c/Users/<usuario>/.claude/skills/meeko-feedback
#   sh scripts/hooks/sync-skill.sh --install   # hooks post-commit y post-merge
#
# Sin destinos configurados no hace nada. Sólo copia desde la rama main, salvo
# con --force. No usa Node: los hooks de git se ejecutan en shells sin el PATH
# de nvm o fnm.
set -eu

quiet=0
force=0
install=0
for arg in "$@"; do
	case "$arg" in
		--quiet) quiet=1 ;;
		--force) force=1 ;;
		--install) install=1 ;;
		*)
			echo "sync-skill: opción desconocida: $arg" >&2
			exit 2
			;;
	esac
done

say() {
	if [ "$quiet" -eq 0 ]; then echo "sync-skill: $*"; fi
}

root=$(git rev-parse --show-toplevel)

# La carpeta de origen del skill que se llama como el destino; falla si no es ninguno.
source_of() {
	case "$(basename "$1")" in
		meeko) echo "$root/plugins/meeko/skills/meeko" ;;
		meeko-feedback) echo "$root/.claude/skills/meeko-feedback" ;;
		*) return 1 ;;
	esac
}

hook_line='sh "$(git rev-parse --show-toplevel)/scripts/hooks/sync-skill.sh" --quiet || true'

install_hooks() {
	hooks_dir=$(git rev-parse --git-common-dir)/hooks
	mkdir -p "$hooks_dir"
	for name in post-commit post-merge; do
		hook="$hooks_dir/$name"
		if [ -f "$hook" ] && grep -qF 'scripts/hooks/sync-skill.sh' "$hook"; then
			say "$name ya lo ejecuta"
		elif [ -f "$hook" ]; then
			# No se pisa un hook ajeno: se añade la llamada al final.
			printf '\n%s\n' "$hook_line" >>"$hook"
			say "añadido a $name"
		else
			printf '#!/bin/sh\n%s\n' "$hook_line" >"$hook"
			chmod +x "$hook"
			say "creado $name"
		fi
	done
}

# Un destino sólo se acepta si se llama como un skill y, cuando ya existe, si es una
# copia suya (contiene SKILL.md) o está vacío: así una ruta mal escrita
# nunca borra otra carpeta.
safe_target() {
	target=$1
	source_of "$target" >/dev/null || return 1
	[ ! -e "$target" ] && return 0
	[ -d "$target" ] || return 1
	[ -L "$target" ] && return 1
	[ -f "$target/SKILL.md" ] && return 0
	[ -z "$(ls -A "$target")" ]
}

copy_skill() {
	target=$1
	source_dir=$(source_of "$target")
	if [ ! -f "$source_dir/SKILL.md" ]; then
		echo "sync-skill: no existe $source_dir/SKILL.md" >&2
		return 1
	fi
	if command -v rsync >/dev/null 2>&1; then
		mkdir -p "$target"
		rsync -a --delete "$source_dir/" "$target/"
	else
		staging="$target.sync-tmp"
		rm -rf "$staging"
		cp -R "$source_dir" "$staging"
		rm -rf "$target"
		mv "$staging" "$target"
	fi
}

if [ "$install" -eq 1 ]; then
	install_hooks
fi

# MEEKO_SKILL_DIRS (una ruta por línea) sustituye a la configuración de git: lo usan las pruebas.
if [ "${MEEKO_SKILL_DIRS+set}" = "set" ]; then
	targets=$MEEKO_SKILL_DIRS
else
	targets=$(git config --get-all meeko.skillDir || true)
fi
if [ -z "$targets" ]; then
	say "sin destinos: configura meeko.skillDir con git config"
	exit 0
fi

branch=$(git symbolic-ref --quiet --short HEAD || true)
if [ "$force" -eq 0 ] && [ "$branch" != "main" ]; then
	say "rama «$branch»: sólo se copia desde main (usa --force)"
	exit 0
fi

status=0
# Una ruta por línea: admite espacios en la ruta.
old_ifs=$IFS
IFS='
'
for target in $targets; do
	IFS=$old_ifs
	if safe_target "$target"; then
		if copy_skill "$target"; then say "copiado a $target"; else status=1; fi
	else
		echo "sync-skill: destino rechazado (debe llamarse «meeko» o «meeko-feedback» y ser una copia de ese skill o estar vacío): $target" >&2
		status=1
	fi
done
IFS=$old_ifs
exit "$status"
