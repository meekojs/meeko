# meeko-i18n-site

Documentación de `@meekojs/i18n` (puerto 4175). El detalle está en [README.md](README.md) y [DESIGN.md](DESIGN.md).

## Reglas

- Sin diseño propio: ni CSS de aspecto ni tokens. Lo que falte va en `@meekojs/ui` (repositorio `meekojs/ui`), y lo común a las webs, en `packages/docs`.
- La documentación existe en español e inglés. El árabe es un idioma de demostración: el Shell sigue en español y de izquierda a derecha, y sólo el resultado del laboratorio cambia de dirección.
- Usa propiedades CSS lógicas y comprueba los ejemplos en RTL.
- `app/utils/navigation.ts` conserva sus textos en español como literales: `meeko-docs-content` los lee de la sintaxis.
- No documentes idiomas ni capacidades que el paquete no tenga.
- La web funciona sin `DATABASE_URL`.

## Comandos

`bun run dev:i18n`, `bun run --filter meeko-i18n-site check` y `bun run build --filter=meeko-i18n-site`, que genera su build Node.
