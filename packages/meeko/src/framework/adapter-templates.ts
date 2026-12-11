/** Reads the prerender index next to a bundled entry through the runtime's `readText(file)`. */
const prerenderSource = `interface PrerenderIndex { readonly pages?: Record<string, { file: string; headOffset: number; etag: string; payload?: string; scriptHashes?: string[]; styleHashes?: string[]; headers?: NonNullable<PrerenderedPage["headers"]> }> }

function missingFile(error: unknown): boolean {
  const failure = error as { code?: unknown; name?: unknown } | undefined;
  return failure?.code === "ENOENT" || failure?.name === "NotFound";
}

// Index paths are plain file names; encode them before resolving against the output URL.
const outputFile = (file: string) => new URL(file.split("/").map(encodeURIComponent).join("/"), output);

async function prerenderSource(): Promise<PrerenderSource | undefined> {
  let index: PrerenderIndex;
  try { index = JSON.parse(await readText(outputFile("prerender/manifest.json"))) as PrerenderIndex; }
  catch (error) {
    if (missingFile(error)) return undefined;
    throw error;
  }
  const pages = index.pages ?? {};
  const cache = new Map<string, Promise<PrerenderedPage>>();
  const read = (file: string) => readText(outputFile(\`prerender/\${file}\`));
  return {
    get(pathname) {
      if (!Object.hasOwn(pages, pathname)) return Promise.resolve(undefined);
      let page = cache.get(pathname);
      if (!page) {
        const entry = pages[pathname]!;
        page = (async () => {
          const html = await read(entry.file);
          const payload = entry.payload ? await read(entry.payload) : undefined;
          // The rest of the entry (hashes, headers) is the page as the index stored it.
          const { file: _file, payload: _payload, ...stored } = entry;
          return { ...stored, html, ...(payload === undefined ? {} : { payload }) };
        })();
        cache.set(pathname, page);
      }
      return page;
    },
  };
}
`

/** Bun adapter entry; \`meeko build --adapter bun\` bundles it to .meeko/output/bun/index.js. */
export const bunEntrySource = `import { networkInterfaces } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createBunAssetReader, createBunServer } from "@meekojs/meeko/bun";
import { listeningMessage, meekoEnv } from "@meekojs/meeko/internal";
import { handleProcessErrors } from "@meekojs/meeko/server";
import type { PrerenderSource, PrerenderedPage } from "@meekojs/meeko/server";
import { createApp, load, manifest } from "./entry-server.ts";

export { load, manifest };

interface BunRuntime {
  readonly env: Record<string, string | undefined>;
  file(path: URL): { text(): Promise<string> };
  serve(options: object): { readonly port: number; stop(closeActiveConnections?: boolean): void | Promise<void> };
}

const bun = (globalThis as unknown as { Bun: BunRuntime }).Bun;
const output = new URL("./", import.meta.url);
// The project root: MEEKO_ROOT for an output deployed elsewhere, or the folder three levels up (.meeko/output/bun).
const projectRoot = bun.env.MEEKO_ROOT ? resolve(bun.env.MEEKO_ROOT) : resolve(fileURLToPath(output), "../../..");
const readText = (file: URL) => bun.file(file).text();

${prerenderSource}
/** Creates the built application. */
export async function createBunApp() {
  const prerender = await prerenderSource();
  const publicOrigin = meekoEnv(bun.env, "PUBLIC_ORIGIN");
  return createApp({
    production: true,
    root: projectRoot,
    platform: {
      name: "bun",
      env: bun.env,
      waitUntil(promise) {
        void Promise.resolve(promise).catch((error: unknown) => console.error("[meeko] background task failed", error));
      },
    },
    assets: createBunAssetReader({ root: new URL("client/", output), assets: manifest.assets ?? {} }),
    ...(prerender ? { prerender } : {}),
    ...(publicOrigin ? { publicOrigin } : {}),
  });
}

/** Serves the built application; MEEKO_HOST, MEEKO_PORT (or PORT) and MEEKO_PUBLIC_ORIGIN override the defaults. */
export async function start() {
  const app = await createBunApp();
  const host = meekoEnv(bun.env, "HOST") || "127.0.0.1";
  const port = meekoEnv(bun.env, "PORT");
  const server = bun.serve({ hostname: host, port: port ? Number(port) : 4173, ...createBunServer(app) });
  // Shows localhost for loopback and the network addresses with 0.0.0.0 or ::.
  process.stdout.write(listeningMessage(host, server.port, networkInterfaces));
  let stopping: Promise<void> | undefined;
  const stop = () => {
    stopping ??= (async () => {
      try { await server.stop(true); }
      finally { await app.close(); }
    })().then(() => process.exit(0), (error: unknown) => {
      console.error("[meeko] shutdown failed", error);
      process.exit(1);
    });
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  // Rejections and exceptions outside a request follow processErrors of server/runtime.ts.
  handleProcessErrors(app, { close: async () => { try { await server.stop(); } finally { await app.close(); } } });
  return server;
}

if (import.meta.main) await start();
`

/** Deno adapter entry; \`meeko build --adapter deno\` bundles it to .meeko/output/deno/main.js. */
export const denoEntrySource = `import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createDenoAssetReader, serveDeno } from "@meekojs/meeko/deno";
import { listeningMessage, meekoEnv } from "@meekojs/meeko/internal";
import type { PrerenderSource, PrerenderedPage } from "@meekojs/meeko/server";
import { createApp, load, manifest } from "./entry-server.ts";

export { load, manifest };

interface DenoRuntime {
  readonly env: { get(name: string): string | undefined; toObject(): Record<string, string> };
  readonly permissions: { querySync(descriptor: { name: "sys"; kind: "networkInterfaces" }): { readonly state: string } };
  readTextFile(path: URL): Promise<string>;
  networkInterfaces(): { address: string; family: string }[];
}

const deno = (globalThis as unknown as { Deno: DenoRuntime }).Deno;
const output = new URL("./", import.meta.url);
// The project root: MEEKO_ROOT for an output deployed elsewhere, or the folder three levels up (.meeko/output/deno).
const projectRoot = deno.env.get("MEEKO_ROOT") ? resolve(deno.env.get("MEEKO_ROOT")!) : resolve(fileURLToPath(output), "../../..");
const readText = (file: URL) => deno.readTextFile(file);

${prerenderSource}
/** Creates the built application. */
export async function createDenoApp() {
  const prerender = await prerenderSource();
  const env = deno.env.toObject();
  const publicOrigin = meekoEnv(env, "PUBLIC_ORIGIN");
  return createApp({
    production: true,
    root: projectRoot,
    platform: {
      name: "deno",
      env,
      waitUntil(promise) {
        void Promise.resolve(promise).catch((error: unknown) => console.error("[meeko] background task failed", error));
      },
    },
    assets: createDenoAssetReader({ root: new URL("client/", output), assets: manifest.assets ?? {} }),
    ...(prerender ? { prerender } : {}),
    ...(publicOrigin ? { publicOrigin } : {}),
  });
}

/** Serves the built application; MEEKO_HOST, MEEKO_PORT (or PORT) and MEEKO_PUBLIC_ORIGIN override the defaults. */
export async function start() {
  const app = await createDenoApp();
  const env = deno.env.toObject();
  const port = meekoEnv(env, "PORT");
  const host = meekoEnv(env, "HOST") || "127.0.0.1";
  const server = await serveDeno(app, {
    host,
    port: port ? Number(port) : 4173,
    handleSignals: true,
  });
  // Shows localhost for loopback; the network addresses need --allow-sys=networkInterfaces, never a prompt.
  const interfaces = () => deno.permissions.querySync({ name: "sys", kind: "networkInterfaces" }).state === "granted" ? deno.networkInterfaces() : [];
  console.log(listeningMessage(host, Number(new URL(server.url).port) || 80, interfaces).trimEnd());
  return server;
}

if (import.meta.main) await start();
`

/**
 * Cloudflare Workers entry; `meeko build --adapter cloudflare` bundles it to
 * .meeko/output/cloudflare/worker.js. Only Worker entrypoints are exported.
 */
export function cloudflareEntrySource(socketClassName: string): string {
	return `import { DurableObject } from "cloudflare:workers";
import {
  createCloudflareAssetReader, createCloudflarePrerenderSource, createSocketRoomClass, createWorker, DurableObjectSocketPubSub,
} from "@meekojs/meeko/cloudflare";
import type { CloudflareAppContext, CloudflareAssetsBinding, DurableObjectNamespaceLike } from "@meekojs/meeko/cloudflare";
import { meekoEnv } from "@meekojs/meeko/internal";
import type { ServerPlatform } from "@meekojs/meeko/server";
import { createApp, manifest } from "./entry-server.ts";

interface MeekoWorkerEnv {
  readonly ASSETS: CloudflareAssetsBinding;
  readonly MEEKO_SOCKET?: DurableObjectNamespaceLike;
  readonly MEEKO_PUBLIC_ORIGIN?: string;
  /** @deprecated Since 1.2; use MEEKO_PUBLIC_ORIGIN. */
  readonly PUBLIC_ORIGIN?: string;
}

/** Creates the application once per isolate, from the Worker bindings. */
function createCloudflareApp({ env, platform }: CloudflareAppContext<MeekoWorkerEnv>) {
  const publicOrigin = meekoEnv(env, "PUBLIC_ORIGIN");
  return createApp({
    production: true,
    platform: platform as unknown as ServerPlatform<Readonly<Record<string, string | undefined>>>,
    assets: createCloudflareAssetReader({ binding: env.ASSETS, assets: manifest.assets ?? {} }),
    prerender: createCloudflarePrerenderSource({ binding: env.ASSETS }),
    ...(env.MEEKO_SOCKET ? { defaultSocketPubSub: new DurableObjectSocketPubSub(env.MEEKO_SOCKET) } : {}),
    ...(publicOrigin ? { publicOrigin } : {}),
  });
}

export default createWorker(createCloudflareApp);

/** Durable Object hosting the WebSockets of one Socket room. */
export const ${socketClassName} = createSocketRoomClass(createCloudflareApp, DurableObject);
`
}
