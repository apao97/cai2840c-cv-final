---
name: liquid-glass-visual-design
description: Apple-style Liquid Glass visual language for the web app — translucent layered materials with backdrop-filter, depth, highlights, system-font type scale, color tokens for light and dark, and solid fallbacks. Use when creating or reviewing styles.css, design tokens, components or screenshots of the UI.
---

# Liquid Glass visual design (S14)

Owner: Sable (ui-designer-apple-liquid-glass) · Also used by: Wren, web-platform-engineer

## Principles
- **Content first:** the photo and the sketch are the hero; glass controls float above them and never compete.
- **Layered materials:** toolbars, the style picker and sheets are translucent panes that blur what's behind; depth comes from blur, a soft shadow and a thin light edge, not heavy borders.
- **Restraint:** at most two glass layers stacked; the canvas itself is never glass.
- **Motion with purpose:** short spring-like transitions (180–280 ms) for panels; none on slider drags.

## Tokens (CSS custom properties in `src/styles.css`, `:root` + `[data-theme=dark]` / `prefers-color-scheme`)
```css
--font: -apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif;
--radius-s: 10px; --radius-m: 16px; --radius-l: 24px;
--glass-bg: rgb(255 255 255 / 0.55);  --glass-bg-dark: rgb(30 30 32 / 0.55);
--glass-blur: 24px; --glass-saturate: 180%;
--glass-edge: inset 0 0 0 0.5px rgb(255 255 255 / 0.6);
--shadow-1: 0 8px 24px rgb(0 0 0 / 0.12);
--accent: #0a84ff; --text: #1d1d1f; --text-2: #6e6e73;
```
Glass surface:
```css
.glass { background: var(--glass-bg); backdrop-filter: blur(var(--glass-blur)) saturate(var(--glass-saturate));
         -webkit-backdrop-filter: blur(var(--glass-blur)) saturate(var(--glass-saturate));
         box-shadow: var(--glass-edge), var(--shadow-1); border-radius: var(--radius-l); }
```

## Mandatory fallbacks (with skill `accessibility`)
- `@supports not (backdrop-filter: blur(1px))` → opaque `--glass-bg` at 0.92 alpha.
- `@media (prefers-reduced-transparency: reduce)` → opaque surfaces.
- `@media (prefers-reduced-motion: reduce)` → no transitions beyond opacity.
- Text on glass must still reach **4.5:1**; test over the brightest and darkest photo.

## Deliverables
`src/styles.css` (tokens + components), a short `docs/design/visual-spec.md` with screenshots or ASCII layouts, and component states (default, hover, pressed, focus-visible, disabled).
Do not use Apple logos, SF Symbols artwork or trademarked assets: emulate the style with original icons.
