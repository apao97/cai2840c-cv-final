## HANDOFF — ui-designer-apple-liquid-glass (Sable) — Wave B: tokens, components, visual spec
Status: done
Files changed: src/styles.css, docs/design/visual-spec.md
What I did:
- Light/dark tokens (colour, type scale, radius, blur, elevation, motion, 44 px hit size) as CSS custom properties; prefers-color-scheme plus data-theme override.
- Components for every item in Wren's §6 list (toolbar, segmented, slider, buttons, status/progress, stage + chip, cards/skeleton/empty, sheet/alert, repair rows/meter, banner, toast).
- Fallbacks: no backdrop-filter, reduced transparency, reduced motion, forced colours.
How I checked it: contrast computed for glass composited over pure white and pure black photos (all text ≥ 5.49:1, button labels ≥ 4.70:1, focus ring ≥ 3:1). Browser rendering not checked here.
Decisions made:
- Glass alpha raised from the skill's 0.55 to 0.80 (light) / 0.82 (dark): 0.55 fails 4.5:1 for secondary text over a dark photo.
- Accent and danger are fill-only colours; never text on glass (they reach only ~3–3.7:1 on the darkest backdrop).
- The two-tone focus ring (3 px `--focus` + 2 px halo) stays visible on any surface.
- No inline styles are needed in HTML, so the page CSP can keep `style-src 'self'`.
Needs from: web-platform-engineer — use the class names in visual-spec.md §4; set `--pct` on each range input when its value changes.
Open questions for orchestrator: none
