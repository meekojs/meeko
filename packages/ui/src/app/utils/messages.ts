import type { ContextKey } from '@meekojs/meeko'

import { createContext, inject } from '@meekojs/meeko'

import type { SelectStatus } from '../components/Select/types'
import type { UIMessageOverrides, UIMessages, UIMessagesConfig } from '../types/messages'

/** The texts of a document, with the locale they were chosen for. */
export interface LocalizedUIMessages extends UIMessages {
	readonly locale: string
}

export const uiMessagesKey = createContext<UIMessagesConfig>('@meekojs/ui/messages')

// The key that @meekojs/i18n publishes: a registered symbol, so UI reads the locale of the document
// without depending on that package. Without the module, the lookup finds no provider.
const i18nKey = Symbol.for('meeko.i18n') as ContextKey<{ readonly locale: string }>

const spanish: UIMessages = {
	feedback: { close: 'Cerrar aviso', empty: 'No hay resultados.', loading: 'Cargando', failed: 'No se pudo cargar el contenido.', retry: 'Reintentar' },
	modal: { close: 'Cerrar modal', confirm: 'Confirmar', cancel: 'Cancelar' },
	table: { empty: 'No hay datos.' },
	select: { empty: 'Sin resultados', noOptions: 'No hay opciones', clear: 'Quitar selección', required: 'Elige una opción', loading: 'Cargando…', resultOne: '1 resultado', resultOther: '{count} resultados', create: 'Crear «{text}»' },
	themeToggle: {
		labels: { light: 'Claro', dark: 'Oscuro', system: 'Sistema' },
		unknown: 'Cambiar tema',
		group: 'Tema',
		cycle: 'Tema: {current}. Cambiar a {next}',
	},
	page: { skip: 'Saltar al contenido' },
	header: { label: 'Navegación principal', menu: 'Menú', close: 'Cerrar menú' },
	footer: { label: 'Enlaces del pie', legal: 'Enlaces legales' },
	drawer: { close: 'Cerrar panel' },
	navigationTree: { label: 'Navegación de la sección', featured: 'Destacado', empty: 'Sin resultados' },
	navigationTabs: { label: 'Secciones' },
	settingsModal: { sections: 'Secciones de la configuración' },
	tour: { progress: '{current} de {total}', previous: 'Anterior', next: 'Siguiente', skip: 'Omitir', finish: 'Entendido' },
	breadcrumb: { label: 'Ruta de navegación' },
	pageNavigation: { label: 'Páginas anterior y siguiente', previous: 'Anterior', next: 'Siguiente' },
	pageFeedback: { title: '¿Te ha sido útil?', yes: 'Sí', no: 'No', comment: 'Añadir un comentario', commentLabel: 'Comentario (opcional)', hint: 'No escribas datos personales. Se envía al responder.', tooLong: 'Usa como mucho 2000 caracteres.', thanks: 'Gracias por tu respuesta.', failed: 'No se pudo enviar. Inténtalo de nuevo.' },
	pagination: {
		label: 'Paginación',
		count: '{shown} de {total}',
		total: '{total} en total',
		loadMore: 'Cargar más',
		loading: 'Cargando…',
		range: '{from}–{to} de {total}',
		page: 'Página {page}',
		previous: 'Página anterior',
		next: 'Página siguiente',
		first: 'Primera página',
		last: 'Última página',
	},
	tableOfContents: { label: 'En esta página' },
	language: { label: 'Idioma', suggestion: 'Sugerencia de idioma', message: 'Esta página también está en {language}.', go: 'Leer en {language}', stay: 'Seguir en {language}' },
	code: { label: 'Código', log: 'Registro', copy: 'Copiar', copied: 'Copiado', copyFailed: 'No se pudo copiar', good: 'Correcto', bad: 'Incorrecto' },
	diff: { empty: 'Sin cambios.', added: 'Añadido:', removed: 'Eliminado:' },
	markdownEditor: {
		loading: 'Cargando el editor…',
		mode: 'Modo de edición',
		visual: 'Visual',
		code: 'Código',
		unsafe: 'El modo visual reescribiría partes de este documento que no has tocado. Edítalo en modo código.',
		failed: 'No se pudo cargar el editor visual. Puedes seguir en modo código.',
		placeholder: 'Escribe, o pulsa / para insertar un bloque',
		groupText: 'Texto',
		text: 'Párrafo',
		heading: 'Título',
		quote: 'Cita',
		divider: 'Separador',
		groupList: 'Listas',
		bulletList: 'Lista con viñetas',
		orderedList: 'Lista numerada',
		taskList: 'Lista de tareas',
		groupAdvanced: 'Avanzado',
		codeBlock: 'Bloque de código',
		table: 'Tabla',
		bold: 'Negrita',
		italic: 'Cursiva',
		strikethrough: 'Tachado',
		inlineCode: 'Código',
		link: 'Enlace',
		linkPlaceholder: 'Pega un enlace…',
		languageSearch: 'Buscar lenguaje',
		languageEmpty: 'Sin resultados',
		copy: 'Copiar',
	},
	commandPalette: {
		label: 'Buscar',
		input: 'Texto que buscar',
		placeholder: 'Buscar…',
		close: 'Cerrar la búsqueda',
		idle: '',
		loading: 'Buscando…',
		empty: 'Sin resultados para «{query}».',
		unavailable: 'La búsqueda no está disponible ahora mismo.',
		resultOne: '1 resultado',
		resultOther: '{count} resultados',
	},
	hint: { label: 'Más información' },
	menu: { trigger: 'Más acciones' },
	contextMenu: { label: 'Menú contextual' },
	menubar: { label: 'Menú de la aplicación' },
	navigationMenu: { label: 'Navegación principal' },
	stat: { up: 'Sube {change}', down: 'Baja {change}', flat: 'Sin cambios', noChange: '—', noBase: 'Sin base de comparación', link: 'Ver detalle', linkName: '{link}: {label}' },
	sparkline: { label: 'Tendencia: mínimo {min}, máximo {max}, último {last}', empty: 'Sin datos' },
	chart: {
		bar: 'Gráfico de barras',
		line: 'Gráfico de líneas',
		area: 'Gráfico de áreas',
		pie: 'Gráfico circular',
		donut: 'Gráfico de anillo',
		summary: '{type} de {series}: {count} categorías, de {min} a {max}',
		pieSummary: '{type} de {series}: {count} partes, total {total}',
		empty: 'Gráfico sin datos',
		noData: 'Sin datos',
		data: 'Ver datos',
		category: 'Categoría',
		share: 'Porcentaje',
	},
	copyButton: { copy: 'Copiar', copied: 'Copiado', failed: 'No se pudo copiar' },
	input: { show: 'Mostrar contraseña', hide: 'Ocultar contraseña' },
	formErrors: { title: 'Revisa estos campos' },
	colorInput: { swatches: 'Colores sugeridos', clear: 'Quitar el color', empty: 'Sin color' },
	numberInput: { decrease: 'Disminuir', increase: 'Aumentar' },
	composer: { label: 'Mensaje', send: 'Enviar', stop: 'Detener' },
	dateRange: {
		label: 'Periodo',
		from: 'Desde',
		to: 'Hasta',
		presets: 'Atajos',
		open: 'Elegir periodo',
		calendar: 'Calendario del periodo',
		today: 'Hoy',
		last7Days: '7 días',
		thisMonth: 'Este mes',
		previousMonth: 'Mes anterior',
		order: 'La fecha «Desde» no puede ser posterior a la fecha «Hasta».',
		tooLong: 'El rango no puede tener más de {days} días.',
		beforeMin: 'Elige fechas a partir del {min}.',
		afterMax: 'Elige fechas hasta el {max}.',
	},
	resizable: { resize: 'Redimensionar {panel}' },
	bubble: { more: 'Ver más', less: 'Ver menos' },
	message: { sending: 'Enviando', sent: 'Enviado', delivered: 'Entregado', read: 'Leído', failed: 'No enviado' },
	carousel: {
		label: 'Carrusel',
		roleDescription: 'carrusel',
		slideRoleDescription: 'diapositiva',
		slide: '{current} de {total}',
		previous: 'Diapositiva anterior',
		next: 'Diapositiva siguiente',
		indicators: 'Diapositivas',
		goTo: 'Ir a la diapositiva {slide}',
	},
	calendar: { label: 'Calendario', previousMonth: 'Mes anterior', nextMonth: 'Mes siguiente' },
	dateField: { label: 'Fecha', day: 'Día', month: 'Mes', year: 'Año', empty: 'Vacío', dayPlaceholder: 'dd', monthPlaceholder: 'mm', yearPlaceholder: 'aaaa', required: 'Escribe una fecha.', incomplete: 'Completa la fecha.', beforeMin: 'Escribe una fecha a partir del {min}.', afterMax: 'Escribe una fecha hasta el {max}.' },
	datePicker: { open: 'Elegir fecha', calendar: 'Calendario' },
	dataTable: {
		filter: 'Filtrar',
		filterPlaceholder: 'Filtrar…',
		columns: 'Columnas',
		selectAll: 'Seleccionar todas las filas',
		selectRow: 'Seleccionar {row}',
		selected: '{selected} de {total} seleccionadas',
		actions: 'Acciones',
		noResults: 'Ningún resultado para el filtro.',
	},
	blog: { empty: 'Todavía no hay entradas.', readingTime: '{minutes} min de lectura', tags: 'Etiquetas' },
	sidebar: {
		label: 'Barra lateral',
		open: 'Abrir la barra lateral',
		collapse: 'Plegar la barra lateral',
		expand: 'Desplegar la barra lateral',
		account: 'Cambiar de cuenta',
		user: 'Tu cuenta',
	},
	accountSwitcher: {
		label: 'Cambiar de cuenta',
		search: 'Buscar una cuenta',
		placeholder: 'Elegir una cuenta',
		current: 'Cuenta actual',
		empty: 'No hay cuentas.',
		noResults: 'Ninguna cuenta coincide.',
		error: 'No se pudieron cargar las cuentas.',
		retry: 'Reintentar',
	},
	conversations: {
		label: 'Conversaciones',
		filter: 'Buscar una conversación',
		empty: 'No hay conversaciones.',
		noResults: 'Ninguna conversación coincide.',
		typing: 'Escribiendo…',
		online: 'En línea',
		pinned: 'Fijada',
		muted: 'Silenciada',
		unreadOne: '1 mensaje sin leer',
		unreadOther: '{count} mensajes sin leer',
	},
	splitView: { back: 'Volver' },
	fileInput: {
		chooseOne: 'Elige un archivo o suéltalo aquí',
		chooseMany: 'Elige archivos o suéltalos aquí',
		drop: 'Suelta para elegir',
		loading: 'Subiendo…',
		rejectedOne: '1 archivo no admitido',
		rejectedOther: '{count} archivos no admitidos',
	},
	attachment: {
		remove: 'Quitar {name}',
		retry: 'Reintentar {name}',
		download: 'Descargar {name}',
		uploading: 'Subiendo…',
		uploadingProgress: 'Subiendo… {progress}',
		uploadingName: 'Subiendo {name}',
		processing: 'Procesando…',
		done: 'Subido',
		failed: 'No se pudo subir el archivo.',
		doneAnnouncement: '{name}: subida completada',
		failedAnnouncement: '{name}: no se pudo subir',
	},
	trace: {
		label: 'Pasos',
		pending: 'Pendiente',
		running: 'En curso',
		done: 'Completado',
		error: 'Error',
		summaryRunning: 'En curso: {title}, paso {current} de {total}',
		summaryError: 'Error en {title}',
		summaryDone: 'Completados los {total} pasos',
		open: 'Abrir {title}',
	},
	steps: { complete: 'Completado', current: 'Actual' },
	messageScroller: { label: 'Conversación', toEnd: 'Ir al final', toEndNew: 'Ir al final ({count} nuevos)', loading: 'Cargando mensajes anteriores' },
	questionnaire: {
		label: 'Cuestionario',
		progress: 'Pregunta {current} de {total}',
		progressLabel: 'Progreso del cuestionario',
		previous: 'Anterior',
		next: 'Siguiente',
		skip: 'Saltar',
		submit: 'Enviar',
		required: 'Esta pregunta es obligatoria.',
		optional: 'Opcional',
		summary: 'Revisa tus respuestas',
		unanswered: 'Sin responder',
		edit: 'Editar',
		editQuestion: 'Editar: {question}',
	},
	textLink: { external: '(se abre en una pestaña nueva)' },
}

const english: UIMessages = {
	feedback: { close: 'Dismiss notification', empty: 'No results.', loading: 'Loading', failed: 'The content could not be loaded.', retry: 'Try again' },
	modal: { close: 'Close modal', confirm: 'Confirm', cancel: 'Cancel' },
	table: { empty: 'No data.' },
	select: { empty: 'No results', noOptions: 'No options', clear: 'Clear selection', required: 'Choose an option', loading: 'Loading…', resultOne: '1 result', resultOther: '{count} results', create: 'Create “{text}”' },
	themeToggle: {
		labels: { light: 'Light', dark: 'Dark', system: 'System' },
		unknown: 'Change theme',
		group: 'Theme',
		cycle: 'Theme: {current}. Switch to {next}',
	},
	page: { skip: 'Skip to content' },
	header: { label: 'Main navigation', menu: 'Menu', close: 'Close menu' },
	footer: { label: 'Footer links', legal: 'Legal links' },
	drawer: { close: 'Close panel' },
	navigationTree: { label: 'Section navigation', featured: 'Featured', empty: 'No results' },
	navigationTabs: { label: 'Sections' },
	settingsModal: { sections: 'Settings sections' },
	tour: { progress: '{current} of {total}', previous: 'Previous', next: 'Next', skip: 'Skip', finish: 'Got it' },
	breadcrumb: { label: 'Breadcrumb' },
	pageNavigation: { label: 'Previous and next pages', previous: 'Previous', next: 'Next' },
	pageFeedback: { title: 'Was this helpful?', yes: 'Yes', no: 'No', comment: 'Add a comment', commentLabel: 'Comment (optional)', hint: 'Do not write personal data. It is sent when you answer.', tooLong: 'Use at most 2000 characters.', thanks: 'Thank you for your answer.', failed: 'It could not be sent. Try again.' },
	pagination: {
		label: 'Pagination',
		count: '{shown} of {total}',
		total: '{total} in total',
		loadMore: 'Load more',
		loading: 'Loading…',
		range: '{from}–{to} of {total}',
		page: 'Page {page}',
		previous: 'Previous page',
		next: 'Next page',
		first: 'First page',
		last: 'Last page',
	},
	tableOfContents: { label: 'On this page' },
	language: { label: 'Language', suggestion: 'Language suggestion', message: 'This page is also available in {language}.', go: 'Read in {language}', stay: 'Stay in {language}' },
	code: { label: 'Code', log: 'Log', copy: 'Copy', copied: 'Copied', copyFailed: 'Could not copy', good: 'Correct', bad: 'Incorrect' },
	diff: { empty: 'No changes.', added: 'Added:', removed: 'Removed:' },
	markdownEditor: {
		loading: 'Loading the editor…',
		mode: 'Editing mode',
		visual: 'Visual',
		code: 'Code',
		unsafe: 'The visual mode would rewrite parts of this document you did not touch. Edit it in code mode.',
		failed: 'The visual editor could not be loaded. You can carry on in code mode.',
		placeholder: 'Write, or press / to insert a block',
		groupText: 'Text',
		text: 'Paragraph',
		heading: 'Heading',
		quote: 'Quote',
		divider: 'Divider',
		groupList: 'Lists',
		bulletList: 'Bullet list',
		orderedList: 'Numbered list',
		taskList: 'Task list',
		groupAdvanced: 'Advanced',
		codeBlock: 'Code block',
		table: 'Table',
		bold: 'Bold',
		italic: 'Italic',
		strikethrough: 'Strikethrough',
		inlineCode: 'Code',
		link: 'Link',
		linkPlaceholder: 'Paste a link…',
		languageSearch: 'Search language',
		languageEmpty: 'No results',
		copy: 'Copy',
	},
	commandPalette: {
		label: 'Search',
		input: 'Text to search for',
		placeholder: 'Search…',
		close: 'Close search',
		idle: '',
		loading: 'Searching…',
		empty: 'No results for “{query}”.',
		unavailable: 'Search is not available right now.',
		resultOne: '1 result',
		resultOther: '{count} results',
	},
	hint: { label: 'More information' },
	menu: { trigger: 'More actions' },
	contextMenu: { label: 'Context menu' },
	menubar: { label: 'Application menu' },
	navigationMenu: { label: 'Main navigation' },
	stat: { up: 'Up {change}', down: 'Down {change}', flat: 'No change', noChange: '—', noBase: 'No basis for comparison', link: 'View details', linkName: '{link}: {label}' },
	sparkline: { label: 'Trend: minimum {min}, maximum {max}, latest {last}', empty: 'No data' },
	chart: {
		bar: 'Bar chart',
		line: 'Line chart',
		area: 'Area chart',
		pie: 'Pie chart',
		donut: 'Donut chart',
		summary: '{type} of {series}: {count} categories, from {min} to {max}',
		pieSummary: '{type} of {series}: {count} parts, total {total}',
		empty: 'Chart without data',
		noData: 'No data',
		data: 'Show data',
		category: 'Category',
		share: 'Share',
	},
	copyButton: { copy: 'Copy', copied: 'Copied', failed: 'Could not copy' },
	input: { show: 'Show password', hide: 'Hide password' },
	formErrors: { title: 'Check these fields' },
	colorInput: { swatches: 'Suggested colors', clear: 'Remove the color', empty: 'No color' },
	numberInput: { decrease: 'Decrease', increase: 'Increase' },
	composer: { label: 'Message', send: 'Send', stop: 'Stop' },
	dateRange: {
		label: 'Date range',
		from: 'From',
		to: 'To',
		presets: 'Shortcuts',
		open: 'Choose dates',
		calendar: 'Calendar of the period',
		today: 'Today',
		last7Days: '7 days',
		thisMonth: 'This month',
		previousMonth: 'Last month',
		order: 'The “From” date cannot be after the “To” date.',
		tooLong: 'The range cannot be longer than {days} days.',
		beforeMin: 'Choose dates from {min} onwards.',
		afterMax: 'Choose dates up to {max}.',
	},
	resizable: { resize: 'Resize {panel}' },
	bubble: { more: 'See more', less: 'See less' },
	message: { sending: 'Sending', sent: 'Sent', delivered: 'Delivered', read: 'Read', failed: 'Not sent' },
	carousel: {
		label: 'Carousel',
		roleDescription: 'carousel',
		slideRoleDescription: 'slide',
		slide: '{current} of {total}',
		previous: 'Previous slide',
		next: 'Next slide',
		indicators: 'Slides',
		goTo: 'Go to slide {slide}',
	},
	calendar: { label: 'Calendar', previousMonth: 'Previous month', nextMonth: 'Next month' },
	dateField: { label: 'Date', day: 'Day', month: 'Month', year: 'Year', empty: 'Empty', dayPlaceholder: 'dd', monthPlaceholder: 'mm', yearPlaceholder: 'yyyy', required: 'Enter a date.', incomplete: 'Complete the date.', beforeMin: 'Enter a date on or after {min}.', afterMax: 'Enter a date on or before {max}.' },
	datePicker: { open: 'Choose date', calendar: 'Calendar' },
	dataTable: {
		filter: 'Filter',
		filterPlaceholder: 'Filter…',
		columns: 'Columns',
		selectAll: 'Select all rows',
		selectRow: 'Select {row}',
		selected: '{selected} of {total} selected',
		actions: 'Actions',
		noResults: 'No results for the filter.',
	},
	blog: { empty: 'There are no posts yet.', readingTime: '{minutes} min read', tags: 'Tags' },
	sidebar: {
		label: 'Sidebar',
		open: 'Open the sidebar',
		collapse: 'Collapse the sidebar',
		expand: 'Expand the sidebar',
		account: 'Switch account',
		user: 'Your account',
	},
	accountSwitcher: {
		label: 'Switch account',
		search: 'Search accounts',
		placeholder: 'Choose an account',
		current: 'Current account',
		empty: 'No accounts.',
		noResults: 'No account matches.',
		error: 'The accounts could not be loaded.',
		retry: 'Try again',
	},
	conversations: {
		label: 'Conversations',
		filter: 'Search conversations',
		empty: 'No conversations.',
		noResults: 'No conversation matches.',
		typing: 'Typing…',
		online: 'Online',
		pinned: 'Pinned',
		muted: 'Muted',
		unreadOne: '1 unread message',
		unreadOther: '{count} unread messages',
	},
	splitView: { back: 'Back' },
	fileInput: {
		chooseOne: 'Choose a file or drop it here',
		chooseMany: 'Choose files or drop them here',
		drop: 'Drop to choose',
		loading: 'Uploading…',
		rejectedOne: '1 file not accepted',
		rejectedOther: '{count} files not accepted',
	},
	attachment: {
		remove: 'Remove {name}',
		retry: 'Retry {name}',
		download: 'Download {name}',
		uploading: 'Uploading…',
		uploadingProgress: 'Uploading… {progress}',
		uploadingName: 'Uploading {name}',
		processing: 'Processing…',
		done: 'Uploaded',
		failed: 'The file could not be uploaded.',
		doneAnnouncement: '{name}: upload complete',
		failedAnnouncement: '{name}: upload failed',
	},
	trace: {
		label: 'Steps',
		pending: 'Pending',
		running: 'In progress',
		done: 'Completed',
		error: 'Error',
		summaryRunning: 'In progress: {title}, step {current} of {total}',
		summaryError: 'Error in {title}',
		summaryDone: 'All {total} steps completed',
		open: 'Open {title}',
	},
	steps: { complete: 'Completed', current: 'Current' },
	messageScroller: { label: 'Conversation', toEnd: 'Scroll to latest', toEndNew: 'Scroll to latest ({count} new)', loading: 'Loading earlier messages' },
	questionnaire: {
		label: 'Questionnaire',
		progress: 'Question {current} of {total}',
		progressLabel: 'Questionnaire progress',
		previous: 'Previous',
		next: 'Next',
		skip: 'Skip',
		submit: 'Submit',
		required: 'This question is required.',
		optional: 'Optional',
		summary: 'Review your answers',
		unanswered: 'No answer',
		edit: 'Edit',
		editQuestion: 'Edit: {question}',
	},
	textLink: { external: '(opens in a new tab)' },
}

/** The texts that come with the package. Spanish is complete and the last fallback of every locale. */
export const builtinMessages: Readonly<Record<string, UIMessages>> = { es: spanish, en: english }

const own = <T>(record: Readonly<Record<string, T>> | undefined, key: string): T | undefined => (record && Object.hasOwn(record, key) ? record[key] : undefined)

/**
 * The canonical form of a language tag (`EN` is `en` and `pt-br` is `pt-BR`), the one the texts are
 * keyed by; `undefined` when it is not a valid tag (`en-u`), which `toLocaleLowerCase` and `Intl` reject.
 */
export function canonicalLocale(locale: string | undefined): string | undefined {
	if (locale === undefined) return undefined
	try {
		return Intl.getCanonicalLocales(locale)[0]
	} catch {
		return undefined
	}
}

/** A locale and its base language, the most general first: `['pt', 'pt-BR']`. */
function localeChain(locale: string): readonly string[] {
	const base = locale.split('-')[0]!
	return base === locale ? [locale] : [base, locale]
}

function merge(messages: UIMessages, layer: UIMessageOverrides | undefined): UIMessages {
	if (!layer) return messages
	return {
		feedback: { ...messages.feedback, ...layer.feedback },
		modal: { ...messages.modal, ...layer.modal },
		table: { ...messages.table, ...layer.table },
		select: { ...messages.select, ...layer.select },
		themeToggle: { ...messages.themeToggle, ...layer.themeToggle, labels: { ...messages.themeToggle.labels, ...layer.themeToggle?.labels } },
		page: { ...messages.page, ...layer.page },
		header: { ...messages.header, ...layer.header },
		footer: { ...messages.footer, ...layer.footer },
		drawer: { ...messages.drawer, ...layer.drawer },
		navigationTree: { ...messages.navigationTree, ...layer.navigationTree },
		navigationTabs: { ...messages.navigationTabs, ...layer.navigationTabs },
		settingsModal: { ...messages.settingsModal, ...layer.settingsModal },
		tour: { ...messages.tour, ...layer.tour },
		breadcrumb: { ...messages.breadcrumb, ...layer.breadcrumb },
		pageNavigation: { ...messages.pageNavigation, ...layer.pageNavigation },
		pageFeedback: { ...messages.pageFeedback, ...layer.pageFeedback },
		pagination: { ...messages.pagination, ...layer.pagination },
		tableOfContents: { ...messages.tableOfContents, ...layer.tableOfContents },
		language: { ...messages.language, ...layer.language },
		code: { ...messages.code, ...layer.code },
		diff: { ...messages.diff, ...layer.diff },
		markdownEditor: { ...messages.markdownEditor, ...layer.markdownEditor },
		commandPalette: { ...messages.commandPalette, ...layer.commandPalette },
		hint: { ...messages.hint, ...layer.hint },
		menu: { ...messages.menu, ...layer.menu },
		contextMenu: { ...messages.contextMenu, ...layer.contextMenu },
		menubar: { ...messages.menubar, ...layer.menubar },
		navigationMenu: { ...messages.navigationMenu, ...layer.navigationMenu },
		stat: { ...messages.stat, ...layer.stat },
		sparkline: { ...messages.sparkline, ...layer.sparkline },
		chart: { ...messages.chart, ...layer.chart },
		copyButton: { ...messages.copyButton, ...layer.copyButton },
		input: { ...messages.input, ...layer.input },
		formErrors: { ...messages.formErrors, ...layer.formErrors },
		colorInput: { ...messages.colorInput, ...layer.colorInput },
		numberInput: { ...messages.numberInput, ...layer.numberInput },
		composer: { ...messages.composer, ...layer.composer },
		dateRange: { ...messages.dateRange, ...layer.dateRange },
		resizable: { ...messages.resizable, ...layer.resizable },
		carousel: { ...messages.carousel, ...layer.carousel },
		calendar: { ...messages.calendar, ...layer.calendar },
		dateField: { ...messages.dateField, ...layer.dateField },
		datePicker: { ...messages.datePicker, ...layer.datePicker },
		dataTable: { ...messages.dataTable, ...layer.dataTable },
		blog: { ...messages.blog, ...layer.blog },
		sidebar: { ...messages.sidebar, ...layer.sidebar },
		accountSwitcher: { ...messages.accountSwitcher, ...layer.accountSwitcher },
		conversations: { ...messages.conversations, ...layer.conversations },
		splitView: { ...messages.splitView, ...layer.splitView },
		bubble: { ...messages.bubble, ...layer.bubble },
		message: { ...messages.message, ...layer.message },
		fileInput: { ...messages.fileInput, ...layer.fileInput },
		attachment: { ...messages.attachment, ...layer.attachment },
		trace: { ...messages.trace, ...layer.trace },
		steps: { ...messages.steps, ...layer.steps },
		messageScroller: { ...messages.messageScroller, ...layer.messageScroller },
		questionnaire: { ...messages.questionnaire, ...layer.questionnaire },
		textLink: { ...messages.textLink, ...layer.textLink },
	}
}

/**
 * The texts of a locale. Each layer overrides the previous one: Spanish, `ui.locale` and then the
 * locale of the document, each with its base language first and the texts of the package below those
 * of `ui.messages`, whose keys the module writes in canonical form. A locale that is not a valid tag
 * counts as absent: a document never fails over its language.
 */
export function resolveUIMessages(locale: string | undefined, config?: UIMessagesConfig): LocalizedUIMessages {
	const fallback = canonicalLocale(config?.locale) ?? 'es'
	const active = canonicalLocale(locale) ?? fallback
	let messages = spanish
	for (const tag of [...localeChain(fallback), ...localeChain(active)]) messages = merge(merge(messages, own(builtinMessages, tag)), own(config?.messages, tag))
	return { ...messages, locale: active }
}

function optional<T>(key: ContextKey<T>): T | undefined {
	try {
		return inject(key)
	} catch {
		return undefined
	}
}

/**
 * The texts for the current document, read once in the setup of a component. The locale of the
 * document never changes without a new document (a link to another language is a full navigation)
 * and comes from the URL or the configuration, so SSR and hydration choose the same texts.
 */
export function uiMessages(): LocalizedUIMessages {
	return resolveUIMessages(optional(i18nKey)?.locale, optional(uiMessagesKey))
}

/**
 * The texts of any locale, for a component that speaks a language other than the document's: read the
 * configuration once in the setup and call the result with the locale. `translated` says whether that
 * locale has texts of its own, so the markup does not claim `lang` over a fallback.
 */
export function uiMessagesFor(): (locale: string) => { readonly messages: LocalizedUIMessages; readonly translated: boolean } {
	const config = optional(uiMessagesKey)
	return (locale) => {
		const tags = localeChain(canonicalLocale(locale) ?? '')
		return { messages: resolveUIMessages(locale, config), translated: tags.some((tag) => own(builtinMessages, tag) !== undefined || own(config?.messages, tag) !== undefined) }
	}
}

/** Fills the `{name}` placeholders of a text. */
export function fillMessage(template: string, values: Readonly<Record<string, string>>): string {
	return template.replace(/\{(\w+)\}/g, (match, name: string) => values[name] ?? match)
}

/** What a searched <UISelect> or <UICombobox> announces: loading, nothing found or the count (singular or plural). */
export function selectStatusText(text: UIMessages['select'], status: SelectStatus): string {
	if (status.state === 'off') return ''
	if (status.state === 'loading') return text.loading
	if (status.state === 'empty') return text.empty
	return status.count === 1 ? text.resultOne : fillMessage(text.resultOther, { count: String(status.count) })
}

/** What `<UICommandPalette>` announces, to screen readers only, when it has results: how many (singular or plural). */
export function commandPaletteCountText(text: UIMessages['commandPalette'], count: number): string {
	return count === 1 ? text.resultOne : fillMessage(text.resultOther, { count: String(count) })
}

/** `{current}` and `{next}` of the `cycle` text of `<UIThemeToggle>`. */
export function themeCycleLabel(template: string, current: string, next: string): string {
	return template.replaceAll('{current}', () => current).replaceAll('{next}', () => next)
}

/** The notice of `<UICommandPalette>` for a status other than `ready`. */
export function commandPaletteStatusText(text: UIMessages['commandPalette'], status: 'idle' | 'loading' | 'ready' | 'empty' | 'unavailable', query: string): string {
	if (status === 'ready') return ''
	return text[status].replace('{query}', () => query)
}
