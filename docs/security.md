# Seguridad al desarrollar

Una vulnerabilidad se comunica por el informe privado ([SECURITY.md](../SECURITY.md)), nunca en una incidencia ni en un commit que la describa antes de corregirla.

## Secretos y datos

- El repositorio es público. Los secretos van en variables de entorno y en archivos `.env`, que Git ignora; `.env.example` sólo lleva nombres y valores de ejemplo.
- No escribas secretos ni datos personales en el código, los logs, los mensajes de error ni las incidencias.

## Servidor

- Cada RPC, ruta de API y acción declara su autenticación y la comprueba por sí misma; denegar es el valor por defecto. Una ruta pública es una decisión explícita: `auth: "public"` (sin `auth` ni `authorize`, `meeko check` avisa con `MEEK157`).
- Toda entrada externa se valida en el servidor con un esquema (Valibot en las apps), con límites de tamaño. Acota también las peticiones con `rateLimit` cuando la ruta sea pública o cara; `publicRateLimit` en `server/runtime.ts` pone un límite por IP a todas las mutaciones públicas que no declaran el suyo.
- Las mutaciones exigen `Origin` y, con sesión, el token CSRF. No desactives esa comprobación.
- Las consultas SQL van siempre parametrizadas.
- `X-Forwarded-*` sólo se lee con la confianza en proxies declarada (`MEEKO_TRUST_PROXY`).
- Una aplicación con varios orígenes públicos (un subdominio por cliente) los declara en `MEEKO_PUBLIC_ORIGINS`, separados por comas, o en `publicOrigins` de `server/runtime.ts`; la variable manda ([#1328](https://github.com/meekojs/meeko/issues/1328)). El código está en `packages/meeko/src/server/runtime/public-origins.ts`:
  - `https://*.ejemplo.app` admite un solo nivel, sin el dominio ni etiquetas en punycode, que se declaran completas. Un valor mal formado detiene el arranque.
  - Un host, puerto o esquema fuera de la lista recibe `421 UNKNOWN_HOST` antes de los middleware, los archivos y las rutas; en un handshake de Socket, también `421`. Es `421` y no `404` porque dice que el servidor no responde por ese host, no que falte la página, y una caché no lo guarda por su cuenta.
  - Un `Host` que no es sólo un nombre y un puerto (`evil.com@ejemplo.app`, `ejemplo.app/x`, un tabulador) recibe `421`: se comprueba en crudo, porque `new URL` lo leería como `ejemplo.app`. Lo mismo un destino absoluto (`GET http://otra.ejemplo.app/`) cuyo host no es el de `Host`, en Node y Deno; Bun sigue a `Host`. En Node lo comprueba también `toNodeListener` con una función en `publicOrigin`, antes de construir la petición.
  - Varias cabeceras `Host` reciben `400` en Node, que se quedaría con la primera; Bun ya lo hace sin la lista.
  - Una conexión `http:` a un host que sólo se declara con `https:` se acepta como `https:` en Node, Bun y Deno, porque suele venir del proxy que terminó TLS. En Cloudflare Workers recibe `421`, porque la URL que llega es la del visitante: activa «Always Use HTTPS» en la zona para redirigirlo.
  - Cada petición conserva su propio origen, y las comprobaciones de `Origin` sólo aceptan ese. No pongas los subdominios en `allowedOrigins`: un cliente podría escribir en otro.
  - Manda `Host`. `X-Forwarded-Host` sólo se lee cuando ninguna entrada de la lista cubre el nombre de `Host`, porque el proxy lo cambió por uno interno, y `MEEKO_TRUST_PROXY` es un número o `true`. Con un nombre declarado se ignora: el visitante la puede escribir y una caché compartida guardaría la página de un subdominio en la dirección de otro. Cuenta sólo el nombre, sin puerto ni punto final, porque una caché puede quitarlos: `tienda.ejemplo.app:8443` o `tienda.ejemplo.app.` reciben `421` si no están declarados así.
  - Con `MEEKO_TRUST_PROXY=cloudflare` nunca se lee: `cloudflared` conserva `Host` y deja pasar la cabecera del visitante. Si configuras `httpHostHeader` en el túnel, `Host` deja de ser el público y la petición recibe `421`: quítalo.
  - Todo proxy de confianza, conserve o no `Host`, debe fijar o quitar `X-Forwarded-Host` y `X-Forwarded-Proto`. Si deja pasar la primera con un `Host` que la lista no cubre, el visitante elige qué subdominio se le sirve.
  - `MEEKO_PUBLIC_ORIGIN` junto a la lista es el origen principal, para lo que no nace de una petición (tareas, enlaces de correo, sitemap), y debe estar en ella o el arranque falla.
  - La cookie de sesión es de un solo host, pero el almacén es común: la aplicación comprueba que el usuario pertenece al cliente del subdominio.
- No insertes HTML sin sanear ni construyas órdenes de shell con datos externos.
- Los archivos subidos se declaran por campo en `form.files` de `defineApiRoute`, con `accept`, `maxBytes` y `maxFiles` ([#568](https://github.com/meekojs/meeko/issues/568)). El tipo se comprueba por los primeros bytes (`detectFileType`), nunca por el `Content-Type` ni la extensión, y el nombre se guarda saneado (`safeFileName`, `UploadedFile.name`), nunca el original. Un HTML, un SVG o un XML subido no se sirve desde el origen de la aplicación sin `Content-Disposition: attachment`, `X-Content-Type-Options: nosniff` y la CSP; mejor, desde otro dominio.
- Una URL que da un tercero (webhook, vista previa, importar por URL, imagen remota) se pide con `safeFetch` de `@meekojs/meeko/server`, nunca con `fetch`: rechaza las direcciones internas y de metadatos, fija la IP comprobada y revisa cada redirección. Sólo Node fija la IP; lo que garantizan Bun, Deno y workerd está en su JSDoc.
- Con `server.secureDefaults` o una `contentSecurityPolicy` propia, `meeko build` avisa (`[meeko] Aviso: la CSP bloquearía …`) de los scripts, estilos, imágenes, fuentes, iframes y medios de otro origen o en `data:` que la política no admite, con el lugar, la directiva que los rige y la fuente que los permitiría. Lee `document.head` (configuración y módulos), las páginas prerenderizadas y el CSS del cliente (`packages/meeko/src/framework/csp-resources.ts`); no ve las páginas SSR ni lo que el JavaScript inyecta, y es un aviso: no falla el build. Un recurso nuevo de otro origen se declara en la directiva, no se silencia: no debilites la política base para quitar el aviso.
- Una sesión que espera el segundo factor (`createAccounts` con `totp`) nunca aparece en `context.session.current`: sólo la lee el servicio de cuentas, por `packages/meeko/src/server/runtime/waiting-session.ts`. No la expongas en otra API ni la trates como una sesión con menos permisos: quien olvidara comprobarlo la daría por buena. Tres usos la anulan: una instancia anterior a la 2.19 con el mismo almacén de sesiones, que la lee como completa; un servicio sin `totp` sobre la misma tabla de cuentas, que no pide el código; y crear una sesión de invitado cuando `session.current` es `undefined`, que la sustituye.

## Cadena de suministro

- `meeko init` y `meeko init-framework` generan (en `packages/meeko/src/supply-chain.ts`) `.github/dependabot.yml` con las actualizaciones de `@meekojs/*` agrupadas y un enfriamiento de 3 días, el workflow `.github/workflows/supply-chain.yml`, que audita las dependencias de producción, y una espera de 3 días para las versiones nuevas, con la de Meeko que fijan exenta: `pnpm-workspace.yaml` con pnpm o `bunfig.toml` con Bun. `meeko init` escribe siempre para pnpm; `init-framework`, para el gestor que lo lanza o el del lockfile de la carpeta (`packages/meeko/src/package-managers.ts`). Con npm no hay espera, porque de la 11.10 a la 11.14 no puede eximir a un paquete y un proyecto creado justo tras una versión no se instalaría; Yarn espera un día por su cuenta desde la 4.12. Las Actions van fijadas por SHA, con las mismas constantes que el workflow de `--deploy docker`. Un `pnpm-workspace.yaml` que ya existe no se toca.
- Al actualizar los SHA de esas Actions en este repositorio, actualiza también `supply-chain.ts`.
- En `meeko init-framework` ese workflow ejecuta también `meeko doctor --security`; en `meeko init` no, porque sus comprobaciones son de Meeko Framework.

## Antes de desplegar

`meeko doctor --security [directorio] [--json]` revisa un proyecto sin ejecutarlo ni usar la red: rutas sin `auth` (`MEEK157`) y mutaciones públicas sin `rateLimit` (no avisa con `publicRateLimit` activo en `server/runtime` ni con `rateLimit: false` explícito), CSP y cabeceras básicas de producción (`server.secureDefaults`; sin `meeko.config.*`, como en un proyecto de `meeko init`, se omiten y el informe lo dice), `.env` versionados o fuera de `.gitignore`, credenciales en el código y en el bundle de `.meeko/output/client` (tras `meeko build`), variables privadas en código de cliente, source maps publicados, `html="…"` con datos, cookies propias sin `Secure`, `HttpOnly` o `SameSite` y `MEEKO_TRUST_PROXY` sin proxy o un proxy sin él. Cada hallazgo lleva gravedad, archivo, línea y arreglo; los de gravedad alta o media dan salida 1. La plantilla de CI de `meeko init --deploy docker` lo ejecuta. Lee `.env` sólo para buscar sus valores en el bundle: un cambio en `packages/meeko/src/framework/doctor-security.ts` no puede imprimirlos, y su prueba lo comprueba.

## Núcleo

Un cambio en `packages/meeko/src/auth`, en `src/server` o en el escape de las plantillas afecta a todas las aplicaciones: necesita una prueba del caso hostil, no sólo del correcto, y una revisión independiente.
