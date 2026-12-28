import type { ApiErrorIssue } from '../errors'
import type { FormNode } from './index'

import { ApiError } from '../errors'

/**
 * Checks of the files of a native form (#568): the type from the first bytes, never from the
 * name or the `Content-Type` the client sends; size and count per field; and a base name that is
 * safe to write to disk or show, with the original kept apart.
 */

/**
 * Tipo de un archivo deducido de sus primeros bytes con {@link detectFileType}. Los textos en
 * UTF-8 (CSV, Markdown, JSON…) son `text/plain`, y un ZIP de Office (`.docx`, `.xlsx`) es
 * `application/zip`. `text/html`, `image/svg+xml` y `application/xml` sólo se detectan para
 * poder rechazarlos o aceptarlos a propósito: pueden ejecutar scripts si se sirven desde el origen
 * de la aplicación.
 *
 * @since 2.4.0
 * @example
 * ```ts
 * import type { DetectedFileType } from "@meekojs/meeko/server";
 *
 * const images: readonly DetectedFileType[] = ["image/png", "image/jpeg", "image/webp"];
 * ```
 */
export type DetectedFileType = 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp' | 'image/avif' | 'application/pdf' | 'application/zip' | 'application/gzip' | 'text/plain' | 'text/html' | 'image/svg+xml' | 'application/xml'

const detectableTypes: ReadonlySet<string> = new Set<DetectedFileType>(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif', 'application/pdf', 'application/zip', 'application/gzip', 'text/plain', 'text/html', 'image/svg+xml', 'application/xml'])

/** Bytes read to tell the type: every signature fits, and enough text to judge it. */
const sniffLength = 4096

function hasBytes(bytes: Uint8Array, signature: readonly number[], offset = 0): boolean {
	return bytes.length >= offset + signature.length && signature.every((byte, index) => bytes[offset + index] === byte)
}

function hasAscii(bytes: Uint8Array, text: string, offset = 0): boolean {
	return hasBytes(
		bytes,
		Array.from(text, (character) => character.charCodeAt(0)),
		offset,
	)
}

/** Control characters that no text file carries: all but tab, line feed, vertical tab, form feed and carriage return. */
const binaryControl = /[\u0000-\u0008\u000E-\u001F\u007F]/

/** Text that a browser could render as markup: HTML, SVG or other XML. */
function markupType(text: string): DetectedFileType | undefined {
	const head = text.trimStart().toLowerCase()
	if (!head.startsWith('<')) return undefined
	if (head.includes('<svg')) return 'image/svg+xml'
	if (head.startsWith('<?xml')) return 'application/xml'
	return 'text/html'
}

function sniff(bytes: Uint8Array, truncated: boolean): DetectedFileType | undefined {
	if (hasBytes(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png'
	if (hasBytes(bytes, [0xff, 0xd8, 0xff])) return 'image/jpeg'
	if (hasAscii(bytes, 'GIF87a') || hasAscii(bytes, 'GIF89a')) return 'image/gif'
	if (hasAscii(bytes, 'RIFF') && hasAscii(bytes, 'WEBP', 8)) return 'image/webp'
	if (hasAscii(bytes, 'ftyp', 4) && (hasAscii(bytes, 'avif', 8) || hasAscii(bytes, 'avis', 8))) return 'image/avif'
	if (hasAscii(bytes, '%PDF-')) return 'application/pdf'
	if (hasBytes(bytes, [0x50, 0x4b]) && (hasBytes(bytes, [3, 4], 2) || hasBytes(bytes, [5, 6], 2) || hasBytes(bytes, [7, 8], 2))) return 'application/zip'
	if (hasBytes(bytes, [0x1f, 0x8b, 0x08])) return 'application/gzip'
	if (!bytes.length) return undefined
	let text: string
	try {
		// A window that ends in the middle of a character keeps that character pending, not invalid.
		text = new TextDecoder('utf-8', { fatal: true }).decode(bytes, { stream: truncated })
	} catch {
		return undefined
	}
	if (binaryControl.test(text)) return undefined
	return markupType(text) ?? 'text/plain'
}

/**
 * Deduce el tipo de un archivo por sus primeros bytes (firma), sin mirar su nombre ni el
 * `Content-Type` que declaró el cliente: PNG, JPEG, GIF, WebP, AVIF, PDF, ZIP, gzip, texto UTF-8
 * y, para poder rechazarlos, HTML, SVG y XML. Lee como mucho 4 KiB.
 *
 * @param file Archivo o blob que se va a comprobar.
 * @returns El tipo detectado, o `undefined` si no es ninguno de esos formatos o está vacío.
 * @since 2.4.0
 * @example
 * ```ts
 * import { detectFileType } from "@meekojs/meeko/server";
 *
 * if ((await detectFileType(file)) !== "application/pdf") throw new ApiError("NOT_A_PDF", 400);
 * ```
 */
export async function detectFileType(file: Blob): Promise<DetectedFileType | undefined> {
	const bytes = new Uint8Array(await file.slice(0, sniffLength).arrayBuffer())
	return sniff(bytes, file.size > sniffLength)
}

/** The most bytes of UTF-8 a file name has in common file systems. */
const maxFileNameBytes = 255

/** Names that Windows reserves for devices, with or without extension. */
const reservedWindowsName = /^(con|prn|aux|nul|conin\$|conout\$|com[0-9¹²³]|lpt[0-9¹²³])(\.|$)/i

/** Control, format (bidirectional overrides, zero-width) and separator characters, and lone surrogates. */
const invisible = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/gu

/**
 * More combining marks in a row than the 30 of the Unicode Stream-Safe Text Format. No language needs
 * them, and Node takes a time that grows with the square of their number to normalize them.
 */
const extraMarks = /(\p{M}{30})\p{M}+/gu

const utf8Length = (text: string): number => new TextEncoder().encode(text).length

/** Shortens the stem, by whole code points, until the name fits; the extension stays if it is short. */
function fitName(name: string): string {
	if (utf8Length(name) <= maxFileNameBytes) return name
	const dot = name.lastIndexOf('.')
	const extension = dot > 0 && name.length - dot <= 16 ? name.slice(dot) : ''
	let free = maxFileNameBytes - utf8Length(extension)
	let stem = ''
	for (const character of extension ? name.slice(0, dot) : name) {
		free -= utf8Length(character)
		if (free < 0) break
		stem += character
	}
	return stem + extension
}

/** `text` without the dots and spaces at its ends. */
function trimName(text: string): string {
	const trimmed = (index: number) => text[index] === ' ' || text[index] === '.'
	let start = 0
	let end = text.length
	while (start < end && trimmed(start)) start++
	while (end > start && trimmed(end - 1)) end--
	return text.slice(start, end)
}

/**
 * Devuelve un nombre de archivo seguro para guardarlo o mostrarlo: sólo el último segmento (sin
 * `../`, `/` ni `\`), normalizado a NFC, sin caracteres de control, de formato (como los que
 * invierten el sentido del texto) ni `<>:"|?*`, sin puntos ni espacios al principio o al final, con
 * `_` delante de un nombre reservado de Windows (`CON`, `NUL`, `COM1`…) y con 255 bytes de UTF-8
 * y 30 marcas combinantes seguidas como mucho. Si no queda nada, `file`. No garantiza que el nombre sea único: no lo uses como
 * ruta sin añadirle un identificador propio.
 *
 * @param name Nombre que envió el cliente.
 * @returns El nombre saneado.
 * @since 2.4.0
 * @example
 * ```ts
 * import { safeFileName } from "@meekojs/meeko/server";
 *
 * safeFileName("../../etc/passwd"); // "passwd"
 * safeFileName("CON.txt"); // "_CON.txt"
 * ```
 */
export function safeFileName(name: string): string {
	// Tabs and line breaks become spaces before the other invisible characters go.
	const base = name.replace(/\s+/g, ' ').replace(invisible, '').replace(extraMarks, '$1').normalize('NFC').split(/[/\\]/).at(-1)!
	const cleaned = trimName(base.replace(/[<>:"|?*]/g, '_').replace(/ {2,}/g, ' '))
	const named = reservedWindowsName.test(cleaned) ? `_${cleaned}` : cleaned
	return fitName(named) || 'file'
}

/**
 * Archivo de un campo declarado en `form.files` tras pasar sus comprobaciones: `name` es el nombre
 * saneado con {@link safeFileName} y `type`, el detectado por sus bytes. El nombre y el tipo que
 * envió el cliente quedan aparte, en `originalName` y `clientType`. Sigue siendo un `File`, así que
 * el schema de `body` lo valida igual.
 *
 * @since 2.4.0
 * @example
 * ```ts
 * handler: async ({ body }) => {
 *   const avatar = body.avatar as UploadedFile;
 *   await storage.put(`${crypto.randomUUID()}-${avatar.name}`, avatar, { contentType: avatar.type });
 * },
 * ```
 */
export class UploadedFile extends File {
	/** Nombre tal como lo envió el cliente; no lo uses como ruta. */
	readonly originalName: string
	/** `Content-Type` que declaró el cliente; no es de fiar. */
	readonly clientType: string

	/**
	 * @param file Archivo recibido.
	 * @param type Tipo detectado por sus bytes, o `application/octet-stream`.
	 */
	constructor(file: File, type: string) {
		// Bun leaves `name` undefined in a file sent without one.
		const name = (file.name as string | undefined) ?? ''
		super([file], safeFileName(name), { type, lastModified: file.lastModified })
		this.originalName = name
		this.clientType = file.type
	}
}

/**
 * Reglas de un campo de archivo en `form.files` de `defineApiRoute`.
 *
 * @since 2.4.0
 * @example
 * ```ts
 * form: { files: { avatar: { accept: ["image/png", "image/jpeg"], maxBytes: 2_000_000 } } }
 * ```
 */
export interface FileFieldOptions {
	/**
	 * Tipos admitidos, comprobados por los primeros bytes de cada archivo con
	 * {@link detectFileType} y no por su `Content-Type` ni su extensión. Sin `accept`, cualquiera.
	 * Un tipo que Meeko no sabe detectar responde `500 INVALID_FORM_OPTIONS`.
	 */
	readonly accept?: readonly DetectedFileType[]
	/** Tamaño máximo de cada archivo, en bytes. El cuerpo entero sigue limitado por `form.maxBytes`. */
	readonly maxBytes?: number
	/** Número máximo de archivos del campo; por defecto `1`. */
	readonly maxFiles?: number
	/** Mensajes del error de cada comprobación, en lugar de los predeterminados en español. */
	readonly messages?: { readonly type?: string; readonly size?: string; readonly count?: string }
}

/**
 * Las reglas de `form.files`, por nombre de campo (una ruta con puntos para uno anidado, como
 * `profile.avatar`).
 *
 * @since 2.4.0
 * @example
 * ```ts
 * import type { FormFileRules } from "@meekojs/meeko/server";
 *
 * const files: FormFileRules = { cv: { accept: ["application/pdf"], maxBytes: 5_000_000 } };
 * ```
 */
export type FormFileRules = Readonly<Record<string, FileFieldOptions>>

const defaultMessages = { type: 'Tipo de archivo no permitido.', size: 'El archivo es demasiado grande.', count: 'Demasiados archivos.' } as const

const positiveInteger = (value: unknown): boolean => value === undefined || (Number.isSafeInteger(value) && (value as number) > 0)

/** Rules that cannot work are the route's fault: `500 INVALID_FORM_OPTIONS` before any body is read. */
export function checkFileRules(rules: unknown): asserts rules is FormFileRules {
	const valid =
		rules !== null &&
		typeof rules === 'object' &&
		!Array.isArray(rules) &&
		Object.values(rules).every((rule: unknown) => {
			if (rule === null || typeof rule !== 'object') return false
			const { accept, maxBytes, maxFiles } = rule as FileFieldOptions
			return positiveInteger(maxBytes) && positiveInteger(maxFiles) && (accept === undefined || (Array.isArray(accept) && accept.length > 0 && accept.every((type) => detectableTypes.has(type))))
		})
	if (!valid) throw new ApiError('INVALID_FORM_OPTIONS', 500)
}

function fieldAt(fields: Record<string, FormNode>, path: string): { readonly parent: Record<string, unknown>; readonly key: string } | undefined {
	const segments = path.split('.')
	let parent: unknown = fields
	for (const segment of segments.slice(0, -1)) {
		parent = parent !== null && typeof parent === 'object' && Object.hasOwn(parent, segment) ? (parent as Record<string, unknown>)[segment] : undefined
		if (parent === null || typeof parent !== 'object' || parent instanceof File) return undefined
	}
	const key = segments.at(-1)!
	return Object.hasOwn(parent as object, key) ? { parent: parent as Record<string, unknown>, key } : undefined
}

/** The first rule a list of files breaks, in order: count, size, type. */
async function brokenRule(files: readonly File[], rule: FileFieldOptions): Promise<{ readonly broken: keyof typeof defaultMessages } | { readonly types: readonly string[] }> {
	if (files.length > (rule.maxFiles ?? 1)) return { broken: 'count' }
	if (rule.maxBytes !== undefined && files.some((file) => file.size > rule.maxBytes!)) return { broken: 'size' }
	const types: string[] = []
	for (const file of files) {
		const type = await detectFileType(file)
		if (rule.accept && !(type && (rule.accept as readonly string[]).includes(type))) return { broken: 'type' }
		types.push(type ?? 'application/octet-stream')
	}
	return { types }
}

/**
 * Checks the files of each declared field and replaces them in `fields` with {@link UploadedFile}s.
 * Returns one issue per field that breaks its rules, at the field's path, like a schema issue.
 */
export async function checkFormFiles(fields: Record<string, FormNode>, rules: FormFileRules): Promise<ApiErrorIssue[]> {
	const issues: ApiErrorIssue[] = []
	for (const [path, rule] of Object.entries(rules)) {
		const slot = fieldAt(fields, path)
		if (!slot) continue
		const value = slot.parent[slot.key]
		const list = Array.isArray(value)
		const files = (list ? value : [value]).filter((item): item is File => item instanceof File)
		if (!files.length) continue
		const result = await brokenRule(files, rule)
		if ('broken' in result) {
			issues.push({ path, message: rule.messages?.[result.broken] ?? defaultMessages[result.broken] })
			continue
		}
		const uploaded = new Map(files.map((file, index) => [file, new UploadedFile(file, result.types[index]!)]))
		slot.parent[slot.key] = list ? (value as unknown[]).map((item) => (item instanceof File ? uploaded.get(item) : item)) : uploaded.get(value as File)
	}
	return issues
}
