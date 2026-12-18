import assert from 'node:assert/strict'
import test from 'node:test'

import { compile } from '../src/compiler.ts'
import { MeekoCompileError } from '../src/compiler/parser/sfc.ts'

const filename = '/project/app/pages/index.meeko'
const options = { projectComponents: ['Badge'], componentSpecifier: (name: string) => `../components/${name}.meeko` }
const page = (script: string, template = '<p><Badge label="Hola" /></p>') => `<template>${template}</template>\n<script lang="ts">\n${script}\n</script>\n`

function diagnostic(source: string): { code: string; offset: number; message: string } | undefined {
	try {
		compile(source, filename, options)
		return undefined
	} catch (error) {
		if (!(error instanceof MeekoCompileError)) throw error
		return { code: error.diagnostic.code, offset: error.diagnostic.location.offset, message: error.message }
	}
}

test('MEEK156 rejects a component tag whose name the script imports only as a type, at the tag', () => {
	for (const script of [
		"import type { Badge } from '../../shared/types'",
		"import { type Badge, formatLabel } from '../../shared/types'",
		"import type Badge from '../../shared/badge'",
		"import type * as Badge from '../components/Badge.meeko'",
	]) {
		const source = page(script)
		const found = diagnostic(source)
		assert.equal(found?.code, 'MEEK156', `${script}: ${found?.message}`)
		assert.equal(found.offset, source.indexOf('Badge label'), script)
		assert.match(found.message, /<Badge> pinta un componente, pero el script importa Badge sólo como tipo de "\.\.\/(?:\.\.\/shared|components)\/[\w.]+".*import type \{ Badge as BadgeData \}/, script)
	}
	// A project component named like a built-in tag is hidden as well.
	assert.equal(diagnostic(page("import type { MeekoLink } from './types'", '<MeekoLink to="/">x</MeekoLink>'))?.code, undefined, 'without a project component, <MeekoLink> is the built-in')
	try {
		compile(page("import type { MeekoLink } from './types'", '<MeekoLink to="/">x</MeekoLink>'), filename, { ...options, projectComponents: ['MeekoLink'] })
		assert.fail('MEEK156 expected')
	} catch (error) {
		assert.equal((error as MeekoCompileError).diagnostic?.code, 'MEEK156')
	}
	// Also inside a branch, a list or a snippet.
	assert.equal(diagnostic(page("import type { Badge } from './types'", '<template if:when="true"><Badge /></template>'))?.code, 'MEEK156')
})

test('a type that does not name a tag, a renamed type and a value import of the component compile as before', () => {
	for (const script of [
		"import type { Badge as BadgeData } from '../../shared/types'",
		"import type { Badge } from '../../shared/types'\nimport * as BadgeComponent from '../components/Badge.meeko'",
		"import * as Badge from '../components/Badge.meeko'\nimport type { BadgeProps } from '../components/Badge.meeko'",
	]) {
		const template = script.includes('BadgeComponent') ? '<BadgeComponent />' : '<Badge label="Hola" />'
		assert.equal(diagnostic(page(script, template)), undefined, script)
	}
})
