# @meekojs/ui

Componentes, temas y tokens. Es la única fuente de diseño del monorepo: lo que falte en una app se añade aquí. El contrato visual está en [DESIGN.md](DESIGN.md); léelo antes de tocar estilos.

## Estructura

- `src/app/components/<Nombre>/`: cada componente en su carpeta, con su `.meeko`, `theme.ts` y `types.ts`.
- `src/app/theme/base/`: recetas compartidas por varios componentes.
- `src/app/styles/`: hojas CSS y tokens.
- `src/app/composables/`, `plugins/`, `utils/`: lógica compartida. Busca ahí antes de escribir otra.
- `src/editor/`: editor de Markdown, como módulo aparte.

## Reglas

- Lee el token `--ui-*` de uso y contextual (`--ui-foreground`, `--ui-border`), no un paso de la escala ni un valor suelto. Un color o un tamaño literal sólo entra en `tokens.css` y `palette.css`.
- El tema se resuelve con `data-theme` y los tokens: no escribas reglas por tema.
- Plataforma antes que JavaScript. Cada componente funciona con teclado, tiene nombre accesible y respeta `prefers-reduced-motion`.
- Versionados pero generados: `theme/base/treatments.ts` y `hues.ts` (`generate:appearance`), y `styles/hues.css` (`generate:hues`). No los edites a mano.
- Al añadir, quitar o cambiar props, snippets, eventos, modelos o exportaciones, ejecuta `pnpm skill:catalog`, que también escribe `since.json` y `catalog.json` (una línea por entrada de `exports` y por componente: una entrada nueva necesita su descripción en `uiModules` de `packages/docs-content/src/content/package-catalog.ts`). Un componente nuevo necesita además su grupo y su resumen en `packages/docs-content/src/content/ui-catalog.json`, y su página en `apps/ui`.

## Pruebas

- Leen `dist/`: ejecuta antes `pnpm -F @meekojs/ui run build`. Después, `node --test tests/<archivo>.test.mjs`.
- Al tocar un `theme.ts` o una hoja, incluye `tests/tokens.test.mjs`: recorre todos los componentes.
- Auxiliares: `tests/helpers/`. Contratos de tipos: `tests/types/`. Navegador: `tests/*.e2e.mjs`.
- `pnpm design:check` comprueba que las apps no escriben diseño propio.
