# Push notifications and PWA

Since 2.0, Meeko sends push notifications with no dependencies and generates the manifest and service worker of an installable app. There are two pieces: `@meekojs/meeko/push` (server) and `@meekojs/meeko/push/client` (browser), plus the `pwa` option of `meeko.config.ts`.

## VAPID keys

Generate the key pair once and store it in the environment:

```sh
node --input-type=module -e 'import { webPushGenerateKeys } from "@meekojs/meeko/push"; console.log(await webPushGenerateKeys())'
```

The variables are `WEB_PUSH_PUBLIC_KEY`, `WEB_PUSH_PRIVATE_KEY` and `WEB_PUSH_SUBJECT` (`mailto:alerts@example.com` or an `https:` URL). `webPushConfigFromEnv` reads them and returns `null` if none is set: the project does not send notifications. If only some are missing, it throws a `TypeError` that does not include the values.

```ts
// server/utils/push.ts
import { webPushConfigFromEnv } from "@meekojs/meeko/push";

export const pushConfig = webPushConfigFromEnv(process.env);
```

## Store the subscription

The browser hands over a subscription; the server validates it with `webPushSubscriptionSchema` and stores it per user. To accept a push service of your own, use `createWebPushSubscriptionSchema([...webPushServiceHosts, "push.example.com"])`.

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

## Send a notification

`webPushSend(subscription, message, config, options)` encrypts and signs the delivery. It returns a result and does not throw when the push service fails:

- `sent`: the service accepted it.
- `gone`: the subscription expired or the user cancelled it; delete it.
- `failed`: with the HTTP `status`, or `0` when there was no response. Retry on `429` or `5xx`.

```ts
import { webPushSend } from "@meekojs/meeko/push";
import { pushConfig } from "../utils/push";

const result = await webPushSend(subscription, JSON.stringify({ title: "Order shipped" }), pushConfig!, { ttl: 300, urgency: "high" });
if (result.type === "gone") await deleteSubscription(subscription);
```

A message above the protocol limit throws a `RangeError`. Error messages never include the endpoint, because it identifies a device.

## Turn notifications on in the browser

`usePushSubscription` carries the state: `support` (`supported`, `needs-install`, `unsupported`), `permission`, `subscription` and `pending`. On iOS, notifications only work with the site added to the home screen, which is the `needs-install` state.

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
  {#if push.support.value === "needs-install"}<p>Add the site to your home screen to receive notifications.</p>{/if}
  {#if push.support.value === "supported" && !push.subscription.value}
    <button type="button" on:click="activate" bind:disabled="push.pending.value">Turn on notifications</button>
  {/if}
</template>
```

`subscribe()` throws `PushSubscriptionError` with a `code` (`PUSH_DENIED`, `PUSH_DISMISSED`, `PUSH_TIMEOUT`…). `PUSH_DISMISSED` means the person closed the dialog: do not treat it as an error.

## The `pwa` option

```ts
// meeko.config.ts
export default defineMeekoConfig({
  pwa: {
    manifest: { name: "Order dashboard", icons: [{ src: "/icon-512.png", sizes: "512x512", type: "image/png" }] },
    offline: "/offline.html",
  },
});
```

- `manifest` is published at `/manifest.webmanifest` and linked from every page. To be installable in Chrome you need 192 px and 512 px icons.
- `offline` is the page shown when navigating without a connection: a file in `public/` or a public route with no parameters. It is the only thing the worker stores, without cookies, and it must carry its own styles.
- `serviceWorker` is `true` by default (it receives notifications and serves `offline`), `false` publishes none, and `"uninstall"` publishes one that deletes what it stored and removes itself. Set it for a few weeks before removing `pwa`: a browser that already has the worker keeps it even if the file disappears.
