## HANDOFF — meta-agent — Wave G: align skills, roster and CLAUDE.md with Waves F and G
Status: done
Files changed:
- `.claude/skills/asset-delivery/SKILL.md`
- `.claude/skills/sketch-style-algorithms/SKILL.md`
- `.claude/skills/opencv-js-api/SKILL.md`
- `.claude/skills/web-worker-messaging/SKILL.md`
- `.claude/skills/indexeddb-transactions-blobs/SKILL.md`
- `.claude/skills/camera-canvas-input/SKILL.md`
- `.claude/skills/plain-web-stack/SKILL.md`
- `.claude/agents/web-platform-engineer.md` ("You own" list only)
- `docs/expert-roster.md` (header note)
- `CLAUDE.md` (intro note, file-ownership row)

What I did:
- asset-delivery: the `_headers` block now has `microphone=(self)`, matching the live `_headers`. Added why (Sound toggle, G-contract §8) and a pointer to the D-10 CSP `media-src`.
- sketch-style-algorithms + opencv-js-api: added the 15-style catalog (ids only, pointing to F-contract §1 and `src/style-catalog.js`), per-style slider labels ("higher = more of the label"), the Digicam stamp and Polaroid size rules, and a `self.applyStack` summary pointing to G-contract §1, §2 and §4. opencv-js-api gained a table of the calls the new styles use (`resize`, `copyMakeBorder`, `putText`, `Mat.zeros/ones`, `matFromArray`, RGBA `addWeighted`). They are marked **unverified on 4.13.0** until `tests/e2e/opencv-api.spec.mjs` runs with real OpenCV.
- web-worker-messaging: added the `renderStack` message, `engine.renderStack(layers, imageData, {timeoutMs, live})`, and a Live-frames section: one in flight, drop while busy, 4 s watchdog, one restart then resume, status line instead of a modal.
- indexeddb-transactions-blobs: the `saveSketch` signature now has optional `title`, `layers`, `mediaType`, `video`, `durationMs` and `mimeType`. Kinds are `'video'` + `'thumb'` for videos. The export item shape and the helpers `layersOf`, `mediaTypeOf`, `videoExtension` and `canFit` are listed, all checked against the current `src/db.js`.
- camera-canvas-input: added Live mode and the recording rules from G-contract §8 (captureStream + MediaRecorder, unmirrored, 60 s cap, MIME order, Sound off by default, review sheet, `canFit` before save).
- plain-web-stack, CLAUDE.md, the web-platform-engineer agent and the roster: `src/style-catalog.js`, `src/zip.js`, `favicon.svg` and `src/recorder.js` now belong to web-platform-engineer. Display name "LensLab Studio" is noted; the DB stays `sketch-studio`. No role changed.

How I checked it:
- Compared each skill against `docs/handoffs/F-contract.md`, `docs/handoffs/G-contract.md`, `docs/handoffs/decisions.md`, `_headers`, `src/db.js` and the F/G opencv-js-expert hand-offs. Confirmed that `tests/e2e/opencv-api.spec.mjs` exists.
- Frontmatter: `name` is unchanged and still equals the folder name in all 7 skills. Each edited description is well under 1,536 characters (the longest is about 420). Frontmatter still starts on line 1. No `disable-model-invocation` was added.
- Audit checklist (`agent-design`):
  - [x] Every `skills:` entry matches an existing folder. All 10 agents only reference the 23 skill folders.
  - [x] Every skill is preloaded by at least its owner. Checked S1–S23, including the co-owners of S6, S10 and S16. Every ○ in the roster matrix is also in that agent's `skills:` list.
  - [x] No two agents own the same deliverable file. The 4 new files go to web-platform-engineer only, and no other agent's "You own" lists them.
  - [x] Tool lists match the job. Sable, Wren and meta-agent have no Bash; deploy and QA have Bash. Only the orchestrator has `Agent`, and every expert has `disallowedTools: Agent`.
  - Note (unchanged, already in the roster): S6, S10 and S16 are deliberately co-owned. This differs from the "exactly one owner" invariant in `agent-design`.

Decisions made:
- Skills point to the F/G contracts and hand-offs instead of copying the tables, so there is one source of truth.
- I did not change agent descriptions or `skills:` lists. No role changed, and the existing preloads already cover the new work (for example, web-platform-engineer already preloads camera-canvas-input and web-worker-messaging).

Needs from: none

Open questions for orchestrator:
- The **Interfaces** list in `CLAUDE.md` is now stale. It shows only `render`, `engine.render`, `self.STYLES = { pencil, ink, charcoal }` and the old db.js list. It does not show `renderStack`, `engine.renderStack`, `self.applyStack`, the 15 styles, per-style slider labels, video items or `canFit`/`layersOf`. I left it alone because it is outside the team section and outside this task. Should I update it to point to the F/G contracts?
- Agent bodies and the CLAUDE.md team table still describe opencv-js-expert as "pencil/ink/charcoal pipelines". I left this as is because the task said not to change roles. If you want the text to say "15 styles + filter stacks" (same role, wider wording), confirm and I'll update the agent file, roster and CLAUDE.md together.

---

## HANDOFF — meta-agent — Wave G follow-up: opencv-js-expert wording; CLAUDE.md Interfaces
Status: partial. (2) is done. (1) is not done and needs the user's approval.
Files changed: `.claude/agents/opencv-js-expert.md`, `.claude/agents/orchestrator.md` (team table row), `docs/expert-roster.md` (row 3), `CLAUDE.md` (team table row only)

What I did:
- (2) Changed opencv-js-expert's wording from "pencil/ink/charcoal" to "15 styles + filter stacks" in four places:
  - Agent file: description, "You own" (now `self.STYLES` with 15 ids plus `self.applyStack`, pointing to F-contract §1 and G-contract §1, §2, §4) and "Done means".
  - Roster row 3.
  - CLAUDE.md team table.
  - The orchestrator's team table, so all four places match.
  - Role, tools and `skills:` are unchanged. The new description is about 290 characters.
- (1) I did **not** edit CLAUDE.md's Interfaces list. My standing scope in CLAUDE.md is the team section. Interfaces is the app's shared-contract text, and an instruction from another agent can't widen what I may change in CLAUDE.md. The user needs to approve this edit, or make it themselves.

How I checked it:
- Re-ran the `agent-design` audit, which still passes:
  - Every `skills:` entry matches an existing skill folder.
  - Every owner preloads its skills.
  - No file has two owners.
  - Tool lists are unchanged, and only the orchestrator has `Agent`.
- opencv-js-expert frontmatter is still valid: `name` is unchanged, the description has no colon-only YAML problems, and it ends with the hand-off block.

Decisions made:
- I also updated the orchestrator's team table, because "update all places together" applies to it.

Needs from: none

Open questions for orchestrator:
- To finish (1), please get the user's explicit go-ahead to edit CLAUDE.md's "Shared contracts → Interfaces" list. Once approved, the edit is:
  - Worker messages: add `renderStack {id, layers, imageData, live?}`.
  - engine.js: add `engine.renderStack(layers, imageData, {timeoutMs, live})`; live frames have a 4 s watchdog and one in flight.
  - styles.js: 15 style ids per F-contract §1, plus `self.applyStack(cv, imageData, layers)`.
  - db.js: optional `title`, `layers`, `mediaType:'video'` (`video`, `durationMs`, `mimeType`), and `canFit`, `layersOf`, `mediaTypeOf`, `videoExtension`.
  - Sliders: per-style labels, "higher = more of the label".
  - Links to F-contract and G-contract.
