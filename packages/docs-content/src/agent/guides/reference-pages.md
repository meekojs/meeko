# Written reference pages

The reference of the site (`/docs/reference`) has two parts. The taxonomy (`packages/docs-content/src/content/reference-taxonomy.json`, code) lists the groups and their symbols in reading order. A written page, `docs/reference/<group>/<slug>.md`, documents one entry; the site merges it with what it generates from the source code. An entry without a written page is pending: the site links its page generated from the JSDoc, or its `fallback`. Good models to imitate: `docs/reference/composables/useform.md`, `docs/reference/components/meekolink.md`, `docs/reference/macros/definepage.md`.

## The file

- Group folder: the id of the taxonomy group.
- Slug: when the first symbol has a generated page (an export or the `.meeko` syntax), the slug of that page, so its URL does not change (`useForm` → `useform`, `<MeekoLink>` → `meekolink`); otherwise (a command, a configuration key, a generated client) the `slug` of the taxonomy entry (`meeko-dev`, `config-server`). `documentation_health` gives the exact file of each pending entry: use it.

## Frontmatter

```yaml
---
title: useForm
group: composables
since: 1.2.0
description: Estado de un formulario en un componente, con una señal por campo y validación con un Standard Schema.
symbols:
  - "@meekojs/meeko/framework#useForm"
types:
  - "@meekojs/meeko/framework#Form"
signature: first
related:
  - "@meekojs/meeko/framework#ClientError"
  - docs/framework.md#formularios-useform
---
```

| Key           | Required | Value                                                                                                    |
| ------------- | -------- | -------------------------------------------------------------------------------------------------------- |
| `title`       | yes      | The symbol as written: `useForm`, `<MeekoLink>`, `meeko dev`.                                            |
| `group`       | yes      | The group id, which is also the folder.                                                                  |
| `since`       | yes      | Version it appeared in, such as `1.2.0`. Must equal the `@since` of the JSDoc when it has one.           |
| `description` | yes      | One line, no links: subtitle, meta description, index and `llms.txt`.                                    |
| `symbols`     | yes      | Symbol ids it documents. The first is the page's and must be the first symbol of its taxonomy entry.     |
| `types`       | no       | More declarations for the generated "Tipo" section, such as the interfaces of the options or the result. |
| `signature`   | no       | `first`: "Tipo" shows only the first overload of the first symbol (functions with internal overloads).   |
| `related`     | no       | Symbol ids and guide sections (`docs/framework.md#anchor`) for the generated "Relacionado" section.      |

Symbol ids: `@meekojs/meeko/framework#useForm` (an export of a public subpath), `syntax:meekolink` (`.meeko` syntax, by the slug of its generated page), `autoimport:useApi` (a generated auto-imported client), `cli:dev` and `cli:auth hash` (CLI commands), `config:server` (a key of `meeko.config.ts`). Every id must exist: check it with `describe_symbol`.

Never change `title`, `group`, `symbols` or `since` of an existing page: the gate refuses it, because they decide where the page is and what it documents. Propose such a change in `finish`.

## Body

The page starts with the description (one or two paragraphs, no heading), then these `##` sections, in this order and with these titles (Spanish originals):

1. `## Uso`: the smallest complete example that works, with the file path in a comment on its first line.
2. "Tipo": never write it. The site generates it from `symbols` and `types`.
3. `## Parámetros`, `## Props`, `## Opciones` or `## Atributos`: a table with Tipo, Por defecto and Descripción. Write types as the user sees them; the exact ones are in "Tipo".
4. `## Valor devuelto` or, for a tag, a command or syntax, `## Resultado`: what it returns or produces.
5. `## Ejemplos`: real use cases, one per `###`, from simple to advanced.
6. `## Errores comunes`: one `###` per mistake, each with the wrong code, why it fails (the real `MEEKxxx`, `TSxxxx` or message) and the right version.
7. `## Notas`: server or client, SSR, hydration, performance, security and accessibility, as a list with the topic in bold.
8. "Relacionado": never write it. The site generates it from `related`.

Use `###`, tables, lists and alerts inside a section; add no other `##` section. English translations use `## Usage`, `## Parameters` | `## Props` | `## Options` | `## Attributes`, `## Return value` | `## Result`, `## Examples`, `## Common mistakes`, `## Notes`.

## Code blocks

- In "Errores comunes", mark blocks after the language: ` ```html bad ` renders as «Incorrecto», ` ```html good ` as «Correcto». Every mistake needs at least one of each; for a file layout use `text bad` and `text good`.
- `ts` blocks that are not `bad` are compiled against the package as a file of a Framework application. Do not import what Meeko auto-imports (`defineApiRoute`, `defineRpc`, `defineSocketChannel`, `defineServerMiddleware`, `defineServerRuntime`, `ApiError`, `defer`, `defineServerRouteMiddleware`, `ClientError`, `isClientError`, and the exports of the project's auto-imported folders). Import only what an application imports too (`@meekojs/meeko/password`, the classes of `@meekojs/meeko/server`, packages such as `valibot`). When a block cannot compile alone (a schema of `shared/`, a generated client such as `api`, a fragment), put `<!-- no-check -->` on the line before it; never add an import just to make it compile.
- Alerts use the GitHub syntax (`> [!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]`, `[!CAUTION]`), only for what the reader must not miss.

## Verification

Verify every statement in `packages/meeko/src` and its tests, not only in the guides. The errors of "Errores comunes" must be real: copy the code or message that `meeko check`, route discovery, `meeko build` or the runtime gives. If you have not seen it in the code, do not write it.
