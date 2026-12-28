# Diseño del sitio

**Este sitio no tiene diseño propio.** Colores, tamaños, fuentes, radios y controles salen de [`@meekojs/ui`](https://github.com/meekojs/ui/blob/main/DESIGN.md) 5, como en `apps/ui`, `apps/i18n`, `apps/dashboard` y `packages/docs`. Si falta algo, se añade a UI o a `meeko-docs`, no aquí. La dirección es la del contrato: neutros, pocas cajas, bordes finos y una sola acción principal por pantalla.

## Cómo está hecho

- `app/layouts/docs.meeko` y `app/layouts/default.meeko` pintan `SiteShell`, el adaptador del snapshot sobre `<DocsShell>` de `meeko-docs`: el primero para las páginas del snapshot, que le pasan sus datos con `layoutProps`, y el segundo, con `layout: 'landing'`, sin barra lateral, para la portada, `/docs` y el error. La cabecera de ese segundo caso sólo lleva «Docs» y «API»: no caben más en una ventana estrecha, y el resto está en el pie.
- El HTML del snapshot va en `<UIProse>` y sus bloques de código, avisos y tablas los viste `meeko-docs/article.css`; el botón de copiar de esos bloques lo atiende `app/utils/codeCopy.ts`. La búsqueda es `<DocsSearch>`, en `SiteSearch`, y el pie, `<UIFooter>`, en `SiteFooter`.
- Lo que queda de CSS en una página o un componente es disposición y sólo lee las variables públicas de UI (`--color-*`, `--radius-*`, `--font-*`, `--text-*`).

## Lo único propio: imágenes y efectos

| Dónde                            | Qué                                                                                                                                                                                                                         |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `app/styles/main.css`            | Las figuras isométricas (`.iso`): trazos finos mezclados del texto y el fondo, con las etiquetas en las unidades de cada dibujo (`--fig-text`, en `px` del `viewBox`). Su acento, `--figure-accent`, es la marca si la hay. |
| `app/components/CatFigure.meeko` | El dibujo de Meeko: su geometría, la mezcla del trazo medio y los ojos con el acento.                                                                                                                                       |
| `app/pages/index.meeko`          | El titular en dos tonos, la entrada de los controles y la demo (`settle`, `rise`, con `prefers-reduced-motion`), los títulos de capítulo, los `--fig-text` de cada figura y la escena del editor de la FIG. 04.             |
| `app/components/LiveDemo.meeko`  | La ventana que se funde con el fondo (`mask-image`), la trama de puntos del resultado y los destellos al cambiar una señal, con `--color-series-3`, el tono de la nariz de Meeko.                                           |

Todo lo demás, también dentro de esos archivos (textos, botones, leyendas de figura), es de UI: los controles son `UIButton` y `UIBadge`, y las fuentes y los tamaños salen de sus variables.

## Reglas al tocar este sitio

1. Un `<button>`, `<input>`, `<dialog>` o `<table>` a mano, un hex, un `font-size` o un `font-family` fuera de las variables no entran. Las únicas excepciones son las de la tabla.
2. No hay `--ui-*`: una pieza se ajusta con sus props (`variant`, `border`, `status`) y lo que no exista se pide a UI.
3. Claro y oscuro salen de las variables: no escribas reglas por tema.
4. `variant="inverted"` es la acción principal, una por pantalla. El color significa estado, acción o aviso.
5. Cada `<style scoped>` debe poder leerse como disposición. Si describe un aspecto, ese aspecto falta en UI.
6. El HTML que se inyecta con `html` se envuelve en atributos `data-*`, no en clases: `UIProse` deja de dar estilo por debajo de cualquier elemento con `class`.
