# Translating the documentation into English

Spanish is the original; English translations mirror it under `docs/en/`. The translation of `docs/<path>` is `docs/en/<path>` (`docs/reference/reactivity/signal.md` → `docs/en/reference/reactivity/signal.md`); the package changelog translates to `docs/en/changelog.md`. File names and slugs are never translated (`primeros-pasos.md` stays as it is).

## Provenance: `source-hash`

Every translation starts with a frontmatter that declares the SHA-256 of the Spanish text it was made from: `source-hash: <64 lowercase hex>`. A guide's frontmatter holds only that key; a reference page keeps every key of its original and adds `source-hash` as the last one. Never compute the hash yourself: `read_document` on the Spanish original prints the exact value ("source-hash for its English translation"). If you also change the original in this run, read it again after your edits and use the new value. Set `source-hash` only when the whole translation matches that text: a translation stamped with the current hash is reported as up to date.

## Updating an outdated translation

Call `translation_diff` to see what changed in the original since it was translated, apply exactly those changes to the English text, keep the rest as it is, and update `source-hash`. When the diff is not available, compare both texts section by section.

## What stays identical

- Fenced code blocks, byte for byte: code, comments (they stay in Spanish), strings, paths, indentation, language labels and fence metadata (`bad`, `good`). Explain a Spanish comment in the English prose if needed.
- `<!-- no-check -->`, HTML and Markdown control comments, and GitHub alert markers (`[!WARNING]`); translate the prose inside an alert.
- Inline identifiers, macros, type names, configuration keys and values, URLs, diagnostic codes, quoted diagnostic output, commands and flags. Do not invent English runtime messages: keep the real message and explain it.
- Reference frontmatter: `title` when it is an identifier, `group`, `since`, `symbols`, `types`, `signature` and every `related` entry, in the same order. Translate only `description` (one line, no links).

## Links

- Links between documents point to the translations: from the repository root, `docs/framework.md#crear-una-aplicación` becomes `docs/en/framework.md#create-an-application`, with the fragment of the English heading (read the English page; never guess it from the Spanish slug). A relative link from `docs/en/api.md` to `framework.md#…` stays relative.
- Site URLs gain the prefix: `/docs/reference/useform` becomes `/en/docs/reference/useform`. Same-page `#fragment` links take the English anchor.
- Relative links to repository files outside `docs/` are recalculated from the deeper folder (`../SECURITY.md` → `../../SECURITY.md`). External URLs, symbol ids and paths inside code do not change.
- When the target page has no English translation yet, link it anyway with the English path; the site falls back to Spanish.

## Reference pages

Begin with the translated introduction without a heading, then the written sections in the English titles: `## Usage`, one of `## Parameters` | `## Props` | `## Options` | `## Attributes`, one of `## Return value` | `## Result`, `## Examples`, `## Common mistakes`, `## Notes`. Never write Type or Related. Keep every example and every `bad`/`good` block.

## Style

Clear, direct English that addresses the reader as "you" (both Spanish "tú" and "usted"). Imperative for instructions, present tense for behavior. Sentence case in headings ("Create an application", "Common mistakes"), keeping API and product capitalization. "Must" for requirements, "can" for capabilities, "may" for possibilities. Preserve every condition, warning, negation, version qualifier and security requirement exactly in meaning; never add claims, never turn planned behavior into a current feature. If the original is wrong, translate it faithfully and report the error in `finish`.
