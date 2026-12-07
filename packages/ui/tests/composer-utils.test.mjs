import assert from 'node:assert/strict'
import test from 'node:test'

import { canSubmitComposer, composerFitHeight, composerKeyAction, composerRowLimits } from '../dist/app/utils/composer.js'

const enter = { key: 'Enter' }

test('composerKeyAction: what each key does with each way to send', () => {
	const cases = [
		// [name, key, options, action]
		['Enter sends by default', enter, { submitOn: 'enter', coarse: false }, 'submit'],
		['Shift+Enter breaks the line', { ...enter, shiftKey: true }, { submitOn: 'enter', coarse: false }, 'newline'],
		['Ctrl+Enter sends as well', { ...enter, ctrlKey: true }, { submitOn: 'enter', coarse: false }, 'submit'],
		['Cmd+Enter sends as well', { ...enter, metaKey: true }, { submitOn: 'enter', coarse: false }, 'submit'],
		['a coarse pointer breaks the line, the button sends', enter, { submitOn: 'enter', coarse: true }, 'newline'],
		['a coarse pointer with a keyboard still breaks the line on Enter', { ...enter, ctrlKey: true }, { submitOn: 'enter', coarse: true }, 'newline'],
		['mod-enter: Enter breaks the line', enter, { submitOn: 'mod-enter', coarse: false }, 'newline'],
		['mod-enter: Shift+Enter breaks the line', { ...enter, shiftKey: true }, { submitOn: 'mod-enter', coarse: false }, 'newline'],
		['mod-enter: Ctrl+Enter sends', { ...enter, ctrlKey: true }, { submitOn: 'mod-enter', coarse: false }, 'submit'],
		['mod-enter: Cmd+Enter sends', { ...enter, metaKey: true }, { submitOn: 'mod-enter', coarse: false }, 'submit'],
		['mod-enter: a coarse pointer sends with Ctrl+Enter', { ...enter, ctrlKey: true }, { submitOn: 'mod-enter', coarse: true }, 'submit'],
		['an IME composing does not send', { ...enter, isComposing: true }, { submitOn: 'enter', coarse: false }, 'none'],
		['an IME composing does not send with mod-enter', { ...enter, ctrlKey: true, isComposing: true }, { submitOn: 'mod-enter', coarse: false }, 'none'],
		['the keyCode of an IME in an old browser does not send', { ...enter, keyCode: 229 }, { submitOn: 'enter', coarse: false }, 'none'],
		['the keyCode of Enter sends', { ...enter, keyCode: 13 }, { submitOn: 'enter', coarse: false }, 'submit'],
		['another key is not for the composer', { key: 'a' }, { submitOn: 'enter', coarse: false }, 'none'],
		['Escape is not for the composer', { key: 'Escape' }, { submitOn: 'mod-enter', coarse: false }, 'none'],
	]
	for (const [name, key, options, action] of cases) assert.equal(composerKeyAction(key, options), action, name)
})

test('canSubmitComposer: text is needed unless empty messages are allowed, and never while disabled or waiting', () => {
	const cases = [
		['text', 'Hola', {}, true],
		['text with spaces around', '  Hola ', {}, true],
		['empty', '', {}, false],
		['only spaces and breaks', ' \n\t ', {}, false],
		['empty with allowEmpty', '', { allowEmpty: true }, true],
		['spaces with allowEmpty', '  ', { allowEmpty: true }, true],
		['disabled', 'Hola', { disabled: true }, false],
		['loading', 'Hola', { loading: true }, false],
		['disabled with allowEmpty', '', { allowEmpty: true, disabled: true }, false],
		['loading with allowEmpty', '', { allowEmpty: true, loading: true }, false],
	]
	for (const [name, text, options, expected] of cases) assert.equal(canSubmitComposer(text, options), expected, name)
})

test('composerRowLimits: whole rows of at least one, and a maximum never below the minimum', () => {
	const cases = [
		['defaults', [undefined, undefined], { rows: 1, maxRows: 8 }],
		['both given', [2, 6], { rows: 2, maxRows: 6 }],
		['text numbers', ['3', '5'], { rows: 3, maxRows: 5 }],
		['fractions', [2.9, 6.5], { rows: 2, maxRows: 6 }],
		['zero and negatives are one row', [0, -4], { rows: 1, maxRows: 1 }],
		['not a number', [Number.NaN, 'many'], { rows: 1, maxRows: 8 }],
		['a minimum above the default maximum', [10, undefined], { rows: 10, maxRows: 10 }],
		['a maximum below the minimum', [5, 2], { rows: 5, maxRows: 5 }],
	]
	for (const [name, [rows, maxRows], expected] of cases) assert.deepEqual(composerRowLimits(rows, maxRows), expected, name)
})

test('composerFitHeight: the scroll height plus what is not content, zero while hidden', () => {
	assert.equal(composerFitHeight({ scrollHeight: 120, offsetHeight: 80, clientHeight: 80 }), 120)
	assert.equal(composerFitHeight({ scrollHeight: 120, offsetHeight: 95, clientHeight: 80 }), 135)
	assert.equal(composerFitHeight({ scrollHeight: 0, offsetHeight: 0, clientHeight: 0 }), 0)
})
