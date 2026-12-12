# @meekojs/ai

Chat con Claude para Meeko: cliente de servidor y `useChat` en el navegador. Privado y en desarrollo (0.x); el uso está en [README.md](README.md).

## Reglas

- Dos entradas separadas: `@meekojs/ai` (navegador: `use-chat.ts`) y `@meekojs/ai/server` (`anthropic.ts`, `json-schema.ts` y `untrusted.ts`). La entrada del navegador nunca importa la del servidor: la clave de la API no puede llegar al bundle.
- `fetch` nativo, sin SDK ni dependencias. Sólo Anthropic.
- Los identificadores de modelo y los parámetros de la API se comprueban en la documentación de Anthropic, no de memoria.
- Propaga la señal de cancelación hasta la petición al modelo: una respuesta abandonada también se paga.

## Pruebas

`node --import tsx --test tests/<archivo>.test.ts`, sin red: simula `fetch`. Auxiliares en `tests/helpers.ts`. `pnpm check` de la raíz no incluye este paquete: usa `pnpm -F @meekojs/ai check`.
