import assert from 'node:assert/strict'
import test from 'node:test'

import { commandExpression, formModeLabel, formOutcomeLabel, groupInstances, normalizeCommandResult, normalizeSnapshot, parseSignalValue, protocolMismatch, readKindLabel, snapshotExpression, SUPPORTED_PROTOCOL_VERSION, writeLabel } from '../protocol.js'

/** Evalúa una expresión del puente contra un `window` simulado, como haría `inspectedWindow.eval`. */
function evaluateWith(bridge, expression) {
	return new Function('window', `return ${expression};`)({ __MEEKO_DEVTOOLS__: bridge })
}

test('la expresión de captura consulta el puente sin ejecutar acciones', () => {
	assert.match(snapshotExpression(), /__MEEKO_DEVTOOLS__/)
	assert.match(snapshotExpression(), /bridge\.snapshot\(\)/)
})

test('normaliza navegación y datos con metadatos acotados sin aceptar URLs o duraciones inválidas', () => {
	const snapshot = normalizeSnapshot({
		protocolVersion: 1,
		instances: [],
		selectedId: null,
		events: [
			{ id: 1, at: 100, kind: 'navigation', instanceId: 'operation-1', activity: { operationId: 1, route: '/users/[id]', phase: 'commit', durationMs: 12.5, secret: 'discard' } },
			{ id: 2, at: 100, kind: 'data', instanceId: 'operation-2', activity: { operationId: 2, route: null, phase: 'ready', source: 'cache', durationMs: Infinity } },
			{ id: 3, at: 100, kind: 'navigation', instanceId: 'operation-3', activity: { operationId: 3, route: '/users?token=secret', phase: 'commit' } },
		],
	})
	assert.ok(snapshot)
	assert.deepEqual(snapshot.events[0].activity, { operationId: 1, route: '/users/[id]', phase: 'commit', durationMs: 12.5 })
	assert.deepEqual(snapshot.events[1].activity, { operationId: 2, route: null, phase: 'ready', source: 'cache' })
	assert.equal(snapshot.events[2].activity, undefined)
})

test('los comandos sólo aceptan operaciones conocidas y codifican los argumentos', () => {
	const maliciousId = "x'); window.evil(); //"
	const expression = commandExpression('select', [maliciousId])
	assert.match(expression, /bridge\.select\(/)
	assert.ok(expression.includes(JSON.stringify(maliciousId)))
	assert.throws(() => commandExpression('constructor', []), TypeError)
	assert.throws(() => commandExpression('snapshot', []), TypeError)
})

test('setSignal forma parte de la lista cerrada y devuelve el resultado del runtime', () => {
	const calls = []
	const bridge = {
		protocolVersion: 1,
		setSignal(id, name, value) {
			calls.push([id, name, value])
			return name === 'count' ? { ok: true } : { ok: false, error: 'no writable signal' }
		},
	}
	const value = { label: '"); window.evil(); //', items: [1, null, true] }
	assert.deepEqual(evaluateWith(bridge, commandExpression('setSignal', ['meeko-1', 'count', value])), { ok: true })
	assert.deepEqual(calls, [['meeko-1', 'count', value]])
	assert.deepEqual(evaluateWith(bridge, commandExpression('setSignal', ['meeko-1', 'other', 1])), { ok: false, error: 'no writable signal' })
	assert.deepEqual(
		evaluateWith(
			{
				protocolVersion: 1,
				setSignal() {
					throw new Error('boom')
				},
			},
			commandExpression('setSignal', ['a', 'b', 1]),
		),
		{ ok: false, error: 'boom' },
	)
	assert.deepEqual(evaluateWith(undefined, commandExpression('setSignal', ['a', 'b', 1])), { ok: false, error: 'Meeko DevTools unavailable' })
	assert.deepEqual(
		evaluateWith(
			{
				setSignal() {
					return { ok: true }
				},
			},
			commandExpression('setSignal', ['a', 'b', 1]),
		),
		{ ok: false, error: 'Unsupported Meeko DevTools protocol' },
	)
	assert.deepEqual(normalizeCommandResult({ ok: true, extra: 1 }), { ok: true })
	assert.deepEqual(normalizeCommandResult({ ok: false, error: 'x' }), { ok: false, error: 'x' })
	assert.equal(normalizeCommandResult(null).ok, false)
})

test('el protocolo exige la versión 1 y explica las versiones desconocidas', () => {
	assert.equal(SUPPORTED_PROTOCOL_VERSION, 1)
	assert.equal(protocolMismatch(null), null)
	assert.equal(protocolMismatch({ protocolVersion: 1, instances: [], events: [] }), null)
	assert.match(protocolMismatch({ instances: [], events: [] }) ?? '', /sin versión de protocolo.*admite el protocolo 1/)
	assert.match(protocolMismatch({ protocolVersion: 2, instances: [], events: [] }) ?? '', /protocolo DevTools 2 y esta extensión admite el 1\. Actualiza la extensión/)
	assert.match(protocolMismatch({ protocolVersion: '1' }) ?? '', /protocolo DevTools "1"/)
	assert.equal(normalizeSnapshot({ instances: [], events: [], selectedId: null }), null)
	assert.equal(normalizeSnapshot({ protocolVersion: 2, instances: [], events: [], selectedId: null }), null)
})

test('normaliza la captura y descarta eventos con marcas temporales inválidas', () => {
	const snapshot = normalizeSnapshot({
		protocolVersion: 1,
		instances: [{ id: 'i1', name: 'Counter', componentId: 'counter', file: '/Counter.meeko', props: { start: 1 }, signals: { count: 1 }, parentId: null, childIds: [], status: 'mounted', breakpoint: false }],
		events: [
			{
				id: 1,
				at: 1234,
				kind: 'signal',
				instanceId: 'i1',
				detail: 'count',
				componentName: 'Counter',
				file: '/Counter.meeko',
				value: 2,
				reads: [
					{ file: '/Counter.meeko', line: 3, column: 8, expression: 'count.value', kind: 'text' },
					{ file: 'bad', line: -1, column: 1, expression: 'bad', kind: 'text' },
				],
			},
			{ id: 2, at: Infinity, kind: 'signal', instanceId: 'i1' },
			{ id: 3, at: 1, kind: 'unknown', instanceId: 'i1' },
		],
		selectedId: 'i1',
	})
	assert.equal(snapshot?.protocolVersion, 1)
	assert.equal(snapshot?.instances.length, 1)
	assert.equal(snapshot?.instances[0]?.status, 'hydrated')
	assert.equal(snapshot?.events.length, 1)
	assert.deepEqual(snapshot?.events[0], { id: 1, at: 1234, kind: 'signal', instanceId: 'i1', detail: 'count', componentName: 'Counter', file: '/Counter.meeko', value: 2, reads: [{ file: '/Counter.meeko', line: 3, column: 8, expression: 'count.value', kind: 'text' }] })
	assert.equal(snapshot?.selectedId, 'i1')
	assert.equal(normalizeSnapshot({ protocolVersion: 1, instances: [], events: 'invalid' }), null)
})

test('normaliza lecturas de computed, condiciones, listas y props y el origen de la escritura', () => {
	const read = (kind, extra = {}) => ({ file: '/A.meeko', line: 2, column: 3, expression: 'count.value', kind, ...extra })
	const snapshot = normalizeSnapshot({
		protocolVersion: 1,
		instances: [],
		events: [
			{ id: 1, at: 1, kind: 'signal', instanceId: 'i', reads: [read('computed'), read('if'), read('each'), read('prop', { name: 'label' }), read('unknown'), read('prop', { name: 3 })], write: { kind: 'assignment', file: '/A.meeko', line: 9, column: 3, expression: 'count.value++' } },
			{ id: 2, at: 2, kind: 'signal', instanceId: 'i', write: { kind: 'devtools', extra: true } },
			{ id: 3, at: 3, kind: 'signal', instanceId: 'i', write: { kind: 'assignment', file: '/A.meeko', line: 0, column: 1, expression: 'x' } },
		],
		selectedId: null,
	})
	assert.deepEqual(
		snapshot?.events[0]?.reads?.map((site) => [site.kind, site.name]),
		[
			['computed', undefined],
			['if', undefined],
			['each', undefined],
			['prop', 'label'],
			['prop', undefined],
		],
	)
	assert.deepEqual(snapshot?.events[0]?.write, { kind: 'assignment', file: '/A.meeko', line: 9, column: 3, expression: 'count.value++' })
	assert.deepEqual(snapshot?.events[1]?.write, { kind: 'devtools' })
	assert.equal(snapshot?.events[2]?.write, undefined)
	assert.equal(readKindLabel(read('prop', { name: 'label' })), 'prop label')
	assert.equal(readKindLabel(read('if')), 'if:when')
	assert.equal(writeLabel({ kind: 'devtools' }), 'Escrita desde DevTools')
	assert.equal(writeLabel({ kind: 'assignment', file: '/A.meeko', line: 9, column: 3, expression: 'x' }), 'Escrita en /A.meeko:9:3')
})

test('valida el JSON del editor de señales', () => {
	assert.deepEqual(parseSignalValue(' {"a": [1, null]} '), { ok: true, value: { a: [1, null] } })
	assert.deepEqual(parseSignalValue('0'), { ok: true, value: 0 })
	assert.equal(parseSignalValue('').ok, false)
	const invalid = parseSignalValue('{ a: 1 }')
	assert.equal(invalid.ok, false)
	assert.match(invalid.ok ? '' : invalid.error, /^JSON no válido/)
})

test('agrupa instancias del mismo componente', () => {
	const instances =
		normalizeSnapshot({
			protocolVersion: 1,
			instances: [
				{ id: 'a', name: 'Counter', componentId: 'counter', file: 'Counter.meeko' },
				{ id: 'b', name: 'Counter', componentId: 'counter', file: 'Counter.meeko' },
				{ id: 'c', name: 'Card', componentId: 'card', file: 'Card.meeko' },
			],
			events: [],
		})?.instances ?? []
	const groups = groupInstances(instances)
	assert.deepEqual(
		groups.map((group) => [group.name, group.instances.length]),
		[
			['Card', 1],
			['Counter', 2],
		],
	)
})

/** Una instancia con un formulario completo, como la envía un runtime 1.15. */
function formInstance(form = {}) {
	return {
		id: 'meeko-1',
		name: 'Signup',
		componentId: 'signup',
		file: '/Signup.meeko',
		props: {},
		signals: {},
		parentId: null,
		childIds: [],
		status: 'hydrated',
		breakpoint: false,
		forms: [
			{
				id: 'form-1',
				label: 'form',
				values: { email: 'a', items: [{ name: '' }] },
				messages: { email: ['Falta la arroba.', 'Falta el punto.'], 'items.0.name': ['Obligatorio'] },
				error: null,
				touched: ['email'],
				dirty: ['email'],
				submitCount: 2,
				validating: false,
				submitting: true,
				pending: true,
				submitted: false,
				lastOutcome: { status: 'invalid', message: 'Revisa los datos.' },
				validateOn: 'blur',
				fieldValidateOn: { email: 'change' },
				action: '/signup',
				arrays: { items: ['r0'] },
				...form,
			},
		],
	}
}

test('normaliza los formularios de una instancia y deja pasar los de un runtime que los trae', () => {
	const snapshot = normalizeSnapshot({ protocolVersion: 1, instances: [formInstance()], events: [], selectedId: null })
	const [form] = snapshot?.instances[0]?.forms ?? []
	assert.ok(form)
	assert.deepEqual(
		{ ...form, messages: { ...form.messages }, fieldValidateOn: { ...form.fieldValidateOn }, arrays: { ...form.arrays } },
		{
			id: 'form-1',
			label: 'form',
			values: { email: 'a', items: [{ name: '' }] },
			messages: { email: ['Falta la arroba.', 'Falta el punto.'], 'items.0.name': ['Obligatorio'] },
			error: null,
			touched: ['email'],
			dirty: ['email'],
			submitCount: 2,
			validating: false,
			submitting: true,
			pending: true,
			submitted: false,
			lastOutcome: { status: 'invalid', message: 'Revisa los datos.' },
			validateOn: 'blur',
			fieldValidateOn: { email: 'change' },
			arrays: { items: ['r0'] },
			action: '/signup',
		},
	)
})

test('un runtime sin formularios (anterior a 1.15) o con datos corruptos no rompe la captura', () => {
	const old = normalizeSnapshot({
		protocolVersion: 1,
		instances: [
			{ ...formInstance(), forms: undefined },
			{ ...formInstance(), id: 'meeko-2', forms: [] },
			{ ...formInstance(), id: 'meeko-3', forms: 'no' },
		],
		events: [],
		selectedId: null,
	})
	assert.deepEqual(
		old?.instances.map((instance) => instance.forms),
		[undefined, undefined, undefined],
	)
	assert.equal('forms' in (old?.instances[0] ?? {}), false, 'la propiedad queda ausente y no como undefined')
	const hostile = normalizeSnapshot({
		protocolVersion: 1,
		events: [],
		instances: [
			formInstance({
				label: 4,
				validateOn: 'always',
				fieldValidateOn: { a: 'blur', b: 'nunca' },
				lastOutcome: { status: 'explotó' },
				submitCount: -3,
				touched: ['ok', 7],
				messages: { __proto__: 'x', email: 'no es una lista', 'a.b': ['x'.repeat(2000)] },
				submitting: 'yes',
			}),
			{ ...formInstance(), id: 'meeko-4', forms: [null, 3, { label: 'sin id' }] },
		],
	})
	const [form] = hostile?.instances[0]?.forms ?? []
	assert.ok(form)
	assert.equal(form.label, 'form-1', 'sin etiqueta válida usa el ID')
	assert.equal(form.validateOn, 'submit')
	assert.deepEqual({ ...form.fieldValidateOn }, { a: 'blur' })
	assert.equal(form.lastOutcome, null)
	assert.equal(form.submitCount, 0)
	assert.deepEqual(form.touched, ['ok'])
	assert.equal(form.submitting, false)
	assert.deepEqual({ ...form.messages }.email, [])
	assert.equal(form.messages['a.b']?.[0]?.length, 500, 'un mensaje enorme se acota')
	assert.equal(Object.getPrototypeOf(form.messages), null, 'una ruta llamada __proto__ no toca el prototipo')
	assert.equal(hostile?.instances[1]?.forms, undefined)
})

test('validateForm y resetForm forman parte de la lista cerrada y fallan con limpieza si el runtime no los tiene', () => {
	const calls = []
	const bridge = {
		protocolVersion: 1,
		validateForm(instanceId, formId) {
			calls.push(['validate', instanceId, formId])
			return formId === 'form-1' ? { ok: true } : { ok: false, error: 'Unknown form' }
		},
		resetForm(instanceId, formId) {
			calls.push(['reset', instanceId, formId])
			return { ok: true }
		},
	}
	const hostile = "x'); window.evil(); //"
	assert.deepEqual(evaluateWith(bridge, commandExpression('validateForm', ['meeko-1', 'form-1'])), { ok: true })
	assert.deepEqual(evaluateWith(bridge, commandExpression('validateForm', ['meeko-1', 'form-9'])), { ok: false, error: 'Unknown form' })
	assert.deepEqual(evaluateWith(bridge, commandExpression('resetForm', [hostile, 'form-1'])), { ok: true })
	assert.deepEqual(calls, [
		['validate', 'meeko-1', 'form-1'],
		['validate', 'meeko-1', 'form-9'],
		['reset', hostile, 'form-1'],
	])
	// Un runtime anterior a 1.15 no tiene las órdenes: el resultado es un rechazo, no una excepción.
	assert.deepEqual(evaluateWith({ protocolVersion: 1, setSignal: () => ({ ok: true }) }, commandExpression('resetForm', ['meeko-1', 'form-1'])), { ok: false, error: 'Meeko DevTools unavailable' })
	assert.throws(() => commandExpression('validate', []), TypeError)
})

test('describe en español el modo y el resultado del último envío', () => {
	assert.equal(formModeLabel('submit'), 'al enviar')
	assert.equal(formModeLabel('blur'), 'al salir del campo')
	assert.equal(formModeLabel('change'), 'al cambiar')
	assert.equal(formOutcomeLabel(null), 'Sin envíos')
	assert.equal(formOutcomeLabel({ status: 'ok' }), 'Correcto')
	assert.equal(formOutcomeLabel({ status: 'invalid', message: 'Revisa' }), 'Datos no válidos: Revisa')
	assert.equal(formOutcomeLabel({ status: 'error' }), 'Error')
	assert.equal(formOutcomeLabel({ status: 'skipped' }), 'Omitido')
})
