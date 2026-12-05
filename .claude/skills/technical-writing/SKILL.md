---
name: technical-writing
description: House style for project writing — docs/, README, the final project report, in-app help and the hand-off block every agent returns. Use when writing or editing any documentation, report section, user-facing help text or hand-off.
---

# Technical writing (S23)

Owner: orchestrator (assembles) · Used by: every agent

## House style
- Plain English, short sentences, active voice. Say what the reader should do.
- Lead with the answer; detail after.
- Name files with their path in backticks; link docs relatively.
- Cite sources for facts about OpenCV, browsers or Netlify (link the official page). Mark anything from a secondary source as such.
- Numbers with units; no invented benchmarks — say "measured" or "estimated".

## Where writing goes
| What | Where | Owner |
|---|---|---|
| Research | `docs/01–05-*.md` | topic expert |
| Team & roles | `docs/expert-roster.md`, `CLAUDE.md` | meta-agent |
| Design specs | `docs/design/` | Wren, Sable |
| Hand-offs | `docs/handoffs/<wave>-<agent>.md` | each agent |
| Test report | `docs/test-report.md` | qa-test-engineer |
| README (how to run, deploy, recover) | `README.md` | orchestrator |
| Final report | `docs/final-report.md` | orchestrator, sections from experts |

## Hand-off block (every agent ends every task with this, and saves it to docs/handoffs/)
```
## HANDOFF — <agent> — <task>
Status: done | blocked | partial
Files changed: <paths>
What I did: <2–5 bullets>
How I checked it: <tests/commands/manual steps>
Decisions made: <bullets, with reasons>
Needs from: <agent> — <exact request>   (or "none")
Open questions for orchestrator: <bullets or "none">
```
