# Navegación

Meeko enlaza páginas con URLs reales, conserva los layouts compartidos y actualiza el estado de ruta al confirmar la navegación. Para el anidamiento visual, consulta [Layouts](routing-layouts.md).

## `<MeekoOutlet />` y `<MeekoLink>`

`<MeekoOutlet />` muestra el siguiente layout o la página. Para una URL conocida, usa el `<a>` nativo: Meeko también navega sin recargar al pulsar un enlace interno del mismo origen.

`<MeekoLink>` es opcional. Úsalo cuando quieras construir la URL desde un ID de ruta tipado, pasar parámetros o marcar automáticamente la página activa:

```html
<MeekoLink to="/users/[id]" bind:params="{ id: '42' }" match="prefix">Usuario</MeekoLink>
```

Ambos renderizan un `<a>` y comparten la misma navegación. `to` es el ID de ruta; `params` rellena sus segmentos. `match="prefix"` también marca una sección activa con `aria-current`. La query se pasa con `bind:search`. Si usas `@meekojs/ui`, `<UILink href="/ruta">` da estilo a un enlace normal y `<UILink to="/ruta">` usa la ruta tipada de Meeko. [Ver props y resolvedores de enlaces](routing-navigation-reference.md#meekooutlet--y-meekolink).

## Enlaces, anclas y scroll

Un `<a href>` interno normal también puede navegar sin recargar. Los clics modificados, descargas y enlaces externos siguen el comportamiento del navegador. Cambiar sólo el fragmento no vuelve a cargar los datos; atrás y adelante restauran el scroll, también el de una zona marcada con `data-meeko-scroll` (véase [Armazón con una zona que se desplaza](routing-navigation-reference.md#enlaces-anclas-y-scroll)). [Ver reglas completas](routing-navigation-reference.md#enlaces-anclas-y-scroll).

Al apuntar a un enlace interno (cursor quieto un instante, foco de teclado o inicio de un toque), Meeko empieza a descargar el código de su página y de sus layouts, así que el clic lo encuentra cargado. No ejecuta loaders ni pide datos, y no actúa con `saveData` ni en conexiones 2G. Excluye un enlace con `data-meeko-prefetch="false"`. [Ver detalles](routing-navigation-reference.md#precarga-del-código-al-apuntar-a-un-enlace).

Desde `1.14`, un enlace con `data-meeko-prefetch="data"` (en `<a>` o en `<MeekoLink>`) también pide por adelantado los datos de su página al servidor, con la misma petición que hará la navegación; el clic usa esa respuesta en vez de esperar a pedirla. Se usa una sola vez, caduca a los 10 s y se descarta ante una invalidación, una mutación, el envío de un formulario, un cambio de sesión o una navegación a otra URL. No ejecuta loaders del navegador. [Ver detalles](routing-navigation-reference.md#precarga-de-los-datos-al-apuntar-a-un-enlace).

## View Transitions nativas

Configura `viewTransitions: true` en `meeko.config.ts` para animar cambios de página en navegadores compatibles. Puedes desactivar una navegación concreta con `data-meeko-view-transition="false"` en un enlace. La preferencia de movimiento reducido tiene prioridad. [Ver CSS y límites del navegador](routing-navigation-reference.md#view-transitions-nativas). Si un elemento con nombre sólo existe en una de las dos páginas y desactivas la animación de su grupo, dale un fundido propio: [ver el patrón `:only-child`](routing-navigation-reference.md#elementos-que-sólo-están-en-una-de-las-dos-páginas).

## Estado de navegación

`useNavigation().pending` indica que se está cargando la próxima página. En SSR vale `false`. `useNavigation()` sólo expone el estado. [Ver cuándo cambia](routing-navigation-reference.md#estado-de-navegación).

## Navegar desde el código

Desde `1.10`, `navigate({ to: '/users/[id]', params: { id }, search, hash })` navega desde un componente o un composable por el mismo router que `<MeekoLink>`, con el mismo destino tipado; también acepta una URL como texto y las opciones `replace` y `viewTransition`. Devuelve `Promise<boolean>`. Sólo funciona en el navegador: en el servidor se usa `redirect()`. [Ver reglas completas](routing-navigation-reference.md#navegación-programática).

`useSearchParam('tab', 'perfil')` devuelve una señal enlazada a un parámetro de la query: leerla da el valor de la URL (validado por un `schema` opcional, o `initial`), y escribirla navega a la URL con el parámetro cambiado y vuelve a cargar los datos de la página. [Ver parámetros de búsqueda como estado](routing-navigation-reference.md#parámetros-de-búsqueda-como-estado).

Desde `1.10`, durante ese tiempo `<html>` lleva `data-navigating`, y el enlace pulsado (`<MeekoLink>` o `<a>` interno), `data-pending`, así que una barra de progreso o un enlace atenuado se escriben sólo con CSS (`html[data-navigating]`, `a[data-pending]`). Nunca aparecen en el HTML del servidor. [Ver los atributos](routing-navigation-reference.md#atributos-data-navigating-y-data-pending).

## Ruta actual

`useRoute()` ofrece señales `url`, `path`, `id`, `params` y `search`, además de `isActive()`. Representa la ruta **confirmada**; mientras hay una navegación pendiente conserva la anterior. Pide el composable en el script del componente y usa su resultado en los eventos. [Ver tipos, SSR e hidratación](routing-navigation-reference.md#ruta-actual).
