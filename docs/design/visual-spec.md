# Visual spec — Liquid Glass for LensLab Studio

(App display name changed from "Sketch Studio" to **LensLab Studio** in Wave F; older ASCII sketches below may still show the old name.)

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
| `--stage-bg-photo` *(Wave F)* | `#e8e8ed` | `#2c2c2e` | Opaque neutral mat behind colour photo styles (`.stage--photo`) so Polaroid's white frame stays visible |
| `--chip-edge-hover` *(Wave F)* | `rgb(0 0 0 / 0.22)` | `rgb(255 255 255 / 0.30)` | Chip hover border (hover never changes the chip background) |
| `--swatch-edge` *(Wave F)* | inset 0.5 px black 0.18 + top highlight | inset 0.5 px white 0.22 | Keeps light swatches (Pencil, Ink, Polaroid) separate from the chip |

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

Wave F additions (style chips; chip surface = `--fill` composited on the worst-case glass surface above):

| Pair | Surface | Ratio | Need |
|---|---|---|---|
| `--text` chip name on light chip (`--fill` 16 %) | black photo → ≈ 191,191,192 | 9.1 | 4.5 |
| `--text-2` hint on light chip | same | 5.9 | 4.5 |
| `--text` chip name on dark chip (`--fill` 24 %) | white photo → ≈ 81,81,83 | 7.3 | 4.5 |
| `--text-2` hint on dark chip | same | 4.7 | 4.5 |
| `--text` on checked chip (`--bg-solid`) | opaque | ≥ 15 | 4.5 |
| Checked border `--text` vs glass | both | ≥ 7 | 3.0 (UI component) |
| *Rejected:* `--text-2` on dark chip with `--fill-strong` hover | white photo | 4.3 | 4.5 — **fails**, so hover changes the border, not the background |

**Rule that follows from this:** accent blue and red are never used as text colour on glass. On the darkest backdrop they reach only 3.0–3.7:1. Links on glass use `--text` with an underline, and destructive actions use solid red buttons.

## 4. Components and states
Every interactive component has default, hover, pressed (`:active` scale 0.97), focus-visible (3 px ring + 2 px halo) and disabled (45 % opacity, `not-allowed`) states.

| Component | Class | Notes |
|---|---|---|
| Toolbar | `.toolbar.glass` | Sticky pill, brand left, Studio/Gallery segmented, Repair button |
| Buttons | `.btn`, `--primary`, `--destructive`, `--plain`, `--link`, `--large`, `--block` | Pills, min 44 × 44 |
| Segmented control | `.segmented` + `.segmented__option` (radio + label) or `> button[aria-current]` (nav) | Selected = white pill + **checkmark + bold**, not colour alone. Used for nav, **`#style-group`** (Sketch · Y2K · Retro) and **`#style-mode`** (per-style modes, `hidden` when a style has none) |
| Style chip grid *(Wave F)* | `fieldset.chip-grid#style-picker` > `.chip` > `input[type=radio]` + `label` > `.chip__swatch.chip__swatch--<id>` + `.chip__name` | See §4.1 |
| Chip hint (accessible) | `.chip__hint` (also `.visually-hidden`) inside each `.chip`, target of the radio's `aria-describedby` | Screen-reader only |
| Style hint (visible) | `#style-hint` (`aria-hidden="true"`) under the grid; `.chip-grid__hint` is an alias | One line, caption, `--text-2` on glass (6.8 / 5.7:1), ellipsis if too long, fixed 1-line height |
| Mode toggle | `fieldset.segmented#style-mode` (2 options) | Full panel width, options split 50/50; checkmark + bold when selected |
| Photo stage *(Wave F)* | `.stage.stage--photo` | Neutral opaque mat for Y2K/Retro output; plain `.stage` (white paper) for Sketch |
| Slider | `.field` (`label`, `output`, `.field__help`, `input[type=range]`) | 44 px tall hit area, 28 px thumb, filled track via `--pct` |
| Status + progress | `.status`, `.progress` | Indeterminate bar; static under reduced motion |
| Stage | `.stage` + `.stage__chip.glass` + `.stage__info` | Opaque paper; "Updating…" chip is the only glass on it |
| Gallery | `.grid` > `li` > `button.card` (`.card__img`, `.card__title`, `.card__meta`), `.skeleton`, `.empty` | Auto-fill columns ≥ 180 px |
| Sheet / alert | `dialog.sheet.glass` / `dialog.alert.glass` with `__header/__body/__footer` | Blurred dim backdrop |
| Repair rows | `.repair-list` > `.repair-row`, `.meter > .meter__bar` | |
| Banner | `.banner` (`role="alert"`) | Opaque warm warning colours, 1 px edge |
| Toast | `.toast-region` > `.toast.glass` (`--error`) | Bottom centre, optional action button |

### 4.1 Style chips (Wave F)
The radio sits invisibly over its label (same pattern as `.segmented__option`), so native radio-group keyboard behaviour (arrow keys move and select) is kept. Each chip is a rounded tile: a 40 px swatch on top, the name below, inside a `--fill` tile with a 16 px radius.

| State | Selector | Look |
|---|---|---|
| Default | `.chip label` | `--fill` tile, 2 px transparent border (reserved, so no layout shift), name 13 px / 500 |
| Hover (pointer devices only) | `input:hover + label` | Border `--chip-edge-hover`; swatch lifts 1 px. Background unchanged (contrast, see §3) |
| Pressed | `input:active + label` | Scale 0.97, 150 ms |
| Checked | `input:checked + label` | `--bg-solid` tile, **2 px `--text` border**, **checkmark badge** (20 px disc top-right of the swatch) and **bold name**: three cues, none of them colour |
| Focus-visible | `input:focus-visible + label` | 3 px `--focus` ring, 2 px offset, `--focus-halo` halo; stacks with the checked border |
| Disabled | `input:disabled + label` or `fieldset[disabled]` | 45 % opacity, `not-allowed` cursor, no hover/press |
| Group switch | new `.chip` elements | 180 ms opacity fade-in; none under reduced motion |

Sizing (per Wren, flows.md §2.4):
- **Columns:** always 3 (`repeat(3, minmax(0, 1fr))`, 8 px gap). **2 columns** when the controls panel's content box is narrower than 268 px (container query `style-controls` on `.controls`), which is about a 315 px phone. Browsers without container queries keep 3 columns.
- **Rows:** every chip is at least `--chip-h` = 96 px tall, enough for a two-line name ("Cross-process" breaks at its hyphen), so chips have the same height in every group. Chip width is ≥ 80 px. The whole label is the target, well above 44 × 44.
- The desktop side pane widened from 340 px to **380 px**, so three chips fit at about 105 px each.

Canvas stability (the canvas must not move when the group changes):
- **Desktop (> 860 px):** the canvas is in its own grid column with `align-items: start`. The controls' height cannot move it, so no space is reserved and Sketch shows one row of 3 chips with no blank row.
- **Stacked layout (≤ 860 px):** the canvas sits above the controls, and a shorter page could clamp the scroll position and shift it. So the grid reserves the tallest group's rows: 2 rows with 3 columns, or 3 rows with 2 columns. `#style-mode[hidden]` keeps its slot (`visibility: hidden`, so it is out of the tab order and accessibility tree). `#style-hint` is a fixed single line.
- **Remaining risk:** slider helper lines that wrap to a different number of lines between styles can change the height by about 16 px. QA should check this at 320 and 390 px widths.
- **No height animation.** Wren allowed ≤ 180 ms; I left it out because `height: auto` can't be transitioned without JS, and reserved space makes it unnecessary.

### 4.2 Swatches (CSS gradients only, no images)
Swatches are small pictures, so their colours are fixed and do not change with the theme. `forced-color-adjust: none` keeps them in forced-colours mode (they are `aria-hidden`).

| id | Preview |
|---|---|
| `pencil` | Pale paper, fine diagonal graphite hatching that fades out to the left |
| `ink` | White paper, bold black strokes and a circle outline |
| `charcoal` | Grey-to-dark smudge with a lighter rubbed area and rough diagonal strokes |
| `digicam` | Warm peach overexposure, soft highlight bloom, **orange date-stamp bar bottom-right** |
| `flash` | Hot white centre, skin-tone falloff to near-black edges |
| `webcam` | Washed-out muted colours in big 7 px blocks |
| `glow` | Pink to lavender with two soft white blooms |
| `glitch` | Dark frame, offset red and cyan bars, horizontal scan lines |
| `crossprocess` | Deep teal shadows to acid-yellow highlights |
| `polaroid` | Off-white frame with a **thicker bottom**, faded warm picture inside |
| `sepia` | Brown tone, vignette, one light scratch |
| `vhs` | Purple-magenta-orange tape colours, scan lines, a pale tracking band |
| `pixel` | 8 px checker of green, blue, yellow and red |
| `halftone` | Black dots on yellow-coral paper, fading out to the left (dot size ≈ darkness) |
| `noir` | Hard spotlight, venetian-blind shadow stripes, fine grain |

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
Studio side pane, Wave F (380 px glass panel; Y2K group selected, Digicam checked)
┌──────────────────────────────────────┐
│ STYLE                                │
│ [ Sketch | ✓ Y2K | Retro ]           │ ← .segmented #style-group
│ ┌──────────┐ ┌──────────┐ ┌──────────┐│
│ │▓▓▓▓▓▓▓(✓)│ │░░▒▓▓▒░░ │ │▦▦▦▦▦▦▦▦ ││ ← .chip__swatch--digicam / flash / webcam
│ │  ▬ stamp │ │          │ │          ││
│ │ Digicam  │ │  Flash   │ │  Webcam  ││   checked: 2 px border, ✓ badge, bold
│ └══════════┘ └──────────┘ └──────────┘│
│ ┌──────────┐ ┌──────────┐ ┌──────────┐│
│ │  Glow    │ │  Glitch  │ │  Cross-  ││
│ │          │ │          │ │  process ││
│ └──────────┘ └──────────┘ └──────────┘│
│ 2003 point-and-shoot                 │ ← #style-hint (checked style, aria-hidden)
│ [ ✓ Date stamp | No stamp ]          │ ← .segmented #style-mode (hidden if none)
│ Grain                           50   │ ← #detail-label
│ ───────●─────────                    │
│ Glow                            50   │ ← #contrast-label
│ ───────●─────────                    │
│ [Hold to Compare]  Reset             │
│ [        Save to Gallery           ] │
└──────────────────────────────────────┘
Stage behind a Y2K/Retro photo uses .stage--photo (neutral mat), Sketch keeps white paper.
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

## 5b. Wave G — Live camera, filter layers and video

Built to [G-contract §5 and §8](../handoffs/G-contract.md). Code: `src/styles.css` §12b (layers) and §12c (Live, video, review sheet, gallery video cards).

### Principles for Live
- **Camera-app look.** `#live` always uses the **dark tokens**, whatever the page theme, like a camera app: dark glass, a white shutter, a black stage.
- **The camera image is never glass and never moves.** `.live__stage` fills the screen (`position: absolute; inset: 0`). The canvas uses `object-fit: contain`, so **what you see is the whole frame the shutter saves** (black bars on mismatched screens) instead of a cropped "cover" view.
- **Overlays have their own grid slots.** They never overlap each other, and everything below the empty `1fr` row is anchored to the bottom edge. So the sheet, timer, tray and status can change size without moving anything else that is visible.
- **At most two glass layers.** Live overlays sit side by side, never on top of each other. The only stacking is the picker or review `dialog.sheet.glass` above them, which makes two layers.
- **Safe areas.** `#live` is padded with `max(12px, env(safe-area-inset-*))` on all four sides. The page already sets `viewport-fit=cover`. The review sheet's footer also respects the bottom inset.

### Proposed markup additions (not in the contract; web-platform-engineer please build)
| Class | Wraps | Why |
|---|---|---|
| `.layer-bar` | `ol.layer-tray` + `button.layer-add` | One glass bar in Live and one column in the Studio. It keeps **Add outside the `<ol>`**, so screen readers count only the layers ("list, 2 items"). |
| `.layer-pill__select` | `button` (first child of `.layer-pill`) holding `__name` and `__strength`, with `aria-pressed` | The pill needs one real button for "select this layer". The actions are separate buttons. |
| `.live__sheet` | Selected-layer controls (Strength `.field`, the two style sliders, the mode `.segmented`) | The "controls sheet" from §5, which had no class |
| `.live__sound` | `<button aria-pressed>` with `<span class="icon-sound">` | Toggle state is shown by the icon (slash = off) and the tile (solid + border = on), not by colour |

### Layer pills
| State | Look |
|---|---|
| Default | `--fill` tile, 2 px transparent border (reserved), number badge (stack position, hidden from AT), name 14 px / 500, strength "70 %" 13 px `--text-2` |
| Hover (pointer) | Border `--chip-edge-hover` on the pill; action buttons get `--fill-strong`. The pill background never changes (contrast) |
| Pressed | Select and action buttons scale 0.96 |
| Selected `.is-selected` | `--bg-solid` tile, **2 px `--text` border**, **inverted number badge**, **bold name** |
| Focus-visible | Global 3 px ring + halo on the select button and on each action. The Live tray has 6 px padding so rings are not clipped by its horizontal scroller |
| Disabled action | 45 % opacity, `not-allowed` (Move up on the top layer; Move up/down when Polaroid is pinned to the top) |
| Add, max reached | `.layer-add[aria-disabled="true"]` (preferred over `disabled`, so it stays focusable and can explain "3 of 3") → 45 %, dashed border becomes solid |

Sizes (no layout jump):
- **Live pill:** fixed **148 × 98 px**. It has two rows: the select button (44 px) and three 44 × 44 action buttons. The tray scrolls sideways on phones (scroll-snap) and is **start-aligned**, so adding a layer never slides the existing pills.
- **Studio pill:** one row, **52 px** tall: the select button grows to fill the row, with the three actions on the right. In the stacked layout (≤ 860 px) the tray always reserves 3 rows, so adding or removing a layer never changes the page height (same reasoning as bug F-02). On desktop nothing is reserved, because the canvas has its own column.
- **Action icons** are original CSS shapes: `.icon-chevron` with the modifiers `--up`, `--down`, `--left` and `--right`, plus `.icon-close`. Recommendation:
  - In the horizontal Live tray, layer 1 (applied first) is leftmost, so **"Move up" = `--right`** and "Move down" = `--left`.
  - In the vertical Studio list, render the **top layer first** so "up" really means up. That is Wren's call.

### Live layout (ASCII)
```
Phone portrait                                  Desktop ≥ 861 px / short landscape phone
┌─────────────────────────────────┐            ┌──────────────────────────────────────────────┐
│(Exit Live)  (Preview simplified) (⟳)│ ← glass │(Exit Live)     (status)          (⟳)        │
│              (● 00:42)          │ ← .rec-timer│               (● 00:42)    ┌───────────────┐│
│                                 │            │                            │ Strength  70 %││
│       camera canvas (contain)   │            │      camera canvas         │ ────────●──── ││
│                                 │            │                            │ Grain     50  ││
│ ┌─ .live__sheet ──────────────┐ │            │                            │ Glow      50  ││
│ │ Strength 70 % ───────●───── │ │            │ ┌ .layer-bar ─────────────┐│ [✓Stamp|None] ││
│ │ Grain 50 ─────●──────────── │ │            │ │[1 VHS ][2 Glow ] [+Add] ││ (sheet column)││
│ └─────────────────────────────┘ │            │ └─────────────────────────┘└───────────────┘│
│ ┌ .layer-bar ─────────────────┐ │            │ [✓Photo|Video]    ( ◉ )      (🔈)           │
│ │[1 VHS 70%][2 Glow 100%][+Add]│ │            └──────────────────────────────────────────────┘
│ │[‹][›][×] [‹][›][×]           │ │
│ └─────────────────────────────┘ │
│       [ ✓ Photo | Video ]       │ ← .capture-mode (glass segmented)
│             ( ◉ )        (🔈)   │ ← .shutter 76 px, .live__sound 44 px
└─────────────────────────────────┘
```

### Shutter and recording
| State | Class | Look |
|---|---|---|
| Photo | `.shutter` | 76 px dark-glass ring, 60 px white disc |
| Video, ready | `.shutter.shutter--video` | Red disc `#ff3b30` inside a 3 px **white ring** (red alone would be 2.7:1 against the glass, under 3:1; the white ring is 9.6:1) |
| Recording | `.shutter.shutter--video.is-recording` | Disc morphs into a **26 px rounded stop square** (shape, not only colour); 240 ms spring, instant under reduced motion |
| Busy (capturing / saving) | `[aria-busy="true"]` | Disc at 60 % opacity |
| Disabled | `:disabled` / `[aria-disabled="true"]` | Disc at 45 % opacity |
| Pressed | `:active` | Disc scales to 0.88 (opacity 0.7 under reduced motion) |
| Focus-visible | — | Ring with 4 px offset |
| Timer | `.rec-timer` | Glass pill, 10 px red dot pulsing 1.2 s (static under reduced motion), `mm:ss` in tabular numbers. Sits in its own row under the status line, so it is `hidden` when not recording |
| Sound | `.live__sound[aria-pressed]` | Off: speaker with a slash. On: speaker with a wave, solid tile, 2 px `--text` border |
| Mode | `.segmented.capture-mode` | Existing segmented control (checkmark + bold) on a **glass** base, because plain `--fill` would sit on raw video |

### Clip review and gallery video
- **`dialog.sheet.glass.clip-review`:** the video fills the sheet width, up to 56 % of the viewport height, on black with `object-fit: contain`. The footer uses the existing buttons (Save to Gallery = `--primary`, Download, Discard) and stretches them on phones.
- **`.card.card--video`:**
  - `.card__play` is a 32 px dark disc with a white triangle, top-left of the thumbnail.
  - `.card__duration` is a dark pill at the thumbnail's bottom-right. It uses `cqw`, falling back to top-right in old browsers.
  - Both are white on 62 % black, which gives **6.2:1 over a white thumbnail**.

### Wave G contrast (dark glass, worst case = white camera frame behind)
| Pair | Ratio | Need |
|---|---|---|
| `--text` on Live glass (exit, status, timer, sheet) | 8.8 | 4.5 |
| `--text-2` on Live glass (helpers) | 5.7 | 4.5 |
| Pill name `--text` on `--fill` over glass | 7.3 | 4.5 |
| Pill strength `--text-2` on `--fill` over glass | 4.7 | 4.5 |
| Selected pill text on `--bg-solid` | ≥ 10 | 4.5 |
| Add dashed border `--text-2` vs glass | 5.7 | 3.0 |
| White shutter disc / white ring vs glass | 9.6 | 3.0 |
| Focus `#5eb0ff` vs glass | 4.2 | 3.0 |
| Card badge text, white on 62 % black over white | 6.2 | 4.5 |
Over a black frame every pair is higher. Hover never changes the pill background, because `--text-2` on `--fill-strong` is 4.3:1.

### 5c. Wave G follow-up: built DOM (`docs/handoffs/G-web-platform-engineer.md`)
These rules replace parts of §5b. The pill actions now show **only on the selected pill**, the Live picker now sits inside `.live__sheet`, and mirroring is an inline CSS transform on the front-camera canvas only (orchestrator decision).

| Component | Selector | Look |
|---|---|---|
| Camera message | `.live__message.glass` inside `.live__stage` | Glass card, max 420 px, sits below the Exit row (not centred vertically, so it misses the bottom controls on short phones). On wide screens it is centred in the area left of the sheet column. `z-index: 2` puts it above the overlays if they ever overlap. Text 17 px `--text`, buttons centred |
| Live pill | `#live .layer-pill` | **Fixed 148 × 98 px.** Selected: select button (44 px) plus 1–3 action buttons (only valid moves are rendered). Not selected: `__actions[hidden]`, and the select button fills the whole tile. Selecting never resizes anything |
| Studio pill | `.controls .layer-pill` | Fixed 52 px row. Hidden actions only let the select button grow sideways |
| Pill number | `[style*="counter-set"]` | app.js sets the number (the Studio lists the top filter first), so the automatic counter-increment is turned off |
| Settings fieldset | `fieldset.layer-controls` > `legend.controls__label` | Fieldset chrome reset; the legend looks like the other section labels, with 12 px below it |
| Adjust | `.btn.btn--plain.live__adjust[aria-expanded]` + `.live__adjust-panel` | Full-width row with a chevron (down = closed, up = open). Phones only; hidden by CSS and app.js on wide screens and short landscape |
| Live chip strip | `#live .chip-grid` | **One row, horizontal scroll** (scroll-snap). Chips are compact: about 72 px tall with a 32 px swatch, single-line names, at least 72 px wide. The "Style" label is visually hidden but still names the group |
| In-use chip | `.chip.is-in-use` / `input[aria-disabled="true"] + label` | Dashed `--separator` border, swatch at 40 %, `not-allowed` cursor, no hover or press. **Name stays at full opacity** (7.3 / 9.1:1). An opaque **"In use"** tag on the swatch (11 px bold `--text` on `--bg-solid`, ≥ 15:1) keeps the chip height the same |
| Video unavailable | `#live .capture-mode--note` | Glass note in the `mode` slot, 13 px, max 32 characters per line, so it can't widen the grid column |
| Ending timer | `.rec-timer--ending` + `.rec-timer__ends` | Amber `#ffd60a` text and a 1.5 px amber inner edge (6.8:1 on glass over white), plus the words "· Ends at 01:00", so it does not rely on colour |

**Sheet height (phones).** Collapsed, the sheet holds 12 px padding, the group switch (50 px), a 12 px gap, the chip strip (72 px), a 12 px gap and Adjust (44 px), plus 12 px padding: **214 px**.
- `30dvh` is 253 px on an 844 px phone, but only 200 px on a 667 px one. So the limit is now `max(30dvh, 216px)`.
- With Adjust open, the limit rises to `55dvh` and the panel scrolls inside the sheet. The sheet grows upward. Everything below it is anchored to the bottom, so no other control and not the canvas moves.
- On wide screens the sheet fills its column and the panel is always open.

**Known trade-off (orchestrator decision):** mirroring the front camera with a CSS transform also mirrors burned-in text in the preview, such as the Digicam date stamp. Saved photos and videos are correct.

## 5d. Wave H — Lab and creative features (design only; CSS lands in CP3)

Sources:
- [H-contract](../handoffs/H-contract.md), including the §6 decisions H-D1 to H-D7
- [flows.md §7](flows.md) (Wren)
- [`../architecture.md`](../architecture.md)

**Status.** Nothing below is in `src/styles.css` yet; the orchestrator holds the CSS until QA finishes Wave G. Class names are final, so web-platform-engineer can build markup against them now.

**Rules that still hold:**
- glass only on floating controls, at most two glass layers stacked;
- text at least 4.5:1, UI edges at least 3:1, worst case glass over a white or black picture;
- targets at least 44 × 44 px;
- safe-area insets;
- reduced-motion, reduced-transparency and forced-colours fallbacks;
- no layout jump when something appears.

Where §5b/§5c disagree, this section wins.

### H.0 New tokens (light / dark)
| Token | Light | Dark | Use / contrast |
|---|---|---|---|
| `--switch-on` | `#0058b0` | `#409cff` | On-track fill. Against the worst glass: 4.3:1 light, 3.4:1 dark (minimum 3:1). The plain `--accent` reaches only 2.9 / 2.1, so it is not used here |
| `--switch-on-glyph` | `#ffffff` | `#000000` | "On" bar inside the track: 6.9 / 7.4:1 against the track |
| `--switch-off-edge` | `var(--text-2)` | `var(--text-2)` | 1.5 px edge of the off track: 6.8 / 5.7:1 |
| `--region-edge` | `#6b3fa0` | `#c9a7ff` | Edge on the tray while editing Person or Background. 4.6:1 light, 4.7:1 dark. It is not the focus colour, so it can't be mistaken for focus |
| `--danger-text` | `#c5000f` | `#ff6961` | Red text, **only on opaque `--bg-solid`** (menus): 6.2 / 6.0:1. Red text on glass is still forbidden (§3) |
| `--badge-bg` | `rgb(28 28 30 / 0.78)` | same | Stage badges and wipe tags. Always dark, like Live. `--text` `#f5f5f7` on it over a white picture: 8.1:1 |
| `--wipe-line` | `#ffffff` | same | Curtain line, with a 1 px `rgb(0 0 0 / 0.55)` outline each side, so it shows on any picture |
| `--sheet-half` | `50dvh` (`50vh` fallback) | same | Lab half sheet height on phones |

Stage badges, wipe tags and the wipe grip always use these fixed dark/white values in both themes, because they sit on the picture rather than on the page.

### H.1 Lab entry: "Lab · n" button and the Lab panel
| Class | Element | Look and states |
|---|---|---|
| `.lab-button` (with `.btn`) | `<button aria-haspopup="dialog" aria-expanded>`, containing `span.icon-flask` + `span.lab-button__text` ("Lab") + `span.lab-button__count` ("· 2") | 44 px pill. **n > 0** adds `.lab-button--active`: solid `--bg-solid` tile with a 2 px `--text` border, so the "on" state is shown by shape and by the count text, not by colour. n = 0 hides `__count` (`hidden`). In Live it sits in the bottom row with the dark glass of the other Live buttons. The count uses tabular numbers, so the pill width is fixed for n = 0–9 (`min-width: 96px`) |
| `.icon-flask` | `span` | Original CSS flask: a neck plus a triangular body (`clip-path`), with a liquid line. 18 px |
| `dialog.sheet.glass.lab-sheet` | Phones (≤ 860 px), Studio and Live | **Half-height bottom sheet**: `inset: auto 0 0`, full width, `height: var(--sheet-half)`, top corners `--radius-l`, square bottom corners. The bottom padding is `max(16px, env(safe-area-inset-bottom))`, the sides use the left/right insets. The backdrop is `rgb(0 0 0 / 0.12)` with **no blur**, so the top half of the live preview stays sharp. Two glass layers at most: the sheet covers the bottom Live overlays, it is never laid over them |
| `.lab-sheet__header` | Header | Sticky. A 36 × 5 px grabber bar (decorative, `--fill-strong`), title "Lab" (`h2`, `tabindex="-1"`, gets focus on open) and **Done** (`.btn--plain`). The body scrolls under the header |
| `.lab-section` | Wide screens (> 860 px): a block in the Studio `.controls` panel below `#layer-controls`, and in the Live sheet column below the adjust panel | No extra glass, because it is already inside the glass panel. `button.lab-section__toggle[aria-expanded]` is a full-width 44 px row with "Lab", the `__count` text and a chevron. The `.lab-section__body` below is `hidden` when collapsed |
| `.lab__group` + `h3.lab__heading` | One per section: Looks, Motion, People, Colour, Share | The heading uses the `.controls__label` style (13 px, uppercase, `--text-2`). Groups are 24 px apart |
| `ul.lab__rows` > `li.lab-row` | Feature rows | See H.2 |

**Adjust and Lab are never open together** (app.js enforces this). On wide screens the Lab is a section rather than a sheet, so there is nothing to close.

### H.2 Switch rows with progressive controls
```
li.lab-row [.is-on] [.is-disabled] [.is-busy] [.has-error]
├─ div.lab-row__head                        grid: [label 1fr] [tag auto] [switch auto]; min-height 44 px
│   ├─ label.lab-row__name  for=…           17 px / 600, --text
│   ├─ span.lab-tag.lab-tag--simplified     "Simplified" (hidden unless set)
│   └─ input.switch[type=checkbox][role=switch]
├─ p.lab-row__desc                          13 px --text-2, the one-line description
├─ p.lab-row__note  (optional)              13 px --text-2: privacy line, "No change on a still photo", "Works in Live." + Go Live link
├─ div.lab-row__progress  [hidden]          see H.3
├─ p.lab-row__error  role=alert [hidden]    see H.3
└─ div.lab-row__controls  [hidden]          appears directly under the row when on
```
- **The switch** (`.switch`):
  - It is a native checkbox with `appearance: none`, drawn as a 51 × 31 px track with a 27 px white thumb. Its click target is padded to 51 × 44 px.
  - **Off:** `--fill` track with a 1.5 px `--switch-off-edge`, thumb on the left.
  - **On:** `--switch-on` track, thumb on the right, and a 2 × 10 px `--switch-on-glyph` bar on the left. The state is shown by position and the glyph, never by colour alone.
  - **Pressed:** the thumb stretches to 31 px wide (scale only, removed under reduced motion).
  - **Focus-visible:** the global 3 px ring around the track.
  - **Disabled:** `aria-disabled="true"` (it stays focusable so its description can be read). 45 % opacity on the switch only; the name and description stay at full contrast, as with the in-use chips.
- **Recipes row:** it has no switch. The head holds `button.lab-row__disclosure[aria-expanded]` (the full-width name plus a chevron) instead.
- **Controls** (`.lab-row__controls`):
  - A grid with a 12 px gap and a 12 px top margin, sitting on a `--fill` inset tile (radius 16 px, 12 px padding), so it reads as belonging to the row above.
  - Opening it pushes the rows below down. That is fine inside the scrolling sheet or panel, but the canvas must not move:
    - On phones the canvas never moves because the Lab is a sheet.
    - On wide screens the Lab is inside the sticky side column, so the canvas cannot move either.
  - No height animation; it appears instantly. Only `opacity` fades over 150 ms, which is kept under reduced motion.
- **Rows** are separated by a 0.5 px `--separator` line with 12 px vertical padding.
- **`.is-disabled`** (Ghost trails on a photo, a finder during recording): the switch is dimmed and `__note` shows the reason. A Go Live link inside it uses `.btn--link`.

### H.3 Download progress rows and errors
| Class | Look |
|---|---|
| `.lab-row__progress` | Two-line block under the description: `progress.meter-progress` and `p.lab-row__progress-text` ("Downloading the person finder… 2.1 of 6.2 MB", 13 px `--text-2`, tabular numbers). It reserves its height while `.is-busy`, and the `__controls` stay hidden until ready |
| `progress.meter-progress` | `appearance: none`, 6 px tall, radius 3 px, `--fill-strong` track, `--accent` bar. Indeterminate (no `value` yet) uses the `.progress` stripe animation, which is static and full width under reduced motion. A determinate value updates under reduced motion too |
| `.lab-row__error` | Uses the banner warning colours (`--warn-bg` / `--warn-text` / 1 px `--warn-edge`, 7.8:1 light / 11:1 dark): opaque, radius 10 px, 8 × 12 px padding, 13 px / 600. It starts with a CSS "!" disc (not colour alone). "Open Repair" inside it is a `.btn--link` that inherits `--warn-text` |
| `.lab-size` | "(6.2 MB download, first time only)" at the end of `__desc`, with no extra style apart from `white-space: nowrap` so the size never splits across lines |

### H.4 "Simplified" tag and the 2-badge limit on the stage
- **`.lab-tag`**:
  - 11 px / 700, uppercase letter-spacing 0.02em, 2 × 6 px padding, pill shape.
  - `--fill-strong` background with `--text` text: 8.6:1 light, 6.6:1 dark (worst glass).
  - It sits in the row head's `tag` column and never wraps.
  - Its column is `auto`, so showing the tag only makes the label column narrower; the row height stays the same because the name truncates with an ellipsis.
- **Stage badges.** "At most 2 messages on the preview at once" (flows §7.16).
  - Markup: `div.stage-badges` (`aria-hidden="true"`, because the live region already announces these messages) > `div.stage-badge`.
  - It sits top-left in Studio `.stage` and in `.live__stage`, under the top bar, and is safe-area aware.
  - Badges stack in a column with an 8 px gap. **The DOM order is the priority order** (X-ray > No person > No face > recording note), and CSS hides `.stage-badge:nth-child(n+3)` as a backstop. app.js should still render no more than 2.
  - `.stage-badge`:
    - `--badge-bg` with `backdrop-filter: blur(12px)`, `#f5f5f7` text, 13 px / 600, `max-width: min(320px, 100% - 24px)`, allowed to wrap to 2 lines, radius 12 px, 6 × 10 px padding.
    - Never above the Compare grip: the stage-badge layer has `z-index: 1` and the wipe has `z-index: 2`.
  - **`.stage-badge--xray`** ("X-ray: Edges", `span.stage-badge__view` for the view name) has a `button.stage-badge__close` (✕, `.icon-close`, accessible name "Turn off X-ray"). The button is 28 px visually, but its hit area is 44 × 44 through a transparent `::before`.
    - Because this badge has a button, it is the one exception to `aria-hidden`: it is rendered as a separate `div.stage-badge.stage-badge--xray` before the hidden group, without `aria-hidden`.
  - `.stage-badge__muted`: "(not recorded)" at 500 weight.
  - No entrance motion; badges fade over 150 ms, which is kept under reduced motion.
  - The Studio stage gains `position: relative` badges inside `.stage` only. They never cover the Compare tags, which sit on the **right**-hand "Result" side and the top-left "Original" side, so when Compare is on, badges move under the "Original" tag (`.stage.is-comparing .stage-badges { top: 52px }`).

### H.5 Compare (split-wipe)
```
.stage / .live__stage
└─ div.wipe  [hidden]                         position:absolute; inset:0; z-index:2;  --wipe: 50%
   ├─ span.wipe__line                         left: var(--wipe); 2 px --wipe-line + 1 px dark outlines; full height
   ├─ span.wipe__tag.wipe__tag--original      "Original", top-left  (aria-hidden)
   ├─ span.wipe__tag.wipe__tag--result        "Result",   top-right (aria-hidden)
   └─ input.wipe__handle[type=range]          min 0 max 100 step 1 value 50; covers the stage; aria-label "Compare: original on the left"
```
- **Value:** the share of the width that shows the original. app.js sets `--wipe` on `.wipe` with `style.setProperty` (CSP-safe CSSOM, as for `counter-set`). The canvas compositing is done by `wipe.js`; CSS only draws the line, the grip and the tags.
- **The handle input:**
  - transparent track filling the whole stage (`width/height: 100%`, `margin: 0`), so **tapping anywhere** jumps the curtain there (native range behaviour);
  - `cursor: ew-resize`;
  - `touch-action: pan-y`, so vertical page scrolling still works in the Studio.
- **Grip (the range thumb):**
  - **44 × 44 px** white disc (`--wipe-line`) with a 2 px `#1d1d1f` ring and the shadow `0 2px 8px rgb(0 0 0 / 0.45)`. A black ring next to a white disc is visible on any picture: at least 3:1 against either black or white.
  - Inside it, an original "◀▶" grip glyph drawn with two CSS triangles in `#1d1d1f` (16.8:1 on white). The thumb is vertically centred.
  - The input's track spans the full stage width, so the thumb's centre lines up with `--wipe` only if the thumb's half-width is accounted for: `wipe.js` maps value → x using `(width − 44) · v + 22`, and the line uses the same formula through `--wipe-x` in px. *(The engineer should use `--wipe-x`, not a percentage.)*
- **Focus-visible:**
  - `outline: none` on the input (an outline would box the whole stage).
  - The thumb gets `box-shadow: 0 0 0 3px var(--focus-halo), 0 0 0 6px var(--focus)`, which is ≥ 3:1 around a white disc in both themes, because the halo separates them.
  - Repeated for `::-webkit-slider-thumb` and `::-moz-range-thumb`.
- **Hover:** the grip scales to 1.06. **Active:** 0.96. Both are removed under reduced motion.
- **`.wipe__tag`:**
  - `--badge-bg`, `#f5f5f7`, 12 px / 600, radius pill, 4 × 10 px padding, 12 px in from the stage corners (plus safe-area insets in Live);
  - fixed corners, never following the line;
  - while `--wipe` is below 12 % or above 88 %, the tag on the covered side is hidden (`.wipe.is-edge-left/right`), so it doesn't sit on the wrong image.
- **The Compare button** (`button.compare-toggle[aria-pressed]`, `span.icon-compare` + `span.compare-toggle__text`):
  - In the Studio, `.btn` in the action row. In Live, a dark-glass 44 px pill in the top bar (grid area `compare`).
  - Pressed state = solid `--bg-solid` + 2 px `--text` border, like Sound.
  - Below 360 px wide, `__text` is visually hidden (accessible name unchanged), so the top bar fits.
- **`.icon-compare`:** a square split by a vertical line, with the left half filled. Original CSS.
- **Reduced motion:** the line has no transition at all (it jumps). Normally it has no transition either, because it follows the pointer; the 150 ms ease applies only to keyboard Page/Home/End jumps.

### H.6 X-ray view
- `.stage-badge--xray` is the visible label (H.4). Its view control in the Lab row is `fieldset.segmented.xray-view` (2 options: Edges · Brightness), full width of the row's controls.
- When X-ray is on, the stage frame becomes `.stage.is-xray` / `.live__stage.is-xray`: an inset `0 0 0 2px rgb(94 176 255 / 0.9)` edge on the stage (decorative; the badge carries the meaning), so a screenshot never looks like the real result. The edge is not drawn into the canvas.

### H.7 Draft group swatches (`.chip__swatch--<id>`, CSS only, fixed colours)
| id | Preview |
|---|---|
| `blueprint` | Prussian blue `#1c3f7a` → `#153062`, a faint white 6 px drafting grid (`repeating-linear-gradient` ×2 at 0.18 alpha), and two crisp white strokes: a diagonal line plus a circle outline (radial gradient ring) |
| `linework` | White paper, one thick black outer rectangle edge (an inset 3 px border drawn with a gradient) and two thin 1 px inner contour lines |
| `crosshatch` | Off-white `#f7f5ef`, with hatching that gets denser towards the bottom-right: 45° lines everywhere and 135° lines added on the lower half (two `repeating-linear-gradient`s, the second masked with a `linear-gradient` stop) |
| `stipple` | Paper `#faf8f2`, two `radial-gradient` dot grids offset by half a cell (3 px and 5 px cells), dots `#1d1d1f` fading out towards the top-left (dense = dark) |

- **Group switch with 4 segments** (Sketch · Y2K · Retro · Draft), no scrolling:
  - `#style-group` gets `.segmented--4`. Each option is `flex: 1 1 0; min-width: 0`, the label padding drops to 6 px, and the font is 14 px.
  - Below a 340 px container (`style-controls` / the Live sheet) the font is 13 px with 4 px padding.
  - Width check: at 375 px, the Live sheet content is 327 px − 12 = 315 px, so ≈ 78 px each. "Sketch" + checkmark is ≈ 60 px + 12 px padding = 72 px: it fits. At 320 px, ≈ 65 px each and "Sketch" at 13 px + checkmark is ≈ 57 + 8 = 65 px: it just fits.
  - The checkmark (the non-colour cue) is kept at every width.
- The Studio chip grid with 4 Draft chips: 2 rows of 3. The stacked-layout reservation for 6 chips (2 rows) already covers it, so there is no height change.

### H.8 Person / Background edit switch and side cues
| Class | Look |
|---|---|
| `div.edit-side` | Wrapper above the tray (Studio: first item in `#layer-slot`; Live: grid area `edit`, directly above `bar`). Flex row: `span.edit-side__label` ("Edit:", 13 px / 600 `--text-2`, `aria-hidden` because the legend says it) + `fieldset.segmented.edit-side__switch` (legend "Edit filters for", visually hidden). In Live the wrapper is a dark-glass pill (like `.capture-mode`). **Stacked Studio layout:** while Person & background is off, the wrapper is `visibility: hidden` but keeps its 50 px (same reasoning as F-02), so turning the feature on never moves the canvas. In Live it occupies its own row only while on; the rows below are bottom-anchored, so only the empty camera area shrinks |
| `.icon-region--person` / `.icon-region--background` | Original 16 px CSS icons: **person** = a circle head plus a rounded-shoulders shape; **background** = two triangles (mountains) plus a small sun dot. Used in the switch labels (before the text) and on the pills |
| `.layer-bar[data-side="person"]` / `[data-side="background"]` | The tray gets a 1.5 px `--region-edge` border (inside the glass in Live; around the tray list in the Studio). **Person** = solid edge, **Background** = dashed edge, so the two sides differ by shape as well as by the visible switch state and the legend |
| `span.layer-pill__region` | `aria-hidden` region icon inside `.layer-pill__select`. Live pill: absolutely positioned top-right (8 px), so the 148 × 98 pill doesn't change size. Studio pill: before the name, a 16 px column; the name truncates instead of the row growing |
| Region dim | Drawn on the canvas by app.js (it needs the mask), not CSS: the other region at 60 % for 1 s, fading out with opacity. Under reduced motion it is fine as specified (opacity only) |
| Polaroid on the Person side | Its chip uses the existing `.is-in-use` look with `.chip__tag` text "Background only" (Wren's hint stays the description). It doesn't change the chip size |

### H.9 Face sparkle kind chips
- **`fieldset.kind-chips`** (legend "Sparkle kind", visually hidden): a grid with `repeat(4, minmax(0, 1fr))`, dropping to 2 columns below a 300 px container. Gap 8 px.
- **Chip markup:** `div.kind-chip > input[type=radio] + label`, holding `span.kind-chip__icon.kind-chip__icon--{starburst|pixel|frame|spotlight}` + `span.kind-chip__name`. The same radio-over-label pattern as `.chip`, with the same states: checked = `--bg-solid` + 2 px `--text` border + ✓ badge + bold; focus ring; disabled.
- **Size:** at least 72 px tall, with a 28 px icon tile on `#1d1d1f` (fixed dark, so the sparkles read). Names are 13 px and may wrap to 2 lines ("Pixel hearts", "Chrome frame"); every chip reserves 2 lines, so heights stay equal.
- **Icons:** original CSS only.
  - `starburst`: a 4-point star from two rotated thin diamonds, `#fff6c2`;
  - `pixel`: an 8-bit heart from a 5 × 4 box-shadow pixel grid, `#ff5fa2`;
  - `frame`: a rounded rectangle ring with a chrome gradient border (`#e5e5ea` → `#8e8e93` → `#ffffff`);
  - `spotlight`: a radial white glow fading to the dark tile.
- **Visible hint:** `p.kind-chips__hint` (like `#style-hint`: one line, `aria-hidden`; the radios carry `aria-describedby` hints).

### H.10 Colour palette, hex, copy, and "Looks that match"
```
fieldset.segmented.palette-from          Photo · Result
ul.palette  (aria-label "Main colours")  5 rows, largest share first
└─ li > button.palette__swatch           grid: [chip 32px] [hex 1fr] [copy icon 20px]; [share bar spanning]
     ├─ span.palette__chip               32×32, radius 8, background: var(--c) set via CSSOM; edge var(--swatch-edge)
     ├─ span.palette__hex                "#E8A33C" 15 px / 600, ui-monospace stack, --text
     ├─ span.icon-copy                   original CSS: two offset rounded squares
     └─ span.palette__share              4 px bar, --fill-strong track, --text fill at width var(--share)
section.looks  h4.looks__heading "Looks that match"
└─ ul.looks__list > li > button.look-card
     ├─ span.look-card__preview          36×36, 3 vertical stripes var(--c1) var(--c2) var(--c3) (CSSOM)
     ├─ span.look-card__name             15 px / 600
     └─ span.look-card__hint             13 px --text-2 ("Digicam + Glow · Warm, glowing snapshot")
```
- **`.palette__swatch`:**
  - full-width 52 px rows on a `--fill` tile, radius 12 px, gap 6 px;
  - hover = border `--chip-edge-hover` (the background never changes, for contrast, as with the chips);
  - pressed 0.98;
  - focus ring.
- **The hex is always visible text**, so colour alone never carries meaning: `--text` on `--fill`, 9.1 / 7.3:1.
- **The share bar** fill is `--text`, not the swatch colour, so it reads in both themes. The percentage is in the accessible name only.
- **`.palette__hex.is-selectable`** (clipboard refused):
  - `user-select: all`, `tabindex="0"`, a dotted 1 px `--text` underline;
  - the button becomes a plain row so the hex text can be selected;
  - focus ring on the hex.
- **Live refresh:** colours change in place with no transition and no reflow, because all row sizes are fixed. While a swatch has focus, app.js freezes it.
- **`.look-card`:**
  - a 3-item list, each card at least 60 px tall, grid `[preview 36px] [text 1fr]`, `--fill` tile, radius 12 px;
  - pressed / focus / hover as for the palette rows;
  - the preview stripes have `--swatch-edge`;
  - in the Live sheet, cards are a horizontal strip only if the sheet is wide; otherwise they stack.
- **Detail sheet** (S5): a compact `ul.palette.palette--inline` with 5 chips in a row, each 44 × 44 with the hex below at 12 px. It wraps to 3 + 2 on narrow screens.

### H.11 Recipes list, import and the S9 confirm dialog
| Class | Look |
|---|---|
| `form.recipe-save` | Inline row: `.text-input` (flex 1) + `.btn.btn--primary` "Save". It wraps to 2 lines below 320 px. The error `p.field__error` (`role="alert"`) uses `--warn-text` on `--warn-bg`, like `.lab-row__error` |
| `ul.recipe-list` > `li.recipe-row` | Grid `[text 1fr] [Use auto] [More 44px]`, minimum 56 px, rows separated by `--separator`. `span.recipe-row__name` (15 px / 600, ellipsis) + `span.recipe-row__meta` (13 px `--text-2`: "VHS + Glow · 2 effects") |
| `button.recipe-row__use` | `.btn` (44 px). Accessible name "Use recipe {name}" |
| `button.recipe-row__more` | 44 × 44 `.btn--plain` with `span.icon-more` (three CSS dots), `aria-haspopup="menu"`, `aria-expanded` |
| `div.menu[popover]` | **Opaque** `--bg-solid` (not glass: it opens over the Lab sheet, which is already the second glass layer), radius 14 px, `--shadow-2`, 6 px padding, min-width 200 px, positioned by app.js next to More (the anchor may be unsupported). Items `button.menu__item` are 44 px, 15 px, left-aligned, with an icon slot. **`.menu__item--destructive`** (Delete) uses `--danger-text` (6.2 / 6.0:1 on opaque only) plus a CSS trash icon, so it isn't colour alone. Reduced motion: no scale-in, opacity only |
| `p.recipe-empty` | 13 px `--text-2`, 12 px vertical padding |
| `div.recipe-import` | Row of two `.btn`s ("Open Recipe File", "Paste Recipe"), which wrap. `textarea.text-area.recipe-paste` (min 120 px, monospace 13 px, resize vertical, same edge and focus as `.text-input`) + `.btn` "Use", shown when Paste is pressed |
| `dialog.alert.glass.recipe-confirm` (S9, `role="alertdialog"`) | Width 400 px; on phones `calc(100vw − 32px)`. **Text is left-aligned in this alert** (it is a summary, not a sentence). Body: `p.recipe-confirm__name` (17 px / 700, `overflow-wrap: anywhere`), `dl.recipe-confirm__summary` (`dt` hidden labels; `dd` "Filters: …" / "Effects: …", 15 px `--text`), `p.recipe-confirm__note` (13 px `--text-2`), `p.recipe-confirm__download` (13 px / 600, with a CSS download glyph), `p.recipe-confirm__error` (`role="alert"`, `--warn-*` box, replaces the summary). Footer: **Not Now** (`.btn`, gets focus) and **Use Recipe** (`.btn--primary`); stretched 50/50 on phones. In the error state the footer shows only **Close** |

### H.12 Boomerang & Speed in the review sheet (S2b) and video detail (S5)
```
dialog.clip-review
└─ … video, info line …
   button.disclosure.vfx__toggle[aria-expanded]   "Boomerang & Speed" + chevron, full width, 44 px
   section.vfx [hidden]                            --fill tile, radius 16, 16 px padding, grid gap 12
     h3.vfx__heading "Make a new clip"             13 px uppercase label style
     div.lab-row (switch row, reused)             Boomerang + helper
     fieldset.segmented.vfx__speed                 0.5× · 1× · 2× (full width, tabular nums)
     p.field__help.vfx__speed-help [hidden]        "Changing speed removes the sound."
     button.btn.btn--primary.btn--block.vfx__make  Make Clip (aria-disabled → 45 %)
     div.vfx__progress [hidden]                    progress.meter-progress + p (tabular "40 %") + .btn "Cancel"
     p.vfx__hint                                    13 px --text-2
     p.vfx__error role=alert [hidden]               --warn-* box
   button.btn.btn--link.vfx__back [hidden]         "Back to original"
   p.note.vfx__unsupported [hidden]
```
- **While making:** `.clip-review.is-making` dims the player and footer buttons to 45 % (they are `aria-disabled`). `.vfx__progress` replaces the Make Clip button in the same slot, which has a fixed 44 px row, so nothing jumps.
- **The review sheet footer** keeps the safe-area bottom padding. On phones the sheet scrolls (`max-height: calc(100dvh − 32px)`), and the player is capped at 40dvh when the group is open, so the buttons stay reachable.

### H.13 Live and Studio layout changes (Wave H)
**Live, phone (≤ 860 px and not short-landscape).** The grid areas replace §12c:
```
"exit   compare  .        sound   flip"     ← top bar: Sound moves here in Video mode (flows §7.16)
"status status   status   status  status"   ← .live__status + .rec-timer share this row (inline-flex, centred, wrap)
"badges badges   badges   badges  badges"   ← .stage-badges column, left-aligned (max 2)
".      .        .        .       ."        ← 1fr: camera
"sheet  sheet    sheet    sheet   sheet"    ← picker strip (+ adjust panel when open)
"edit   edit     edit     edit    edit"     ← Person/Background switch (only while on)
"bar    bar      bar      bar     bar"      ← layer tray
"mode   mode     mode     mode    mode"     ← Photo / Video
"adjust adjust   shutter  lab     lab"      ← bottom row: Adjust · Shutter · Lab (3 items)
```
- **Columns:** `minmax(44px, auto) auto 1fr auto minmax(44px, auto)`.
- **Top bar width check:**
  - at 375 px: Exit 96 + Compare 108 + Sound 44 + Flip 44 + 3 gaps × 8 = 316 ≤ 351 px;
  - at 320 px: Compare drops its text (44), so 96 + 44 + 44 + 44 + 24 = 252 ≤ 296 px.
- **Bottom row:** `#live-adjust` (moved out of `.live__sheet` into grid area `adjust`) and `.lab-button` (area `lab`) are 44 px dark-glass pills, vertically centred on the 76 px shutter.
- **Wide (> 860 px) and short landscape:** the right column holds sheet → adjust panel → `.lab-section`, scrolling. The bottom row is `mode · shutter · .` and Sound returns beside the shutter. The Lab button and the Adjust toggle are hidden.
- **Studio action row:** Compare replaces Hold to Compare (same slot, `.btn`).

### H.14 Contrast summary (new pairs, worst case)
| Pair | Ratio | Need |
|---|---|---|
| Stage badge / wipe tag text on `--badge-bg` over white | 8.1 | 4.5 |
| Wipe grip: black ring vs white picture / white disc vs black picture | 16.8 / 21 | 3.0 |
| Wipe line: white line vs black, dark outline vs white | 21 / ≥ 4.6 | 3.0 |
| Switch on-track vs glass | 4.3 L / 3.4 D | 3.0 |
| Switch off-edge vs glass | 6.8 L / 5.7 D | 3.0 |
| Simplified tag text | 8.6 L / 6.6 D | 4.5 |
| Region edge vs glass | 4.6 L / 4.7 D | 3.0 |
| Hex / look / recipe text on `--fill` | 9.1 L / 7.3 D | 4.5 |
| Warning text in errors | 7.8 L / 11 D | 4.5 |
| Destructive menu item (opaque) | 6.2 L / 6.0 D | 4.5 |

### H.15 Fallbacks for Wave H
- **No backdrop-filter:** `--badge-bg` becomes `rgb(28 28 30 / 0.92)`; the Lab sheet uses `--bg-solid`.
- **Reduced transparency:** badges, wipe tags and the Lab sheet become solid (`#1c1c1e` for the badges, `--bg-solid` for the sheet); the Lab backdrop has no blur (it has none anyway).
- **Reduced motion:**
  - no wipe slide;
  - no switch thumb slide (the thumb jumps; opacity only);
  - no grip scale;
  - progress bars static, menu without scale-in, badges and controls appear with opacity only;
  - Living grain and Ghost trails show Wren's helper lines (copy, not CSS).
- **Forced colours:**
  - the switch track gets a `ButtonText` border, and the on-track is `Highlight` with the glyph kept;
  - the wipe line and grip use `CanvasText` / `Canvas` with `forced-color-adjust: none` on `.wipe__line` so it stays visible over the image;
  - badges get a `CanvasText` border;
  - the palette chips and look previews keep their colours (`forced-color-adjust: none`, `aria-hidden`), and the hex text carries the meaning;
  - the region edge becomes `CanvasText`, solid for Person and dashed for Background.

### H.16 Exact class list for web-platform-engineer
`lab-button` `lab-button--active` `lab-button__text` `lab-button__count` `icon-flask` · `lab-sheet` `lab-sheet__header` `lab-section` `lab-section__toggle` `lab-section__body` · `lab__group` `lab__heading` `lab__rows` · `lab-row` (`.is-on` `.is-disabled` `.is-busy` `.has-error`) `lab-row__head` `lab-row__name` `lab-row__disclosure` `lab-row__desc` `lab-row__note` `lab-row__controls` `lab-row__progress` `lab-row__progress-text` `lab-row__error` `lab-size` · `switch` · `lab-tag` `lab-tag--simplified` · `meter-progress` · `stage-badges` `stage-badge` `stage-badge--xray` `stage-badge__view` `stage-badge__close` `stage-badge__muted` · `wipe` (`.is-edge-left` `.is-edge-right`, `--wipe`, `--wipe-x`) `wipe__line` `wipe__tag` `wipe__tag--original` `wipe__tag--result` `wipe__handle` · `compare-toggle` `compare-toggle__text` `icon-compare` · `stage.is-comparing` `.is-xray` · `xray-view` · `segmented--4` · `chip__swatch--blueprint` `--linework` `--crosshatch` `--stipple` · `edit-side` `edit-side__label` `edit-side__switch` `icon-region--person` `icon-region--background` `layer-bar[data-side]` `layer-pill__region` · `kind-chips` `kind-chip` `kind-chip__icon` `kind-chip__icon--starburst|pixel|frame|spotlight` `kind-chip__name` `kind-chips__hint` · `palette-from` `palette` `palette--inline` `palette__swatch` `palette__chip` `palette__hex` (`.is-selectable`) `palette__share` `icon-copy` · `looks` `looks__heading` `looks__list` `look-card` `look-card__preview` `look-card__name` `look-card__hint` · `recipe-save` `field__error` `recipe-list` `recipe-row` `recipe-row__name` `recipe-row__meta` `recipe-row__use` `recipe-row__more` `icon-more` `menu` `menu__item` `menu__item--destructive` `recipe-empty` `recipe-import` `recipe-paste` `text-area` `recipe-confirm` `recipe-confirm__name` `recipe-confirm__summary` `recipe-confirm__note` `recipe-confirm__download` `recipe-confirm__error` · `disclosure` `vfx__toggle` `vfx` `vfx__heading` `vfx__speed` `vfx__speed-help` `vfx__make` `vfx__progress` `vfx__hint` `vfx__error` `vfx__back` `vfx__unsupported` `clip-review.is-making`.

Custom properties set by app.js through CSSOM (`el.style.setProperty`, CSP-safe): `--wipe`, `--wipe-x`, `--c` (palette chip), `--share`, `--c1/--c2/--c3` (look preview).

### H.17 CP3 implementation notes (where `src/styles.css` §12e differs from the text above)
- **Badge accessibility:** `.stage-badges` itself is **not** `aria-hidden`. Each plain badge carries `aria-hidden="true"`, and the X-ray badge (which has a button) does not. All badges live in the one container, so the 2-badge backstop (`:nth-child(n+3)`) covers them all. This replaces the "separate div" wording in H.4.
- **Badge position in Live:** badges are absolutely positioned inside `.live__stage` (z 0, under the overlays), **not a grid row**. Their top sits below the top bar and the status row. The H.13 diagram's `badges` row is dropped.
- **Wipe grip glyph:** two vertical bars, `#1d1d1f` on white (16.8:1), drawn with gradients on the range thumb. This replaces "◀▶" because a thumb pseudo-element can't hold triangles cleanly.
- **Live phone grid** (also the fix for **BUG G-02**):
  - 5 columns, `auto auto 1fr auto auto`.
  - Rows: top bar · status · timer · camera (`minmax(0, 1fr)`) · sheet (**`minmax(0, auto)`**) · edit · bar · mode · bottom.
  - The sheet only gets the height that is really left, and scrolls inside. It can no longer grow over Exit Live or above the viewport. Its cap is 100 % of its row with Adjust open, otherwise `min(100%, max(30dvh, 216px))`.
  - An empty `.live__status` collapses to 0 px but stays in the accessibility tree.
  - The shutter and Photo/Video span every camera column, so they stay centred even though the top-bar columns are uneven. Adjust and Lab share the shutter's row, at the left and right.
- **Wide and short-landscape Live (O-G1):**
  - The sheet column spans the **full height**, from the top bar to the bottom, with `contain: size`, so it never stretches rows.
  - Photo/Video sits in the shutter row, at the left.
  - In short landscape (≤ 520 px tall), each slider field is one row: label and value on the left, slider on the right. Helper lines become visually hidden but are still read through `aria-describedby`. Chips are 24 px swatches.
  - Estimate: picker plus Strength, Detail and Contrast fit in about 366 px with no scrolling at 844 × 390. A style with a mode toggle (Ink, Digicam) still scrolls about 50 px.
- **BUG G-03** (stray space in the pill name) is not fixed in CSS. Chrome adds a space between block-level grid items when it builds the accessible name, and grid items are always blockified, whatever `display` they are given. Markup fix proposed to web-platform-engineer: put `.layer-pill__pos` **inside** `.layer-pill__name`.

## 6. Fallbacks (mandatory)
- `@supports not (backdrop-filter)` → glass at 0.92 alpha (light `#fff`, dark `#1c1c1e`), sheets fully opaque.
- `prefers-reduced-transparency: reduce` → all glass becomes `--bg-solid`, backdrop blur removed, background blobs removed.
- `prefers-reduced-motion: reduce` → animations cut to 1 ms; only opacity transitions (120 ms); the progress bar and skeletons are static; there is no press scale.
- `forced-colors: active` → system colours, visible borders on every surface, Highlight focus ring. Chips: 1 px `CanvasText` border, checked = 3 px `Highlight` border (the checkmark badge stays), swatches keep their colours.
- Chips under reduced motion: no press scale, no swatch lift, no fade-in. Under reduced transparency nothing changes (chips are already opaque fills on the panel, which itself turns solid).
- **Wave G:**
  - **No backdrop-filter support:** Live overlays use `rgb(28 28 30 / 0.92)` and card badges 75 % black.
  - **Reduced transparency:** every Live overlay becomes `--bg-solid` (`#1c1c1e`), and card badges become 85 % black, with no blur.
  - **Reduced motion:** no Live fade-in, no pill fade-in, a static record dot, no press scale (the shutter uses opacity instead), and the stop square swaps instantly.
  - **Forced colours:**
    - Every overlay and badge gets a `CanvasText` border; selected pills and Sound on get a 3 px `Highlight` border.
    - The camera stage keeps its colours.
    - The shutter is drawn in `Canvas`/`ButtonText`, so record (disc) and stop (square) still differ by shape.

## 7. Not verified here
Rendering in a real browser (blur quality, Safari `-webkit-backdrop-filter`, forced-colours) was not checked in this environment. The contrast numbers above are computed by hand with the WCAG 2 formula, not measured from screenshots. The Wave F swatches and chip grid were not rendered in a browser here; QA should screenshot all 15 swatches in light and dark.

Wave G styles were also not rendered here. In particular, these still need checking in a browser:
- the `:has()` hover rule on pills
- `cqw` placement of `.card__duration`
- `env(safe-area-inset-*)` on a notched phone
- the shutter morph in Safari
