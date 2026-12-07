# @meekojs/ai

Chat con Claude para [Meeko](https://meekojs.com): el modelo se llama desde el servidor con `fetch`, sin SDK ni dependencias, y `useChat` va mostrando la respuesta en el navegador según llega. La clave de la API nunca sale del servidor.

> Paquete en desarrollo (0.x, privado): todavía no se publica en npm.

## Instalación

Necesitas Node.js 24 o superior y `@meekojs/meeko` `>=1.15 <2`. Define la clave en el entorno del servidor:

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

`request`: `messages`, `system`, `model`, `maxTokens`, `effort` y `signal`.

### `@meekojs/ai`

- `useChat({ api, body?, initialMessages?, onFinish?, fetch? })`.
