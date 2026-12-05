# Visual spec — Liquid Glass for Sketch Studio

Owner: Sable (ui-designer-apple-liquid-glass). Implements Wren's screen inventory in [flows.md](flows.md). Code: [`src/styles.css`](../../src/styles.css).
This is an original, Apple-inspired style. It uses no Apple logos, SF Symbols or trademarked assets; icons are simple CSS shapes.

## 1. Principles
- **The image leads.** The canvas sits on an opaque white "paper" stage. It is never glass.
- **Glass for controls only:** the toolbar, the controls panel, sheets, alerts and toasts. At most two glass layers are stacked (toolbar over a sheet backdrop).
- **Depth comes from blur, a soft shadow and a 0.5 px light edge,** not heavy borders.
- **Motion:** 150 ms for presses, 240 ms spring curve (`cubic-bezier(0.32, 0.72, 0, 1)`) for sheets and toasts. Nothing animates during slider drags.

## 2. Tokens

| Token | Light | Dark | Use |
|---|---|---|---|
| `--bg` | `#f2f2f7` + three soft colour blobs | `#000000` + blobs | Page background (gives glass something to blur) |
| `--bg-solid` | `#ffffff` | `#1c1c1e` | Cards, selected segment, opaque fallback |
| `--text` | `#1d1d1f` | `#f5f5f7` | Primary text |
| `--text-2` | `#3c3c43` | `#c7c7cc` | Secondary text, helper text |
| `--accent` | `#0071e3` | `#0071e3` | **Solid fills only** (primary button, slider fill, progress) |
| `--danger` | `#c5000f` | `#c5000f` | **Solid fills only** (destructive button) |
| `--focus` / `--focus-halo` | `#0050a8` / white | `#5eb0ff` / black | Two-tone focus ring |
| `--glass-bg` | `rgb(255 255 255 / 0.80)` | `rgb(28 28 30 / 0.82)` | Toolbar, controls, toasts |
| `--glass-bg-strong` | `0.92` alpha | `0.94` alpha | Sheets and alerts |
| `--glass-blur` / `--glass-saturate` | `24px` / `180%` | same | `backdrop-filter` |
| `--glass-edge` | inset 0.5 px white 0.7 + 1 px top highlight | white 0.14 | Specular edge |
| `--shadow-1` / `--shadow-2` | 8 px / 20 px soft shadows | darker | Elevation 1 (panels, cards), 2 (hover, sheets) |
| `--radius-s/m/l/pill` | 10 / 16 / 24 / 999 px | same | Inputs / cards / panels / buttons and toolbar |
| Type | `-apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui…` | same | 13 / 14 / 17 / 20 / 22 / 28 / 34 px scale |
| `--hit` | 44 px | same | Minimum target size |

Theme follows `prefers-color-scheme`. `data-theme="light|dark"` on `<html>` can force one.

## 3. Contrast (computed, WCAG 2 formula)
Glass was composited over the worst-case photo (pure white and pure black) with the script used in QA (`tests/unit/contrast.test.mjs`).

| Pair | Worst backdrop | Ratio | Need |
|---|---|---|---|
| `--text` on light glass | black photo (surface 204,204,204) | 10.48 | 4.5 |
| `--text-2` on light glass | black photo | 6.81 | 4.5 |
| `--text` on dark glass | white photo (surface 69,69,71) | 8.81 | 4.5 |
| `--text-2` on dark glass | white photo | 5.70 | 4.5 |
| White on `--accent` button | — | 4.70 | 4.5 |
| White on `--danger` button | — | 6.21 | 4.5 |
| Focus `#0050a8` vs light glass over black | — | ≥ 5.0 | 3.0 |
| Focus `#5eb0ff` vs dark glass over white | — | 4.17 | 3.0 |

**Rule that follows from this:** accent blue and red are never used as text colour on glass. On the darkest backdrop they reach only 3.0–3.7:1. Links on glass use `--text` with an underline, and destructive actions use solid red buttons.

## 4. Components and states
Every interactive component has default, hover, pressed (`:active` scale 0.97), focus-visible (3 px ring + 2 px halo) and disabled (45 % opacity, `not-allowed`) states.

| Component | Class | Notes |
|---|---|---|
| Toolbar | `.toolbar.glass` | Sticky pill, brand left, Studio/Gallery segmented, Repair button |
| Buttons | `.btn`, `--primary`, `--destructive`, `--plain`, `--link`, `--large`, `--block` | Pills, min 44 × 44 |
| Segmented control | `.segmented` + `.segmented__option` (radio + label) or `> button[aria-current]` (nav) | Selected = white pill + **checkmark + bold**, not colour alone |
| Slider | `.field` (`label`, `output`, `.field__help`, `input[type=range]`) | 44 px tall hit area, 28 px thumb, filled track via `--pct` |
| Status + progress | `.status`, `.progress` | Indeterminate bar; static under reduced motion |
| Stage | `.stage` + `.stage__chip.glass` + `.stage__info` | Opaque paper; "Updating…" chip is the only glass on it |
| Gallery | `.grid` > `li` > `button.card` (`.card__img`, `.card__title`, `.card__meta`), `.skeleton`, `.empty` | Auto-fill columns ≥ 180 px |
| Sheet / alert | `dialog.sheet.glass` / `dialog.alert.glass` with `__header/__body/__footer` | Blurred dim backdrop |
| Repair rows | `.repair-list` > `.repair-row`, `.meter > .meter__bar` | |
| Banner | `.banner` (`role="alert"`) | Opaque warm warning colours, 1 px edge |
| Toast | `.toast-region` > `.toast.glass` (`--error`) | Bottom centre, optional action button |

## 5. Layouts (ASCII)

```
Desktop Studio (≥ 860 px)
┌───────────────────────────────────────────────────────────────┐
│ (■ Sketch Studio)          [✓ Studio | Gallery 3]   [🔧 Repair] │  ← glass pill toolbar
└───────────────────────────────────────────────────────────────┘
┌────────────────────────────────────────┐ ┌───────────────────┐
│                                [Updating…]│ │ STYLE             │
│          paper stage (opaque)           │ │ [✓Pencil|Ink|Charc]│
│              <canvas>                   │ │ Detail        50  │
│                                         │ │ ───────●───────── │
└────────────────────────────────────────┘ │ Contrast      50  │
      1600 × 1200 (resized from 4032…)      │ ───────●───────── │
                                            │ [Hold to Compare] │
                                            │ [ Save to Gallery ]│ ← primary
                                            │ New Photo · Reset │
                                            └───────────────────┘ ← glass panel

Mobile (< 600 px): toolbar wraps (brand on its own row), controls stack below the stage.
```

```
Gallery
Your Gallery                                  [Export All]
Sketches are stored only in this browser.
┌──────┐ ┌──────┐ ┌──────┐ ┌──────┐
│ thumb│ │ thumb│ │ thumb│ │ thumb│
│Title │ │Title │ │Title │ │Title │
│Pencil· 5 Dec│ …
└──────┘ └──────┘ └──────┘ └──────┘
                 [Show More]
```

## 6. Fallbacks (mandatory)
- `@supports not (backdrop-filter)` → glass at 0.92 alpha (light `#fff`, dark `#1c1c1e`), sheets fully opaque.
- `prefers-reduced-transparency: reduce` → all glass becomes `--bg-solid`, backdrop blur removed, background blobs removed.
- `prefers-reduced-motion: reduce` → animations cut to 1 ms; only opacity transitions (120 ms); the progress bar and skeletons are static; there is no press scale.
- `forced-colors: active` → system colours, visible borders on every surface, Highlight focus ring.

## 7. Not verified here
Rendering in a real browser (blur quality, Safari `-webkit-backdrop-filter`, forced-colours) was not checked in this environment. The contrast numbers above are computed, not measured from screenshots.
