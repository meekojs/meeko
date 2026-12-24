# Meeko agent skill

Teaches AI coding agents (Claude Code, Codex and any tool that reads Agent Skills) to write correct Meeko code: `.meeko` components, signals, SSR and hydration, Meeko Framework routing and server APIs, and the `meeko` CLI.

The skill loads automatically when a project contains `.meeko` files, `meeko.config.ts` or `@meekojs/*` dependencies.

## Install

### Claude Code (plugin)

```text
/plugin marketplace add meekojs/meeko
/plugin install meeko@meeko
```

To install it for everyone on a project, commit the marketplace in `.claude/settings.json`:

```json
{
	"extraKnownMarketplaces": {
		"meeko": { "source": { "source": "github", "repo": "meekojs/meeko" } }
	},
	"enabledPlugins": { "meeko@meeko": true }
}
```

The plugin also configures `meeko-docs`, the public documentation MCP server (`https://meekojs.com/api/mcp`): read only, no account.

### Other agents (copy the skill)

1. Copy `skills/meeko/SKILL.md` into your agent's skills directory, for example `.claude/skills/meeko/` for Claude Code without plugins. For agents without skill support, point `AGENTS.md` at it.
2. Add the MCP server `https://meekojs.com/api/mcp` (Streamable HTTP). In Claude Code:

```bash
claude mcp add --scope user --transport http meeko-docs https://meekojs.com/api/mcp
```

## Contents

- `SKILL.md`: the rules that fail silently, which guide covers each task, the validation workflow and the mistakes from Vue, Svelte and React.
- The guides, read on demand with `read_guide` of the MCP server: `components`, `components-advanced`, `reactivity`, `framework-routing`, `framework-server`, `forms`, `design`, `auth`, `tooling` and `ui-components`, the catalog of `@meekojs/ui`. They are the published text of the documentation, always up to date.

## Maintenance

The skill targets `@meekojs/meeko` 2.10. `SKILL.md` and the guides are maintained in the Meeko documentation database (by the documentation agent or in the dashboard). `SKILL.md` is exported to this folder with `bun run skill:build`, so do not edit it here; `bun run skill:build --check` reports a stale copy. Bump `version` in `.claude-plugin/plugin.json` alongside the core package. `bun run skill:check` reports a stale version or a stale catalog of `@meekojs/ui`, which `bun run skill:catalog` writes.
