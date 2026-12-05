---
name: agent-design
description: Create, edit or audit the project's Claude Code subagents (.claude/agents/*.md) and skills (.claude/skills/*/SKILL.md). Use when adding or retiring a role, changing an agent's tools, model or skills list, or checking that agents don't duplicate each other.
---

# Agent design (S2)

Owner: meta-agent · Also used by: orchestrator

## Subagent file rules (Claude Code docs, sub-agents)
- Location: `.claude/agents/<name>.md` (scanned recursively; identity comes from `name`, not the filename).
- Markdown file: YAML frontmatter between `---` lines, then the body, which **becomes the subagent's system prompt**. A subagent does not get the Claude Code system prompt; it gets its body, basic environment details, CLAUDE.md and its preloaded skills.
- Required: `name` (≤ 256 chars, no `:`, must not start with `-`) and `description` ("when Claude should delegate"). Add "Use proactively" to encourage delegation. Keep descriptions short: all custom-agent descriptions together over ~15,000 tokens trigger a startup warning.
- Useful optional fields: `tools`, `disallowedTools`, `model` (`sonnet`, `opus`, `haiku`, `fable`, full ID or `inherit`), `skills`, `color` (red, blue, green, yellow, purple, orange, pink, cyan), `maxTurns`, `effort`, `memory` (`user`/`project`/`local`), `permissionMode`, `isolation: worktree`.
- `skills:` **preloads the full content** of each listed skill at startup (first 32 names). It does not limit access; other skills can still be invoked via the Skill tool. A skill with `disable-model-invocation: true` cannot be preloaded.
- `tools: Agent(a, b)` limits which subagents can be spawned **only when that agent runs as the main thread** (`claude --agent <name>`). Inside a subagent definition the type list is ignored. To stop an agent spawning others, leave `Agent` out of `tools` or put it in `disallowedTools`.
- Unknown frontmatter fields are ignored silently, so typos fail quietly: double-check spelling (camelCase for multi-word fields: `disallowedTools`, `maxTurns`, `permissionMode`).

## Skill file rules (Claude Code docs, skills)
- Location: `.claude/skills/<skill-name>/SKILL.md`; the folder name (or `name`) is the `/command`.
- Frontmatter must start on line 1. `description` comes first in importance: put the key use case first; description + `when_to_use` is truncated at 1,536 characters in the listing.
- Keep SKILL.md under 500 lines; move long reference material to sibling files and link them.
- Do not set `disable-model-invocation: true` on any skill an agent preloads.

## Team invariants to protect
1. Exactly one **owner** per skill (●) in `docs/expert-roster.md`; agents that use a skill (○) also preload it.
2. Only the orchestrator has the `Agent` tool. Every expert has `disallowedTools: Agent` so all hand-offs go **through the orchestrator**.
3. Every expert body ends with the standard hand-off block (see CLAUDE.md).
4. When you change a role, update **all three**: the agent file, `docs/expert-roster.md`, and CLAUDE.md's team table.

## Audit checklist
- [ ] Every `skills:` entry matches an existing folder in `.claude/skills/`.
- [ ] Every skill is preloaded by at least its owner.
- [ ] No two agents own the same deliverable file.
- [ ] Tool lists match the job (designers don't need Bash; deploy and QA do).
