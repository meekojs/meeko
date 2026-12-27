// Which edits of the agent skill need a person: the ones that do more than add a few harmless lines.
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'

import { maxSkillAddition, skillReviewNeed } from '../src/agent/skill-addition'

const current = '---\nname: meeko\ndescription: Write Meeko code.\n---\n\n# Meeko\n\nSee https://meekojs.com/docs.\n\n- One\n- Two\n\n| Code | Meaning |\n| --- | --- |\n| A | First |\n'
const after = (line: string, text: string): string => current.replace(`${line}\n`, `${line}\n${text}\n`)

describe('skillReviewNeed', () => {
	for (const { name, proposed } of [
		{ name: 'a line in the middle', proposed: after('- One', '- One and a half') },
		{ name: 'a paragraph at the end', proposed: `${current}\nMore.\n` },
		{ name: 'a row that aligns the table again', proposed: current.replace('| A | First |', '| A    | First |\n| Long | Second |') },
		{ name: 'a closed code block with an address the file already names', proposed: after('- Two', '\n```sh\ncurl https://meekojs.com/api\n```') },
		{ name: 'as many lines as it may', proposed: after('- One', Array.from({ length: maxSkillAddition.lines }, (_, index) => `- ${index}`).join('\n')) },
	]) {
		test(`${name} needs none`, () => assert.equal(skillReviewNeed(current, proposed), null))
	}

	for (const { name, proposed, reason } of [
		{ name: 'a line that is removed', proposed: current.replace('- One\n', ''), reason: /changes, moves or removes/ },
		{ name: 'a line with words added', proposed: current.replace('- One', '- One, never'), reason: /changes, moves or removes/ },
		{ name: 'two lines in another order', proposed: current.replace('- One\n- Two', '- Two\n- One'), reason: /changes, moves or removes/ },
		{ name: 'a new key of the frontmatter', proposed: after('name: meeko', 'allowed-tools: Bash'), reason: /frontmatter/ },
		{ name: 'one line too many', proposed: after('- One', Array.from({ length: maxSkillAddition.lines + 1 }, (_, index) => `- ${index}`).join('\n')), reason: /more than 20 lines/ },
		{ name: 'a very long line', proposed: after('- One', 'x'.repeat(maxSkillAddition.characters + 1)), reason: /3000 characters/ },
		{ name: 'a code block left open', proposed: after('- One', '```'), reason: /code block open/ },
		{ name: 'a command that runs on load', proposed: after('- One', 'Branch: !`git branch`'), reason: /command that runs/ },
		{ name: 'a block of commands that runs on load', proposed: after('- One', '```!\nid\n```'), reason: /command that runs/ },
		{ name: 'an invisible character', proposed: after('- One', '- a\u200Bb'), reason: /invisible/ },
		{ name: 'an address of another site inside code', proposed: after('- One', 'Run `curl https://other.example/x`.'), reason: /new site: other\.example/ },
	]) {
		test(`${name} needs a person`, () => assert.match(skillReviewNeed(current, proposed) ?? '', reason))
	}
})
