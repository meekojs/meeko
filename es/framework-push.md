# Notificaciones push y PWA

Desde la 2.0, Meeko envía notificaciones push sin dependencias y genera el manifiesto y el service worker de una aplicación instalable. Hay dos piezas: `@meekojs/meeko/push` (servidor) y `@meekojs/meeko/push/client` (navegador), más la opción `pwa` de `meeko.config.ts`.

## Claves VAPID

Genera el par de claves una vez y guárdalo en el entorno:

```sh
node --input-type=module -e 'import { webPushGenerateKeys } from "@meekojs/meeko/push"; console.log(await webPushGenerateKeys())'
```

Las variables son `WEB_PUSH_PUBLIC_KEY`, `WEB_PUSH_PRIVATE_KEY` y `WEB_PUSH_SUBJECT` (`mailto:avisos@example.com` o una URL `https:`). `webPushConfigFromEnv` las lee y devuelve `null` si no hay ninguna: el proyecto no envía avisos. Si falta sólo alguna, lanza un `TypeError` que no incluye los valores.

```ts
// server/utils/push.ts
import { webPushConfigFromEnv } from "@meekojs/meeko/push";

export const pushConfig = webPushConfigFromEnv(process.env);
```

## Guardar la suscripción

El navegador entrega una suscripción; el servidor la valida con `webPushSubscriptionSchema` y la guarda por usuario. Para admitir un servicio push propio, `createWebPushSubscriptionSchema([...webPushServiceHosts, "push.example.com"])`.

```ts
// server/api/push/subscription.post.ts
import { webPushSubscriptionSchema } from "@meekojs/meeko/push";

export default defineApiRoute({
  auth: "required",
  body: webPushSubscriptionSchema,
  rateLimit: { limit: 10, window: "1m" },
  handler: async ({ body, session }) => {
    const { userId } = session.current?.data as { userId: string };
    await saveSubscription(userId, body);
    return { ok: true };
  },
});
```

## Enviar un aviso

`webPushSend(suscripción, mensaje, configuración, opciones)` cifra y firma el envío. Devuelve un resultado, no lanza por un fallo del servicio push:

- `sent`: el servicio lo aceptó.
- `gone`: la suscripción caducó o el usuario la canceló; bórrala.
- `failed`: con el `status` HTTP, o `0` sin respuesta. Reintenta con `429` o `5xx`.

```ts
import { webPushSend } from "@meekojs/meeko/push";
import { pushConfig } from "../utils/push";

const result = await webPushSend(subscription, JSON.stringify({ title: "Pedido enviado" }), pushConfig!, { ttl: 300, urgency: "high" });
if (result.type === "gone") await deleteSubscription(subscription);
```

El mensaje cabe en el límite del protocolo; uno mayor lanza un `RangeError`. El mensaje de error nunca incluye el endpoint, porque identifica un dispositivo.

## Activar los avisos en el navegador

`usePushSubscription` lleva el estado: `support` (`supported`, `needs-install`, `unsupported`), `permission`, `subscription` y `pending`. En iOS, el aviso sólo funciona con la web añadida a la pantalla de inicio, que es el estado `needs-install`.

```meeko
<script lang="ts">
import { usePushSubscription } from "@meekojs/meeko/push/client";

const { publicKey } = defineProps<{ publicKey: string }>();
const push = usePushSubscription({ publicKey });
const activate = async (): Promise<void> => {
  await api.push.subscription.post({ body: await push.subscribe() });
};
</script>
<template>
  {#if push.support.value === "needs-install"}<p>Añade la web a la pantalla de inicio para recibir avisos.</p>{/if}
  {#if push.support.value === "supported" && !push.subscription.value}
    <button type="button" on:click="activate" bind:disabled="push.pending.value">Activar avisos</button>
  {/if}
</template>
```

`subscribe()` lanza `PushSubscriptionError` con un `code` (`PUSH_DENIED`, `PUSH_DISMISSED`, `PUSH_TIMEOUT`…). `PUSH_DISMISSED` es que la persona cerró el diálogo: no lo trates como un error.

## La opción `pwa`

```ts
// meeko.config.ts
export default defineMeekoConfig({
  pwa: {
    manifest: { name: "Panel de pedidos", icons: [{ src: "/icon-512.png", sizes: "512x512", type: "image/png" }] },
    offline: "/sin-conexion.html",
  },
});
```

- `manifest` se publica en `/manifest.webmanifest` y se enlaza en todas las páginas. Para instalarse en Chrome hacen falta iconos de 192 y 512 píxeles.
- `offline` es la página que se enseña al navegar sin conexión: un archivo de `public/` o una ruta pública sin parámetros. Es lo único que guarda el worker, sin cookies, y debe llevar sus estilos dentro.
- `serviceWorker` vale `true` por defecto (recibe las notificaciones y sirve `offline`), `false` no publica ninguno y `"uninstall"` publica uno que borra lo que guardó y se quita solo. Ponlo unas semanas antes de retirar `pwa`: un navegador que ya tiene el worker lo conserva aunque el archivo desaparezca.
