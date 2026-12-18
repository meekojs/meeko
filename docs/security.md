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
- No insertes HTML sin sanear ni construyas órdenes de shell con datos externos.
- Una URL que da un tercero (webhook, vista previa, importar por URL, imagen remota) se pide con `safeFetch` de `@meekojs/meeko/server`, nunca con `fetch`: rechaza las direcciones internas y de metadatos, fija la IP comprobada y revisa cada redirección. Sólo Node fija la IP; lo que garantizan Bun, Deno y workerd está en su JSDoc.

## Núcleo

Un cambio en `packages/meeko/src/auth`, en `src/server` o en el escape de las plantillas afecta a todas las aplicaciones: necesita una prueba del caso hostil, no sólo del correcto, y una revisión independiente.
