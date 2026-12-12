# Atributos y props estáticas

## Atributos según la etiqueta

En un `<component is>` con etiquetas, Meeko escribe cada atributo sólo mientras la etiqueta del momento lo admite según sus datos HTML, sin ternarios: `bind:href`, `target` y `rel` sólo en `<a>`, `bind:type` y `disabled` sólo en `<button>`. Los atributos globales (`class`, `id`, `style`, `title`, `hidden`, `tabindex`, `role`, `lang`, `dir`, `aria-*`, `data-*`…) y los eventos `on:` se escriben siempre; `aria-disabled` es global, así que vale para un enlace desactivado. `type` no cuenta como atributo de `<a>` ni de `<area>`, donde sólo es una sugerencia de tipo MIME. En los elementos normales nada cambia.

`meeko check` y el editor dan el error `MEEK112` en un atributo que no admite **ninguna** de las etiquetas posibles (`bind:colspan` en `'a' | 'button'`): Meeko no lo escribiría nunca. Desde `1.8`, con nombres de componente en `is`, la regla vale para todas las ramas: `'MeekoLink'` es un `<a>` sin `href`, y un componente admite sus props (véase [Nombres de componente en `is`](component-dynamic.md#nombres-de-componente-en-is)). Cuando `is` escribe sus etiquetas como literales, el editor completa sus atributos e indica en cuáles se aplica cada uno, y el hover de `component` muestra los elementos posibles.

## Valores de los atributos

Desde `1.8`, Meeko conoce los valores que el estándar HTML admite en cada atributo, a partir de sus datos HTML (generados del WHATWG, WAI-ARIA y `@mdn/browser-compat-data`): `type` de `<button>` es `"submit" | "reset" | "button"`, `hidden` es `"" | "hidden" | "until-found"`, `closedby` de `<dialog>` es `"any" | "closerequest" | "none"` y `aria-pressed` es `"true" | "false" | "mixed" | "undefined"`.

- **Tipos.** `AttributeValues<Tag, Name>` es la unión de esos valores (`never` en un atributo de texto libre, de ID, de sugerencias o de lista de palabras, como `href`, `popovertarget`, `rel` o `class`). `AttributeValueOf<Tag, Name>` es esa unión más cualquier valor de atributo (`string`, `number`, `boolean`, `null`, `undefined`), así que el editor sugiere los valores sin rechazar los demás; es el tipo de cada clave de `ElementAttributes<Tag>`, que conserva sus claves. Desde `1.10`, `StrictAttributeValueOf<Tag, Name>` es el tipo según la semántica del atributo: sólo sus valores en uno de conjunto cerrado (`"toggle" | "show" | "hide"` en `popovertargetaction`), `boolean`, `""` o su nombre en uno booleano y, en los demás, lo mismo que `AttributeValueOf`. En todos ellos, `null` y `undefined` omiten el atributo.
- **Error `MEEK122`.** `meeko check`, `meeko build` y el editor avisan cuando el valor es un literal de texto que no está entre los del estándar, comparado sin distinguir mayúsculas como en HTML: `<button type="sumbit">`, `bind:type="'sumbit'"` o una expresión cuyo tipo es una unión de literales. Desde `1.10` cada literal de la unión se comprueba por separado y el mensaje nombra los inválidos: `"show" | "shwo" | null` en `popovertargetaction` avisa de `"shwo"`, y `"show" | null` no avisa. También avisa de un ID vacío o con espacios en un atributo que nombra un elemento (`popovertarget=""`, `commandfor`, `interestfor`) y de un texto que no es `""` ni el propio nombre en un atributo booleano (`disabled="false"`). Un valor de tipo `string`, un número, un booleano o un atributo sin valores cerrados nunca avisan. Vale en los elementos HTML y SVG y en `<component is>` con etiquetas, con los valores de cualquiera de ellas; no en los elementos personalizados. Desde la `2.0` es un error; `check.attributeValues: "warn"` conserva el aviso de la 1.x (véase [APIs retiradas en 2.0](stability.md#apis-retiradas-en-20)).
- **Modo estricto.** Desde `1.10`, `check: { attributeValues: "strict" }` en `meeko.config.ts` hace que `meeko check`, `meeko build` y el editor den además el error `MEEK122` cuando un atributo con un conjunto cerrado de valores recibe un tipo amplio, como `string | null` en `bind:popovertargetaction`, en vez de una unión de sus valores (`StrictAttributeValueOf`). `null` y `undefined` siguen valiendo, y un literal inválido sigue siendo un aviso. La opción se lee sin ejecutar la configuración, así que debe ser un literal; por defecto es `"warn"`. `checkSource` admite también `attributeValues`.
- **SVG.** Desde `1.10`, los datos incluyen los elementos SVG, sus atributos y sus valores (de `@mdn/browser-compat-data` y las especificaciones de SVG, Filter Effects y CSS Masking), con sus mayúsculas: `viewBox`, `gradientUnits="userSpaceOnUse"`. Dentro de `<svg>`, el editor completa esos atributos y valores, y `ElementAttributes<"linearGradient">` los tipa; los cuatro nombres que comparten HTML y SVG (`a`, `script`, `style`, `title`) se escriben con el prefijo `svg:` (`ElementAttributes<"svg:a">`). Un elemento SVG sigue admitiendo cualquier otro nombre de atributo, y los valores de un atributo de presentación (`fill`, `stroke-linecap`) son sugerencias, porque también admiten cualquier valor CSS.
- **`hidden`.** Ya no es sólo booleano: `hidden="until-found"` y `bind:hidden="'until-found'"` escriben `hidden="until-found"`, que oculta el contenido hasta que la búsqueda de la página lo encuentra. `bind:hidden` con `true` escribe `hidden=""` y con `false`, `null`, `undefined`, `0` o `""` lo quita, como antes; sólo un texto no vacío cambia: antes se escribía `hidden=""`.
- **Booleanos.** Los atributos booleanos del estándar (`disabled`, `open`, `inert`, `itemscope`…) se escriben vacíos con un valor verdadero y se quitan con uno falso, en SSR y en el navegador. Desde `1.8` la lista sale de los mismos datos HTML; los nuevos respecto a `1.7` son `alpha`, `headingreset`, `itemscope`, `scoped`, `seamless`, `typemustmatch` y los `shadowroot*` de `<template>`: con `bind:` y un texto, ahora escriben el atributo vacío en vez del texto.
- **URLs.** Desde `1.9`, en los atributos que llevan una URL (`href`, `xlink:href`, `src`, `action`, `formaction`, `poster`, `cite`, `background`, `data`, `ping`, `manifest`, `codebase`, `longdesc`, `classid`, `archive`, `profile`, `icon`, `lowsrc` y `dynsrc`), un valor dinámico (`bind:`, `bind="obj"` o `<component is>`) con el esquema `javascript:`, `vbscript:` o `data:` se escribe `about:invalid#meeko-unsafe-url`, en SSR, en la hidratación y en las actualizaciones, y fuera de producción la consola avisa una vez por atributo y esquema. El esquema se lee como el navegador: sin distinguir mayúsculas, sin los espacios y caracteres de control del principio y sin tabuladores ni saltos de línea. `data:image/*` sigue valiendo en `src` y `poster`; `mailto:`, `tel:`, `blob:`, `https:`, las rutas relativas, `#…` y `?…` no cambian. Lo mismo vale para la URL de un `content` dinámico con la forma de `<meta http-equiv="refresh">` (`0;url=…`). Desde `1.10`, también para los valores dinámicos de una animación SVG (`to`, `from`, `by` y cada elemento de `values`, separados por `;`), que con `<animate attributeName="href">` o `<set attributeName="href">` cambian la URL de un enlace; como en `src`, admiten `data:image/*`. Un atributo estático de la plantilla (`href="javascript:void 0"`) se escribe tal cual; para ejecutar código al pulsar, use `on:click`, y para descargar datos generados, una URL `blob:` de `URL.createObjectURL`.

```html
<script lang="ts">
	import type { AttributeValues } from '@meekojs/meeko'
	const props = defineProps<{ kind?: AttributeValues<'button', 'type'> }>()
</script>
<template>
	<button bind:type="props.kind ?? 'button'">Enviar</button>
	<details hidden="until-found">…</details>
</template>
```

## `class` y `style` junto a `bind:class` y `bind:style`

Desde `1.8`, un elemento puede llevar a la vez el `class` estático y `bind:class`, o `style` y `bind:style`, y Meeko escribe un único atributo con los dos, igual en SSR, al hidratar y al actualizar. Las clases dinámicas van tras las estáticas, y las declaraciones dinámicas de `style` tras las estáticas, así que ganan. Si el valor dinámico es `undefined`, `null`, `false` o una cadena vacía, queda el texto estático tal cual. Vale también en un `<component is>` que sólo puede ser una etiqueta; en un componente, `class` y `bind:class` pasan la misma prop (`MEEK090`).

Desde `1.10`, `bind:class` admite los valores de `clsx`: un texto o un número, un objeto `{ clase: condición }` que aplica cada clave cuya condición es verdadera, y arrays, también anidados, de cualquiera de ellos. Las clases se unen con espacios en su orden, sin quitar repetidas; `null`, `undefined`, `true`, `false` y los textos vacíos se omiten. Vale en los elementos HTML y SVG, en `<MeekoLink>`, en `<component is>` con etiquetas y en la clave `class` de `bind="obj"`, igual en SSR, al hidratar y al actualizar: si cambia una señal que lee el objeto, sólo se reescribe el atributo. `ClassValue`, exportado por `@meekojs/meeko`, tipa ese valor; `meeko check` y el editor rechazan en la expresión una función, un símbolo o una señal sin `.value` (`TS2345`). En un componente, `class` es una prop: declárala como `class?: ClassValue` y pásala a su elemento con `bind:class`. Hasta `1.9`, un objeto o un array se escribía `class="[object Object]"` o con comas, y `true`, `class="true"`. Meeko no fusiona clases de utilidades en conflicto (`p-2` y `p-4`): las escribe todas.

`bind:style` también admite un objeto. Las claves pueden escribirse en camelCase (`backgroundColor`), kebab-case (`font-size`) o como variables CSS (`--accent`); los valores `false`, `null` y `undefined` se omiten, y los números se escriben sin añadir unidades. `StyleValue`, exportado por `@meekojs/meeko`, sirve para tipar un objeto que se guarda o se pasa entre componentes.

```html
<article
	class="card"
	bind:class="{ 'is-open': open.value }"
	bind:style="{ backgroundColor: open.value ? 'white' : undefined, '--space': 8 }"
>
	...
</article>
```

Desde `1.15`, el SSR sigue escribiendo `style` como un atributo y la hidratación lo compara como texto, pero después Meeko aplica `bind:style`, y la clave `style` de `bind="obj"`, propiedad a propiedad por CSSOM, como Vue: en cada cambio compara las declaraciones anteriores con las nuevas, quita con `removeProperty` las que desaparecen y escribe con `setProperty`, con su `!important`, las que cambian. Una propiedad que otro código escribe en el mismo elemento (`element.style.setProperty('--offset', '8px')`) se conserva cuando el valor cambia, salvo que la expresión escriba esa misma propiedad; si no queda ninguna declaración en línea, el atributo desaparece. Con una CSP estricta (`style-src` sin `'unsafe-inline'`), el navegador conserva el atributo del SSR sin aplicarlo: al hidratar, si el elemento no tiene ninguna declaración, Meeko aplica las del valor por CSSOM, que la CSP no bloquea, así que los estilos dinámicos funcionan en cuanto la página se hidrata. Las declaraciones estáticas escritas junto a `bind:style` forman parte del mismo valor y también se aplican; un `style` estático sin `bind:style` sigue bloqueado. Hasta `1.14`, cada cambio reescribía el atributo entero: borraba las propiedades escritas por CSSOM y una CSP estricta lo bloqueaba.

Antes de `1.8`, el SSR escribía `class` dos veces (`class="card" class="is-open"`): el navegador se quedaba con el primero y la hidratación fallaba con un desajuste.

## Atributos en bloque con `bind`

Desde `1.5`, `bind="obj"` escribe las claves de un objeto como atributos de un elemento, de `<component is>` o, en una etiqueta de componente, como sus props:

```html
<script lang="ts">
	import { computed } from '@meekojs/meeko'
	import type { ElementAttributes } from '@meekojs/meeko'
	const props = defineProps<{ busy: boolean; id: string }>()
	const attrs = computed((): ElementAttributes<'section'> => ({ id: props.id, 'aria-busy': props.busy, hidden: false }))
</script>
<template>
	<section
		class="panel"
		bind="attrs.value"
	>
		...
	</section>
</template>
```

- **Tipos.** El objeto se comprueba contra los atributos de la etiqueta (o de alguna de las de `<component is>`), o contra las props del componente: una clave que no lo es da `MEEK113`. Si `is` puede ser las dos cosas, vale una clave que admita cualquiera de ellas. `ElementAttributes<Tag>` tipa el objeto. En un elemento personalizado (`<x-card bind="...">`), `bind` sigue siendo un atributo HTML, como `html` y `model`.
- **Una lista con un componente por fila.** Si `is` y `bind` leen el mismo objeto (`is="option.component" bind="option.props"`), cada entrada se comprueba contra su propio componente, y unas props equivocadas dan `MEEK113` en `bind`. Con otras expresiones, TypeScript no puede relacionarlos y el objeto debe valer para todos los componentes posibles. Véase [la lista de `<component is>`](reference/components/component-tag.md#una-lista-con-un-componente-por-fila).
- **Valores.** Las claves con `undefined`, `null` o `false` no se escriben, igual que con `bind:x`; `true` escribe el atributo vacío. En un componente, una clave `undefined` es una prop ausente.
- **Orden.** Un `bind:x` explícito o un atributo estático gana sobre la misma clave del objeto. `class` y `style` se **combinan** en cualquier orden, también `class`, `bind:class` y `bind` a la vez: las clases explícitas y las del objeto se juntan, y las declaraciones de `style` del objeto van antes de las explícitas, que ganan. En un componente no se combinan: la prop explícita gana.
- **El mismo atributo como texto y con `bind:`.** Salvo `class` y `style`, `id="a" bind:id="b"` da el aviso `MEEK133`: sólo vale `bind:id`, en cualquier orden, y el texto se ignora. Deja uno de los dos.
- **Sin manejadores.** Una clave que empieza por `on` es un error de tipos (`MEEK113`) y, en ejecución, un `TypeError`: los manejadores de eventos no se crean desde datos; use `on:evento`. Tampoco se admiten las claves `data-meeko*`, reservadas a Meeko. Como en HTML, los nombres se comparan sin distinguir mayúsculas: `Data-Meeko` también se rechaza, y una clave `ID` junto a `bind:id` no escribe un segundo `id`. Desde `1.9`, tampoco `srcdoc` ni `http-equiv`, que en ejecución lanzan `TypeError` (`MEEK113`): un documento o una cabecera no se crean desde datos; si los necesita, escríbalos con `bind:srcdoc` o `http-equiv`. Desde `1.10`, `meeko check` y el editor avisan con `MEEK107` si el valor de `bind:srcdoc` en un `<iframe>` es un `string` sin la marca `TrustedHtml`, como con `html`: constrúyalo usted o sanéelo y márquelo con `trustHtml(…)`, y si no es de confianza, use `sandbox` sin `allow-scripts` ni `allow-same-origin`. `formaction` sí pasa, con su URL comprobada como la de `action`.
- **Reactivo.** Si el objeto cambia, Meeko escribe los atributos nuevos y quita los que ya no tiene; un componente recibe las props nuevas en su sitio. `bind=""` o `bind` sin valor da `MEEK113`, igual que en `<template>`.

## Props estáticas

Desde `1.1`, un atributo sin prefijo en una etiqueta de componente o en `<component is>` pasa una prop estática, como en un elemento HTML:

```html
<AppButton
	variant="primary"
	disabled
	bind:label="title.value"
/>
```

- **Valor.** El texto del atributo llega como un literal de texto (`"primary"`, con su tipo literal) y un atributo sin valor llega como `true`. Ambos se comprueban con tipos contra las props del hijo, igual que `bind:`: `variant="tertiary"` frente a `variant: "primary" | "secondary"` es un error en el atributo.
- **Nombres reservados.** `is`, `ref` y `html` no son props estáticas, ni `bind`, que desde `1.5` pasa props en bloque (véase [Atributos en bloque con `bind`](#atributos-en-bloque-con-bind)), y tampoco los nombres con guiones distintos de `aria-*` y `data-*` (`x-label`) ni los que llevan `:` sin ser una directiva (`bind:`, `on:`, `model:`, `ref:`, `if:when`, `each:*`): todos dan `MEEK032`. Para pasar una prop llamada `ref` use `bind:ref`.
- **`aria-*` y `data-*`.** Desde `1.8`, `aria-label="Cerrar"`, `data-state="open"` y sus formas `bind:aria-busy="saving.value"` y `bind:data-count="n"` pasan una prop con ese nombre, en etiquetas de componente y en `<component is>` con un componente; antes daban `MEEK032`. El hijo las declara como cualquier prop, por ejemplo con `defineProps<Props & ElementAttributes<'button'>>()`, y las escribe en su elemento con `bind` (véase [Un botón que es ruta, enlace o botón](component-dynamic.md#un-botón-que-es-ruta-enlace-o-botón)); si no las declara, `meeko check` da `TS2353` en el atributo. Se escriben en minúsculas, como en HTML (`Aria-Label` da `MEEK032`), y `data-meeko*` está reservado. En un `<component is>` que puede ser etiqueta o componente siguen siendo atributos de la etiqueta (véase [Etiquetas HTML en `<component is>`](component-dynamic.md#etiquetas-html-en-component-is)).
- **Conflictos.** La misma prop como texto estático y con `bind:` u `on:` (`variant="primary" bind:variant="x"`) da `MEEK090`. `on:save` junto a `bind:onSave` sigue siendo `MEEK048`.
