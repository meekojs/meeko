# The agent skill (`plugins/meeko/skills/meeko`)

The skill teaches Meeko to coding agents that write code in other projects: `SKILL.md` and the `references/*.md` files, in English. They are documents of kind `skill` in `list_documents` (file `plugins/meeko/skills/meeko/<file>`); read and edit them with the same tools as any document. The plugin ships only `SKILL.md`, which a person exports before a release: one page with the rules that fail silently. Agents read every file, `SKILL.md` included, with `read_guide` of the public MCP server as soon as it is published, so a detail goes in its reference and not in `SKILL.md`.

## What goes in a skill file

- Terse and exact. The reader is a model that follows the text literally and has no other source for Meeko than this skill and the installed package. Every sentence must help it write code that compiles and behaves as described.
- No marketing, no history, no explanation of what any TypeScript developer knows. Say what to write, what not to write (the mistakes that compile silently), and the consequence.
- Examples compile against the current API: check every import, option, prop and signature against the code before you write it. Prefer a small complete example to a fragment.
- API added in a version carries its label: "since 1.x" (the `since` of its symbol, from `describe_symbol`). Never relabel an existing one.
- Keep each file's structure, tables and voice; make the smallest edit that makes it true.

## When to edit them

A change in `code_changes` that a project's code can see is a change of the skill: public API (`@meekojs/*` exports, options, defaults), `.meeko` syntax, a CLI command or flag, a `meeko.config.ts` key, a UI component prop, or a diagnostic (a new `diagnostic:MEEK…` fact, or a changed message). Find the reference that covers it (search_documents), verify the change with `describe_symbol` and `read_code`, and update that reference. A diagnostic code goes in `references/tooling.md`. Internal changes that no project can observe are not.

## Your edits are proposals for review

The gate never publishes a skill file that you edit in a run of the documentation agent: every edit, even one that passes every check, is kept as a draft that a person reviews before it reaches the agents that read the skill.

`publish_changes` of the MCP server, which a person asks for, publishes at once an edit that only adds: every published line stays, whole and in order, the frontmatter is the same, and the new text is at most 20 lines and 3000 characters, with no address of a site that the file does not name, no command that runs when the skill is loaded (`` !`…` ``) and no invisible character. `check_changes` says when an edit is not one of those, and why. It stays as a draft.

Make each edit easy to review: small, verified against the code, with a note that says what changed and why.

## What the gate requires

- The first 12 lines of the file declare the `major.minor` of `@meekojs/meeko` that the package has now (for example "Applies to `@meekojs/meeko` 1.15.x"). Keep that line when you edit, and make it match the current version when the package moved on.
- `SKILL.md` keeps its frontmatter: the same `name` and the same `description`. If the description is wrong, suggest the change in finish.
- No HTML comment (`<!-- … -->`) is added: a person reading the rendered file does not see it, but an agent does.
- Every diagnostic code (`MEEK138`, `MEEK_CHECK`…) that `packages/meeko/src` defines is mentioned somewhere in the skill; ranges such as `MEEK040`-`MEEK042` count. A proposal must not remove the last mention of one.
- The size guard applies: a file keeps at least 60% of its length.

## Off limits

- The catalog of `@meekojs/ui` (`packages/docs-content/src/content/ui-components.md`, the guide `ui-components`) is generated from the installed package (`bun run skill:catalog`) and is not a document: never edit or propose it. Read it with read_code when you need the props of a component.
- You cannot create a new skill file or delete one: suggest it in finish.
- Documents under `docs/` and the skill are independent: a skill file is not a translation and links no page of the site.
