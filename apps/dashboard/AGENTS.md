# meeko-dashboard

Administración privada de la documentación y de los errores de las aplicaciones (puerto 4310). Escribe en la misma base que leen las webs. El detalle está en [README.md](README.md).

## Estructura

- `server/rpc/`: RPC tipadas, una por archivo. `server/api/`: rutas HTTP. `server/dashboard/`: la lógica que usan ambas.
- `shared/schemas/`: contratos Valibot de entrada y salida.
- `scripts/`: trabajos que se ejecutan en un proceso hijo.

## Seguridad

- Toda RPC, ruta y página exige la sesión del administrador: declara `auth: 'required'`. Las excepciones son pocas y están enumeradas en el README; no añadas otra sin que se pida.
- Toda entrada y salida de una RPC tiene su esquema en `shared/schemas/`, con límites. Una mutación declara además `origin: 'required'`.
- El HTML de la vista previa puede traer scripts del borrador: nunca entra en el documento del dashboard.
- No relajes `server/middleware/10-host.ts` ni la CSP para resolver un problema local: usa `DASHBOARD_ALLOWED_HOSTS`.

## Reglas

- El acceso a datos vive en `meeko-docs-content`; aquí no se escribe SQL nuevo si la consulta sirve a otra app.
- El render y los demás trabajos pesados van en `scripts/`, en un proceso hijo ligado al dashboard, no en el servidor.
- Las escrituras concurrentes se detectan con `expectedVersion` o `expectedHash`: muestra el conflicto, no lo sobrescribas.
- Los mensajes de validación son claves de `app/locales/<idioma>/`, con las mismas claves en los dos idiomas.

## Comandos

`bun run dev:dashboard` y `bun run --filter meeko-dashboard check`. Una prueba: `bun test --timeout=120000 --isolate ./tests/<archivo>.test.ts`, desde esta carpeta; las que usan la base necesitan `DATABASE_URL` de desarrollo.
