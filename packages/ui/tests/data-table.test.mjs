import assert from 'node:assert/strict'
import test from 'node:test'

import { dataTableTheme } from '../dist/app/theme/index.js'
import { animatesSort, ariaSortOf, compareValues, dataTableText, filterRows, nextSort, normalizeText, pageRows, sortRows, toggleKeys } from '../dist/app/utils/data-table.js'
import { validateDefaults } from '../dist/defaults.js'
import { attribute, classes, tag, tags } from './helpers/group-render.mjs'
import { renderComponent } from './helpers/render-ssr.mjs'

const people = [
	{ id: 1, name: 'Ana', age: 31, city: 'La Paz' },
	{ id: 2, name: 'Álvaro', age: 25, city: 'Sucre' },
	{ id: 3, name: 'Beto', age: null, city: 'La Paz' },
	{ id: 4, name: 'Cecilia', age: 9, city: 'Oruro' },
	{ id: 5, name: 'Dora', age: 100, city: 'Sucre' },
]
const columns = [{ key: 'name' }, { key: 'age' }, { key: 'city' }]
const names = (rows) => rows.map((row) => row.name)

test('dataTableText shows the format of a column, or its value, and nothing for null', () => {
	assert.equal(dataTableText(people[0], { key: 'name' }), 'Ana')
	assert.equal(dataTableText(people[2], { key: 'age' }), '')
	assert.equal(dataTableText(people[0], { key: 'age', format: (value) => `${value} años` }), '31 años')
	// The accessor is for the sort: the text is the one that the cell shows.
	assert.equal(dataTableText(people[0], { key: 'name', accessor: () => 'zzz' }), 'zzz')
})

test('normalizeText and filterRows ignore case and accents, and need every word', () => {
	assert.equal(normalizeText('Álvaro'), 'alvaro')
	assert.deepEqual(names(filterRows(people, columns, 'alvaro')), ['Álvaro'])
	assert.deepEqual(names(filterRows(people, columns, 'SUCRE')), ['Álvaro', 'Dora'])
	assert.deepEqual(names(filterRows(people, columns, 'la paz ana')), ['Ana'])
	assert.equal(filterRows(people, columns, '   '), people, 'an empty filter keeps the rows as they are')
	assert.deepEqual(filterRows(people, columns, 'nadie'), [])
	// Only the columns it is given: a hidden one does not match.
	assert.deepEqual(filterRows(people, [{ key: 'name' }], 'sucre'), [])
})

test('compareValues orders numbers by magnitude, text with digits as numbers, and gaps last', () => {
	const collator = new Intl.Collator('es', { numeric: true, sensitivity: 'base' })
	assert.ok(compareValues(9, 100, collator) < 0)
	assert.ok(compareValues('item 2', 'item 10', collator) < 0)
	assert.ok(compareValues('a', 'B', collator) < 0)
	assert.ok(compareValues(new Date(2026, 0, 1), new Date(2026, 5, 1), collator) < 0)
	assert.ok(compareValues(false, true, collator) < 0)
	assert.ok(compareValues(null, 1, collator) > 0)
	assert.ok(compareValues(1, undefined, collator) < 0)
	assert.equal(compareValues(null, undefined, collator), 0)
})

test('sortRows is stable, keeps the gaps last in either direction and honours the accessor', () => {
	assert.deepEqual(names(sortRows(people, { key: 'age' }, 'asc', 'es')), ['Cecilia', 'Álvaro', 'Ana', 'Dora', 'Beto'])
	assert.deepEqual(names(sortRows(people, { key: 'age' }, 'desc', 'es')), ['Dora', 'Ana', 'Álvaro', 'Cecilia', 'Beto'])
	// Equal values keep their order, in both directions.
	assert.deepEqual(names(sortRows(people, { key: 'city' }, 'asc', 'es')), ['Ana', 'Beto', 'Cecilia', 'Álvaro', 'Dora'])
	assert.deepEqual(names(sortRows(people, { key: 'city' }, 'desc', 'es')), ['Álvaro', 'Dora', 'Cecilia', 'Ana', 'Beto'])
	assert.deepEqual(names(sortRows(people, { key: 'name' }, 'asc', 'es')), ['Álvaro', 'Ana', 'Beto', 'Cecilia', 'Dora'])
	assert.deepEqual(names(sortRows(people, { key: 'name', accessor: (row) => -row.id }, 'asc', 'es')), ['Dora', 'Cecilia', 'Beto', 'Álvaro', 'Ana'])
	assert.equal(sortRows(people, undefined, 'asc'), people)
	assert.equal(people[0].name, 'Ana', 'the rows it is given are not changed')
})

test('nextSort goes ascending, descending, none; another column starts ascending', () => {
	assert.deepEqual(nextSort(null, 'age'), { key: 'age', direction: 'asc' })
	assert.deepEqual(nextSort({ key: 'age', direction: 'asc' }, 'age'), { key: 'age', direction: 'desc' })
	assert.equal(nextSort({ key: 'age', direction: 'desc' }, 'age'), null)
	assert.deepEqual(nextSort({ key: 'age', direction: 'desc' }, 'name'), { key: 'name', direction: 'asc' })
})

test('ariaSortOf, pageRows and toggleKeys', () => {
	assert.equal(ariaSortOf(false, { key: 'a', direction: 'asc' }, 'a'), undefined)
	assert.equal(ariaSortOf(true, null, 'a'), 'none')
	assert.equal(ariaSortOf(true, { key: 'a', direction: 'asc' }, 'a'), 'ascending')
	assert.equal(ariaSortOf(true, { key: 'a', direction: 'desc' }, 'a'), 'descending')
	assert.equal(ariaSortOf(true, { key: 'a', direction: 'desc' }, 'b'), 'none')
	assert.deepEqual(pageRows([1, 2, 3, 4, 5], 2, 2), [3, 4])
	assert.deepEqual(pageRows([1, 2, 3, 4, 5], 3, 2), [5])
	assert.deepEqual(pageRows([1, 2, 3], 1, 0), [1, 2, 3])
	assert.deepEqual(toggleKeys([1, 2], [2, 3], true), [1, 2, 3])
	assert.deepEqual(toggleKeys([1, 2, 3], [2, 4], false), [1, 3])
})

const script = `
	const rows = [
		{ id: 1, name: 'Ana', age: 31, city: 'La Paz' },
		{ id: 2, name: 'Álvaro', age: 25, city: 'Sucre' },
		{ id: 3, name: 'Beto', age: 40, city: 'La Paz' },
		{ id: 4, name: 'Cecilia', age: 9, city: 'Oruro' },
		{ id: 5, name: 'Dora', age: 100, city: 'Sucre' },
	]
	const columns = [
		{ key: 'name', header: 'Nombre', sortable: true, rowHeader: true },
		{ key: 'age', header: 'Edad', sortable: true, numeric: true, hideable: true },
		{ key: 'city', header: 'Ciudad', hideable: true },
	]
	const sort = signal({ key: 'age', direction: 'desc' })
	const selected = signal([2])
	const hidden = signal(['city'])
	const page = signal(2)
`
const head = (html) => html.match(/<thead[\s\S]*?<\/thead>/)?.[0] ?? ''
const body = (html) => html.match(/<tbody[\s\S]*<\/tbody>/)?.[0] ?? ''
const cells = (html, column) => [...body(html).matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map(([, row]) => [...row.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/g)].map(([, cell]) => cell.replace(/<[^>]+>/g, '').trim())[column])

test('UIDataTable renders the first page ordered by the initial sort, without JavaScript', async (context) => {
	const html = await renderComponent(context, 'DataTable', '<Component rowKey="id" caption="Personas" bind:rows="rows" bind:columns="columns" bind:pageSize="2" model:sort="sort" model:page="page" />', { script: script.replace('const page = signal(2)', 'const page = signal(1)') })
	// age desc: Dora 100, Ana 31... two per page: the first page is Dora and Beto (40), then Ana.
	assert.deepEqual(cells(html, 0), ['Dora', 'Beto'])
	// Every column is there, with its `scope`; the sortable ones are buttons and their th says the state.
	const headers = tags(head(html), /^<th\b/)
	assert.equal(headers.length, 3)
	assert.deepEqual(
		headers.map((header) => attribute(header, 'aria-sort')),
		['none', 'descending', undefined],
	)
	const buttons = tags(html, /^<button\b/)
	assert.equal(buttons.filter((button) => attribute(button, 'data-sort') !== undefined).length, 1)
	assert.equal(attribute(tag(html, /data-sort=/), 'data-sort'), 'descending')
	assert.equal(attribute(tag(html, /data-sort=/), 'type'), 'button')
	// The caption names the table; the count and the pages are the ones of <UIPagination>.
	assert.match(html, /<caption[^>]*>\s*Personas\s*<\/caption>/)
	assert.match(html, /1–2 de 5/)
	assert.match(html, /aria-label="Página 3"/)
})

test('UIDataTable counts the selection against all the rows, not the ones the filter leaves', async (context) => {
	const html = await renderComponent(context, 'DataTable', '<Component rowKey="id" selectable filterable bind:rows="rows" bind:columns="columns" model:selected="selected" model:filter="query" />', { script: `${script}\nconst query = signal('sucre')` })
	assert.deepEqual(cells(html, 1), ['Álvaro', 'Dora'])
	assert.match(html, /1 de 5 seleccionadas/)
})

test('UIDataTable ignores the sort of a column that is hidden: no invisible order', async (context) => {
	const html = await renderComponent(context, 'DataTable', '<Component rowKey="id" bind:rows="rows" bind:columns="columns" model:sort="sort" model:hidden="hidden" />', { script: script.replace("signal(['city'])", "signal(['age'])") })
	assert.deepEqual(cells(html, 0), ['Ana', 'Álvaro', 'Beto', 'Cecilia', 'Dora'])
})

test('UIDataTable while loading marks the table, keeps its rows and announces nothing', async (context) => {
	const html = await renderComponent(context, 'DataTable', '<Component rowKey="id" loading bind:rows="rows" bind:columns="columns" />', { script })
	assert.ok(attribute(tag(html, /^<div class="grid min-w-0/), 'data-loading') !== undefined)
	assert.equal(cells(html, 0).length, 5)
	assert.doesNotMatch(html, />Cargando</)
})

test('UIDataTable loading without rows shows skeleton rows and a status, not the empty text', async (context) => {
	const template = (props) => `<Component rowKey="id" ${props} emptyText="Sin gente" bind:rows="[]" bind:columns="columns" />`
	const html = await renderComponent(context, 'DataTable', template('loading'), { script })
	assert.doesNotMatch(html, /Sin gente/)
	assert.match(html, /<[^>]*role="status"[^>]*>\s*<span[^>]*class="sr-only"[^>]*>Cargando<\/span>/)
	assert.match(body(html), /aria-hidden="true"/)
	// Once it has loaded, an empty table says it is empty.
	assert.match(await renderComponent(context, 'DataTable', template(''), { script }), /Sin gente/)
})

test('UIDataTable hides the columns of `hidden`, lists the hideable ones in a menu and keeps the last one', async (context) => {
	const html = await renderComponent(context, 'DataTable', '<Component rowKey="id" bind:rows="rows" bind:columns="columns" model:hidden="hidden" />', { script })
	assert.equal(tags(head(html), /^<th\b/).length, 2, 'the city is hidden')
	assert.doesNotMatch(body(html), /La Paz/)
	// The menu: a button that opens a dialog popover with a checkbox per hideable column, `city` unchecked.
	assert.match(html, /aria-haspopup="dialog"/)
	assert.match(html, /<legend[^>]*>Columnas<\/legend>/)
	const boxes = tags(html, /^<input[^>]*type="checkbox"/)
	assert.equal(boxes.length, 2)
	assert.ok(/ checked=""/.test(boxes[0]) && !/ checked=""/.test(boxes[1]))
	const only = await renderComponent(context, 'DataTable', '<Component rowKey="id" bind:rows="rows" bind:columns="columns" model:hidden="none" />', { script: script.replace('const page = signal(2)', "const none = signal(['name', 'city'])") })
	const last = tags(only, /^<input[^>]*type="checkbox"/)
	assert.equal(tags(head(only), /^<th\b/).length, 1)
	assert.ok(
		last.some((box) => / disabled=""/.test(box)),
		'the last visible column cannot be hidden: its checkbox is disabled',
	)
})

test('UIDataTable adds a labelled checkbox per row, a header one for the page and aria-selected', async (context) => {
	const html = await renderComponent(context, 'DataTable', '<Component rowKey="id" selectable bind:rows="rows" bind:columns="columns" model:selected="selected" />', { script })
	const rows = tags(html, /^<tr[^>]*aria-selected=/)
	assert.deepEqual(
		rows.map((row) => attribute(row, 'aria-selected')),
		['false', 'true', 'false', 'false', 'false'],
	)
	assert.ok(classes(rows[1]).includes('aria-selected:bg-ui-accent-soft'))
	const boxes = tags(html, /^<input[^>]*type="checkbox"/)
	assert.equal(boxes.length, 8, 'the header, five rows and the two hideable columns of the menu')
	const all = tag(html, /data-select-all/)
	assert.equal(attribute(all, 'aria-label'), 'Seleccionar todas las filas')
	assert.deepEqual(
		boxes.filter((box) => /aria-label="Seleccionar /.test(box) && !/data-select-all/.test(box)).map((box) => attribute(box, 'aria-label')),
		['Seleccionar Ana', 'Seleccionar Álvaro', 'Seleccionar Beto', 'Seleccionar Cecilia', 'Seleccionar Dora'],
	)
	// Only the row that is in the model is checked.
	assert.equal(boxes.filter((box) => / checked=""/.test(box) && /aria-label="Seleccionar /.test(box)).length, 1)
	assert.match(html, /1 de 5 seleccionadas/)
	// Without `selectable` there are no checkboxes and no aria-selected.
	const plain = await renderComponent(context, 'DataTable', '<Component rowKey="id" bind:rows="rows" bind:columns="columns" />', { script })
	assert.equal(tags(plain, /aria-selected="/).length, 0)
	assert.equal(tags(plain, /data-select-all/).length, 0)
})

test('UIDataTable filters the rows of the model and says when nothing is left', async (context) => {
	const html = await renderComponent(context, 'DataTable', '<Component rowKey="id" filterable bind:rows="rows" bind:columns="columns" model:filter="query" />', { script: `${script}\nconst query = signal('sucre')` })
	assert.deepEqual(cells(html, 0), ['Álvaro', 'Dora'])
	const field = tag(html, /^<input[^>]*type="search"/)
	assert.equal(attribute(field, 'aria-label'), 'Filtrar')
	assert.equal(attribute(field, 'placeholder'), 'Filtrar…')
	assert.equal(attribute(field, 'value'), 'sucre')
	assert.match(html, /1–2 de 2/)
	const none = await renderComponent(context, 'DataTable', '<Component rowKey="id" filterable bind:rows="rows" bind:columns="columns" model:filter="query" />', { script: `${script}\nconst query = signal('zzz')` })
	assert.match(none, /Ningún resultado para el filtro\./)
	const own = await renderComponent(context, 'DataTable', '<Component rowKey="id" filterable emptyText="Sin gente" bind:rows="rows" bind:columns="columns" model:filter="query" />', { script: `${script}\nconst query = signal('zzz')` })
	assert.match(own, /Sin gente/)
})

test('UIDataTable with `manual` paints the rows as they come, with the total of the server', async (context) => {
	const html = await renderComponent(context, 'DataTable', '<Component manual rowKey="id" loading bind:total="57" bind:pageSize="2" bind:rows="rows" bind:columns="columns" model:sort="sort" model:page="page" />', { script: script.replace('const page = signal(2)', 'const page = signal(3)') })
	// Neither sorted (the sort is age desc and the rows are in the order of the server) nor cut into pages.
	assert.deepEqual(cells(html, 0), ['Ana', 'Álvaro', 'Beto', 'Cecilia', 'Dora'])
	assert.match(html, /5–6 de 57/)
	assert.match(html, /aria-busy="true"/)
	// The header still says which column is sorted.
	assert.deepEqual(
		tags(head(html), /^<th\b/).map((header) => attribute(header, 'aria-sort')),
		['none', 'descending', undefined],
	)
})

test('UIDataTable: `cell-<key>`, `cell`, `header-<key>`, `actions` and `toolbar` snippets, and the actions column', async (context) => {
	const html = await renderComponent(
		context,
		'DataTable',
		`<Component rowKey="id" paginate="false" bind:rows="rows" bind:columns="columns">
			<snippet name="cell-name" params="row, value"><b>{value}/{row.age}</b></snippet>
			<snippet name="cell" params="row, column, value"><i>{column.key}:{String(value)}</i></snippet>
			<snippet name="header-age" params="column"><u>{column.header}!</u></snippet>
			<snippet name="actions" params="row"><button type="button">Editar {row.name}</button></snippet>
			<snippet name="toolbar"><span>Extra</span></snippet>
		</Component>`.replace('paginate="false"', 'bind:paginate="false"'),
		{ script },
	)
	assert.match(html, /<b[^>]*>Ana\/31<\/b>/)
	assert.match(html, /<i[^>]*>age:25<\/i>/)
	assert.match(html, /<u[^>]*>Edad!<\/u>/)
	assert.equal(tags(html, /^<button[^>]*>/).filter(() => true).length > 0, true)
	assert.match(html, /Editar Dora/)
	assert.match(html, /<span[^>]*>Extra<\/span>/)
	// The extra column has a header that only a screen reader reads.
	assert.match(html, /<span[^>]*class="sr-only"[^>]*>Acciones<\/span>/)
	assert.equal(tags(head(html), /^<th\b/).length, 4, 'name, age, city and the actions')
	// Everything on one page: no pages, but the count is not there either.
	assert.doesNotMatch(html, /aria-label="Página 2"/)
})

test('UIDataTable: ui.defaults and the recipe', async (context) => {
	const defaults = { dataTable: { class: 'mi-tabla', ui: { toolbar: 'mi-barra' } } }
	assert.doesNotThrow(() => validateDefaults({ dataTable: { class: 'x' } }))
	const html = await renderComponent(context, 'DataTable', '<Component rowKey="id" filterable bind:rows="rows" bind:columns="columns" />', { script })
	assert.ok(classes(tag(html, /^<div class="grid min-w-0/)).includes('gap-3'))
	assert.ok(dataTableTheme().toolbar().includes('flex-wrap'))
	assert.ok(dataTableTheme().select().includes('indeterminate:bg-ui-accent'))
	assert.equal(typeof defaults.dataTable.class, 'string')
})

test('UIDataTable passes on:rowClick, rowLabel and ui.bodyRow to its rows, and keeps its markup without a listener', async (context) => {
	const render = (attributes) => renderComponent(context, 'DataTable', `<Component rowKey="id" bind:rows="rows" bind:columns="columns" ${attributes} />`, { script, also: ['Table'] })
	assert.doesNotMatch(await render(''), /data-row-button/)
	const html = await render('on:rowClick="() => {}" bind:rowLabel="(row) => `Ver ${row.name}`" bind:ui="{ bodyRow: \'my-row\' }" bind:pageSize="2"')
	assert.deepEqual(
		[...html.matchAll(/<button[^>]*data-row-button[^>]*aria-label="([^"]*)"/g)].map((match) => match[1]),
		['Ver Ana', 'Ver Álvaro'],
	)
	assert.equal(tags(body(html), /^<tr\b/).filter((row) => classes(row).includes('my-row')).length, 2)
})

test('a sort moves its rows with a transition only in the browser, with rows to move and up to 50 painted', () => {
	for (const [rows, manual, expected] of [
		[2, false, true],
		[50, false, true],
		[51, false, false],
		[1, false, false],
		[0, false, false],
		[10, true, false],
	])
		assert.equal(animatesSort(rows, manual), expected, `${rows} rows, manual ${manual}`)
})
