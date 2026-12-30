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

/**
 * The start of the `start()` of the Bun and Deno entries, up to the body of `onListening`. `env` is
 * their environment and `forkOptions`, the source of what their workers need besides it.
 */
const workersSource = (env: string, forkOptions = '', options = ''): string => `/**
 * Serves the built application, in one process or in server.workers processes that share the port
 * (Linux). MEEKO_HOST, MEEKO_PORT (or PORT), MEEKO_WORKERS and MEEKO_PUBLIC_ORIGIN override the defaults.
 */
export async function start() {
  return serveReusePortWorkers(serve, {
    workers: meekoWorkers(${env}, nodeServer.workers),${options && `\n    ${options}`}
    // The same output again, with an IPC channel to this process.
    fork: (workerEnv) => fork(fileURLToPath(import.meta.url), process.argv.slice(2), { env: { ...process.env, ...workerEnv }, windowsHide: true${forkOptions} }),
    // Once, from the primary process with several.
    onListening(url, count) {`

/** Imported first by the Bun entry: the modules of the application may read the environment as they load. */
export const bunEnvSource = `import { restoreBunEnv } from "@meekojs/meeko/internal";

export const env = restoreBunEnv();
`

/** Bun adapter entry; \`meeko build --adapter bun\` bundles it to .meeko/output/bun/index.js. */
export const bunEntrySource = `import { env } from "./bun-env.ts";
import { fork } from "node:child_process";
import { networkInterfaces } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createBunAssetReader, createBunServer } from "@meekojs/meeko/bun";
import { listeningMessage, meekoEnv, meekoMaxRequestBodySize, meekoShutdownTimeout, meekoWorkers, serveReusePortWorkers, shutdownDeadline, stopBunServer } from "@meekojs/meeko/internal";
import { handleProcessErrors } from "@meekojs/meeko/server";
import type { PrerenderSource, PrerenderedPage } from "@meekojs/meeko/server";
import { nodeServer } from "virtual:meeko-server-app";
import { createApp, load, manifest } from "./entry-server.ts";

export { load, manifest };

interface BunRuntime {
  file(path: URL): { text(): Promise<string> };
  serve(options: object): { readonly port: number; stop(closeActiveConnections?: boolean): void | Promise<void> };
}

const bun = (globalThis as unknown as { Bun: BunRuntime }).Bun;
const output = new URL("./", import.meta.url);
// The project root: MEEKO_ROOT for an output deployed elsewhere, or the folder three levels up (.meeko/output/bun).
const projectRoot = env.MEEKO_ROOT ? resolve(env.MEEKO_ROOT) : resolve(fileURLToPath(output), "../../..");
const readText = (file: URL) => bun.file(file).text();

${prerenderSource}
/** Creates the built application. */
export async function createBunApp() {
  const prerender = await prerenderSource();
  const publicOrigin = meekoEnv(env, "PUBLIC_ORIGIN");
  return createApp({
    production: true,
    root: projectRoot,
    platform: {
      name: "bun",
      env,
      waitUntil(promise) {
        void Promise.resolve(promise).catch((error: unknown) => console.error("[meeko] background task failed", error));
      },
    },
    assets: createBunAssetReader({ root: new URL("client/", output), assets: manifest.assets ?? {} }),
    ...(prerender ? { prerender } : {}),
    ...(publicOrigin ? { publicOrigin } : {}),
  });
}

const host = meekoEnv(env, "HOST") || nodeServer.host;
// Under the 10 s that Docker waits before it kills the process, so that the application closes too.
const shutdownTimeout = meekoShutdownTimeout(env, nodeServer.shutdownTimeout) ?? 8_000;
const closeTimeout = shutdownDeadline(shutdownTimeout);
const maxRequestBodySize = meekoMaxRequestBodySize(env, nodeServer.maxRequestBodySize);

/** Serves the application in this process; \`listen\` says how it shares the port with the others. */
async function serve(listen: { readonly port?: number; readonly reusePort: boolean }) {
  const app = await createBunApp();
  const handlers = createBunServer(app);
  const port = meekoEnv(env, "PORT");
  const server = bun.serve({ hostname: host, port: listen.port ?? (port ? Number(port) : nodeServer.port), ...(listen.reusePort ? { reusePort: true } : {}), ...(maxRequestBodySize === undefined ? {} : { maxRequestBodySize }), idleTimeout: nodeServer.idleTimeout ?? 120, ...handlers });
  let closing: Promise<void> | undefined;
  const close = () => closing ??= (async () => {
    try { await stopBunServer(server, handlers.websocket, shutdownTimeout); }
    finally { await app.close(); }
  })();
  const stop = () => {
    void close().then(() => process.exit(), (error: unknown) => {
      console.error("[meeko] shutdown failed", error);
      process.exit(1);
    });
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  // Rejections and exceptions outside a request follow processErrors of server/runtime.ts.
  handleProcessErrors(app, { close, shutdownTimeout: closeTimeout });
  return { server, url: \`http://localhost:\${server.port}\`, close };
}

${workersSource('env', '', 'shutdownTimeout: closeTimeout,')}
      // Shows localhost for loopback and the network addresses with 0.0.0.0 or ::.
      process.stdout.write(listeningMessage(host, Number(new URL(url).port) || 80, networkInterfaces));
      if (count > 1) process.stdout.write(\`[meeko] \${count} procesos atienden las peticiones (server.workers).\\n\`);
    },
  });
}

if (import.meta.main) await start();
`

/** Deno adapter entry; \`meeko build --adapter deno\` bundles it to .meeko/output/deno/main.js. */
export const denoEntrySource = `import { fork } from "node:child_process";
import { resolve } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { createDenoAssetReader, serveDeno } from "@meekojs/meeko/deno";
import { listeningMessage, meekoEnv, meekoShutdownTimeout, meekoWorkers, serveReusePortWorkers, shutdownDeadline } from "@meekojs/meeko/internal";
import type { PrerenderSource, PrerenderedPage } from "@meekojs/meeko/server";
import { nodeServer } from "virtual:meeko-server-app";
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

const env = deno.env.toObject();
const host = meekoEnv(env, "HOST") || nodeServer.host;
// Without one, the process waits for the open responses with no limit.
const shutdownTimeout = meekoShutdownTimeout(env, nodeServer.shutdownTimeout);

// Deno only accepts reusePort with --unstable-net. \`fork\` passes on a command line that starts with
// "run" as it is, and takes any other flag for one of Node or V8.
// MEEKO_WORKER_PERMISSIONS (flags separated by spaces, as "--allow-net --allow-read=.") replaces -A for
// the children; with the default they get every permission, even if this process has fewer.
const workerPermissions = (env.MEEKO_WORKER_PERMISSIONS ?? "").split(/\\s+/).filter(Boolean);
const workerExecArgv = ["run", ...(workerPermissions.length ? workerPermissions : ["-A"]), "--unstable-net"];
if (!workerPermissions.length && ["run", "read", "write", "net", "env", "sys", "ffi"].some((name) => deno.permissions.querySync({ name } as Deno.PermissionDescriptor).state !== "granted")) {
  console.warn("[meeko] Este proceso tiene permisos acotados, pero los procesos de server.workers arrancan con -A; usa MEEKO_WORKER_PERMISSIONS para acotarlos.");
}

/** Serves the application in this process; \`listen\` says how it shares the port with the others. */
async function serve(listen: { readonly port?: number; readonly reusePort: boolean }) {
  const port = meekoEnv(env, "PORT");
  const server = await serveDeno(await createDenoApp(), {
    host,
    port: listen.port ?? (port ? Number(port) : nodeServer.port),
    reusePort: listen.reusePort,
    handleSignals: true,
    ...(shutdownTimeout === undefined ? {} : { shutdownTimeout }),
  });
  if (shutdownTimeout !== undefined) {
    // Deno cannot cut a response while the server closes: only the end of the process does.
    const stop = () => void server.close().then(() => process.exit(), () => process.exit(1));
    process.once("SIGINT", stop);
    process.once(process.platform === "win32" ? "SIGBREAK" : "SIGTERM", stop);
  }
  return server;
}

${workersSource('env', ', execArgv: workerExecArgv', '...(shutdownTimeout === undefined ? {} : { shutdownTimeout: shutdownDeadline(shutdownTimeout) }),')}
      // Shows localhost for loopback; the network addresses need --allow-sys=networkInterfaces, never a prompt.
      const interfaces = () => deno.permissions.querySync({ name: "sys", kind: "networkInterfaces" }).state === "granted" ? deno.networkInterfaces() : [];
      console.log(listeningMessage(host, Number(new URL(url).port) || 80, interfaces).trimEnd());
      if (count > 1) console.log(\`[meeko] \${count} procesos atienden las peticiones (server.workers).\`);
    },
  });
}

if (import.meta.main) await start();
`

/**
 * Cloudflare Workers entry; `meeko build --adapter cloudflare` bundles it to
 * .meeko/output/cloudflare/worker.js. Only Worker entrypoints are exported; with
 * tasks, the default one handles their Cron Trigger too.
 */
export function cloudflareEntrySource(socketClassName: string, tasks?: { readonly cron: string; readonly every: number }): string {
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

export default createWorker(createCloudflareApp${tasks ? `, { tasks: ${JSON.stringify({ cron: tasks.cron, every: tasks.every })} }` : ''});

/** Durable Object hosting the WebSockets of one Socket room. */
export const ${socketClassName} = createSocketRoomClass(createCloudflareApp, DurableObject);
`
}
