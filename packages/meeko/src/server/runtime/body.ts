import { ApiError } from '../errors'

/**
 * Lee el cuerpo de una petición como texto sin dejar que supere `limit` bytes, para un endpoint que
 * no puede usar `body` de `defineApiRoute`: un formulario `x-www-form-urlencoded`, un JSON-RPC o un
 * webhook que verifica su firma sobre el texto crudo. Sin límite, `request.text()` acepta cualquier
 * tamaño. Rechaza al instante un `Content-Length` mayor y, sin él (`Transfer-Encoding: chunked`),
 * deja de leer y cancela el cuerpo en cuanto el total lo supera.
 *
 * @param request Petición cuyo cuerpo se lee.
 * @param limit Máximo de bytes del cuerpo.
 * @returns El cuerpo decodificado como UTF-8 (`""` si no hay cuerpo), o `undefined` si supera
 * `limit`: responda `413`.
 * @since 1.16.0
 * @example
 * ```ts
 * import { boundedText } from "@meekojs/meeko/server";
 *
 * export async function POST(request: Request): Promise<Response> {
 *   const text = await boundedText(request, 64 * 1024);
 *   if (text === undefined) return new Response(null, { status: 413 });
 *   return new Response(`recibidos ${text.length} caracteres`);
 * }
 * ```
 */
export async function boundedText(request: Request, limit: number): Promise<string | undefined> {
	const declared = Number(request.headers.get('content-length') ?? '0')
	if (Number.isFinite(declared) && declared > limit) return undefined
	if (!request.body) return ''
	const reader = request.body.getReader()
	const chunks: Uint8Array[] = []
	let size = 0
	for (;;) {
		const { done, value } = await reader.read()
		if (done) break
		size += value.byteLength
		if (size > limit) {
			await reader.cancel()
			return undefined
		}
		chunks.push(value)
	}
	const bytes = new Uint8Array(size)
	let offset = 0
	for (const chunk of chunks) {
		bytes.set(chunk, offset)
		offset += chunk.byteLength
	}
	return new TextDecoder().decode(bytes)
}

/**
 * Como {@link boundedText}, pero analiza el cuerpo como JSON.
 *
 * @param request Petición cuyo cuerpo se lee.
 * @param limit Máximo de bytes del cuerpo.
 * @returns El valor JSON, o `undefined` si el cuerpo supera `limit`: responda `413`.
 * @throws {ApiError} `INVALID_JSON` (400) si no hay cuerpo o no es JSON válido.
 * @since 1.16.0
 * @example
 * ```ts
 * import { boundedJson } from "@meekojs/meeko/server";
 *
 * export async function POST(request: Request): Promise<Response> {
 *   const message = await boundedJson(request, 16 * 1024);
 *   if (message === undefined) return new Response(null, { status: 413 });
 *   return Response.json({ received: message });
 * }
 * ```
 */
export async function boundedJson(request: Request, limit: number): Promise<unknown> {
	const text = await boundedText(request, limit)
	if (text === undefined) return undefined
	try {
		return JSON.parse(text) as unknown
	} catch {
		throw new ApiError('INVALID_JSON', 400)
	}
}
