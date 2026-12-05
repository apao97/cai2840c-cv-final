---
name: hig-interaction-design
description: Apple Human Interface Guidelines-style interaction and flow design for the sketch studio — screens, primary actions, slider live preview, feedback, empty/loading/error/permission states and plain-language copy. Use when designing or reviewing flows, screens, states or microcopy.
---

# HIG interaction & flow design (S15)

Owner: Wren (ux-designer-apple-hig) · Also used by: Sable, web-platform-engineer

## Principles
- **Clarity:** one primary action per screen; labels in plain words ("Choose Photo", "Take Photo", "Save to Gallery").
- **Deference:** UI recedes so the image leads.
- **Direct manipulation:** sliders update the preview live; the before/after toggle is a press-and-hold.
- **Feedback:** every action answers within 100 ms (pressed state, progress, toast).
- **Forgiveness:** destructive actions (Delete, Reset app data) confirm, and Delete offers Undo for a few seconds.

## Core flow
`Launch (OpenCV loading) → Start (Choose Photo | Take Photo) → Studio (style picker: Pencil · Ink · Charcoal; sliders: Detail, Contrast; Save) → Saved toast → Gallery (grid, newest first) → Sketch detail (compare, download, rename, delete)`
Repair panel reachable from Settings.

## Required states per screen
| State | Example copy |
|---|---|
| Loading OpenCV | "Getting the sketch engine ready…" (with progress feel, not a frozen spinner) |
| Empty gallery | "Your sketches will appear here. Sketches are stored only in this browser." |
| Camera permission | "Allow camera access to take a photo." · Denied: "Camera is blocked. Use Choose Photo, or allow the camera in site settings." |
| Processing reset (watchdog) | "That took too long, so we restarted the engine. Try a smaller photo." |
| Storage full | "Storage is full. Delete or export some sketches." |
| DB blocked | "Close other Sketch Studio tabs to finish updating." |

## Deliverables
`docs/design/flows.md` (screen list, transitions, states, copy deck) and a slider spec matching `sketch-style-algorithms` (Detail/Contrast 0–100, default 50).
Hand Sable the screen inventory and component list; hand web-platform-engineer the states and copy.
