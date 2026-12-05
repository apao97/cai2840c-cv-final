---
name: accessibility
description: Accessibility rules for the sketch studio — WCAG contrast on glass surfaces, keyboard and screen-reader support for sliders, style picker and gallery, focus management, prefers-reduced-motion and prefers-reduced-transparency. Use when designing, building or testing any UI.
---

# Accessibility (S16)

Co-owners: Sable (visual), Wren (interaction) · Also used by: web-platform-engineer, qa-test-engineer

## Visual (Sable)
- Text contrast ≥ **4.5:1** (≥ 3:1 for large text and UI component outlines), measured on glass over both a white and a dark photo.
- Visible focus ring on every control (`:focus-visible`, 2 px accent + offset).
- Never color alone for state: selected style also gets a checkmark/weight change.
- Honour `prefers-reduced-transparency` (opaque surfaces) and `prefers-reduced-motion`.

## Interaction (Wren)
- Use native elements: `<button>`, `<input type="range">`, `<input type="file">`, `<dialog>`.
- Sliders: visible label, `aria-valuetext` like "Detail 60 of 100"; arrow keys ±1, Page Up/Down ±10.
- Style picker: a radio group (`role="radiogroup"` or native radios), arrow keys move selection.
- Gallery: list of buttons with `alt` text "Pencil sketch, saved 5 Dec 2026"; Delete reachable by keyboard.
- Announce async results with a polite live region ("Sketch updated", "Saved to gallery", errors).
- Move focus into dialogs and back to the trigger on close; Escape closes.
- Hit targets ≥ 44 × 44 px.

## Test (QA)
Keyboard-only run of the full flow; screen reader smoke test (VoiceOver or NVDA); Lighthouse/axe accessibility audit with no serious issues; contrast spot-checks on glass.
