# Contrato visual de Meeko

`packages/ui` es la única fuente de diseño. `apps/meeko`, `apps/ui`, `apps/i18n`, `apps/dashboard` y `packages/docs` usan estos tokens: mismos colores, tamaños y fuentes. Una app sólo puede diferir en imágenes y efectos. Si falta algo, se añade aquí, nunca en la app.

**La dirección:** neutros limpios, bordes finos, un violeta eléctrico usado con moderación y tipografía compacta y precisa.

## Reglas

1. Lee `var(--ui-*)`. Ningún hex, tamaño, duración o peso suelto fuera de `src/app/styles/tokens.css` y `palette.css`. `tests/tokens.test.mjs` lo comprueba en las hojas y los componentes de UI. La única excepción es el ancho de un `@media`, porque CSS no admite variables ahí.
2. Usa el token de uso, no el paso: `--ui-border`, no `--ui-color-surface-6`. Lee un paso sólo para algo que ningún token de uso cubra, como una ilustración. Un componente lee el token **contextual** (`--ui-foreground`, `--ui-border`, `bg-ui-control`…) y no el semántico (`--ui-color-text`, `--ui-color-border`): el contextual sigue a la superficie donde se pinta, el semántico es el de la página.
3. Tema con `data-theme` en `<html>`, nunca `.dark`. Los tokens ya cambian solos: no escribas reglas por tema.
4. El violeta es para la acción principal, el foco, la selección y lo que está activo. Si todo es violeta, nada destaca.
5. Plataforma antes que JavaScript. Los navegadores antiguos funcionan, sin animación.

Las portadas comparten `UIPage` y `UIPageHeader layout="landing"`. Sus acciones y escaparates son las clases `docs-actions` y `docs-showcase` de la base documental (`packages/docs`), que comparten las webs de UI e i18n; la portada del framework define sus propias secciones. Cada producto aporta sólo su texto y su demo.

## Color

Pasos de cada escala: 1-2 fondos, 3-5 controles, 6-8 bordes, 9-10 sólidos, 11-12 texto.

### Cuatro niveles

Cada nivel consume el anterior, y sólo el tercero cambia de una superficie a otra:

1. **Fuentes:** en `palette.css`, por tema, el fondo y el texto de la página (`--ui-color-surface-1` y `-12`) y el paso 9 de cada color semántico (`primary`, `secondary`, `info`, `success`, `warning`, `danger`; además `cyan` y `orange`, para el código y el editor), y los tonos de Radix en `hues.css`.
2. **Semánticos:** `--ui-color-<color>-<1..12>`, `-contrast`, `--ui-color-bg`, `--ui-color-text`… (la tabla siguiente). El navegador los deriva de las fuentes y es lo que sobrescribe `ui.tokens`; los componentes sólo los leen para declarar un contexto.
3. **Contextuales:** los declara la página (`:root` y cualquier `[data-theme]`) y cada superficie, y los heredan sus descendientes (la tabla de «Contexto»).
4. **De componente:** el tono local de un control (`tone-primary`, `tone-auto`… con `--ui-tone-1…12`, `--ui-tone-contrast`) y las familias `--ui-<componente>-*`.

### Contexto

Una superficie (`ui-surface-solid`, `-soft`, `-subtle`, `-neutral`, `-raised` y `ui-surface`, de `surfaces.css`) pinta su fondo y su texto y **vuelve a declarar** estos tokens para su contenido: una variable que usa `var()` se resuelve en el elemento que la declara, así que declararlos sólo en `:root` los congelaría con los colores de la página. Un componente que es a la vez un tono y una superficie (`UICard`, `UILinkCard`, `UIAlert` y `UIToast` con `color`) separa los dos papeles: su raíz sólo se pinta con su tono (`ui-paint-solid`, `-soft`, `-subtle`, que no declaran tokens) y sus elementos interiores declaran el contexto (`ui-context-solid`, `-soft`, `-subtle`, las mismas declaraciones que `ui-surface-*`). Un mismo elemento no puede leer el acento de su padre (`tone-auto`) y declarar el de su contenido a partir de él: sería un ciclo y la caja no pintaría nada. La utilidad de Tailwind va en la segunda columna (`theme.css`, `@theme inline`).

| Token                                                   | Utilidad                                                      | Para                                               | Mínimo      |
| ------------------------------------------------------- | ------------------------------------------------------------- | -------------------------------------------------- | ----------- |
| `--ui-surface`                                          | `bg-ui-surface`                                               | Fondo de la superficie actual                      | -           |
| `--ui-foreground`                                       | `text-ui-foreground`                                          | Texto                                              | 4,5:1       |
| `--ui-foreground-muted`                                 | `text-ui-muted`                                               | Texto secundario                                   | 4,5:1       |
| `--ui-foreground-subtle`                                | `text-ui-subtle`                                              | Iconos y decoración                                | 3:1         |
| `--ui-placeholder`                                      | `placeholder:text-ui-placeholder`                             | Placeholder, sobre `--ui-control`                  | 4,5:1       |
| `--ui-border`                                           | `border-ui-border`                                            | Separadores y bordes decorativos                   | -           |
| `--ui-border-strong`                                    | `border-ui-border-strong`                                     | Borde de un control de formulario                  | 3:1         |
| `--ui-control`, `-hover`, `-active`                     | `bg-ui-control`, `-hover`, `-active`                          | Fondo de campos y controles neutros                | -           |
| `--ui-hover`, `--ui-active`, `--ui-selected`            | `bg-ui-hover`, `-active`, `-selected`                         | Fondo de filas, opciones e items neutros           | -           |
| `--ui-focus`                                            | `outline-ui-focus`, `ring-ui-focus/25`, `border-ui-focus`     | Línea, halo y borde de foco                        | 3:1         |
| `--ui-accent-1` … `-12`, `--ui-accent-contrast(-hover)` | `bg-ui-accent` (9), `-hover` (10), `text-ui-accent-text` (11) | La escala del acento: lo que pinta `color="auto"`  | la de Radix |
| `--ui-accent-3`, `-4`, `-7`                             | `bg-ui-accent-soft`, `-soft-hover`, `border-ui-accent-border` | Fondo, hover y borde suaves del acento             | -           |
| `--ui-autofill`                                         | `bg-ui-autofill`                                              | Tinte de un campo autorrellenado (`--ui-accent-2`) | -           |
| `--ui-invalid`                                          | `border-ui-invalid`                                           | Borde de un control inválido                       | 3:1         |

- **El acento** de la página y de las superficies neutras es `primary`. Sobre una superficie sólida se invierte (`--ui-accent-9` es el texto de contraste y `--ui-accent-contrast`, el sólido), y sobre una suave es su escala desplazada para que los pasos 2-5 no coincidan con el fondo. Un componente con `color="auto"` toma la clase `tone-auto`, que apunta a esta escala.
- **Una página sin superficies de color** se ve como antes: los valores del contexto neutro son los tokens semánticos (`--ui-foreground: var(--ui-color-text)`), y `ui.tokens` sigue llegando a ella.
- **No hay `--ui-inverse`:** una caja invertida usa `--ui-foreground` de fondo y `--ui-surface` de texto. Deshabilitado es una opacidad (`--ui-opacity-disabled`), no un color.
- **Foco:** una línea sólida de `--ui-focus` de 2px (`outline`, 3:1 sobre la superficie en todos los contextos) y, fuera de ella, un halo del mismo color al 25 % de 2px más (el `ring` de Tailwind, una `box-shadow` que se suma a la sombra de una elevación). Hacia dentro en filas y paneles que recortan.
- **Inválido:** `--ui-invalid` es `--ui-color-danger` en la página y en las superficies neutras y, en una de color, `danger` mezclado hacia el texto de la superficie (un rojo más claro o más oscuro que se distingue de ella). El mensaje dice por qué.
- **Una fuente por rol:** cada tema declara el fondo y el texto de la página y el paso 9 de cada color; el navegador deriva el resto (`palette.css`). Rellenos y bordes (1-8): la fuente mezclada en OKLCH con el fondo, con el croma realzado (`--ui-tint-chroma`). Hover del sólido (10): se aleja del texto del sólido, así que el texto no cambia al pasar el puntero (`-contrast-hover` es igual a `-contrast`). Texto (11, 12): la fuente a una luminosidad OKLCH fija por tema (4,5:1). `-contrast`: `contrast-color()`. El neutral mezcla el texto en el fondo. No hay escala `pink` ni contrastes fijos.
- **Colores explícitos:** un color semántico explícito (`color="danger" variant="outline"`, la variación de `UIStat`, el error de un campo) es su fuente más el fondo y el texto de su contexto. En la página y en las superficies neutras es su escala. Dentro de una superficie de color (sólida, suave o sutil) toma de ella el texto, los rellenos y los bordes (`--ui-tone-on-*`): pierde el matiz (un error rojo dentro de una card morada es del color del texto de la card) pero tiene su contraste; sólo su sólido conserva el matiz, y en una superficie sólida se mezcla hacia el texto. Un tono sobre su propia superficie (una card `soft` `warning`) se pinta con la paleta de la página. Los tonos de Radix no reaccionan a la superficie.
- **Color de marca:** `ui.tokens.primary` (o `secondary`, `success`, `info`, `warning`, `danger`) con un color de marca (hex, `oklch()`, `var(…)` o cualquier color CSS) es el paso 9 y toda la escala lo sigue en el navegador, en los dos temas; no se genera nada al cargar la configuración.
- **Requisito de navegador:** `contrast-color()` (Chrome 147, Firefox 146, Safari 26), color relativo y `color-mix()`. No hay alternativa para navegadores sin ellos.
- **Compromisos aceptados:** la fuente `warning` en claro es un ámbar vivo (`#ffc53d`) con texto negro: tintes amarillos, pero su sólido y un control marcado quedan a ~1,6:1 sobre fondos claros (WCAG pide 3:1). En oscuro, la fuente se mezcla a una luminosidad fija, así que los rellenos de todos los colores tienen la misma luminosidad, y el texto lleva sólo el croma que cabe en sRGB: ahí todo llega a su contraste.
- **`prefers-contrast: more`:** `--ui-border` pasa a `--ui-border-strong` (la línea del foco ya llega a 3:1). **`forced-colors`:** los bordes y el `outline` de foco siempre existen; el halo, una sombra, desaparece.
- **Superficie propia:** `surface="#7c3aed"` (la prop de `UICard` y de los componentes con superficie) o la clase `ui-surface` con `--ui-surface-source`. El texto, los bordes y `color="auto"` salen de ese color con `contrast-color()`.
- **Qué no garantiza:** las mezclas de las superficies sólidas, las transparencias, una imagen o un degradado detrás del contenido y una utilidad de color de la app (`bg-red-500`) no establecen un contexto. `tests/` mide el contraste efectivo de cada superficie, tono y variante en un navegador real.
- **Temas anidados:** `data-theme="light"` y `"dark"` valen en cualquier elemento y redeclaran paletas, contexto y `color-scheme`. Una regla de la app que redefina un token para un tema debe ir en `:root, [data-theme]`.

La guía interactiva, con el contraste de cada muestra, está en la web de UI (`/colors`); el código para escribir un consumidor o una superficie, en [`docs/ui-api.md`](https://meekojs.com/docs/ui-api#color-contextual).

### Semánticos

| Para                              | Token                                                                                                      | Paso                                                    |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| Fondo de la página                | `--ui-color-bg`                                                                                            | surface 1                                               |
| Banda o zona discreta             | `--ui-color-bg-subtle`                                                                                     | surface 2                                               |
| Card, panel, tabla                | `--ui-color-surface`                                                                                       | surface 2                                               |
| Popover, modal                    | `--ui-color-surface-raised`                                                                                | 1 claro, 3 oscuro                                       |
| Fondo de control                  | `--ui-color-control`, `-hover`, `-active`                                                                  | surface 3, 4, 5                                         |
| Separador, borde de card          | `--ui-color-border`                                                                                        | surface 6                                               |
| Borde de control de formulario    | `--ui-color-control-border`, con 3:1 o más                                                                 | surface 9, 10 oscuro                                    |
| Borde discreto de un panel        | `--ui-color-border-strong`                                                                                 | surface 8                                               |
| Borde de un control de formulario | `--ui-color-control-border` (3:1 o más)                                                                    | surface 9, 10 oscuro                                    |
| Texto                             | `--ui-color-text`                                                                                          | surface 12                                              |
| Texto suave y placeholder         | `--ui-color-text-soft`                                                                                     | surface 11                                              |
| Acción principal                  | `--ui-color-primary`, `-hover`, `-active`                                                                  | primary 9, 10, mezcla                                   |
| Texto sobre la acción             | `--ui-color-primary-contrast`, `-contrast-hover`                                                           | contrast-color()                                        |
| Fondo activo discreto             | `--ui-color-primary-soft`, `-soft-hover`, con `--ui-color-primary-text`                                    | primary 3, 4, 11                                        |
| Borde violeta                     | `--ui-color-primary-border`                                                                                | primary 7                                               |
| Código en prosa y bloques         | `--ui-color-code-soft`, `-header`, `-border`, `-text`                                                      | cyan 3, 2, 6, 12                                        |
| Foco                              | `--ui-focus-ring`: línea de 2px de `--ui-color-ring`, pegada, y `--ui-focus-halo`: halo de 2px más al 25 % | primary 9 (oscurecido hasta 3:1 en claro), 11 en oscuro |
| Selección de texto                | `--ui-color-selection`                                                                                     | primary 5                                               |
| Campo autorrellenado              | `--ui-autofill` del contexto (`--ui-accent-2`), bajo el texto del campo                                    | primary 2                                               |
| Fondo de un modal abierto         | `--ui-color-overlay`                                                                                       | negro al 50 %                                           |

**Estados:** `info`, `success`, `warning` y `danger` tienen la misma forma. Ejemplo con `danger`: `--ui-color-danger` (sólido, borde de un campo inválido), `-hover`, `-soft` (fondo), `-border` y `-text` (texto de error).

**Etiquetas y avisos:** `UIBadge`, `UIAlert`, `UIToast`, `UIAvatar`, `UISparkline`, el enlace de `UIStat`, el ítem `danger` de `UIMenu` y la etiqueta destacada de `UINavigationTree` no leen esos tokens semánticos: pintan con los pasos de la escala de su `color` (`--ui-color-<color>-3` de fondo, `-11` de texto y `-7` de borde). `ui.tokens` asigna también los pasos que nombra; redefinir sólo `-soft`, `-text` o `-border` en CSS no los cambia.

**Texto sobre un sólido:** usa siempre `--ui-color-<escala>-contrast`, con cualquier escala, incluidas `surface`, `cyan` y `orange`. Es `contrast-color()`: blanco o negro, el de más contraste en cada tema. Sobre el paso 10, usa `--ui-color-<escala>-contrast-hover`: el texto no cambia: el paso 10 se aleja del texto del sólido y `-contrast-hover` es igual a `-contrast`.

```css
.alert-action {
	background: var(--ui-color-danger);
	color: var(--ui-color-danger-contrast);
}
.alert-action:hover {
	background: var(--ui-color-danger-hover);
	color: var(--ui-color-danger-contrast-hover);
}
```

### Paleta de gráficos

`<UIChart>` pinta sus series con `--ui-chart-1` a `--ui-chart-8`, declarados en `tokens.css`. Cada uno es un color de la paleta con la luminosidad acotada por tema:

- **Origen:** el paso 9 de un color (`info`, `orange`, `secondary`, `warning`, `cyan`, `danger`, `primary`, `success`), con su tono y su croma, pero con `oklch(from … clamp(min, l, max) c h)`. En claro, la luminosidad va de 0,45 a 0,60; en oscuro, de 0,60 a 0,69 (`--ui-chart-lightness-min` y `-max`). Cada banda mantiene 3:1 sobre la página de su tema, así que el ámbar de `warning` pasa a dorado en claro. Como se deriva del paso 9, cambiar un color de marca cambia la paleta entera.
- **Orden:** `-1` info, `-2` orange, `-3` secondary, `-4` warning, `-5` cyan, `-6` danger, `-7` primary, `-8` success. Es el orden de las series, no un significado: cada posición tiene un color fijo. Así, dos series vecinas se distinguen con protanopía y deuteranopía (ΔE OKLab de 13 o más entre consecutivas, en los dos temas), y el gráfico se lee sin leyenda de color.
- **Regla de uso:** un gráfico usa `--ui-chart-n` y no colores semánticos sueltos. Un `--ui-color-danger` en una serie diría «error» donde sólo es una serie más. El violeta no se reserva aquí: `--ui-chart-7` es una serie más, no la acción principal. `--ui-chart-neutral` (paso 9 de `surface`) queda fuera de la secuencia, para una línea de referencia.
- **Tamaño:** las alturas `--ui-chart-height-sm`, `-md` y `-lg` (10, 16 y 22rem) y los anchos de contenedor `--container-chart-narrow`, `-medium` y `-wide` (24, 36 y 52rem, en `theme.css`). Por debajo de cada ancho, el gráfico muestra menos etiquetas de categoría.

## Escala fluida

La interfaz crece con la pantalla en un solo sitio, la base global: `html { font-size: clamp(100%, 82% + 0.2vw, 137.5%) }`. Todos los tokens de tamaño, espacio, radio y control están en `rem`, así que crecen a la vez.

| Pantalla | Raíz con el navegador a 16px |
| -------- | ---------------------------- |
| 390      | 16px                         |
| 1440     | 16px                         |
| 2560     | 18px                         |
| 3840     | 21px                         |

- **El lector manda.** Los porcentajes parten del tamaño de letra de su navegador, y el zoom funciona porque reduce el viewport. Nunca uses sólo `vw` ni `px` en la raíz.
- **Escribe en tokens o en `rem`.** Lo que se escribe en `px` no crece: sólo el grosor de un borde, el anillo de foco y las sombras.
- **Sin la base** (`ui: { base: false }`) no hay escala: la decide la aplicación.

**Lo mínimo para leer:** el cuerpo de una documentación y `UIProse` usan `lg` (1rem). La navegación lateral, las tablas y los controles, `md` o más. Ningún texto de lectura baja de `sm`: `xs` queda para un badge o un metadato suelto.

## Tipografía

`--ui-font-sans` es Geist y `--ui-font-mono`, Geist Mono, las dos variables y alojadas en el paquete, con las del sistema de respaldo; `--ui-font-display` sigue a `--ui-font-sans`. La mono es para código y datos, no un adorno «técnico», y va sin ligaduras: el código enseña los caracteres escritos. En una tabla, un nombre no se corta: un tipo largo se parte por sus espacios y, si aun así no cabe, la tabla se desplaza dentro de su contenedor.

| Tamaño                               | rem        | Para                                | Interlineado | Tracking  |
| ------------------------------------ | ---------- | ----------------------------------- | ------------ | --------- |
| `--ui-font-size-xs`                  | 0,75       | Badge, metadatos                    | `snug`       | `normal`  |
| `--ui-font-size-sm`                  | 0,8125     | Etiqueta, ayuda, error, descripción | `normal`     | `normal`  |
| `--ui-font-size-md`                  | 0,875      | Control, tabla, texto de interfaz   | `snug`       | `snug`    |
| `--ui-font-size-lg`                  | 1          | Lectura (`body`)                    | `normal`     | `normal`  |
| `--ui-font-size-xl`                  | 1,125      | Título de card y de modal           | `snug`       | `tight`   |
| `--ui-font-size-2xl`                 | 1,375      | Título de sección                   | `snug`       | `tight`   |
| `--ui-font-size-3xl`                 | 1,75       | Título de página                    | `tight`      | `tight`   |
| `--ui-font-size-4xl`, `-5xl`, `-6xl` | 2,25, 3, 4 | Portadas                            | `tight`      | `display` |

- **Título de página:** `--ui-page-title-size` y `--ui-page-title-tracking` son el único sitio de este tamaño: los leen `UIPageHeader`, el `h1` de `UIProse` y el del editor. Una portada usa `--ui-landing-title-size`.
- **Papeles de texto:** `UIText size="body|lead|heading-sm|heading-md|heading-lg|heading-xl|display"` lee `--ui-text-<papel>-size`, `-line-height` y `-tracking`, que por defecto son pasos de esta escala (`body` es `lg` con `relaxed`; `heading-lg`, el título de página; `display`, `--ui-landing-title-size`). Una marca redefine los tokens, también con tamaños fluidos, y `--ui-font-display` (la familia de `font="display"`, por defecto la de la interfaz).
- **Interlineado** (`--ui-line-height-*`): `none` 1, `tight` 1,2, `snug` 1,35, `normal` 1,5, `relaxed` 1,65.
- **Peso** (`--ui-font-weight-*`): `regular` 400, `medium` 500 en etiquetas y controles, `semibold` 600 en títulos y `bold` 700 sólo en portadas.
- **Tracking** (`--ui-tracking-*`): `normal` 0, `snug` -0,006em, `tight` -0,014em, `display` -0,025em.

## Espacio y forma

- **Espacio:** `--ui-space-<n>`, en pasos de 0,25rem: `0`, `0-5`, `1`, `1-5`, `2`, `3`, `4`, `5`, `6`, `8`, `10`, `12`, `16`, `20`, `24`. Junta lo relacionado (`1-5`, `2`) y separa los grupos (`5` en adelante).
- **Radios:** `--ui-radius-xs` 3px, `-sm` 4px (opción de una lista), `-md` 6px (controles), `-lg` 8px (cards, popovers), `-xl` 12px (modales), `-full` (badges, `pill`).
- **Bordes:** `--ui-border-width` (1px). No uses bordes de color gruesos en un lateral.
- **Sombras:** `--ui-shadow-sm`, `-md` (popover, card con `elevation="md"`), `-lg` (modal). En oscuro un panel se eleva con `--ui-color-surface-raised`; la sombra sólo separa lo que se solapa.
- **Página:** `--ui-page-width` (`--ui-container-2xl`, 96rem) es el ancho de `UILayoutDocs`, y `UIHeader` y `UIFooter` lo siguen. El texto se limita a `--ui-prose-measure` (75ch), el título de `UISectionHeader` a `--ui-heading-measure` (40ch, en `ch` de su propio cuerpo), y el código, las tablas y las demos, a `--ui-prose-width` (`--ui-container-lg`). Así no queda media pantalla vacía en 2K ni hay líneas interminables.
- **Contenedor:** `--ui-container-xs` 26rem, `-sm` 40rem, `-md` 48rem, `-lg` 64rem, `-6xl` 72rem, `-xl` 80rem, `-2xl` 96rem, `-3xl` 120rem, `-4k` 240rem. Márgenes: `--ui-container-gutter-sm`, `-md`, `-lg`. Mejor `<UIContainer>` que leerlos a mano.

## Controles

| Tamaño | Alto                             | Alto táctil | Padding                   | Texto                       |
| ------ | -------------------------------- | ----------- | ------------------------- | --------------------------- |
| `sm`   | `--ui-control-height-sm` 1,75rem | 36px        | `--ui-control-padding-sm` | `--ui-control-font-size-sm` |
| `md`   | `--ui-control-height-md` 2,25rem | 40px        | `--ui-control-padding-md` | `--ui-control-font-size`    |
| `lg`   | `--ui-control-height-lg` 2,75rem | 44px        | `--ui-control-padding-lg` | `--ui-control-font-size-lg` |

Con `pointer: coarse` los altos crecen solos, y los inputs usan `--ui-input-font-size` a 16px para que iOS no amplíe la página al enfocarlos.

**Hueco de la barra de desplazamiento:** ni un `<dialog>` ni su `::backdrop` llegan a pintarlo, y sólo admite el color de fondo de la raíz. Con un modal abierto, la base le da `--ui-color-overlay-solid`, y `--ui-color-surface-raised` con un `UIDrawer` al final, que lo toca. Si cambias `--ui-color-overlay`, cambia también ese token.

## Estados

| Estado        | Cómo                                                                                                                                                                                                                                       |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Hover         | Fondo un paso más: `--ui-control-hover` (`--ui-hover` en una fila) o `-hover` del tono. Con `--ui-duration-fast`.                                                                                                                          |
| Pulsado       | `--ui-control-active` (`--ui-active`) o `-active` del tono.                                                                                                                                                                                |
| Foco          | Siempre `:focus-visible`, con la línea `outline-ui-focus` y el halo `ring-ui-focus/25` (`--ui-focus` de la superficie); un campo pasa además su borde a `border-ui-focus`, y el disparador de una lista lo conserva mientras está abierta. |
| Deshabilitado | `opacity: var(--ui-opacity-disabled)` y `cursor: not-allowed`.                                                                                                                                                                             |
| Solo lectura  | El atributo `readonly`: fondo `bg-ui-panel`, sin cambio al pasar el puntero y `cursor: default`. Sigue siendo enfocable y se envía con el formulario.                                                                                      |
| Inválido      | `aria-invalid="true"`, borde y foco `--ui-invalid` (`--ui-color-danger` en la página) y mensaje en `tone-danger text-tone-11` (reacciona a la superficie).                                                                                 |
| Seleccionado  | `--ui-selected`, o `bg-ui-accent-soft` si es el acento de la vista. Nunca cambia el peso: un texto más grueso es más ancho y mueve el diseño. La elegida de `UISelect` lleva una marca.                                                    |
| Fila activa   | `--ui-active` y `--ui-option-active-ring`, con `--ui-focus` y 3:1 o más, igual en `UISelect`, `UICombobox` y `UICommandPalette`.                                                                                                           |

Un segmento elegido se rellena con `bg-ui-accent`, sin marco. Una pestaña elegida lleva el texto `text-ui-accent-text` y su indicador, sin línea bajo la fila.

## Comportamiento

Lo que un componente hace igual que los demás. Una regla nueva se escribe aquí antes de aplicarla en un segundo componente.

- **El foco nunca cae en `<body>`.** Si una acción quita o deshabilita el elemento enfocado, el foco pasa antes a su vecino: el botón contrario de `UIPagination`, el adjunto siguiente de `UIAttachmentGroup`, el aviso siguiente de `UIToast` o lo que sigue a un `UIAlert` cerrado.
- **Cargando no es vacío.** Con `loading` y sin datos se pinta un esqueleto con un `role="status"`, nunca el texto de vacío. Con datos, el contenido se atenúa con `--ui-opacity-disabled` y no cambia de tamaño. El texto de vacío sólo aparece cuando la carga terminó.
- **Un error dice por qué.** Un borde rojo solo no basta: un control inválido enlaza con `aria-describedby` un texto que lo explica (`UISelect` obligatorio y vacío: «Elige una opción»), y el anuncio de un fallo incluye su motivo. Si la aplicación ya muestra su error, el componente no añade otro.
- **Un control anuncia lo que hará.** Un botón que cambia de etiqueta («Mostrar» y «Ocultar») no lleva además `aria-pressed`; un botón que no puede hacer nada se deshabilita o no se pinta (los controles de un `UICarousel` de una diapositiva).
- **Como el control nativo.** Lo que sustituye a un control nativo se comporta como él: Tab confirma la opción activa de `UISelect`, el `reset` del formulario devuelve su valor inicial y lo escrito antes de hidratar se conserva.
- **Ningún landmark vacío ni repetido.** Un `<nav>` sin contenido no se pinta, y dos del mismo componente llevan nombres distintos. Una zona con `tabindex="0"` que se desplaza lleva `role="region"` y un nombre.
- **Las listas llevan clave por posición o por destino, no por texto.** Dos elementos con la misma etiqueta son válidos.
- **Un modal bloquea la página.** `UIModal`, `UIDrawer` y `UICommandPalette` comparten `modalScrollLock`: la página no se desplaza ni salta de lado. Lo que debe seguir usable sobre un modal (los avisos de `UIToast`) vive dentro del modal superior. Un cierre que puede perder trabajo se veta con `beforeDismiss`.
- **Un aviso da tiempo a leerlo.** El plazo de `UIToast` se detiene con el puntero encima, con el foco dentro y con la pestaña oculta; con acciones o `color="danger"` es de 10 s. Por encima de cinco avisos se retira el más antiguo que no sea persistente.
- **El teclado respeta la escritura.** Una tecla pulsada durante una composición IME (`event.isComposing`) no elige ni cierra nada. Las flechas horizontales se invierten en RTL.
- **Lo que se repite solo, se detiene solo.** Una petición automática que no trajo nada (el historial de `UIMessageScroller`) no se repite hasta que el lector vuelve a pedirla. Un temporizador compartido (la hora relativa de `UIMessage`) es uno para toda la página y se para con la pestaña oculta.
- **Un modal entra cuando tiene algo que mostrar.** Mientras su contenido carga sólo se ven el fondo y un indicador en el centro, que se pueden cancelar; una vez a la vista no se vuelve a ocultar. Al cerrarse, lo que muestra no cambia hasta que termina la salida (`utils/frozen-dialog`).
- **Un diálogo empieza en su contenido.** Al abrir `UIModal` o `UIDrawer` el foco cae en el primer control del cuerpo o en el que lleve `autofocus`; el botón de cerrar es el último del orden de tabulación. Con `pointer: coarse` un campo de texto no recibe el foco solo.
- **Lo que hace el botón derecho lo hace una pulsación larga.** `UIContextMenu` abre a los 500 ms de un toque quieto. Lo que se ve al pasar el puntero se mantiene al tocar (`UIChart`).
- **Lo que toca un borde de la pantalla respeta `env(safe-area-inset-*)`,** con el espacio de siempre como mínimo: `max(var(--ui-space-4), env(safe-area-inset-bottom))`. Las alturas ligadas a la ventana usan `dvh`.
- **Una pantalla, una barra de desplazamiento.** Se desplaza el documento, que reserva siempre el hueco de su barra (`scrollbar-gutter: stable`) para que nada salte de lado. Un armazón a la altura de la ventana (`UILayoutChat`, `UILayoutDashboard scroll="main"`) usa `windowShell`: devuelve ese hueco y contiene lo posicionado, y la barra es la de su zona. Una columna lateral puede desplazarse, pero enseña su barra sólo mientras se usa. Lo que se queda fijo arriba lleva `clearOfHeader`, para que un ancla no acabe debajo. Mientras un modal bloquea la página, `100vw` recupera ese hueco: `--ui-scroll-lock-gutter` vale su ancho (y `0px` el resto del tiempo), y la letra base lo descuenta; haz lo mismo con lo que midas en `vw`.
- **Una fila que desborda lo enseña.** `ui-scroll-fade-x` (`scrollFadeX` en las recetas) difumina el lado con contenido oculto, sin JavaScript, y el elemento actual se lleva a la vista con `revealCurrentOnChange`.
- **Un enlace que abre otra pestaña lo dice** a los lectores de pantalla con `textLink.external`, salvo que lleve su propio `aria-label`.
- **Lo que abre una pantalla estrecha se cierra al ensancharla.** El menú de `UIHeader` y el cajón de `UISidebar` usan `closeWhenWide`.

## Tokens de componente

Un componente con algo propio que personalizar lo lee de una familia `--ui-<componente>-*`, declarada en `tokens.css` sobre los tokens globales: cambiar la familia retoca sólo ese componente, y cambiar el token global lo cambia todo. Las props eligen tratamiento y semántica (`variant`, `color`, `size`, `radius`) entre los valores de la receta del componente, nunca un color ni un tamaño libres.

| Familia                      | Qué pinta                                                                                                                                                                  |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--ui-card-*`                | `UICard`, opcionales: `padding` (sustituye al de la prop `padding`), `title-size`, `description-size` y `header-gap`.                                                      |
| `--ui-stat-*`                | `UIStat`, opcionales: `value-size`, `value-weight`, `label-size`, `detail-size` y `gap`, además de `intrinsic-width` y `trend-width`.                                      |
| `--ui-table-*`               | `UITable`, opcionales: `font-size`, `cell-padding-x`, `cell-padding-y` (sustituyen a `density`), `header-background`, `header-color`, `footer-background`, y `column-min`. |
| `--ui-button-*`              | Botones (`UIButton`, `UIIconButton`, `UICopyButton`), opcionales: `text-transform` y `tracking`, sin tocar los demás controles.                                            |
| `--ui-menu-*`                | `UIMenu`, `UIContextMenu` y `UIMenubar`, opcionales: `min-width` del panel, y en cada ítem `font-size`, `gap` y `icon-color`.                                              |
| `--ui-toggle-group-*`        | `UIToggleGroup` con `variant="underline"`, opcional: `gap` entre las pestañas. Los looks pegados no la leen: su borde compartido no admite separación.                     |
| `--ui-avatar-*`              | `UIAvatar`: `size-sm`, `-md` y `-lg`, y `font-size-*` de las iniciales; el color y el radio son `variant`, `color` y `radius`.                                             |
| `--ui-copy-button-*`         | Opcionales, sin valor: sustituyen el color del resultado de `UICopyButton` (`copied-color`, `failed-color`), si el texto no va sobre un sólido.                            |
| `--ui-progress-*`            | `<progress>`: `height`, `radius`, `track`, `color`, y el ancho y la vuelta de la barra indeterminada.                                                                      |
| `--ui-meter-*`               | `<meter>`: `height`, `radius`, `track` y el color de cada región (`optimum`, `suboptimum`, `even-less-good`).                                                              |
| `--ui-file-*`                | `<input type="file">`: el texto y el botón, con el aspecto de un `UIButton` secundario `sm`.                                                                               |
| `--ui-navigation-progress-*` | La barra de una navegación del router: `height` (0 la quita), `color`, `error-color`, `delay` y `duration`, sólo para la hoja sin el módulo.                               |
| `--ui-navigation-menu-*`     | `NavigationMenu`: `column-width`, el ancho de cada columna del panel.                                                                                                      |
| `--ui-sidebar-*`             | `Sidebar`: `width` del panel, `width-icon` de su carril de iconos y `top`, donde empieza bajo una cabecera.                                                                |
| `--ui-split-view-*`          | `SplitView`: `list-min-width` y `detail-min-width`, los anchos mínimos de la lista y del detalle cuando van uno junto al otro, desde `lg`.                                 |
| `--ui-scroll-area-*`         | `ScrollArea`: `max-height-sm` a `-xl` (los valores de `maxHeight`), y `thumb` y `track`, opcionales.                                                                       |
| `--ui-resizable-*`           | `Resizable`: `handle-size` de la línea entre paneles, `hit-area` de su zona de arrastre y `grip-width` y `grip-length` del asa.                                            |
| `--ui-carousel-*`            | `Carousel`: `gap` entre diapositivas y `vertical-height` del visor de un carrusel vertical.                                                                                |
| `--ui-message-scroller-*`    | `MessageScroller`: `gap` entre mensajes y `padding` de la lista.                                                                                                           |
| `--ui-questionnaire-*`       | `Questionnaire`: `gap` entre el progreso, la pregunta y los botones.                                                                                                       |
| `--ui-tour-width`            | `Tour`: el ancho del panel de cada paso.                                                                                                                                   |
| `--ui-hover-card-*`          | `HoverCard`: `width` y los retrasos de apertura y de cierre (`open-delay`, `close-delay`).                                                                                 |
| `--ui-input-otp-*`           | `InputOTP`: `caret-duration`, lo que tarda en parpadear el cursor de la casilla activa.                                                                                    |
| `--ui-skeleton-*`            | `Skeleton`: `circle-size` y `rect-height`, el lado de `shape="circle"` y el alto de `shape="rect"`.                                                                        |
| `--ui-scroll-fade-size`      | El ancho del difuminado de una fila que desborda (`ui-scroll-fade-x`).                                                                                                     |
| `--ui-kbd-*`                 | `Kbd`: `min-width`, el ancho mínimo de una tecla.                                                                                                                          |
| `--ui-spinner-size-*`        | `Spinner`: `sm`, `md` y `lg`.                                                                                                                                              |
| `--ui-item-media-*`          | `Item`: `size-sm` y `-md`, el lado del medio (icono, avatar o imagen).                                                                                                     |
| `--ui-item-padding-x`        | `Item`: relleno lateral de la fila; sin declarar, cae al de cada `size`. `UIItemGroup flush` lo pone a 0.                                                                  |
| `--ui-bubble-*`              | `Bubble`: `max-width` en una conversación y `lines`, las líneas que muestra plegada.                                                                                       |
| `--ui-marker-*`              | `Marker`: `dot-size` de los puntos y `dot-duration` de su latido.                                                                                                          |
| `--ui-attachment-*`          | `Attachment`: el medio por tamaño, el ancho de la tarjeta (`card-width-*`), `card-ratio`, `scroll-width` y `grid-min`.                                                     |
| `--ui-trace-*`               | `Trace`: `marker-size`, el círculo de cada paso que su línea une con el siguiente.                                                                                         |
| `--ui-chart-*`               | `Chart`: las alturas (`height-*`), las barras, las líneas y sus marcas, el área, el atenuado y `category-width`. La paleta, en Color.                                      |

Los estilos de los elementos nativos van en la base, con `:where()`: especificidad cero, así que cualquier regla de la aplicación gana.

## Movimiento

`--ui-duration-fast` 120ms (color), `--ui-duration-base` 180ms y `--ui-duration-slow` 220ms (entrada de un panel). Curvas: `--ui-ease-out` para lo que aparece, `--ui-ease-in` para lo que se va y `--ui-ease-in-out` para lo que se desplaza. Respeta siempre `prefers-reduced-motion`.

**Qué usar:** la entrada de un panel, `@starting-style`. La salida o un cambio dentro de la página, una View Transition con `withViewTransition()` (`@meekojs/ui/runtime`). No uses JavaScript para animar.

**Cada efecto informa de algo:** de dónde sale un contenido, qué opción cambió, si una acción se hizo o qué valor se elige. Lo que sólo decora (inclinaciones, brillos que siguen al cursor) no entra.

| Efecto                   | Cómo                                                                                                                                                                 | Quién                                                                                         |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Plegar por la altura     | `disclosureFold` (`theme/base/disclosure.ts`)                                                                                                                        | `UIAccordion`, `UIDisclosure`, `UINavigationTree` y `UISidebar`.                              |
| Relleno que se desliza   | `segmentSlide` (`RadioGroup/theme.ts`): posicionamiento con ancla y una transición, porque un radio nativo ya ha cambiado cuando avisa y no cabe una View Transition | `UISegmentedControl` y `UIRadioGroup layout="segmented"`.                                     |
| Pulsación                | `--ui-press-scale`. Una caja invisible conserva el tamaño del botón para no perder el clic en su borde. Quien junta botones pone el token a `1`                      | `UIButton`, `UIIconButton` y lo que usa sus recetas; no en un grupo ni en la variante `link`. |
| Resultado que aparece    | `--ui-pop-scale`, sólo en el cambio y no en la primera pintura                                                                                                       | `UICheckbox`, `UICopyButton` y `UICodeBlock`.                                                 |
| Valor junto a lo marcado | Burbuja con `:active` y tooltip de `markTooltip` (`theme/base/mark-tooltip.ts`)                                                                                      | `UISlider showValue`, `UIChart` y `UISparkline interactive`.                                  |

**Los gestos** siguen al dedo con JavaScript, y eso no es animar: `trackSwipe` (`utils/swipe.ts`) escribe `translate` y `--ui-swipe` (de 0 a 1), y el regreso y la salida los anima la receta. `UIToast` se descarta hacia el final de la línea y `UIDrawer` hacia su borde, al pasar el 40 % del ancho o con un lanzamiento rápido. Reglas:

1. Un gesto es un añadido: el botón, Escape y el fondo hacen lo mismo, por el mismo camino (`beforeDismiss` incluido).
2. Sólo con el dedo o el lápiz, porque arrastrar con el ratón selecciona texto.
3. El desplazamiento vertical es del navegador (`touch-action: pan-y pinch-zoom`), y el gesto no empieza en un campo, en lo que se arrastra en horizontal ni en otra capa abierta dentro.
4. Con `prefers-reduced-motion` sigue al dedo, pero vuelve y sale sin animar.

**Reglas de las View Transitions:**

1. Da `view-transition-name` sólo durante tu tipo: `html:active-view-transition-type(mi-tipo) .x { view-transition-name: x; }`. Toda transición captura todos los elementos con nombre: un nombre permanente repite animaciones ajenas, y dos elementos con el mismo nombre cancelan la animación.
2. Dura 250 ms o menos: los clics durante una transición se pierden.
3. No abras un modal ni un `<select>` con View Transition: en WebKit el modal no se pinta hasta el final y el `<select>` no abre.

| Tipo             | Nombre                                          | Quién                                                                                                                             |
| ---------------- | ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `ui-modal-close` | `ui-modal`, `ui-drawer-left`, `ui-drawer-right` | Salida de `UIModal`, `UICommandPalette` y `UIDrawer`.                                                                             |
| `ui-tab`         | `ui-tabs-indicator`                             | Indicador de `UITabs`, sólo el grupo que cambia (`data-ui-tabs-active`).                                                          |
| `ui-toast-close` | `ui-toast`                                      | Salida de `UIToast`. No retiene los clics, porque cierra sola.                                                                    |
| `ui-toast-swipe` | `ui-toast-right`, `ui-toast-left`               | Salida de `UIToast` al descartarlo con el dedo, desde donde se soltó. No retiene los clics.                                       |
| `ui-table-sort`  | `match-element`, en cada fila                   | Filas de `UIDataTable` al ordenar, sólo en esa tabla, con 50 filas como máximo y sin desplazamiento propio. No retiene los clics. |
| `ui-theme`       | Ninguno: el fundido de la raíz                  | `UIThemeToggle`.                                                                                                                  |
| `meeko-route`    | `ui-navigation-tabs-indicator`                  | Indicador de `UINavigationTabs`, sólo en la fila con un enlace actual.                                                            |

**Sólo Chromium:** la salida de `UIPopover`, `UICombobox` y la lista de `UISelect` usa `allow-discrete`. Firefox y WebKit las cierran de golpe, porque cerrar con un clic fuera no se puede interceptar para envolverlo en una transición.

**`UIToast` no corta otra transición:** si al cerrarse hay una en curso, desaparece sin animar. `clear()` y `remove()` tampoco animan: varios avisos a la vez repetirían el nombre.

**Dos filas de `UINavigationTabs` con enlace actual en la misma página** duplican el nombre: esa navegación funciona, pero sin animación.

## Carga

El módulo hace el resto con `modules: ['@meekojs/ui']`; la app sólo empieza `app/styles/main.css` con `@import 'tailwindcss';` y `@import '@meekojs/ui';`:

- **`main.css`:** la entrada CSS del paquete (`@import '@meekojs/ui'`): paleta, tokens, `@font-face`, componentes y el tema de `theme.css`, con los `@source` de los componentes y las recetas en `src/` y `dist/`. La app la compila con su Tailwind 4, en una pasada con sus propias clases; el módulo registra `@tailwindcss/vite`. `meeko build` añade a la hoja un `@source not` por cada archivo de UI que la app no alcanza (`src/used-styles.ts`), así que sólo lleva las clases de lo que usa; `meeko dev` las compila todas. Las clases de los componentes viven en la receta de cada uno, su `theme.ts` (`src/app/components/Button/theme.ts`; `defineTheme()`, el `tv()` de `tailwind-variants` con Tailwind Merge), que comparten el catálogo y las clases de `theme/base/` y se publican en `@meekojs/ui/theme`, y leen los tokens a través de `theme.css`. Capas, en el orden de Tailwind: `components`, lo que aún se escribe a mano, y `utilities`, las utilidades de UI y de la app, por encima. Cualquier regla sin capa de la app gana a ambas. El tema se suma al de Tailwind por defecto y conserva el interlineado de cada `text-*` y la duración y la curva de los `transition-*`, que también usan las clases de la app: `theme.css` sólo retira, con `initial`, las fuentes por defecto del preflight. Las recetas no dependen de esos valores por defecto: cada `text-<tamaño>` lleva su `leading-*` o, si conserva el interlineado del padre, el modificador `/[inherit]` (`text-sm/[inherit]`), y cada `transition-*`, su `duration-*` y su `ease-*` (`ease-[ease]`, la curva de CSS, donde no tenía otra); `tests/tokens.test.mjs` lo comprueba en todas las recetas. `tones.css` (los tonos `tone-*`, la escala con la que pintan las variantes) y `surfaces.css` (los colores del contexto de la página y de cada superficie) van en la capa `components`. `hues.css` (`@import '@meekojs/ui/hues'`) añade, opcional, las escalas de Radix Colors y sus tonos `tone-<nombre>`; las genera `pnpm -F @meekojs/ui run generate:hues` desde `@radix-ui/colors`, y `generate:appearance` regenera las clases de cada variante (`theme/base/treatments.ts`) y `hues.ts`.
- **`base.css`:** reset, `body`, `color-scheme`, `::selection`, la selección de texto (el de una acción no se selecciona; el contenido, sí), barras de desplazamiento y foco, en la capa `@layer ui-base`, justo después del preflight de Tailwind (`base`). Cualquier regla sin capa de la app gana, y también cualquier capa que declare, porque ésta se registra primero. Se omite con `ui: { base: false }`.
- **La fuente:** se sirve en `/_meeko-ui/fonts/inter-latin-opsz-normal-2c295d99.woff2`, con su `preload`. La app no copia archivos ni escribe `@font-face`. La CSP sólo necesita `font-src 'self'`, y se sirve con CORS, así que también la carga un `<iframe sandbox srcdoc>` que lea `@meekojs/ui/styles/fonts.css`.

Una app no debe escribir su propio reset ni su `body`: borra los suyos al migrar.

## Editor de Markdown

`<UIMarkdownEditor>`, de `@meekojs/ui/editor`, pinta Crepe con los tokens. `src/app/styles/markdown-editor.css` asigna cada `--crepe-*` a un token de uso y sustituye a `classic.css` y `classic-dark.css`: `data-theme` cambia los colores sin reglas por tema, también en el CodeMirror de los bloques de código. No importes esos temas ni `theme/common/style.css`, que arrastra KaTeX y sus fuentes.

- **Títulos:** los tamaños de esta guía, no los de Crepe, que son de una página entera.
- **Lo que flota** (barra de formato, menú `/`, enlaces, lenguajes): `--ui-color-surface-raised`, con borde `--ui-color-border`.
- **Altura:** fija desde el primer pintado, con `--ui-markdown-editor-height`, para que no salte nada al llegar Crepe.
- **Código:** colorea con tokens TypeScript, JavaScript, HTML, CSS, JSON y los bloques de terminal (`sh`, `powershell`), cada uno cargado aparte. Cualquier otro lenguaje se ve sin color.

## Personalizar

Para una marca propia, `ui.tokens` o una hoja de la app:

```css
:root {
	--ui-color-primary-9: #0a7cff;
	--ui-radius-md: 0.5rem;
}
```

Para retocar la densidad o la letra de un componente, declara su familia (`--ui-<componente>-*`, véase «Tokens de componente») en `:root` o en un contenedor: las variables cubren color, tamaño, espacio, radio y letra, sin declarar nada se ve como siempre y no dependen del HTML interno del componente. Un cambio de estructura es una variante, no una variable.

Orden: `ui.tokens` y variables globales, familia del componente, props y variantes, y como último recurso `class` y `ui`.

Para retocar un componente concreto, `class` (el elemento raíz) y la prop `ui`, con clases por slot: `<UICard bind:ui="{ title: 'pricing-title' }">`. Las clases `.meeko-ui-*` y los atributos `data-*` que sólo daban estilo ya no existen; la [guía de migración](https://meekojs.com/docs/ui-api#migración-desde-las-clases-retiradas) da su equivalente.
