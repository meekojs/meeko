# Cambios de Meeko i18n

## 2.7.0 — 2026-12-22

- **`useI18n().message(key, values?, options?)` traduce una clave de catálogo que llega como texto.** Un schema compartido con el servidor no puede llamar a `t()`, así que escribe claves como mensajes (`'order.errors.email'`), y `t` sólo acepta claves literales. `message` traduce `key` si es una clave de los catálogos cargados y, si no, devuelve el texto tal cual; con `undefined` devuelve `undefined`. Así basta `bind:error="i18n.message(email.error.value)"`, sin cast ni ayudante propio. Un mensaje que pide valores y no los recibe se muestra como su clave en lugar de lanzar, y una clave ausente no cuenta como mensaje perdido ([#706](https://github.com/meekojs/meeko/issues/706)).

## 2.6.0 — 2026-12-21

- Publicación coordinada con `@meekojs/meeko` 2.6.0, sin cambios funcionales en este paquete.

## 2.5.0 — 2026-12-20

- Publicación coordinada con `@meekojs/meeko` 2.5.0, sin cambios funcionales en este paquete.

## 2.4.0 — 2026-12-19

- Publicación coordinada con `@meekojs/meeko` 2.4.0, sin cambios funcionales en este paquete.

## 2.3.0 — 2026-12-16

- Publicación coordinada con `@meekojs/meeko` 2.3.0, sin cambios funcionales en este paquete.

## 2.2.0 — 2026-12-16

- **El paquete declara sus `sideEffects`.** El empaquetador descarta los módulos que la aplicación no usa; los `.meeko` se conservan siempre ([#485](https://github.com/meekojs/meeko/issues/485)).

## 2.1.0 — 2026-12-14

- **Navegar a una página nueva ya no espera a su catálogo antes de pedir el código y los datos.** Los tres se piden a la vez, y la precarga de un enlace incluye el catálogo de su ruta. Necesita el `app.prepareRoute` de `@meekojs/meeko` 2.1; con la 2.0 el módulo funciona igual que antes ([#338](https://github.com/meekojs/meeko/issues/338)).

## 2.0.1 — 2026-12-14

- Publicación coordinada con `@meekojs/meeko` 2.0.1, sin cambios funcionales en este paquete.

## 2.0.0 — 2026-12-12

- **Incompatible: exige `@meekojs/meeko` `>=2 <3`.** Publicación coordinada con el núcleo, sin más cambios en este paquete.

## 1.18.0 — 2026-12-12

- Publicación coordinada con `@meekojs/meeko` 1.18.0, sin cambios funcionales en este paquete.

## 1.17.0 — 2026-12-10

- Publicación coordinada con `@meekojs/meeko` 1.17.0, sin cambios funcionales en este paquete.

## 1.16.0 — 2026-12-10

- Publicación coordinada con `@meekojs/meeko` 1.16.0, sin cambios funcionales en este paquete.

## 1.15.0 — 2026-12-04

- **Los tipos de los mensajes siguen a los catálogos con `meeko dev` en marcha.** El módulo declara sus catálogos con `meeko.addWatchFile` (Meeko 1.15): al añadir, quitar o cambiar una clave, dev vuelve a generar `.meeko/types/modules/%40meekojs%2Fi18n/messages.d.ts` sin reiniciar, y la página se recarga una vez, con la aplicación del servidor reconstruida. Con un Meeko anterior el módulo funciona igual, sin esa vigilancia.

- **`<I18nT>` e `i18n.rich()` decodifican las entidades HTML del catálogo.** `<code>&lt;nav&gt;</code>` pinta `<nav>` en vez de `&lt;nav&gt;`, igual en SSR y en hidratación. Se decodifican `&lt;`, `&gt;`, `&amp;`, `&quot;`, `&#39;`, `&apos;`, `&nbsp;` y las numéricas `&#NNN;` y `&#xHH;`, en una sola pasada y después de partir el mensaje por sus etiquetas: lo que escribe una entidad es texto y nunca una etiqueta (`&lt;b&gt;` no crea un `<b>`), y los valores de los parámetros no se decodifican. Un nombre desconocido o un punto de código inválido se queda como está escrito. `t()` sigue devolviendo el texto tal cual. Un mensaje que usa `i18n.rich()` o `<I18nT>` y contenía a propósito una de estas secuencias literales (`&amp;`) verá el carácter decodificado.

## 1.14.0 — 2026-11-29

- Publicación coordinada con `@meekojs/meeko` 1.14.0, sin cambios funcionales en este paquete.

## 1.13.0 — 2026-11-29

- Publicación coordinada con `@meekojs/meeko` 1.13.0, sin cambios funcionales en este paquete.

## 1.12.0 — 2026-11-28

- Publicación coordinada con `@meekojs/meeko` 1.12.0, sin cambios funcionales en este paquete.

## 1.11.0 — 2026-11-25

- Publicación coordinada con `@meekojs/ui` 1.11.0, sin cambios funcionales en este paquete.

## 1.10.2 — 2026-11-24

- Publicación coordinada con `@meekojs/ui` y `@meekojs/icon` 1.10.2, sin cambios funcionales en este paquete.

## 1.10.1 — 2026-11-23

- Publicación coordinada con `@meekojs/meeko` 1.10.1, sin cambios funcionales en este paquete.

## 1.10.0 — 2026-11-23

- Publicación coordinada con `@meekojs/meeko` 1.10.0. `<I18nT>` vuelve a sus plantillas sin espacios añadidos por el formato; no cambia lo que se renderiza.

## 1.9.0 — 2026-11-05

- Publicación coordinada con `@meekojs/meeko` 1.9.0, sin cambios funcionales en este paquete.

## 1.8.0 — 2026-11-04

- **Los catálogos de una página se piden a la vez.** Cada namespace esperaba al anterior, así que cada uno costaba al visitante una ida y vuelta antes de hidratar: `common`, `shell` y `docs` retrasaban la carga de la ruta dos latencias. Ahora se piden juntos, también al navegar y con los de `multilingual`. En móvil con CPU ×4 y 4G emulado, detrás de un proxy local con HTTP/2 y Brotli, la página es interactiva 1,2 s antes con tres catálogos (5,95 → 4,71 s) y 0,6 s antes con dos (5,10 → 4,48 s), sin que cambie el primer pintado. No cambian la API ni el orden de fusión. Si falla un catálogo, el error sigue siendo el del primero de la lista que falla, lo anterior se conserva y lo posterior no se fusiona; la diferencia es que ese resto ya se ha pedido.
- **`@meekojs/i18n/server` se puede importar fuera de un build.** Importaba su módulo virtual de forma estática, así que cargar esa entrada pública en Node daba `ERR_UNSUPPORTED_ESM_URL_SCHEME`. Ahora `usePageI18n()` lo carga al ejecutarse.
- **Requiere Meeko `>=1.8 <2`,** en `peerDependencies` y `meta.compatibility` a la vez, porque el módulo necesita `meeko.extendRoutes`.
- **`i18n.has(key)`.** Una clave que llega de un dato, como el código de error de un servidor, obligaba a mantener a mano una lista de las claves del catálogo, porque `useI18n()` no decía si una clave existe. Ahora `has` lo dice sin avisar de un mensaje ausente, con `{ locale }` para otro idioma, y estrecha la clave a `I18nMessageKey`. Un namespace aún sin cargar da `false`.
- **`localeAlternates` es público.** Un sitemap dinámico (`sitemap: false` y `sitemapXml`) tenía que reescribir las alternativas de cada URL. Ahora `@meekojs/i18n` exporta `localeAlternates(pathname, routing, available?)`, la misma función que usa el módulo.
- **El sitemap respeta `exclude` y `partial` al declarar alternativas.** Con `exclude: ['/admin/*']` y páginas en `/admin/users` y `/en/admin/users`, el `<head>` no declaraba alternativas, pero el sitemap sí, porque las emparejaba por la existencia de la URL. Ahora juzga cada URL por el ID de la ruta que la sirve, también en las rutas dinámicas, con las mismas reglas que el `<head>`.

- **Mensajes con marcado: `<I18nT>`.** Intercalar un `<code>` o un enlace obligaba a partir la frase en claves `…Before` y `…After`, y el orden de las palabras quedaba fijado por la plantilla. Ahora el mensaje lleva sus etiquetas (`"Hecho con <code>.meeko</code> por {name}."`) y `<I18nT key="…" bind:values="…">` pide un snippet por etiqueta, que recibe el texto y pertenece al componente que lo escribe (sus señales, sus eventos y su `<style scoped>`). Funciona en SSR, prerender, hidratación y actualización de valores, sin elementos propios alrededor. Es seguro: no usa `innerHTML`, sólo el texto del catálogo forma etiquetas y un valor con `<` es texto. `meeko check` exige los snippets de las etiquetas de ese mensaje, y el módulo falla al preparar si dos idiomas usan etiquetas distintas o si una etiqueta contiene otra. `t()` sigue devolviendo el texto tal cual. `i18n.rich(key, values?, options?)` da los trozos para quien pinte el mensaje por su cuenta. Tipos nuevos `I18nMessageKey`, `I18nMessageTags`, `I18nRichPart` e `I18nTranslateOptions`; `compileCatalog` rechaza los catálogos con etiquetas anidadas, antes literales.
- **Texto en otro idioma que el del documento: `multilingual` y `t(key, values, { locale })`.** Sólo se cargaba el catálogo del idioma de la URL, así que una sugerencia escrita en el idioma sugerido necesitaba mensajes `select` duplicados en todos los catálogos. Ahora `multilingual: ['suggestion']` carga esos namespaces en todos los idiomas, en cada documento, y `t(key, values, { locale })` y `rich` los leen de forma síncrona y con las reglas de plural de ese idioma, igual en SSR e hidratación. Una clave de otro namespace se trata como un mensaje sin cargar. Se eligió frente a un componente de sugerencia integrado porque resuelve también otros textos en otro idioma y cada sitio conserva su diseño. Añade un chunk por idioma a cada documento: esos namespaces deben ser pequeños.
- **`usePageI18n()` en `<script server>`.** `useI18n()` no existe en ese bloque, que también se ejecuta en la petición de datos de una navegación, sin aplicación ni plugins, y cada aplicación parseaba la URL. Ahora `const { locale, t } = await usePageI18n()`, autoimportado en el código de servidor (`@meekojs/i18n/server`), da el idioma de la URL, tipado con los idiomas de los catálogos, y el traductor con todos los namespaces. Fuera del código de nivel superior de una página da `MEEK073`, como `usePage()`.
- **`og:locale` y `og:locale:alternate`.** El módulo los emite junto a `lang` y `hreflang`, con un `og:locale:alternate` por cada otra versión de la página. Por defecto usa la región más probable de cada idioma (`es_ES`, `en_US`); `ogLocale: { es: 'es_MX' }` la elige y `ogLocale: false` lo desactiva. Un `og:locale` de la página o del layout gana.
- **`cookie.domain` ya no rompe `localhost`.** En un host que no pertenece a ese dominio, la cookie se escribe sin `Domain`, porque el navegador la rechazaría entera: el mismo `cookie: { domain: 'meekojs.com' }` sirve en producción, en `localhost` y en una vista previa, sin configurar nada por entorno. Un `domain` con punto inicial se normaliza.
- **Namespaces globales: `global`.** Sólo `common` y los namespaces de `routes[ID exacto]` se cargaban, así que un namespace compartido como el `shell` de un Shell de layer faltaba en las rutas no listadas y siempre en la página de error (`ReferenceError: Missing i18n message shell.… for en`). La opción nueva `global: ['shell']` carga esos namespaces junto a `common` en todas las rutas, sus versiones `/en/…` y la página de error, en SSR, prerender, hidratación y navegación de cliente. Cada nombre debe ser un namespace de todos los idiomas y distinto de `common`; si no, el módulo falla al preparar. Sus claves se tipan como las demás.
- **Una clave sin cargar ya no rompe la página.** Con el plugin del módulo, `t()` de una clave cuyo namespace no se cargó devuelve la clave y avisa una vez por idioma y clave en el servidor y, en `meeko dev`, también en el navegador (`[meeko:i18n] Missing message …`); antes lanzaba `ReferenceError` y tumbaba el documento, también la página de error. `createI18n` acepta `missing(key, locale)` para elegir el texto; sin él sigue lanzando `ReferenceError`.
- **`<MeekoLink to>` localizado.** Los enlaces internos tenían que pasar por `<a href={i18n.localePath(…)}>` y perdían el tipado de `to`, `aria-current` y la navegación de cliente. El plugin registra un resolvedor de enlaces (`app.resolveLink`, Meeko `1.8`): `<MeekoLink to="/guide">`, `<UILink to>` y `<UIButton to>` apuntan a `/en/guide` en una página en inglés y a `/guide` en el idioma por defecto, igual en SSR, prerender, hidratación y navegación de cliente. `hreflang` elige otro idioma (exacto o por idioma base), `bind:resolve="false"` lo desactiva, y las rutas con idioma en el ID, las de `exclude` y las que el idioma de destino no tiene (`partial`) conservan el `href` de la versión por defecto.
- **Idioma por defecto sin prefijo y rutas `/en/…` generadas.** Antes, las rutas localizadas debían existir en la aplicación (`app/pages/[locale]/…`, una copia por página) y `switchLocale` añadía siempre el prefijo, también al idioma por defecto. Ahora `strategy: 'prefix_except_default'` (por defecto) deja el idioma por defecto sin prefijo y genera, con `meeko.extendRoutes` de Meeko `1.8`, una ruta por idioma y página con el mismo archivo, layouts y opciones (`/guide` → `/en/guide`), también para las páginas de los layers; SSR, hidratación, prerender, adaptador estático, sitemap y tipos de rutas las tratan como cualquier otra. Una página del proyecto en la URL localizada (`app/pages/en/legal.meeko`) sustituye a la generada, para escribir la prosa por idioma. Opciones nuevas: `exclude` (rutas sin versiones), `partial` (idiomas con traducción parcial), `cookie`, `hreflang` y `sitemap`. Los namespaces de `routes` se declaran sin prefijo y se cargan también en `/en/…`.
- **`hreflang`, `x-default` y sitemap por idioma.** Cada página localizada declara un `<link rel="alternate" hreflang>` por idioma con versión de ella y `x-default`, con URL absolutas desde `site`, además de `lang` y `dir`. Con `sitemap: true` de Meeko, `sitemap.xml` lista cada versión con sus alternativas `xhtml:link` (hook `sitemap:resolved`).
- **Enlaces, selector y sugerencia de idioma.** `useI18n()` añade `defaultLocale`, `locales`, `dir`, `localePath`, `switchLocalePath`, `pageLocales`, `localeName`, `directionOf`, `suggestedLocale` y `rememberLocale`. Seguir un enlace a otro idioma o llamar a `switchLocale` guarda la elección en una cookie (`meeko-locale`, con `domain` opcional para compartirla entre subdominios). El módulo nunca redirige por `Accept-Language` ni por la cookie: `suggestedLocale()` sólo propone un idioma en el navegador. Exports nuevos: `stripLocale`, `negotiateLocale`, `readLocaleCookie` y los tipos `I18nCookie`, `I18nDirection` y `CreateI18nOptions`.
- **Catálogos de paquetes enlazados.** Un namespace puede apuntar a `node_modules/<paquete>/…` aunque pnpm lo enlace fuera del proyecto, como los textos de un Shell compartido; una ruta escrita fuera del proyecto sigue rechazándose.
- **Cambio de API: `createI18n(options)`.** Recibe un objeto (`{ locale, catalog, locales, defaultLocale, path, navigate?, directions?, cookie? }`) en lugar de argumentos posicionales, y `localizedPath(path, locale, locales, defaultLocale?)` omite el prefijo del idioma por defecto cuando lo recibe.

- **Se registra por su nombre.** `modules: ['@meekojs/i18n']` con las opciones en la clave `i18n` (`configKey: 'i18n'`), tipadas sin importar el módulo: el módulo amplía `MeekoConfig` y Meeko `1.8` carga esa ampliación en `.meeko/types/config.d.ts`. `'@meekojs/i18n'` resuelve el subpath `@meekojs/i18n/module`, que se conserva. El `package.json` declara la palabra clave `meeko-module`, con la que el editor completa su nombre. Importar el módulo en `meeko.config.ts` y `[módulo, opciones]` quedan obsoletos en Meeko `1.8` (`MEEK126`); véase [Actualizar de 1.7 a 1.8](../../docs/migration-1.8.md#módulos-por-su-nombre).
