import assert from 'node:assert/strict'
import { describe, test } from 'node:test'

import { mailtoLink } from '../src/helpers/mailto'

describe('mailtoLink', () => {
	for (const [name, to, options, expected] of [
		['only a recipient', 'ana@empresa.com', undefined, 'mailto:ana%40empresa.com'],
		['a subject with spaces', 'ana@empresa.com', { subject: 'Tu consulta' }, 'mailto:ana%40empresa.com?subject=Tu%20consulta'],
		['reserved characters', 'a@b.co', { subject: 'A&B=C?#' }, 'mailto:a%40b.co?subject=A%26B%3DC%3F%23'],
		['body newlines as CRLF', 'a@b.co', { body: 'uno\ndos\r\ntres' }, 'mailto:a%40b.co?body=uno%0D%0Ados%0D%0Atres'],
		['several recipients and cc', 'a@b.co, c@d.co', { cc: 'e@f.co' }, 'mailto:a%40b.co,c%40d.co?cc=e%40f.co'],
		['all the fields in order', 'a@b.co', { body: 'hola', cc: 'c@d.co', subject: 'S' }, 'mailto:a%40b.co?cc=c%40d.co&subject=S&body=hola'],
	] as const) {
		test(`encodes ${name}`, () => {
			assert.equal(mailtoLink(to, options), expected)
		})
	}
})
