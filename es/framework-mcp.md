# Servidor MCP y claves de API

Desde la 2.0, una aplicación expone sus herramientas a Claude, ChatGPT o cualquier cliente MCP con `defineMcpServer`, y protege sus rutas de máquina con claves de API de las que sólo se guarda el hash.

## Claves de API

`createApiKey` crea una clave de 256 bits con un prefijo reconocible y guarda en el almacén sólo su SHA-256. La clave en claro se conoce en ese momento y no se puede recuperar: enséñala una sola vez y no la registres.

```ts
import { createApiKey } from "@meekojs/meeko/server";

const { key, record } = await createApiKey(keys, { client: "acme", prefix: "shop", permissions: ["orders:write"] });
```

Los almacenes son `MemoryApiKeyStore` (desarrollo y pruebas) y `createSqlDrivers(pool).apiKeys` (PostgreSQL; necesita la tabla `meeko_api_keys` de `sqlAuthSchema`). Para rotar una clave, crea otra, entrégasela al cliente y revoca la anterior con `store.revoke(id)`.

`apiKeyAuth(store, { permissions })` autoriza una ruta: acepta sólo claves con todos esos permisos. El cliente queda en `context.auth.subject.client`.

```ts
// server/api/payments.post.ts
import { apiKeyAuth, defineApiRoute } from "@meekojs/meeko/server";
import { keys } from "../utils/api-keys";

export default defineApiRoute({
  origin: "none",
  body: payment,
  response: receipt,
  authorize: apiKeyAuth(keys, { permissions: ["payments:write"] }),
  handler: ({ body, context }) => recordPayment(context.auth.subject.client, body),
});
```

`verifyApiKey(request, store)` comprueba una clave a mano y devuelve su registro, o `null`. Con un puñado de claves fijas en el entorno, `parseApiKeys` y `apiKeyAuth(clientes)` siguen valiendo.

## Servidor MCP

`defineMcpServer` devuelve una ruta de API que habla el protocolo MCP (versiones `2026-07-28`, `2025-11-25` y `2025-06-18`). `authorize` es obligatorio: usa `apiKeyAuth(...)`, `mcpOAuth(...)` o, para un servidor público, `() => true`. Sin él, lanza un `TypeError` al definirlo.

```ts
// server/api/mcp.post.ts
import { toJsonSchema } from "@valibot/to-json-schema";
import { apiKeyAuth, defineMcpServer, defineMcpTool } from "@meekojs/meeko/server";
import { orderFilter } from "#shared/schemas/orders";
import { keys } from "../utils/api-keys";

export default defineMcpServer({
  name: "tienda",
  version: "1.0.0",
  authorize: apiKeyAuth(keys, { permissions: ["mcp"] }),
  toJsonSchema: (schema) => toJsonSchema(schema as never, { target: "draft-2020-12" }),
  tools: {
    list_orders: defineMcpTool({
      description: "Pedidos, del más reciente al más antiguo.",
      input: orderFilter,
      annotations: { readOnlyHint: true },
      handler: async ({ input, context }) => JSON.stringify(await context.services.orders.list(input)),
    }),
  },
});
```

- Si una herramienta declara `input`, hace falta `toJsonSchema` para que el cliente conozca sus argumentos.
- Cada herramienta puede llevar su propio `authorize(subject, context)`: si devuelve `false`, no aparece en `tools/list` ni se puede llamar.
- El `handler` devuelve un texto o un `McpToolResult`; un `ApiError` se entrega al modelo como error de la herramienta. Marca con `annotations` las herramientas de sólo lectura (`readOnlyHint`) y las destructivas (`destructiveHint`).
- Una petición con cabecera `Origin` se rechaza salvo que esté en `allowedOrigins`: un cliente MCP no es un navegador.
- El límite por defecto es de 120 peticiones por minuto; cámbialo con `rateLimit`.

## Conectar Claude y ChatGPT con OAuth

Los clientes de chat no mandan una clave: se conectan con OAuth 2.1. `mcpOAuthServer` es el servidor de autorización de la propia aplicación, con registro dinámico de clientes, PKCE S256, pantalla de consentimiento, renovación de un solo uso y revocación. Sus datos van en `MemoryMcpOAuthStore` o en `createSqlDrivers(pool).mcpOAuth` (tablas `meeko_mcp_clients` y `meeko_mcp_grants`).

```ts
// server/utils/mcp-oauth.ts
import { createSqlDrivers, mcpOAuthServer } from "@meekojs/meeko/server";

export const oauth = mcpOAuthServer({
  resource: "https://example.com/api/mcp",
  store: createSqlDrivers(pool).mcpOAuth,
  scopes: { mcp: "Consultar tus pedidos" },
  findUser: (id) => users.find(id),
  canUseMcp: (user) => user.active && user.role === "admin",
});

// server/runtime.ts: defineServerRuntime(() => ({ mcpOAuth: oauth, … }))
// server/api/mcp.post.ts: defineMcpServer({ authorize: oauth.authorize, … })
```

La persona inicia sesión en la web como siempre; el consentimiento la lleva de vuelta al cliente con un código. `canUseMcp` decide quién puede conectar un cliente, además de haber iniciado sesión. En el cliente, pega la URL de `resource` como conector.

Si `sqlAuthSchema` viene de una versión anterior, aplica la migración de las tres tablas nuevas.
