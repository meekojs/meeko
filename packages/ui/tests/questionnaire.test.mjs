import assert from 'node:assert/strict'
import test from 'node:test'

import { questionnaireTheme } from '../dist/app/components/Questionnaire/theme.js'
import { resolveUIMessages } from '../dist/app/utils/messages.js'
import { questionnaireAnswered, questionnaireClean, questionnaireError, questionnaireFirstInvalid, questionnaireOptions, questionnaireSummary, questionnaireText, questionnaireToggle } from '../dist/app/utils/questionnaire.js'
import { validateDefaults } from '../dist/defaults.js'
import { renderComponent } from './helpers/render-ssr.mjs'

const items = [
	{ name: 'role', title: 'Rol', description: 'Elige uno', type: 'single', options: ['Diseño', { value: 'dev', label: 'Ingeniería' }], required: true },
	{ name: 'tools', title: 'Herramientas', type: 'multiple', options: ['Figma', 'Git', { value: 'linear', label: 'Linear', description: 'Tareas' }], skippable: true },
	{ name: 'notes', title: 'Notas', type: 'text', multiline: true, skippable: true, description: 'Libre' },
	{ name: 'mail', title: 'Correo', type: 'text', inputType: 'email', required: true },
]
const script = `const items = ${JSON.stringify(items)}`
const also = ['Button', 'Checkbox', 'Field', 'Input', 'RadioGroup', 'Textarea']
const render = (context, attributes = '', model = '') => renderComponent(context, 'Questionnaire', `<Component bind:items="items" ${attributes} />`, { also, script: script + model })
/** The opening tags of `name`, reading the quoted attributes whole: a class can hold a `>`. */
/** Whether an opening tag has the boolean attribute `checked` (and not a class that starts with `checked:`). */
const isChecked = (tag) => /\schecked(?:=""|\s|>)/.test(tag)
const tags = (html, name) => [...html.matchAll(new RegExp(`<${name}(?:"[^"]*"|[^">])*>`, 'g'))].map((match) => match[0])

test('without the script it is a form with every question on the page, each with its control, that is sent natively', { timeout: 60_000 }, async (context) => {
	const html = await render(context, 'action="/send" method="post" label="Alta"')
	const [form] = tags(html, 'form')
	assert.match(form, /\saria-label="Alta"/)
	assert.match(form, /\saction="\/send"/)
	assert.match(form, /\smethod="post"/)
	assert.doesNotMatch(form, /novalidate/, 'the native validation runs until the script takes over')
	assert.equal(tags(html, 'section').length, 4, 'one block per question')
	assert.equal(tags(html, 'section').filter((tag) => /\shidden(?:=|\s|>)/.test(tag)).length, 0, 'none is hidden')
	// The titles are headings, in order, that the script moves the focus to.
	const headings = tags(html, 'h3')
	assert.equal(headings.length, 4)
	assert.ok(headings.every((tag) => tag.includes('tabindex="-1"') && tag.includes('data-questionnaire-title')))
	// A single question is a group of radios named by its title, and required natively.
	const radios = tags(html, 'input').filter((tag) => tag.includes('type="radio"'))
	assert.equal(radios.length, 2)
	assert.ok(radios.every((tag) => tag.includes('name="role"') && tag.includes('required')))
	assert.match(html, /<legend[^>]*>Rol<span[^>]*aria-hidden="true"/)
	assert.match(html, /<fieldset[^>]*aria-describedby="[^"]*-description"/, 'the help is joined to the group')
	// A multiple question is a fieldset of checkboxes with the same name and the value of each option.
	const boxes = tags(html, 'input').filter((tag) => tag.includes('type="checkbox"'))
	assert.deepEqual(
		boxes.map((tag) => /value="([^"]*)"/.exec(tag)?.[1]),
		['Figma', 'Git', 'linear'],
	)
	assert.ok(boxes.every((tag) => tag.includes('name="tools"')))
	assert.match(html, /<legend class="sr-only"[^>]*>Herramientas<\/legend>/)
	// The text questions are fields: a textarea and an input of the type asked for, labelled and joined to their help.
	assert.match(html, /<label[^>]*for="([^"]+)"[^>]*>Notas/)
	assert.match(tags(html, 'textarea')[0], /name="notes"[^>]*aria-describedby="[^"]*-description"/)
	const mail = tags(html, 'input').find((tag) => tag.includes('name="mail"'))
	assert.match(mail, /type="email"/)
	assert.match(mail, /\srequired/)
	// Only the submit button, and no progress or step buttons.
	const buttons = tags(html, 'button')
	assert.equal(buttons.length, 1)
	assert.match(buttons[0], /type="submit"/)
	assert.match(html, /Enviar<\/button>/)
	assert.doesNotMatch(html, /<progress|role="status"|Siguiente|Anterior|Saltar/)
	assert.equal([...html.matchAll(/\(Opcional\)/g)].length, 2, 'the questions that are not required say so')
})

test('the answers of the model fill the controls, and a text question can be a plain input', { timeout: 60_000 }, async (context) => {
	const html = await render(context, "bind:answers=\"{ role: 'dev', tools: ['Git'], mail: 'a@b.c', notes: 'Hola' }\"")
	const radios = tags(html, 'input').filter((tag) => tag.includes('type="radio"'))
	assert.ok(isChecked(radios.find((tag) => tag.includes('value="dev"'))))
	assert.ok(!isChecked(radios.find((tag) => tag.includes('value="Diseño"'))))
	const boxes = tags(html, 'input').filter((tag) => tag.includes('type="checkbox"'))
	assert.ok(isChecked(boxes.find((tag) => tag.includes('value="Git"'))))
	assert.ok(!isChecked(boxes.find((tag) => tag.includes('value="Figma"'))))
	assert.match(html, /value="a@b\.c"/)
	assert.match(html, /<textarea[^>]*>Hola<\/textarea>/)
})

test('headingLevel changes the headings, and the recipe has the frame', { timeout: 60_000 }, async (context) => {
	const html = await render(context, 'bind:headingLevel="2"')
	assert.equal(tags(html, 'h2').length, 4)
	assert.equal(tags(html, 'h3').length, 0)
	const slots = questionnaireTheme()
	assert.match(slots.base(), /gap-\(--ui-questionnaire-gap\)/)
	assert.match(slots.title(), /text-lg/)
	assert.match(slots.error(), /tone-danger/)
	assert.match(slots.base({ class: 'max-w-xl' }), /\bmax-w-xl\b/)
})

test('the rules: what is answered, what stops a submit, and what is sent', () => {
	assert.equal(questionnaireAnswered(undefined), false)
	assert.equal(questionnaireAnswered(''), false)
	assert.equal(questionnaireAnswered('   '), false, 'blank text is no answer')
	assert.equal(questionnaireAnswered('a'), true)
	assert.equal(questionnaireAnswered([]), false)
	assert.equal(questionnaireAnswered(['a']), true)
	assert.equal(questionnaireError({ required: true }, ''), 'required')
	assert.equal(questionnaireError({ required: true }, 'x'), undefined)
	assert.equal(questionnaireError({}, ''), undefined, 'an optional question is always fine')
	assert.equal(questionnaireFirstInvalid(items, {}), 0)
	assert.equal(questionnaireFirstInvalid(items, { role: 'dev' }), 3)
	assert.equal(questionnaireFirstInvalid(items, { role: 'dev', mail: 'a@b.c' }), -1)
	assert.deepEqual(questionnaireClean(items, { mail: 'a@b.c', role: 'dev', tools: [], notes: '  ', other: 'no' }), { role: 'dev', mail: 'a@b.c' }, 'in the order of the questions, without what was not answered or is not a question')
})

test('the options can be texts or objects, and the multiple answer keeps the order of the options', () => {
	assert.deepEqual(questionnaireOptions(items[1]), [
		{ value: 'Figma', label: 'Figma' },
		{ value: 'Git', label: 'Git' },
		{ value: 'linear', label: 'Linear', description: 'Tareas' },
	])
	assert.deepEqual(questionnaireOptions({}), [])
	assert.deepEqual(questionnaireToggle(items[1], undefined, 'Git', true), ['Git'])
	assert.deepEqual(questionnaireToggle(items[1], ['linear'], 'Figma', true), ['Figma', 'linear'], 'the order of the options, not the order of choosing')
	assert.deepEqual(questionnaireToggle(items[1], ['Figma', 'Git'], 'Figma', false), ['Git'])
	assert.deepEqual(questionnaireToggle(items[1], 'Git', 'Figma', true), ['Figma'], 'a text is not a list')
})

test('the summary shows the label of each option and the text as it was written', () => {
	assert.deepEqual(questionnaireSummary(items[0], 'dev'), ['Ingeniería'])
	assert.deepEqual(questionnaireSummary(items[1], ['Git', 'linear']), ['Git', 'Linear'])
	assert.deepEqual(questionnaireSummary(items[2], 'Hola mundo'), ['Hola mundo'])
	assert.deepEqual(questionnaireSummary(items[2], ''), [])
	assert.deepEqual(questionnaireSummary(items[1], undefined), [])
	assert.equal(questionnaireText('x'), 'x')
	assert.equal(questionnaireText(['x']), '')
	assert.equal(questionnaireText(undefined), '')
})

test('the texts are in Spanish and English, and ui.defaults.questionnaire is validated', () => {
	assert.equal(resolveUIMessages('es').questionnaire.progress, 'Pregunta {current} de {total}')
	assert.equal(resolveUIMessages('en').questionnaire.progress, 'Question {current} of {total}')
	assert.equal(resolveUIMessages('en').questionnaire.skip, 'Skip')
	const fr = resolveUIMessages('fr', { messages: { fr: { questionnaire: { next: 'Suivant' } } } }).questionnaire
	assert.equal(fr.next, 'Suivant')
	assert.equal(fr.previous, 'Anterior', 'the rest falls back to Spanish')
	validateDefaults({ questionnaire: { class: 'app-form', ui: { title: 'app-title', end: 'app-end' } } })
	assert.throws(() => validateDefaults({ questionnaire: { variant: 'solid' } }), /variant/)
	assert.throws(() => validateDefaults({ questionnaire: { ui: { nope: 'x' } } }), /nope/)
})
