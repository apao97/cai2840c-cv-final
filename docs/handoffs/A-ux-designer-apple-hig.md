## HANDOFF — ux-designer-apple-hig (Wren) — Wave A: flows, states, copy
Status: done
Files changed: docs/design/flows.md
What I did:
- Screen inventory S0–S7 with one primary action each; toolbar Studio | Gallery | Repair.
- Flows for first visit, upload, camera, style, Detail/Contrast, save, gallery, open/delete, Repair, reset.
- Empty / loading / error / permission-denied state table for every screen, plus cross-cutting banners.
- Copy deck (single source of UI strings) and interaction accessibility rules.
How I checked it: walked the Design checklist in acceptance-signoff; copy matches hig-interaction-design, storage-quota-persistence and hang-recovery wording.
Decisions made:
- Delete = immediate removal + 6 s Undo (forgiveness) instead of a confirm dialog; Reset app data keeps a confirm with Cancel as default.
- Engine loading is inline in the Start screen (not a blocking overlay) so the page is usable at once.
- Ink gets a Lines | Fill sub-control (maps to params.mode).
- Debounce 120 ms; "Updating…" chip only after 300 ms.
Needs from: ui-designer-apple-liquid-glass — components listed in §6; web-platform-engineer — states and copy in §2–§4.
Open questions for orchestrator: none
