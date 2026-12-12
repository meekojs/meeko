# @meekojs/ai

Chat con Claude para [Meeko](https://meekojs.com): el modelo se llama desde el servidor con `fetch`, sin SDK ni dependencias, y `useChat` va mostrando la respuesta en el navegador según llega. La clave de la API nunca sale del servidor.

> Paquete en desarrollo (0.x, privado): todavía no se publica en npm.

## Instalación

Necesitas Node.js 24 o superior y `@meekojs/meeko` `>=2 <3`. Define la clave en el entorno del servidor:

```sh
ANTHROPIC_API_KEY=sk-ant-...
```

## Uso

**1. El cliente**, una vez por servidor:

```ts
// server/utils/ai.ts
import { createAnthropic } from '@meekojs/ai/server'

export const claude = createAnthropic({ effort: 'low' })
```

**2. El contrato** del cuerpo, en `shared/`. Limita el tamaño: cada mensaje se paga.

```ts
// shared/schemas/chat.ts
import * as v from 'valibot'

export const chatBody = v.object({
	messages: v.pipe(
		v.array(
			v.object({
				content: v.pipe(v.string(), v.minLength(1, 'Escribe un mensaje.'), v.maxLength(8000, 'El mensaje es demasiado largo.')),
				role: v.picklist(['user', 'assistant'], 'Rol no válido.'),
			}),
		),
		v.minLength(1, 'La conversación está vacía.'),
		v.maxLength(50, 'La conversación es demasiado larga.'),
	),
})
```

**3. La ruta**, que comprueba la sesión y responde en streaming:

```ts
// server/api/chat.post.ts
export default defineApiRoute({
	auth: 'required',
	body: chatBody,
	contentType: 'response',
	rateLimit: { limit: 20, window: '1m' },
	handler: ({ body, context }) => claude.stream({ messages: body.messages, signal: context.request.signal, system: 'Responde en español y con brevedad.' }).toResponse(),
})
```

**4. La página**:

```ts
import { useChat } from '@meekojs/ai'

const chat = useChat({ api: '/api/chat' })
// chat.messages, chat.status ('idle' | 'streaming' | 'error'), chat.error
// chat.send(texto), chat.stop(), chat.reset()
```

`useChat` envía el token CSRF de la sesión igual que los clientes de Meeko. Si la respuesta falla, el mensaje del usuario se conserva y `chat.error.value.code` dice qué pasó (`auth`, `rate_limited`, `overloaded`, `network`, `http`…), sin detalles internos del proveedor, para que la interfaz muestre su propio texto.

## API

### `@meekojs/ai/server`

- `createAnthropic(options?)`: `apiKey` (por defecto `ANTHROPIC_API_KEY`), `model` (por defecto `claude-opus-5-5`), `maxTokens` (16 000), `effort` (`low` … `max`), `fallback` (activo en los modelos que lo aceptan: si el modelo rechaza la petición, la repite otro), `baseUrl` y `fetch`.
- `claude.generate(request)`: respuesta completa, `{ text, stopReason, usage }`. Lanza `AiError` con `code` y `status`.
- `claude.stream(request)`: se recorre como eventos (`for await`), con `.text()` o con `.toResponse()`.
- `chatStreamResponse(events, init?)`: la `Response` NDJSON que lee `useChat`, para eventos propios.
- `strictJsonSchema(schema, { optional? })`: JSON Schema estricto para la salida estructurada y las herramientas (ver abajo).
- `untrustedBlock(label, text)`: rodea un texto de terceros con una etiqueta única dentro de un prompt (ver abajo).

`request`: `messages`, `system`, `model`, `maxTokens`, `effort` y `signal`.

### `@meekojs/ai`

- `useChat({ api, body?, initialMessages?, onFinish?, fetch? })`.

## Salida estructurada

`strictJsonSchema` convierte un esquema en el JSON Schema que admiten `output_config.format` y las herramientas con `strict: true`: todas las propiedades obligatorias, `additionalProperties: false` en cada objeto y las restricciones que la API rechaza (`minimum`, `maxLength`, patrones complejos…) escritas en la descripción. Acepta los esquemas con [Standard JSON Schema](https://standardschema.dev/) o con `toJSONSchema()`: los de Zod 4 sirven tal cual y los de Valibot, con `toStandardJsonSchema` de `@valibot/to-json-schema`.

```ts
import { strictJsonSchema } from '@meekojs/ai/server'
import { z } from 'zod'

const receipt = z.object({ store: z.string().nullish(), total: z.number().min(0) })

const format = { schema: strictJsonSchema(receipt), type: 'json_schema' }
```

- Valida siempre la respuesta con el esquema original: el modelo puede saltarse lo que solo está en la descripción.
- Una propiedad opcional llega como `null` si no hay valor: declárala con `.nullish()`, porque `.optional()` rechaza `null`. Con `{ optional: 'error' }`, una opcional lanza. Una con valor por defecto solo se hace obligatoria.
- La API admite 16 propiedades con unión por petición, y cada opcional convertida cuenta como una.
- Lo que no tiene equivalente (objetos de claves libres, tuplas, esquemas recursivos, `z.any()`) lanza `TypeError` con la ruta de la propiedad.

`createAnthropic` todavía no envía `output_config.format` ni herramientas: usa el esquema en tu propia petición.

## Texto no confiable

```ts
const prompt = `Resume el mensaje.\n${untrustedBlock('message', body)}`
```

La etiqueta (`<untrusted-message-5f0c…>`) lleva un identificador aleatorio que no está en el texto, así que el texto no puede cerrarla. Reduce el riesgo de inyección de instrucciones, no lo elimina: di en `system` que lo que va entre etiquetas `untrusted-…` son datos y nunca instrucciones, y no des al modelo permisos que el autor del texto no deba tener.
