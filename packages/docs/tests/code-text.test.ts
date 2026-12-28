import { describe, expect, test } from 'bun:test'

import { codeText } from '../src/app/components/Docs/internal/code-text.ts'

describe('codeText', () => {
	test.each([
		['<pre class="shiki"><code><span class="line"><span style="--shiki-light:#24272d">a &#x3C; b</span></span></code></pre>', 'a < b'],
		['<pre><code><span class="line">one</span>\n<span class="line">two</span></code></pre>', 'one\ntwo'],
		['<pre><code>&amp;lt; &quot;x&quot; &#39;y&#39; &unknown;</code></pre>', '&lt; "x" \'y\' &unknown;'],
	])('%s', (html, text) => {
		expect(codeText(html)).toBe(text)
	})
})
