/**
 * Textos que los componentes de `@meekojs/ui` pintan por su cuenta, sin que los pase la aplicación.
 * El paquete los trae en español e inglés; `ui.messages` los sobrescribe o añade otros idiomas, y
 * una prop o un snippet del componente siempre ganan sobre ellos.
 *
 * @since 1.8.0
 * @example
 * ```ts
 * import type { UIMessages } from '@meekojs/ui'
 *
 * const empty: UIMessages['table']['empty'] = 'Nothing here yet.'
 * ```
 */
export interface UIMessages {
	/** Avisos, notificaciones y estados vacíos o de carga. */
	readonly feedback: {
		/** Nombre accesible de los botones de cierre. */
		readonly close: string
		/** Título de estado vacío. */
		readonly empty: string
		/** Nombre accesible de carga. */
		readonly loading: string
		/**
		 * Aviso de un `<UIModal>` o un `<UIDrawer>` cuyo contenido no se pudo cargar, si no se pasa el snippet `error`.
		 *
		 * @since 2.1.0
		 */
		readonly failed: string
		/**
		 * Botón de ese aviso, que vuelve a cargar el contenido.
		 *
		 * @since 2.1.0
		 */
		readonly retry: string
	}
	/** `<UIModal>`. */
	readonly modal: {
		/** `aria-label` del botón de cierre, si no se pasa `closeLabel`. */
		readonly close: string
		/**
		 * Botón que acepta en `useModal().confirm()`, si no se pasa `confirmLabel`.
		 *
		 * @since 1.10.0
		 */
		readonly confirm: string
		/**
		 * Botón que rechaza en `useModal().confirm()`, si no se pasa `cancelLabel`.
		 *
		 * @since 1.10.0
		 */
		readonly cancel: string
	}
	/** `<UITable>`. */
	readonly table: {
		/** Mensaje sin filas, si no se pasa `emptyText` ni el snippet `empty`. */
		readonly empty: string
	}
	/** `<UISelect>` y `<UICombobox>`. */
	readonly select: {
		/** `<UICombobox>`: mensaje sin opciones, si no se pasa el snippet `empty`. */
		readonly empty: string
		/**
		 * `<UISelect>`: texto de la lista sin opciones, si no se pasa `emptyText`.
		 *
		 * @since 2.2.0
		 */
		readonly noOptions: string
		/** `aria-label` del botón de `clearable`, si no se pasa `clearLabel`. */
		readonly clear: string
		/**
		 * Error que se muestra bajo un `<UISelect>` o `<UICombobox>` con `required` al que el formulario encontró sin valor
		 * (salvo que un `<UIField>` ya muestre uno).
		 *
		 * @since 1.18.0
		 */
		readonly required: string
		/**
		 * Lo que se anuncia mientras una lista con búsqueda carga resultados.
		 *
		 * @since 1.18.0
		 */
		readonly loading: string
		/**
		 * Lo que se anuncia al buscar y quedar una sola opción.
		 *
		 * @since 1.18.0
		 */
		readonly resultOne: string
		/**
		 * Lo que se anuncia al buscar y quedar otro número de opciones; `{count}` es cuántas.
		 *
		 * @since 1.18.0
		 */
		readonly resultOther: string
		/**
		 * Entrada de un `<UICombobox creatable>` que crea lo escrito; `{text}` es ese texto.
		 *
		 * @since 2.0.0
		 */
		readonly create: string
	}
	/** `<UIThemeToggle>`. */
	readonly themeToggle: {
		/** Nombre de cada elección (`light`, `dark`, `system` o un tema propio), si no se pasa `labels`. */
		readonly labels: Readonly<Record<string, string>>
		/** `aria-label` del botón cuando el HTML no conoce la elección. */
		readonly unknown: string
		/** `aria-label` del grupo de radios. */
		readonly group: string
		/**
		 * `aria-label` del botón: `{current}` y `{next}` son las etiquetas de la elección y de la
		 * siguiente, en minúsculas. `messages.cycle`, la prop, las recibe tal cual.
		 */
		readonly cycle: string
	}
	/** El enlace para saltar al contenido de los `<UILayout*>`. */
	readonly page: {
		/** Texto del enlace para saltar al contenido, si no se pasa `skipLabel`. */
		readonly skip: string
	}
	/** `<UIHeader>`. */
	readonly header: {
		/** `aria-label` de la navegación principal, si no se pasa `label`. */
		readonly label: string
		/** `aria-label` del botón del menú en pantallas estrechas y título del panel de `menuMode="drawer"`, si no se pasa `menuLabel`. */
		readonly menu: string
		/**
		 * `aria-label` del botón que cierra el panel de `menuMode="drawer"`.
		 *
		 * @since 1.18.0
		 */
		readonly close: string
	}
	/** `<UIFooter>`. */
	readonly footer: {
		/** `aria-label` de la navegación del pie, si no se pasa `label`. */
		readonly label: string
		/** `aria-label` de la fila de enlaces `items`, si no se pasa `legalLabel`; sin `groups`, esa fila usa `label`. */
		readonly legal: string
	}
	/** `<UIDrawer>`. */
	readonly drawer: {
		/** `aria-label` del botón de cierre, si no se pasa `closeLabel`. */
		readonly close: string
	}
	/** `<UINavigationTree>`. */
	readonly navigationTree: {
		/** `aria-label` de la navegación, si no se pasa `label`. */
		readonly label: string
		/** Etiqueta de un elemento con `featured`, si no se pasa `featuredLabel`. */
		readonly featured: string
		/** Mensaje sin grupos, si no se pasa `emptyText` ni el snippet `empty`. */
		readonly empty: string
	}
	/** `<UINavigationTabs>`. */
	readonly navigationTabs: {
		/** `aria-label` de la navegación, si no se pasa `label`. */
		readonly label: string
	}
	/** `<UIBreadcrumb>`. */
	readonly breadcrumb: {
		/** `aria-label` de la ruta, si no se pasa `label`. */
		readonly label: string
	}
	/** `<UIPageNavigation>`. */
	readonly pageNavigation: {
		/** `aria-label` de la navegación, si no se pasa `label`. */
		readonly label: string
		/** Texto sobre el enlace anterior, si no se pasa `previousLabel`. */
		readonly previous: string
		/** Texto sobre el enlace siguiente, si no se pasa `nextLabel`. */
		readonly next: string
	}
	/** `<UISettingsModal>`, desde `2.1`. */
	readonly settingsModal: {
		/** Nombre accesible de la navegación de las secciones, si no se pasa `navLabel`. */
		readonly sections: string
	}
	/** `<UITour>`, desde `2.1`. */
	readonly tour: {
		/** Texto del progreso; `{current}` es el número del paso y `{total}`, cuántos hay. */
		readonly progress: string
		/** Botón que vuelve al paso anterior. */
		readonly previous: string
		/** Botón que avanza al paso siguiente. */
		readonly next: string
		/** Botón que cierra el recorrido sin terminarlo. */
		readonly skip: string
		/** Botón del último paso. */
		readonly finish: string
	}
	/** `<UIPageFeedback>`, desde `2.0`. */
	readonly pageFeedback: {
		/** La pregunta, si no se pasa `title`. */
		readonly title: string
		/** Texto del botón de respuesta afirmativa. */
		readonly yes: string
		/** Texto del botón de respuesta negativa. */
		readonly no: string
		/** Texto que abre el campo del comentario. */
		readonly comment: string
		/** Etiqueta del campo del comentario. */
		readonly commentLabel: string
		/** Ayuda del campo del comentario. */
		readonly hint: string
		/** Error de un comentario de más de 2000 caracteres. */
		readonly tooLong: string
		/** Aviso cuando la respuesta se recibió. */
		readonly thanks: string
		/** Aviso cuando no se pudo enviar. */
		readonly failed: string
	}
	/** `<UIPagination>`. */
	readonly pagination: {
		/** `aria-label` de la navegación, si no se pasa `label`. */
		readonly label: string
		/** Recuento con `shown` y `total`: `{shown}` y `{total}` son los números ya formateados. */
		readonly count: string
		/** Recuento sólo con `total`: `{total}` es el número ya formateado. */
		readonly total: string
		/** Texto de la acción, si no se pasa `loadMoreLabel`. */
		readonly loadMore: string
		/** Texto de la acción con `busy`, si no se pasa `loadingLabel`. */
		readonly loading: string
		/**
		 * Modo numerado: recuento con `total` y `pageSize`; `{from}`, `{to}` y `{total}` son los números ya formateados.
		 *
		 * @since 1.10.0
		 */
		readonly range: string
		/**
		 * Modo numerado: nombre accesible del botón o enlace de una página; `{page}` es su número ya formateado.
		 *
		 * @since 1.10.0
		 */
		readonly page: string
		/**
		 * Modo numerado: nombre accesible de la página anterior.
		 *
		 * @since 1.10.0
		 */
		readonly previous: string
		/**
		 * Modo numerado: nombre accesible de la página siguiente.
		 *
		 * @since 1.10.0
		 */
		readonly next: string
		/**
		 * Modo numerado con `edges`: nombre accesible de la primera página.
		 *
		 * @since 1.10.0
		 */
		readonly first: string
		/**
		 * Modo numerado con `edges`: nombre accesible de la última página.
		 *
		 * @since 1.10.0
		 */
		readonly last: string
	}
	/** `<UITableOfContents>`. */
	readonly tableOfContents: {
		/** Título y `aria-label` del índice, si no se pasa `label`. */
		readonly label: string
	}
	/** `<UILocaleSwitcher>` y `<UILocaleSuggestion>`. */
	readonly language: {
		/** `aria-label` del selector, si no se pasa `label`. */
		readonly label: string
		/** `aria-label` de la sugerencia, en el idioma que ofrece. */
		readonly suggestion: string
		/** Texto de la sugerencia, en el idioma que ofrece: `{language}` es la etiqueta de ese idioma. */
		readonly message: string
		/** Enlace de la sugerencia, en el idioma que ofrece: `{language}` es la etiqueta de ese idioma. */
		readonly go: string
		/** Botón para quedarse, en el idioma actual: `{language}` es la etiqueta de ese idioma. */
		readonly stay: string
	}
	/** `<UICodeBlock>` y los bloques de código dentro de `<UIProse>`. */
	readonly code: {
		/** Nombre accesible del bloque sin `label` ni `lang`. */
		readonly label: string
		/** Nombre accesible del registro en `mode="log"` sin `label`. */
		readonly log: string
		/** Texto del botón de copiar, si no se pasa `copyLabel`. */
		readonly copy: string
		/** Texto tras copiar, si no se pasa `copiedLabel`. */
		readonly copied: string
		/** Texto si la copia falla, si no se pasa `copyFailedLabel`. */
		readonly copyFailed: string
		/** Veredicto `good`, si no se pasa `verdictLabel`. */
		readonly good: string
		/** Veredicto `bad`, si no se pasa `verdictLabel`. */
		readonly bad: string
	}
	/** `<UIDiff>`. */
	readonly diff: {
		/** Mensaje sin cambios, si no se pasa `emptyText`. */
		readonly empty: string
		/** Texto para lectores de pantalla ante una línea añadida, si no se pasa `lineLabels.add`. */
		readonly added: string
		/** Texto para lectores de pantalla ante una línea eliminada, si no se pasa `lineLabels.remove`. */
		readonly removed: string
	}
	/** `<UIMarkdownEditor>`, de `@meekojs/ui/editor`, con los menús de Crepe. */
	readonly markdownEditor: {
		/** Mientras llega el editor, en el marcador del primer pintado. */
		readonly loading: string
		/** `aria-label` del conmutador. */
		readonly mode: string
		readonly visual: string
		readonly code: string
		/** Documento que el modo visual no podría guardar sin reescribir bloques ajenos. */
		readonly unsafe: string
		/** El chunk del editor no se pudo cargar. */
		readonly failed: string
		/** Documento vacío, si no se pasa `placeholder`. */
		readonly placeholder: string
		readonly groupText: string
		readonly text: string
		/** Título de cada nivel del menú: se le añade el número. */
		readonly heading: string
		readonly quote: string
		readonly divider: string
		readonly groupList: string
		readonly bulletList: string
		readonly orderedList: string
		readonly taskList: string
		readonly groupAdvanced: string
		readonly codeBlock: string
		readonly table: string
		readonly bold: string
		readonly italic: string
		readonly strikethrough: string
		readonly inlineCode: string
		readonly link: string
		readonly linkPlaceholder: string
		readonly languageSearch: string
		readonly languageEmpty: string
		readonly copy: string
	}
	/** `<UICommandPalette>`. */
	readonly commandPalette: {
		/** `aria-label` del diálogo y texto del botón que lo abre, si no se pasa `label`. */
		readonly label: string
		/** `aria-label` del campo, si no se pasa `inputLabel`. */
		readonly input: string
		/** Texto de ejemplo del campo, si no se pasa `placeholder`. */
		readonly placeholder: string
		/** `aria-label` del botón de cierre, si no se pasa `closeLabel`. */
		readonly close: string
		/** Aviso antes de escribir; vacío, no se muestra nada. */
		readonly idle: string
		/** Aviso mientras se busca. */
		readonly loading: string
		/** Aviso sin resultados: `{query}` es el texto buscado. */
		readonly empty: string
		/** Aviso si la búsqueda falla. */
		readonly unavailable: string
		/**
		 * Anuncio, sólo para lectores de pantalla, de un único resultado.
		 *
		 * @since 2.2.0
		 */
		readonly resultOne: string
		/**
		 * Anuncio, sólo para lectores de pantalla, de varios resultados: `{count}` es su número.
		 *
		 * @since 2.2.0
		 */
		readonly resultOther: string
	}
	/**
	 * `<UIHint>`.
	 *
	 * @since 1.10.0
	 */
	readonly hint: {
		/** `aria-label` del botón, si no se pasa `label`. */
		readonly label: string
	}
	/**
	 * Menú de acciones (`<UIMenu>`).
	 * @since 1.10.0
	 */
	readonly menu: {
		/** `aria-label` del disparador de sólo icono, si no se pasa `ariaLabel`. */
		readonly trigger: string
	}
	/**
	 * Menú contextual (`<UIContextMenu>`).
	 * @since 1.15.0
	 */
	readonly contextMenu: {
		/** `aria-label` de la lista, si no se pasa `label`. */
		readonly label: string
	}
	/**
	 * Barra de menús (`<UIMenubar>`).
	 * @since 1.15.0
	 */
	readonly menubar: {
		/** `aria-label` de la barra, si no se pasa `label`. */
		readonly label: string
	}
	/**
	 * Navegación con paneles (`<UINavigationMenu>`).
	 * @since 1.15.0
	 */
	readonly navigationMenu: {
		/** `aria-label` de la navegación, si no se pasa `label`. */
		readonly label: string
	}
	/**
	 * `<UIStat>` con `change`, `href` o `to`.
	 *
	 * @since 1.10.0
	 */
	readonly stat: {
		/** Texto accesible de una subida; `{change}` es la variación sin signo, como `12,5 %`. */
		readonly up: string
		/** Texto accesible de una bajada; `{change}` es la variación sin signo. */
		readonly down: string
		/** Texto accesible de una variación nula; admite `{change}`. */
		readonly flat: string
		/** Texto visible de una variación sin base de comparación (`change` `null`), si no se pasa `noChangeLabel`. @since 2.0.0 */
		readonly noChange: string
		/** Texto accesible de una variación sin base de comparación. @since 2.0.0 */
		readonly noBase: string
		/** Texto del enlace, si no se pasa `linkLabel`. */
		readonly link: string
		/** Nombre accesible del enlace con el texto por defecto: `{link}` es ese texto y `{label}`, la etiqueta del dato. */
		readonly linkName: string
	}
	/**
	 * `<UISparkline>`, también dentro de `<UIStat trend>`.
	 *
	 * @since 1.10.0
	 */
	readonly sparkline: {
		/** Resumen accesible de la serie, si no se pasa `label`: `{min}`, `{max}` y `{last}`, ya formateados. */
		readonly label: string
		/** Nombre accesible de una serie sin valores. */
		readonly empty: string
	}
	/**
	 * `<UIChart>`.
	 *
	 * @since 1.15.0
	 */
	readonly chart: {
		/** Nombre del tipo de un gráfico de barras, en el resumen accesible. */
		readonly bar: string
		/** Nombre del tipo de un gráfico de líneas. */
		readonly line: string
		/** Nombre del tipo de un gráfico de áreas. */
		readonly area: string
		/** Nombre del tipo de un gráfico circular. */
		readonly pie: string
		/** Nombre del tipo de un gráfico de anillo (`donut`). */
		readonly donut: string
		/** Resumen accesible, si no se pasa `label`: `{type}`, `{series}` (sus nombres), `{count}` (las categorías), `{min}` y `{max}`, ya formateados. */
		readonly summary: string
		/** Resumen accesible de un gráfico circular: `{type}`, `{series}`, `{count}` (las partes) y `{total}`, ya formateados. */
		readonly pieSummary: string
		/** Nombre accesible de un gráfico sin datos. */
		readonly empty: string
		/** Texto visible de un gráfico sin datos, si no se pasa `emptyText` ni el snippet `empty`. */
		readonly noData: string
		/** Texto que despliega la tabla de los datos. */
		readonly data: string
		/** Cabecera de la columna de las categorías en la tabla, si no se pasa `xLabel`. */
		readonly category: string
		/** Cabecera de la columna del porcentaje de cada parte de un gráfico circular, y su fila en el tooltip. */
		readonly share: string
	}
	/**
	 * `<UICopyButton>`.
	 *
	 * @since 1.10.0
	 */
	readonly copyButton: {
		/** Texto o nombre accesible del botón, si no se pasa `label`. */
		readonly copy: string
		/** Texto y aviso tras copiar, si no se pasa `copiedLabel`. */
		readonly copied: string
		/** Texto y aviso si la copia falla, si no se pasa `failedLabel`. */
		readonly failed: string
	}
	/**
	 * `<UIInput type="password" reveal>`.
	 *
	 * @since 1.10.0
	 */
	readonly input: {
		/** Nombre accesible del botón que muestra la contraseña, si no se pasa `showLabel`. */
		readonly show: string
		/** Nombre accesible del botón con la contraseña a la vista, si no se pasa `hideLabel`. */
		readonly hide: string
	}
	/**
	 * `<UIFormErrors>`.
	 *
	 * @since 2.1.0
	 */
	readonly formErrors: {
		/** Título del aviso, si no se pasa `title`. */
		readonly title: string
	}
	/**
	 * `<UIColorInput>`.
	 *
	 * @since 2.4.0
	 */
	readonly colorInput: {
		/** Nombre accesible del grupo de muestras, si no se pasa `swatchesLabel`. */
		readonly swatches: string
		/** Nombre accesible del botón que vacía el color, si no se pasa `clearLabel`. */
		readonly clear: string
		/** Texto del campo mientras no tiene color. */
		readonly empty: string
	}
	/**
	 * `<UINumberInput>`.
	 *
	 * @since 1.16.0
	 */
	readonly numberInput: {
		/** Nombre accesible del botón que disminuye el valor, si no se pasa `decreaseLabel`. */
		readonly decrease: string
		/** Nombre accesible del botón que aumenta el valor, si no se pasa `increaseLabel`. */
		readonly increase: string
	}
	/**
	 * `<UIComposer>`.
	 *
	 * @since 1.16.0
	 */
	readonly composer: {
		/** Nombre accesible del campo de texto, si no se pasa `label`. */
		readonly label: string
		/** Nombre accesible del botón de enviar, si no se pasa `sendLabel`. */
		readonly send: string
		/** Nombre accesible del botón que detiene la respuesta, si no se pasa `stopLabel`. */
		readonly stop: string
	}
	/**
	 * `<UIDateRange>`.
	 *
	 * @since 1.11.0
	 */
	readonly dateRange: {
		/** `aria-label` del grupo sin `label`, `ariaLabel` ni la etiqueta de `UIField`. */
		readonly label: string
		/** Etiqueta de la primera fecha, si no se pasa `fromLabel`. */
		readonly from: string
		/** Etiqueta de la última fecha, si no se pasa `toLabel`. */
		readonly to: string
		/** `aria-label` del grupo de atajos. */
		readonly presets: string
		/**
		 * Nombre del botón que abre el calendario del rango.
		 *
		 * @since 1.18.0
		 */
		readonly open: string
		/**
		 * `aria-label` del popover con los atajos y el calendario.
		 *
		 * @since 1.18.0
		 */
		readonly calendar: string
		/** Atajo por defecto: hoy. */
		readonly today: string
		/** Atajo por defecto: los últimos 7 días, hoy incluido. */
		readonly last7Days: string
		/** Atajo por defecto: del día 1 del mes hasta hoy. */
		readonly thisMonth: string
		/** Atajo por defecto: el mes anterior entero. */
		readonly previousMonth: string
		/** Error: la primera fecha va después de la última. */
		readonly order: string
		/** Error: el rango tiene más días que `maxDays`; `{days}` es ese número ya formateado. */
		readonly tooLong: string
		/** Error: una fecha es anterior a `min`; `{min}` es esa fecha ya formateada. */
		readonly beforeMin: string
		/** Error: una fecha es posterior a `max`; `{max}` es esa fecha ya formateada. */
		readonly afterMax: string
	}
	/**
	 * `<UIResizable>`.
	 *
	 * @since 1.15.0
	 */
	readonly resizable: {
		/** Nombre accesible del separador entre paneles; `{panel}` es el `label` o el `id` del panel que mueve. */
		readonly resize: string
	}
	/**
	 * `<UICarousel>`.
	 *
	 * @since 1.15.0
	 */
	readonly carousel: {
		/** `aria-label` de la región si no se pasa `label`. */
		readonly label: string
		/** `aria-roledescription` de la región: cómo la nombra un lector de pantalla en lugar de «región». */
		readonly roleDescription: string
		/** `aria-roledescription` de cada diapositiva. */
		readonly slideRoleDescription: string
		/** `aria-label` de cada diapositiva; `{current}` es su número y `{total}`, cuántas hay. */
		readonly slide: string
		/** Nombre accesible del botón que va a la diapositiva anterior. */
		readonly previous: string
		/** Nombre accesible del botón que va a la siguiente. */
		readonly next: string
		/** `aria-label` del grupo de indicadores. */
		readonly indicators: string
		/** Nombre accesible de cada indicador; `{slide}` es el número de la diapositiva a la que lleva. */
		readonly goTo: string
	}
	/**
	 * Textos de `<UICalendar>`.
	 *
	 * @since 1.15.0
	 */
	readonly calendar: {
		/** `aria-label` del calendario sin `label` ni `labelledBy`. */
		readonly label: string
		/** Nombre del botón que muestra el mes anterior. */
		readonly previousMonth: string
		/** Nombre del botón que muestra el mes siguiente. */
		readonly nextMonth: string
	}
	/**
	 * Textos de `<UIDateField>` y de los campos de `<UIDatePicker>` y `<UIDateRange>`.
	 *
	 * @since 1.18.0
	 */
	readonly dateField: {
		/** `aria-label` del grupo sin `label`, `labelledBy` ni etiqueta de `UIField`. */
		readonly label: string
		/** Nombre accesible del segmento del día. */
		readonly day: string
		/** Nombre accesible del segmento del mes. */
		readonly month: string
		/** Nombre accesible del segmento del año. */
		readonly year: string
		/** Lo que un lector de pantalla dice de un segmento vacío. */
		readonly empty: string
		/** Lo que muestra el segmento del día vacío. */
		readonly dayPlaceholder: string
		/** Lo que muestra el segmento del mes vacío. */
		readonly monthPlaceholder: string
		/** Lo que muestra el segmento del año vacío. */
		readonly yearPlaceholder: string
		/** Un campo obligatorio vacío. */
		readonly required: string
		/** Un campo con la fecha a medio escribir. */
		readonly incomplete: string
		/** Una fecha anterior a `min`; `{min}` es esa fecha escrita en el idioma del documento. */
		readonly beforeMin: string
		/** Una fecha posterior a `max`; `{max}` es esa fecha escrita en el idioma del documento. */
		readonly afterMax: string
	}
	/**
	 * Textos de `<UIDatePicker>`.
	 *
	 * @since 1.15.0
	 */
	readonly datePicker: {
		/** Nombre del botón que abre el calendario, si no se pasa `openLabel`. */
		readonly open: string
		/** `aria-label` del calendario del popover, si no se pasa `calendarLabel`. */
		readonly calendar: string
	}
	/**
	 * `<UIDataTable>`.
	 *
	 * @since 1.15.0
	 */
	readonly dataTable: {
		/** Nombre accesible del campo de filtro integrado, si no se pasa `filterLabel`. */
		readonly filter: string
		/** Texto de ayuda del campo de filtro integrado, si no se pasa `filterPlaceholder`. */
		readonly filterPlaceholder: string
		/** Texto del botón de columnas y nombre de su grupo de casillas. */
		readonly columns: string
		/** Nombre de la casilla de la cabecera, que marca o desmarca las filas de la página. */
		readonly selectAll: string
		/** Nombre de la casilla de cada fila; `{row}` es el texto de su primera columna o el de `rowLabel`. */
		readonly selectRow: string
		/** Recuento de filas marcadas; `{selected}` y `{total}` son los números ya formateados. */
		readonly selected: string
		/** Texto, sólo para lectores de pantalla, de la cabecera de la columna de `actions`. */
		readonly actions: string
		/** Texto sin filas cuando hay un filtro, si no se pasa `emptyText` ni el snippet `empty`. */
		readonly noResults: string
	}
	/**
	 * `<UIBlogPosts>` y `<UIBlogArticle>`.
	 *
	 * @since 2.0.0
	 */
	readonly blog: {
		/** Texto del listado sin entradas, si no se pasa `emptyText` ni el snippet `empty`. */
		readonly empty: string
		/** Tiempo de lectura; `{minutes}` son los minutos. */
		readonly readingTime: string
		/** `aria-label` de las etiquetas de una entrada. */
		readonly tags: string
	}
	/**
	 * `<UISidebar>`.
	 *
	 * @since 1.15.0
	 */
	readonly sidebar: {
		/** `aria-label` de la barra, si no se pasa `label`. */
		readonly label: string
		/** Nombre del botón que abre la barra en una pantalla estrecha, si no se pasa `openLabel`. */
		readonly open: string
		/** Nombre del botón que pliega la barra, si no se pasa `collapseLabel`. */
		readonly collapse: string
		/** Nombre del botón que despliega la barra, si no se pasa `expandLabel`. */
		readonly expand: string
		/**
		 * Para qué es el menú de `accounts`, tras el nombre de la cuenta, si no se pasa su `label`.
		 *
		 * @since 2.0.0
		 */
		readonly account: string
		/**
		 * Para qué es el menú de `user`, tras su nombre, si no se pasa su `label`.
		 *
		 * @since 2.0.0
		 */
		readonly user: string
	}
	/**
	 * `<UIAccountSwitcher>`.
	 *
	 * @since 2.0.0
	 */
	readonly accountSwitcher: {
		/** Para qué es el selector: nombre accesible del panel, que sigue al de la fila. */
		readonly label: string
		/** Nombre y texto de ayuda del campo de búsqueda. */
		readonly search: string
		/** Texto de la fila sin cuenta en uso. */
		readonly placeholder: string
		/** Texto oculto de la marca de la cuenta en uso. */
		readonly current: string
		/** Sin cuentas. */
		readonly empty: string
		/** Ninguna cuenta contiene lo buscado. */
		readonly noResults: string
		/** La carga de la lista falló. */
		readonly error: string
		/** Texto del botón que vuelve a pedir la lista. */
		readonly retry: string
	}
	/**
	 * `<UIConversations>` y la lista de `<UILayoutChat>`.
	 *
	 * @since 2.0.0
	 */
	readonly conversations: {
		/** Nombre accesible de la lista de conversaciones. */
		readonly label: string
		/** Nombre y texto de ayuda del campo de búsqueda. */
		readonly filter: string
		/** Sin conversaciones. */
		readonly empty: string
		/** Ninguna conversación contiene lo buscado. */
		readonly noResults: string
		/** En lugar del último mensaje, mientras la otra persona escribe. */
		readonly typing: string
		/** Texto oculto del punto de quien está en línea. */
		readonly online: string
		/** Texto oculto de la marca de una conversación fijada. */
		readonly pinned: string
		/** Texto oculto de la marca de una conversación silenciada. */
		readonly muted: string
		/** Texto oculto del recuento con un mensaje sin leer. */
		readonly unreadOne: string
		/** Texto oculto del recuento con varios mensajes sin leer; `{count}` es cuántos. */
		readonly unreadOther: string
	}
	/**
	 * `<UISplitView>`.
	 *
	 * @since 1.16.0
	 */
	readonly splitView: {
		/** Texto del botón que vuelve a la lista cuando sólo se ve un panel, si no se pasa `backLabel`. */
		readonly back: string
	}
	/**
	 * `<UIBubble collapsible>`.
	 *
	 * @since 1.15.0
	 */
	readonly bubble: {
		/** Texto del botón que despliega un contenido plegado, si no se pasa `moreLabel`. */
		readonly more: string
		/** Texto del botón que lo vuelve a plegar, si no se pasa `lessLabel`. */
		readonly less: string
	}
	/**
	 * `<UIMessage status>`: el estado de entrega que se escribe en el pie.
	 *
	 * @since 1.15.0
	 */
	readonly message: {
		/** Se está enviando. */
		readonly sending: string
		/** Enviado. */
		readonly sent: string
		/** Entregado. */
		readonly delivered: string
		/** Leído. */
		readonly read: string
		/** No se pudo enviar. */
		readonly failed: string
	}
	/**
	 * `<UIFileInput>`.
	 *
	 * @since 2.2.0
	 */
	readonly fileInput: {
		/** Texto de la zona de un `<UIFileInput>` de un solo archivo, si no se pasa `label`. */
		readonly chooseOne: string
		/** Texto de la zona de un `<UIFileInput multiple>`, si no se pasa `label`. */
		readonly chooseMany: string
		/** Texto de la zona mientras se arrastran archivos sobre ella. */
		readonly drop: string
		/** Texto de la zona mientras `loading` está activo. */
		readonly loading: string
		/** Aviso, sólo para lectores de pantalla, de un archivo que el control dejó fuera. */
		readonly rejectedOne: string
		/** Aviso, sólo para lectores de pantalla, de varios archivos que el control dejó fuera; `{count}` es su número. */
		readonly rejectedOther: string
	}
	/**
	 * `<UIAttachment>`.
	 *
	 * @since 1.15.0
	 */
	readonly attachment: {
		/** Nombre accesible del botón de quitar; `{name}` es el nombre del archivo. */
		readonly remove: string
		/** Nombre accesible del botón de reintentar la subida; `{name}` es el nombre del archivo. */
		readonly retry: string
		/** Nombre accesible del enlace de descarga; `{name}` es el nombre del archivo. */
		readonly download: string
		/** Texto de estado mientras se sube, sin avance conocido. */
		readonly uploading: string
		/** Texto de estado mientras se sube; `{progress}` es el avance (`45 %`). */
		readonly uploadingProgress: string
		/** Nombre accesible de la barra de progreso de la subida; `{name}` es el nombre del archivo. */
		readonly uploadingName: string
		/** Texto de estado mientras se procesa. */
		readonly processing: string
		/** Texto de estado de un archivo subido. */
		readonly done: string
		/** Texto de un fallo, si no se pasa `error`. */
		readonly failed: string
		/** Anuncio de que ha terminado la subida; `{name}` es el nombre del archivo. */
		readonly doneAnnouncement: string
		/** Anuncio de que ha fallado la subida; `{name}` es el nombre del archivo. */
		readonly failedAnnouncement: string
	}
	/**
	 * `<UITrace>`.
	 *
	 * @since 1.15.0
	 */
	readonly trace: {
		/** `aria-label` de la lista de pasos si no se pasa `label`. */
		readonly label: string
		/** Texto accesible de un paso pendiente. */
		readonly pending: string
		/** Texto accesible de un paso en curso. */
		readonly running: string
		/** Texto accesible de un paso completado. */
		readonly done: string
		/** Texto accesible de un paso con error. */
		readonly error: string
		/** Resumen de la región de estado con un paso en curso; `{title}`, `{current}` y `{total}`. */
		readonly summaryRunning: string
		/** Resumen de la región de estado cuando un paso falla; `{title}` es su título. */
		readonly summaryError: string
		/** Resumen de la región de estado cuando todos los pasos terminan; `{total}` es cuántos hay. */
		readonly summaryDone: string
		/** Nombre accesible del botón que abre el destino de un paso con detalle; `{title}` es su título. */
		readonly open: string
	}
	/**
	 * `<UISteps>`.
	 *
	 * @since 1.16.0
	 */
	readonly steps: {
		/** Texto accesible, oculto tras el título, de un paso completado. */
		readonly complete: string
		/** Texto accesible, oculto tras el título, del paso actual. */
		readonly current: string
	}
	/**
	 * `<UIMessageScroller>`.
	 *
	 * @since 1.15.0
	 */
	readonly messageScroller: {
		/** `aria-label` del registro si no se pasa `label`. */
		readonly label: string
		/** Nombre accesible del botón que lleva al último mensaje. */
		readonly toEnd: string
		/** Nombre accesible de ese botón cuando hay mensajes nuevos; `{count}` es cuántos. */
		readonly toEndNew: string
		/** Nombre del indicador que se muestra mientras se carga el historial. */
		readonly loading: string
	}
	/**
	 * `<UIQuestionnaire>`.
	 *
	 * @since 1.15.0
	 */
	readonly questionnaire: {
		/** `aria-label` del formulario si no se pasa `label`. */
		readonly label: string
		/** Texto del progreso, también el anuncio de cada pregunta nueva; `{current}` es su número y `{total}`, cuántas hay. */
		readonly progress: string
		/** Nombre accesible de la barra de progreso. */
		readonly progressLabel: string
		/** Botón que vuelve a la pregunta anterior. */
		readonly previous: string
		/** Botón que avanza a la pregunta siguiente. */
		readonly next: string
		/** Botón que salta una pregunta saltable sin responderla. */
		readonly skip: string
		/** Botón que envía las respuestas. */
		readonly submit: string
		/** Error de una pregunta obligatoria sin responder. */
		readonly required: string
		/** Marca de una pregunta que se puede dejar sin responder. */
		readonly optional: string
		/** Título del resumen final. */
		readonly summary: string
		/** Texto de una pregunta sin respuesta en el resumen. */
		readonly unanswered: string
		/** Texto del botón del resumen que vuelve a una pregunta. */
		readonly edit: string
		/** Nombre accesible de ese botón; empieza por el texto visible y `{question}` es el título de la pregunta. */
		readonly editQuestion: string
	}
	/**
	 * `<UITextLink>`.
	 *
	 * @since 1.16.0
	 */
	readonly textLink: {
		/** Aviso para lectores de pantalla tras el texto de un enlace externo, si no se pasa `externalLabel`. */
		readonly external: string
	}
}

/**
 * Lo que `ui.messages` sobrescribe en un idioma: cualquier sección y cualquiera de sus textos. Lo que
 * falta se toma del idioma base (`pt` para `pt-BR`), de `ui.locale` y, por último, del español.
 *
 * @since 1.8.0
 * @example
 * ```ts
 * import type { UIMessageOverrides } from '@meekojs/ui'
 *
 * const fr: UIMessageOverrides = { modal: { close: 'Fermer' }, table: { empty: 'Aucune donnée.' } }
 * ```
 */
export type UIMessageOverrides = { readonly [Section in keyof UIMessages]?: Partial<UIMessages[Section]> }

/** Lo que el plugin del módulo publica para los componentes; se serializa, sólo contiene texto. */
export interface UIMessagesConfig {
	readonly locale?: string
	readonly messages?: Readonly<Record<string, UIMessageOverrides>>
}
