# Flows, states and copy — LensLab Studio

Display name: **LensLab Studio** (renamed from "Sketch Studio" in Wave F at Allison's request). Code names stay: IndexedDB database `sketch-studio`, repo `cai2840c-cv-final`.

Owner: Wren (ux-designer-apple-hig). Inputs: skills `hig-interaction-design`, `accessibility`, `hang-recovery`, `storage-quota-persistence`, `sketch-style-algorithms`, `camera-canvas-input`, `browser-performance`; contracts `docs/handoffs/F-contract.md` (15 styles in 3 groups) and `docs/handoffs/G-contract.md` (filter layers, Live camera).
Consumers: Sable (`visual-spec.md`, `styles.css`), web-platform-engineer (`index.html`, `src/app.js`, `src/camera.js`, `src/style-catalog.js`).

The image leads; controls recede. Each screen has **one primary action**. Every action answers within 100 ms (a pressed state, progress or a toast).

**Words on screen.**
- A **filter** is one look (Pencil, VHS…). The user stacks up to **3 filters**. On screen we say "filter", never "layer" or "stack" (those stay in code). Exception: the accessible pill name says "filter 1 of 2" so screen-reader users know the order.
- Results are **sketches** when every filter is from the Sketch group ("Pencil sketch"); otherwise **photos** ("VHS photo", "Pencil + VHS photo"). When text must cover both, say **"your gallery"**, **"preview"** or **"sketches and photos"**.
- Never "Wasm", "IndexedDB", "worker", "LUT", "fps" or "frame rate" on screen.

## 1. Screen inventory

| # | Screen / surface | Element | Primary action | Secondary |
|---|---|---|---|---|
| S0 | Launch (engine loading) | Inline status in the Start screen, not a blocking overlay | — (Choose Photo / Go Live disabled until ready) | Reload (on failure), Repair |
| S1 | Start (no photo yet) | Main view "Studio", empty state | **Choose Photo** | Go Live |
| S2 | Live camera | Full-screen view `#live` (rest of the page `inert`) | **Shutter** (Take Photo) | Exit Live, Flip Camera, filter tray, Add Filter, Adjust |
| S2a | Add a filter | `<dialog>` sheet over S2 or S3 | (tap a style) | Close |
| S2b | Video review | `<dialog>` sheet over S2 (camera keeps running behind) | **Save to Gallery** | Download, Discard, Boomerang & speed (Wave H, §7.12) |
| S8 | Lab (Wave H) | Side-panel section (wide) / `<dialog>` half sheet (phone), over S2 or S3 | — (independent feature switches) | Living grain, X-ray, Ghost trails, Person & background, Face sparkle, Palette, Recipes |
| S9 | Use this recipe? (Wave H) | `<dialog>` alert | **Not Now** (default focus, safe) | Use Recipe |
| S3 | Studio (photo loaded) | Main view "Studio" | **Save to Gallery** | Filter tray, group switch, style chips, Strength + two sliders, mode toggle, Hold to Compare, Go Live, New Photo |
| S4 | Gallery | Main view "Gallery" | (open an item) | Export all |
| S5 | Detail | `<dialog>` sheet | **Download** | Compare, Rename, Edit Again, Delete |
| S6 | Repair | `<dialog>` sheet | — (list of independent tools) | Restart engine, Request persistent storage, Export gallery, Reset app data, DevTools help |
| S7 | Confirm reset | `<dialog>` alert | **Cancel** (default, safe) | Delete Everything (destructive) |
| — | Toast | Polite live region, bottom centre | Optional action button (Undo, Open Repair) | — |
| — | Banner | Top of main view, persists until resolved | Optional action (Reload) | — |

Top toolbar (always visible except in S2 Live): app name "LensLab Studio" · segmented control **Studio | Gallery** · **Repair** button (wrench icon + text label).

**Wave G change:** the old Camera sheet (Take Photo → Capture) is **retired**. **Go Live** replaces it everywhere. Live already does everything the sheet did: the shutter saves the raw frame as the original, and the filters are applied in the Studio. Keeping two camera paths would mean two sets of permission states for the same job. (Open question in `docs/handoffs/G-wren.md`.)

### 1.1 Studio control panel (S3), top to bottom
1. **Filter tray** `.layer-tray` — 1–3 filter pills plus **Add Filter** (§2.10).
2. **Group switch** `#style-group` — segmented control **Sketch · Y2K · Retro**.
3. **Style chips** `#style-picker` — the group's styles. Tapping a chip **changes the selected filter** to that style.
4. **Style hint** `#style-hint`.
5. **Selected-filter controls** (§2.11): **Strength**, then Slider 1 and Slider 2 (per-style labels), then the mode toggle if the style has one, then **Reset**.
6. **Hold to Compare** · **Save to Gallery** (primary) · **Go Live** · New Photo.

### 1.2 Live view (S2), portrait phone, top to bottom
```
┌─────────────────────────────────────────┐
│ [✕ Exit Live]     status line   [Flip]  │  top glass bar
│                                         │
│        full-bleed live preview          │  canvas (video element hidden)
│   ("Preview is simplified for speed")   │  small note, only when slow
│                                         │
├─────────────────────────────────────────┤
│ Adjust panel (collapsed by default):    │  Strength, Slider 1, Slider 2, mode
├─────────────────────────────────────────┤
│ Sketch · Y2K · Retro                    │  group switch
│ [chip][chip][chip][chip] →  (scrolls)   │  one-row chip strip
├─────────────────────────────────────────┤
│ (1 VHS 100%) (2 Glow 70%) [+ Add Filter]│  filter tray
│            Photo · Video                │  capture switch (§2.12)
│     [Adjust]      ( ◉ )     [Sound ○]   │  shutter row (Sound only in Video)
└─────────────────────────────────────────┘
While recording, the top bar shows ● 00:12 in the centre (timer), replacing the status line.
```
- Wide screens (≥ 900 px wide or landscape): the stage sits on the left; group switch, chips, tray and the Adjust panel sit in a right-hand side panel that is always open; the shutter floats bottom-centre over the stage.
- At most two glass layers overlap the preview (bottom panel + Adjust). The preview is never covered by more than ~45 % of its height on phones. The Adjust panel scrolls internally beyond that.

## 2. Core flow

```
Launch ─► S1 Start ──Choose Photo──► (file picker) ──► S3 Studio
                 └─Go Live──► S2 Live ──Shutter──► S3 Studio (photo + same filters)
                                     └─Exit Live──► back where you came from
S3 Studio: set filters (tray, chips, Add Filter) ─► Strength + sliders (live, debounced) ─► Save to Gallery
          ─► toast "Saved to Gallery" [View] ─► S4 Gallery (newest first)
S3 Studio ─Go Live──► S2 Live (same filters) ─► Shutter replaces the Studio photo / Exit keeps it
S2 Live ─Video─► Record ─► Stop (or 60 s) ─► S2b Review ─► Save to Gallery | Download | Discard (+Undo) ─► back to Live
S4 Gallery ─► tap card ─► S5 Detail ─► Download | Rename | Edit Again (back to S3 with all filters) | Delete (+Undo)
Toolbar Repair ─► S6 Repair ─► Reset app data ─► S7 Confirm
```

**One shared set of filters.** The Studio and Live use the same filters. Changes made in Live are still there in the Studio, and the other way round. The last set is remembered in settings and restored on the next visit.

### 2.1 First visit (OpenCV loading)
1. The page renders at once; the engine loads in the worker.
2. S1 shows the status line **"Getting the image engine ready…"** with an indeterminate progress bar (animated stripe; static under reduced motion) and the size hint "(about 3.5 MB, first visit only)".
3. Choose Photo and Go Live stay visible but disabled (`aria-disabled`, explained by the status line, which is the `aria-describedby` of both buttons).
4. Ready → status changes to **"Ready. Choose a photo or go live."**, buttons enable, polite announcement.
5. 30 s timeout or load error → status **"The image engine didn't load. Check your connection and reload the page."** with **Reload** and **Repair** buttons.

### 2.2 Upload
1. Choose Photo opens the native picker (`accept="image/*"`). Drag-and-drop onto S1 also works.
2. Decoding → S3 appears with the photo and status "Preparing photo…". The current filters are applied.
3. Large photo (> 2048 px) → silently downscaled; the info line under the canvas shows "2048 × 1536 (resized from 4032 × 3024)".
4. Not an image / undecodable → toast (error): **"That file isn't a photo we can open. Try a JPEG or PNG."** Stay where you were.

### 2.3 Live camera (S2)

**Entry points.**
- **Go Live** on S1 (secondary, next to Choose Photo).
- **Go Live** in the Studio action row.
- Go Live is disabled while the engine loads. If `navigator.mediaDevices` is missing, Go Live still opens S2, which shows the insecure-page message, so the user learns why.

**Opening.**
1. Pressing Go Live shows S2 immediately. The rest of the page becomes `inert`, and the toolbar is hidden.
2. Focus moves to the S2 heading (visually hidden `<h2 tabindex="-1">` "Live camera").
3. Request the camera: front camera by default (`facingMode: 'user'`), no audio.
4. While waiting, the stage shows **"Allow camera access to see filters live."** with **Exit Live**. We never wait forever on the browser prompt; Exit Live always works.
5. Granted → **"Starting camera…"** until the first processed frame appears. Then the status line clears and a polite announcement says **"Camera on. Filters: VHS, Glow."**

**Permission and device states** (the stage shows the message centred, with buttons below; the tray and picker stay usable so the user can still set filters):

| State | Message | Buttons |
|---|---|---|
| Waiting for permission | Allow camera access to see filters live. | Exit Live |
| Denied (`NotAllowedError`, `SecurityError`) | Camera is blocked. Use Choose Photo, or allow the camera in site settings. | Choose Photo Instead · Try Again · Exit Live |
| No camera (`NotFoundError`, `OverconstrainedError`) | No camera was found. Use Choose Photo instead. | Choose Photo Instead · Exit Live |
| In use (`NotReadableError`, `AbortError`) | The camera is busy in another app. Close it and try again. | Try Again · Exit Live |
| Insecure page (no `mediaDevices`) | The camera needs a secure (https) page. Use Choose Photo instead. | Choose Photo Instead · Exit Live |
| Camera stopped unexpectedly (track `ended`) | The camera stopped. Tap Resume to try again. | Resume · Exit Live |
| Page hidden then shown again | Camera paused while you were away. | Resume · Exit Live |

- **Choose Photo Instead** exits Live (stops the tracks) and opens the file picker.
- **Try Again** and **Resume** request the camera again.
- When the page is hidden (`visibilitychange`), **stop all tracks** so the camera light goes off. Don't keep filming in the background.

**Flip camera.**
- `.live__flip` (icon + visible text "Flip"; accessible name **"Flip camera"**) appears only when more than one camera is found. Count them with `enumerateDevices()` after permission is granted.
- Pressing it stops the current tracks, requests the other camera, then keeps the filters. Announce **"Using back camera."** / **"Using front camera."**, or **"Switched camera."** if the direction is unknown.
- While switching, the last frame stays on screen with the status "Switching camera…". The stage must not flash black.

**Mirroring.**
- The front camera preview is **mirrored on screen**, like a mirror. The back camera is not.
- The **captured photo is never mirrored**, so text reads correctly. This matches the system camera apps; we add no setting.
- Filters that put marks in fixed places (Digicam date stamp, VHS tracking band, Polaroid frame) are drawn on the unmirrored frame. **The preview then mirrors the whole processed frame**, so the date stamp shows reversed in the preview. That is the honest preview of a mirror. (Alternative for web-platform-engineer if Allison dislikes it: process the mirrored frame for preview only. That breaks "what you see is what you save" for stamp position, so I don't recommend it.)

**Shutter.**
- `.shutter`: a big round button, 72 × 72 px, visible label hidden, accessible name **"Take photo"**. Space/Enter activates it when focused.
- There is no global hotkey, because Space must keep working on sliders and buttons.
- Flow:
  1. Shutter → white flash (opacity only, 120 ms; under reduced motion a 1-frame dim instead) and a polite announcement **"Photo taken."**
  2. Capture the **current camera frame at full resolution** (long edge ≤ 2048 px, unmirrored).
  3. Stop all tracks, then leave Live.
  4. The Studio opens with this photo as the original and the same filters, showing "Preparing photo…" until the full render is done.
  5. Then announce **"Photo ready. Save it to your gallery."** and move focus to **Save to Gallery**.
- Nothing is saved automatically. The user can still change filters in the Studio.
- If the user came from the Studio with a photo, the shutter **replaces** that photo. It wasn't saved, but the camera is the user's explicit new choice, so no confirmation is needed. That photo can't be got back.
- Shutter is disabled (`aria-disabled`) until the first frame shows.

**Exit Live.**
- `.live__exit` (✕ icon + visible text "Exit Live"; accessible name "Exit Live"). **Esc** also exits, unless a sheet (S2a) is open, in which case Esc closes the sheet first.
- Exit stops all tracks and returns to where the user came from: S1 if there was no photo, otherwise S3 with the previous photo and the (possibly changed) filters.
- Focus returns to the Go Live button that opened Live. Announce **"Camera off."**

**Live preview loop and slow devices.**
- Live processes small frames (≈ 480 px long edge), with one frame in flight at a time. Frames that arrive while it is busy are dropped (contract §3).
- **Slow note:** if the preview updates fewer than ~8 times a second for 3 s in a row, show the small glass note **"Preview is simplified for speed."** with a second line **"Your photo will be full quality."**
  - Hide the note after 5 s at ~10 or more updates a second. The two thresholds stop it flickering.
  - Announce it politely **once per Live session**.
  - Show no numbers.
- **A frame takes too long** (4 s watchdog, engine message `liveTimeout`): the worker restarts once and the loop resumes. The status line shows **"The preview got stuck, so it restarted."** for 3 s. No dialog.
- **A filter fails on one frame** (engine message `liveFail`): the status line shows **"A filter hit a problem. Still trying…"** until a frame succeeds. No dialog.
- **Invalid filter set** (engine message `badStack`, e.g. more than 3): the UI should never send one. If it happens, the status line (Live) or toast (Studio) says **"These filters can't be combined. Remove one and try again."**
- **Repeated failure** (a second timeout or error within 30 s): stop the loop, keep the camera running, and show **"Live preview stopped. Try fewer filters, then tap Resume."** with **Resume**. The filters stay as they are.
- Under these conditions the shutter still works. The final render goes through the normal 15 s path in the Studio.
- No "Preview updated" announcements in Live: it changes many times a second.

### 2.4 Choose a style for the selected filter (group switch + chip grid)

**Model (changed in Wave G).** The chips always act on the **selected filter**: tapping a chip changes that filter's style at once. With one filter this is the one-at-a-time mode ("swap instantly"). With 2–3 filters it changes only the selected one. Adding a new filter is a separate, explicit action (**Add Filter**, §2.10).

**Group switch (`#style-group`)** — *revised from Wave F.* The group switch now only **shows** a group's chips; it doesn't change any filter.
- Why: in Wave F, switching group picked a style. With stacked filters, that would silently replace a filter the user built, and in Live it would change the picture just because the user wanted to look around.
- Native radios `name="style-group"`, values `sketch | y2k | retro`, labels **Sketch · Y2K · Retro**. Legend (visually hidden): "Style group".
- Arrow keys move and select a group, which changes the visible chips only. Focus stays on the group switch. No extra announcement: the screen reader already reads "Y2K, radio button, 2 of 3".
- When a filter pill is selected (§2.10), the group switch jumps to that filter's group, so its chip shows as checked.
- If the selected filter's style isn't in the shown group, no chip is checked. That is fine for native radios: Tab then lands on the first chip.
- Selected segment: checkmark + heavier weight, not colour alone (Sable).

**Chip grid / strip (`#style-picker`)**
- `<fieldset>` with a visually hidden `<legend>`: **"Style for {Label}"**, e.g. "Style for VHS". It changes when the selected filter changes.
- Native radios `name="style"`. Tab enters on the checked chip (or the first chip); arrow keys move **and apply** in catalog order, wrapping. Rapid arrowing is safe (latest render wins). Each chip's hint is read through `aria-describedby="hint-<id>"`.
- **Styles already used by another filter are unavailable.** The chip gets `aria-disabled="true"` and stays focusable and visible, dimmed, with a small "In use" tag. Its hint becomes **"Already one of your filters"**.
  - Arrowing onto it doesn't apply it; pressing it announces **"VHS is already one of your filters."**
  - Why no duplicates: each style keeps one set of slider values (§2.5), so two VHS filters would fight over them. Two copies of a style also add little that Strength can't.
  - Native radios skip `disabled` inputs, which would hide the reason, so use `aria-disabled` and block the change in JS.
- Choosing **Polaroid** for a filter that isn't on top: the filter changes to Polaroid **and moves to the top**. Announce and show the status line: **"Polaroid moved to the top. Its frame always goes on top."**
- Choosing a non-Polaroid style for the top filter while Polaroid… cannot happen (the top filter *is* Polaroid in that case; changing it to another style is allowed and removes the frame).
- Layout:
  - **Studio:** grid, 3 columns (2 on narrow screens). The canvas must not move when the grid changes height.
  - **Live, phone:** **one horizontally scrolling row** to save height. The checked chip is scrolled into view (`scrollIntoView({inline:'nearest'})`, no smooth scrolling under reduced motion).
- Swatch decorative (`aria-hidden`). Selected chip: checkmark + heavier weight + ring. Hit target ≥ 44 × 44 px.
- **Hints:** the visible `#style-hint` line shows the selected filter's hint, with `aria-hidden="true"` because the radio's description already reads it. In Live the hint line is hidden to save space; the radio descriptions still give it to screen readers.

**Mode toggle (`#style-mode`)** — inside the selected-filter controls (§2.11); shown only when the selected filter's style has modes.

| Style | Legend (visually hidden) | Options (first = default) | Helper line under the toggle |
|---|---|---|---|
| Ink | Ink style | **Lines** · **Fill** | Lines: "Clean outlines only" · Fill: "Solid dark areas" |
| Digicam | Date stamp | **Date stamp** · **No stamp** | Date stamp: "Adds an orange date in the corner" · No stamp: "No date on the photo" |

### 2.5 Slider memory (per style) and Strength (per filter)

**Style sliders: each style remembers its values; a style you haven't touched starts at 50 / 50** (Wave F decision, unchanged).
- Carrying values across styles makes no sense (Detail 80 would become Blockiness 80).
- Resetting on every switch throws away the user's tuning.
- Because a style can be used by only one filter at a time, "per style" and "per filter" are the same thing for the two sliders and the mode.

**Strength belongs to the filter slot, not the style.**
- A new filter starts at **100 %**.
- Changing a filter's style (chip) **keeps its Strength**. The user set it on purpose for that position, and an instant swap should only change the look.
- Strength 0 % = the filter has no visible effect (and costs no work).

Suggested settings (web-platform-engineer decides names): `stack = [{style, strength}, …]` bottom→top, plus Wave F's `styleParams[id] = {detail, contrast, mode}`. Missing entries mean 50 / 50, the first mode and 100 %.

**Edit Again** restores the saved filters, writes each filter's params into its style's slot, and selects the top filter.

### 2.6 Save
1. Save to Gallery → button shows "Saving…" and is disabled; the full-size render (≤ 2048 px) of all filters runs in the worker.
2. Default title passed to `saveSketch` (contract G §6):
   - one filter: **`{Label} {noun}`**, e.g. "VHS photo", "Pencil sketch" (unchanged from Wave F);
   - 2–3 filters: **`{Label 1} + {Label 2}[ + {Label 3}] {noun}, {D Mon YYYY}`**, labels in the order applied (first = bottom), e.g. **"VHS + Glow photo, 5 Dec 2026"**.
   - `{noun}` = "sketch" if every filter is from the Sketch group, otherwise "photo" ("Pencil + Charcoal sketch", "Pencil + VHS photo").
3. Success → toast **"Saved to Gallery"** with **View**. After the first save, ask for persistent storage once.
4. Storage full → toast (error, 8 s) **"Storage is full. Delete or export some items from your gallery."** with **Open Repair**.
5. Engine timeout → **"That took too long, so we restarted the engine. Try a smaller photo or fewer filters."**
6. Other failure → **"Couldn't save this {noun}. Please try again."**
7. Controls stay enabled while saving; the save uses the filters captured when Save was pressed.

### 2.7 Gallery
- Grid of cards (thumb + title + "{Labels} {noun} · {date}"), newest first, 24 per page, **Show More**.
- First-run note: **"Your gallery is stored only in this browser."**
- Empty: **"Your sketches and photos will appear here."** + gallery note + **Go to Studio**.
- Loading: skeleton cards, "Loading your gallery…". Error: **"Couldn't open your gallery."** + **Open Repair**.
- Card accessible name: **"{Labels} {noun}, saved {D Mon YYYY}: {title}"**. If the title is still the default, drop the repeat: "VHS + Glow photo, saved 5 Dec 2026". `{Labels}` = labels joined with " + ". Thumb `alt=""`.
- Items saved before Wave G have no `layers`; treat them as one filter at 100 % (`style`, `params`). An unknown style id shows "Saved image" and hides Edit Again.

### 2.8 Open / delete (S5)
- Sheet title = item title.
- Subtitle:
  - one filter, as Wave F: "Digicam photo · Grain 60 · Glow 40 · Date stamp · 5 Dec 2026";
  - 2–3 filters: **"VHS 100 % + Glow 70 % · 5 Dec 2026"**. Per-filter slider values are left out for length; they come back with Edit Again.
- **Hold to Compare**, **Download** (`<title>.png`), **Rename** as before.
- **Edit Again** restores all filters (§2.5), closes the sheet, and focuses the **top filter's pill** in the Studio tray.
- **Delete** → toast **"{Noun} deleted"** + **Undo** (6 s). Focus moves to the next card, else the previous one, else **Go to Studio**.

### 2.9 Repair panel (S6)
1. **Image engine** — status, OpenCV version, last render time. **Restart Engine** → "Engine restarted."
2. **Storage** — "Using 12.4 MB of 2,048 MB". Persistence line (granted / not granted, §4.1) + **Protect My Gallery**. **Delete Oldest 10** (confirm: "Delete the 10 oldest items?" / Cancel / Delete).
3. **Export Gallery** — downloads `lenslab-studio-export-YYYY-MM-DD.zip` (originals, results, `sketches.json`; the database stays `sketch-studio`). Progress "Exporting 3 of 12…".
4. **Reset App Data** → S7: "Delete your whole gallery and settings?" / "This removes everything LensLab Studio stored in this browser. Export first if you want to keep your sketches and photos." / **Cancel** (default focus) · **Delete Everything**.
5. **Still stuck?** — Chrome DevTools steps (Application → Storage → Clear site data) and the README recovery link.

### 2.10 Filter tray (S2 Live and S3 Studio)

**Structure.** `.layer-tray` is an `<ol>` with an accessible name **"Filters"** (`aria-label`). The filters are listed in the order applied: **item 1 (left) is applied first; the last one is on top.** Each `<li class="layer-pill">` holds:
- **Select button** (the pill body):
  - visible: a small order number, then `.layer-pill__name` "VHS", then `.layer-pill__strength` "70 %";
  - accessible name: **"VHS, filter 1 of 2, strength 70 percent"**;
  - the selected pill has `aria-current="true"` and `.is-selected` (ring + checkmark + heavier weight, not colour alone).
- `.layer-pill__actions`, **shown only on the selected pill**:
  - **Move down** (◀, accessible name **"Move VHS down"**): toward filter 1 (applied earlier);
  - **Move up** (▶, accessible name **"Move VHS up"**): toward the top;
  - **Remove** (✕, accessible name **"Remove VHS"**).
  - Why only on the selected pill: three pills × four 44 px targets don't fit a 375 px phone. Selecting first costs one tap and keeps the tray calm.
- `.layer-add` **Add Filter** pill (＋ icon + visible text "Add Filter") at the end.

Order words: "up" = toward the top of the stack (applied later), "down" = toward filter 1. These match the accessible names in contract G §5. Visually the tray is horizontal, so the icons point right (up) and left (down). The order numbers on the pills make the direction clear.

**Select.**
- Tap or press a pill's select button to make it the selected filter. Its controls (§2.11) and the chip grid's group update; the preview doesn't change.
- No announcement is needed beyond the button itself. Exception: when the selected filter changes because of another action (add, remove), announce it (lines below).

**Swap vs add.**
- **Swap** = tap a chip in the picker (§2.4). It always changes the selected filter. One filter + tapping chips = one-at-a-time mode; that is the default experience.
- **Add** = **Add Filter** opens the S2a sheet, which shows the same group switch + chip grid with the title **"Add a filter"**.
  - Tapping a chip adds that style as a new filter **on top** at 100 %, selects it, closes the sheet and focuses the new pill.
  - Announce **"Glow added. 2 of 3 filters."**
  - In the sheet, styles already in use are marked as in §2.4.
  - Esc / Close returns focus to Add Filter with no change.
- **Adding below Polaroid:** if Polaroid is on top, the new filter goes **just under Polaroid**. Announce and show the status line **"Glow added under Polaroid. Polaroid always stays on top."**

**Limit (3).**
- With 3 filters, **Add Filter** stays visible and focusable but gets `aria-disabled="true"` and a dimmed look. Its description (`aria-describedby`) is **"Up to 3 filters."**
- Pressing it does nothing except show the status line and announce **"You can use up to 3 filters. Remove one to add another."**
- Don't hide the button: a missing button gives no reason.

**Reorder.**
- Move up/down swaps the selected filter with its neighbour. Only valid moves are offered: no "Move down" on filter 1, no "Move up" on the top filter, no "Move up" on the filter just under Polaroid, and no move buttons on Polaroid.
- After a move, the moved filter stays selected and **keeps focus on the same action button**. If that button is no longer offered (it reached the end), focus goes to the other move button, or to the pill's select button if there's none.
- Announce **"VHS moved up. Order: Glow, VHS."** (or "moved down"; the order is listed from filter 1 to the top).

**Remove.**
- **Remove** is offered only when there are 2 or more filters. There is always at least one filter (contract G §1). To see the plain photo, use Strength 0 % or Hold to Compare.
- After removal:
  - the pill disappears;
  - the filter that took its place becomes selected and gets focus (the next one, else the previous one);
  - a toast shows **"Glow removed"** with **Undo** (6 s). Undo puts it back in the same place with the same Strength.
  - The toast text is announced by the polite live region.

**Polaroid only on top (contract G §2).** The UI never lets Polaroid end up anywhere else:
| Action | Result | Message (status line + polite) |
|---|---|---|
| Add Polaroid | Added on top | — |
| Add another filter while Polaroid is on top | Inserted just under Polaroid | "Glow added under Polaroid. Polaroid always stays on top." |
| Change a lower filter to Polaroid (chip) | That filter becomes Polaroid and moves to the top | "Polaroid moved to the top. Its frame always goes on top." |
| Try to move Polaroid down / another filter above it | Not offered (no button) | — |
- Strength on Polaroid fades only the photo inside the frame; the white frame always shows in full (helper line, §4.4).

**Motion.** Pills enter and leave with a 180 ms fade and slide. Under reduced motion they appear and disappear with no animation ("no animated tray", contract G §5).

### 2.11 Selected-filter controls (Studio panel; Live "Adjust" panel)

- Wrapped in a `<fieldset>` with a visible small heading/legend **"{Label} settings"**, e.g. "VHS settings". It updates when another filter is selected.
- Order (contract G §5):
  1. **Strength**: `<input type="range">` 0–100, step 1, default 100. Visible label **"Strength"**, value shown as "70 %".
     - `aria-valuetext` **"{Label} strength {value} percent"**, e.g. "Glow strength 70 percent".
     - Helper: **"How much of this filter shows"**; for Polaroid: **"The white frame always shows in full"**.
  2. **Slider 1**, 3. **Slider 2**: per-style labels and helpers (§4.3), 0–100, default 50. `aria-valuetext` **"{Slider label} {value} of 100"**.
  3. **Mode toggle** (Ink, Digicam) if any.
  4. **Reset** (accessible name **"Reset {Label} settings"**): Strength back to 100 %, sliders to 50 / 50; mode unchanged.
- Keyboard on every slider: arrows ±1, Page Up/Down ±10, Home/End.
- Rendering:
  - **Studio:** 120 ms debounce, latest wins, and the "Updating…" chip after 300 ms.
  - **Live:** no debounce; the next camera frame simply uses the new values.
- **Live "Adjust" panel:**
  - On phones it is collapsed by default to keep the preview large.
  - Toggle button **"Adjust"** (`aria-expanded`, `aria-controls`). Opening moves no focus; Tab continues into the panel.
  - The panel remembers open/closed for the session.
  - On wide screens it is always open and the Adjust button is hidden.
- Compare in Studio shows the original photo with no filters.

### 2.12 Video in Live (contract G §8)

**Photo / Video switch.**
- A segmented control `name="capture-mode"` sits just above the shutter, with options **Photo** (default) · **Video**. Its legend is visually hidden: "Capture".
- Arrow keys move and select. Switching changes only the shutter button and shows or hides Sound; the preview doesn't change.
- Every time Live opens it starts in **Photo**, so nobody records by surprise.
- **Unsupported browser** (no `MediaRecorder`, no `canvas.captureStream`, or no supported type): the Video option isn't rendered. In its place, a single line of small text under the shutter says **"Video recording isn't available in this browser. Photos still work."** No dialog.

**Shutter in Video mode.**
| State | Look | Accessible name | Notes |
|---|---|---|---|
| Ready | Red filled circle inside the ring | "Start recording" | `aria-disabled` until the first frame shows, and while the microphone is still being asked for |
| Recording | Red rounded square (stop) | "Stop recording" | Timer and dot visible |
| Finishing | Spinner-free dim state, 0.2–1 s | "Stop recording" (`aria-disabled`) | Status "Finishing video…" |

**Timer.**
- `.live__timer` in the top bar shows a red dot plus **mm:ss** ("00:12"), counting up.
- The dot pulses at 1 Hz; under reduced motion it stays solid.
- `role="timer"` with `aria-label="Recording time"`. It is **not** announced every second.
- At 50 s the timer turns amber with a "Ends at 01:00" caption, and one polite announcement says **"10 seconds left."**

**What is recorded.**
- The filtered preview exactly as seen, **unmirrored**, at preview size and smoothness. Changing filters, strengths, sliders or modes while recording is **allowed and shows in the video**.
- The tray, chip strip, Adjust panel and Add a filter sheet all stay usable.
- **Locked while recording** (`aria-disabled`, with the description "Not available while recording"):
  - **Photo/Video switch**;
  - **Flip** (the stream would break);
  - **Sound** (a track can't be added in the middle of a recording).

**Start and stop.**
1. **Start:** pressing Record starts recording immediately. Announce **"Recording started."** Focus stays on the shutter, which now reads "Stop recording".
2. **Stop:** pressing Stop (or Space/Enter on the focused shutter) finishes the file. Announce **"Recording stopped, 12 seconds."** Open S2b.
   - The orchestrator's example said "Recording stopped, 0:12". I spell out the seconds because screen readers read "0:12" as "zero twelve" or as a time of day.
3. **60 s limit:** at 01:00 it stops by itself, shows the toast **"Recording stopped at the 1-minute limit."** (announced) and opens S2b.
4. **Too short** (under 1 s): nothing is kept. Toast **"That video was too short to keep. Try again."**
5. **Exit Live or Esc while recording:** stop first, keep the clip and open S2b. Exit only happens after the review is closed. We never silently throw away a recording.
6. **Page hidden while recording:** stop recording, stop the tracks and keep the clip. When the page is shown again, S2b opens with the clip, behind it the "Camera paused" state.
7. **Live preview stops during recording** (repeated filter failure): stop recording and open S2b with whatever was recorded. The S2b info line adds "Recording stopped early because the preview stopped."
8. **Recorder error:**
   - if data was recorded, open S2b with the line **"Recording stopped because of a problem. Here's what was saved."**
   - if not, show the toast (error) **"Couldn't record a video. Try again, or take a photo."**

**Sound toggle (`.live__sound`).**
- Shown only in Video mode, next to the shutter.
- Native `<input type="checkbox" role="switch">` with the visible label **"Sound"** and a microphone icon (slashed when off). Screen readers say "Sound, switch, off".
- **Off by default every time Live opens.** We don't remember it, for privacy.
- Turning it on asks for the microphone **straight away**, not at Record time, so starting a recording is never delayed by a prompt.

| Mic state | Switch | Message (status line, polite unless noted) | Record button |
|---|---|---|---|
| Waiting for permission | On (pending) | Allow microphone access to record sound. | `aria-disabled` until answered; switching Sound off cancels the wait |
| Granted | On | — ; announce "Sound on." | Enabled |
| Denied (`NotAllowedError`) | Back to off | Microphone is blocked, so videos will be silent. Allow it in site settings to record sound. (`role="alert"`) | Enabled |
| No microphone (`NotFoundError`) | Back to off | No microphone was found, so videos will be silent. (`role="alert"`) | Enabled |
| Busy (`NotReadableError`) | Back to off | The microphone is busy in another app, so videos will be silent. (`role="alert"`) | Enabled |
| Turned off | Off | announce "Sound off." | Enabled |

- The microphone track stops when Sound is turned off, on Exit Live, and when the page is hidden. The microphone is never played back live (no echo).

**Review sheet (S2b).**
- `<dialog>` titled **"Your video"**. Focus moves to the title (`tabindex="-1"`), and Tab goes to the player.
- `<video controls playsinline>` showing the clip, with the first frame as the poster. **No autoplay**, so there's no surprise sound and it works with reduced motion.
- Info line: **"0:12 · About 3.1 MB · VHS + Glow · Sound"** (or "· No sound").
- Buttons:
  1. **Save to Gallery** (primary).
  2. **Download** (secondary): the file `<title>.mp4` or `.webm` (the title is the default title, §2.6).
  3. **Discard** (destructive text).
- **Save:**
  1. Before saving, check `navigator.storage.estimate()`.
  2. Fits → the button reads "Saving…" while saving. On success: toast **"Saved to Gallery"** with **View**, the sheet closes and focus returns to Record.
  3. **Won't fit** (checked first, or `QuotaExceededError` while saving): Save is set to `aria-disabled` and the sheet shows **"There isn't enough space to save this video in your gallery. Download it to keep it."** Download becomes the primary button and gets focus. The text is announced with `role="alert"`.
  4. Other failure → **"Couldn't save this video. Download it to keep a copy."**
- **Download:** toast **"Video downloaded"**. The sheet stays open, so the user can also save. **Discard** now reads **"Close"**, because a copy is already kept.
- **Discard / Esc:** the sheet closes and the clip is dropped. Toast **"Video discarded"** with **Undo** (6 s), which reopens S2b with the same clip. After that, the clip's object URL is revoked.
- While S2b is open, the live preview keeps running dimmed behind the sheet, and recording can't start. On close, focus returns to the Record button.

**Title and noun.**
- Videos always use the noun **"video"**, even with only Sketch filters.
- Title, following the same rule as photos (§2.6):
  - one filter: **"VHS video"**;
  - 2–3 filters: **"VHS + Glow video, 5 Dec 2026"** (contract G §8).

**Gallery: video cards and detail.**
- **Card:** the thumb (first frame) shows a play badge (▶ icon + duration "0:12", bottom-left, on a dark pill so it is readable on any thumb).
  - Accessible name: **"VHS + Glow video, 12 seconds, saved 5 Dec 2026"** (+ ": {title}" if renamed).
- **Detail (S5) for a video:**
  - a `<video controls playsinline>` player with no autoplay, in place of the image;
  - subtitle **"VHS 100 % + Glow 70 % · 0:12 · 5 Dec 2026"**;
  - **Download** (primary, original file type), **Rename** and **Delete**;
  - **Hold to Compare** and **Edit Again** are hidden (contract G §8);
  - Delete toast: **"Video deleted"** + Undo.
- **Export** includes the video files with the right extension (indexeddb-expert).

## 3. Required states per screen

| Screen | Empty | Loading | Error | Permission denied |
|---|---|---|---|---|
| S0/S1 Start | Hero (§4.1) + Choose Photo / Go Live | "Getting the image engine ready…" + progress | "The image engine didn't load. Check your connection and reload the page." + Reload, Repair | n/a (camera handled in S2) |
| S2 Live | No camera: "No camera was found. Use Choose Photo instead." | "Allow camera access to see filters live." → "Starting camera…" → "Switching camera…" | In use: "The camera is busy in another app. Close it and try again." · Stopped: "The camera stopped. Tap Resume to try again." · Preview: "The preview got stuck, so it restarted." / "A filter hit a problem. Still trying…" / "Live preview stopped. Try fewer filters, then tap Resume." · Slow: "Preview is simplified for speed." | "Camera is blocked. Use Choose Photo, or allow the camera in site settings." |
| S2 Live, Video | Unsupported: "Video recording isn't available in this browser. Photos still work." | "Allow microphone access to record sound." · "Finishing video…" | "Couldn't record a video. Try again, or take a photo." · too short / 1-minute limit toasts | Mic denied: "Microphone is blocked, so videos will be silent. Allow it in site settings to record sound." |
| S2a Add a filter | (never empty: 15 styles; in-use ones marked) | n/a | Limit reached is handled before opening (button is `aria-disabled`) | n/a |
| S2b Video review | n/a (only opens with a clip) | "Saving…" | Won't fit: "There isn't enough space to save this video in your gallery. Download it to keep it." · "Couldn't save this video. Download it to keep a copy." | n/a |
| S3 Studio | Falls back to S1 when there is no photo | "Preparing photo…", "Updating…" chip, "Saving…" | "Couldn't update the preview. Try again or restart the engine in Repair." · Timeout copy | Persistence refused: informational only, in Repair |
| S4 Gallery | "Your sketches and photos will appear here." | Skeleton + "Loading your gallery…" | "Couldn't open your gallery." + Open Repair; DB blocked banner | "This browser isn't letting LensLab Studio save anything (private window or storage turned off)." |
| S5 Detail | "This item is no longer in your gallery." | "Opening…" | "Couldn't open this item." | n/a |
| S6 Repair | "Storage details aren't available in this browser." | "Checking storage…" | Each tool reports its own error inline | Persistence not-granted copy |

### Cross-cutting banners
| Trigger | Banner copy | Action |
|---|---|---|
| IndexedDB upgrade `blocked` | "Close other LensLab Studio tabs to finish updating." | — (clears itself when unblocked) |
| `versionchange` (another tab upgraded) | "LensLab Studio was updated in another tab. Reload this tab to keep going." | Reload |
| `VersionError` (this tab is old) | "A newer version of LensLab Studio is open in this browser. Reload to update." | Reload |
| Engine failed twice | "The image engine stopped. Restart it in Repair or reload the page." | Open Repair |

## 4. Copy deck (single source for UI strings)

### 4.1 General

| Key | Text |
|---|---|
| app.name | LensLab Studio |
| meta.title (`<title>`) | LensLab Studio — sketches, Y2K and retro photo looks |
| meta.description | LensLab Studio turns photos into pencil, ink or charcoal sketches, or gives them Y2K and retro looks like VHS, Polaroid and 8-bit, even live on your camera. Runs in your browser; nothing is uploaded. |
| nav.studio / nav.gallery / nav.repair | Studio / Gallery / Repair |
| start.title | Turn a photo into a sketch, or send it back in time. |
| start.subtitle | Pencil, ink and charcoal sketches, plus Y2K and retro photo looks. Try them live on your camera. Made on your device. Nothing is uploaded. |
| btn.choose | Choose Photo |
| btn.goLive | Go Live |
| btn.save | Save to Gallery |
| btn.saving | Saving… |
| btn.newPhoto | New Photo |
| btn.compare | Compare (Wave H: replaces "Hold to Compare", see §7.5) |
| btn.chooseInstead | Choose Photo Instead |
| btn.tryAgain / btn.resume | Try Again / Resume |
| group.legend (visually hidden) | Style group |
| group.sketch / y2k / retro | Sketch / Y2K / Retro |
| picker.legend (visually hidden) | Style for {Label} |
| picker.inUseTag | In use |
| picker.inUseHint | Already one of your filters |
| slider.valuetext | {Slider label} {value} of 100 |
| ink.lines / ink.fill | Lines / Fill |
| digicam.stamp / digicam.clean | Date stamp / No stamp |
| engine.loading | Getting the image engine ready… |
| engine.ready | Ready. Choose a photo or go live. |
| engine.failed | The image engine didn't load. Check your connection and reload the page. |
| engine.timeout | That took too long, so we restarted the engine. Try a smaller photo or fewer filters. |
| render.updated (screen reader only, Studio only) | Preview updated |
| render.fail | Couldn't update the preview. Try again or restart the engine in Repair. |
| save.ok | Saved to Gallery |
| save.quota | Storage is full. Delete or export some items from your gallery. |
| save.fail | Couldn't save this {noun}. Please try again. |
| gallery.empty | Your sketches and photos will appear here. |
| gallery.note | Your gallery is stored only in this browser. |
| gallery.unknownStyle | Saved image |
| delete.toast / undo | {Noun} deleted / Undo |
| persist.yes | Your gallery is protected from automatic cleanup. |
| persist.no | Your browser may clear this gallery if space runs low. Export to keep copies. |

`{noun}` is lower case mid-sentence ("VHS photo"), `{Noun}` is capitalised at the start ("Photo deleted"). `{Labels}` = filter labels in applied order joined with " + ".

### 4.2 Style hints (≤ 4 words; `hint` field in `src/style-catalog.js`)

| id | Label | Hint |
|---|---|---|
| `pencil` | Pencil | Soft graphite shading |
| `ink` | Ink | Clean pen outlines |
| `charcoal` | Charcoal | Smudgy, bold strokes |
| `digicam` | Digicam | 2003 point-and-shoot |
| `flash` | Flash | On-camera party flash |
| `webcam` | Webcam | Blocky early webcam |
| `glow` | Glow | Dreamy pink haze |
| `glitch` | Glitch | Split-colour screen glitch |
| `crossprocess` | Cross-process | Wild film colours |
| `polaroid` | Polaroid | Faded instant print |
| `sepia` | Sepia | Antique brown photo |
| `vhs` | VHS | Fuzzy home video |
| `pixel` | 8-bit | Retro game pixels |
| `halftone` | Comic dots | Pop-art comic print |
| `noir` | Noir | Moody black and white |

### 4.3 Slider helper lines (shown under each slider label; "higher = more")

| id | Slider 1 → helper | Slider 2 → helper |
|---|---|---|
| `pencil` | Detail → More lines and finer texture | Contrast → Darker lines, whiter paper |
| `ink` | Detail → More lines, smaller details | Contrast → Darker lines, whiter paper |
| `charcoal` | Detail → More strokes and texture | Contrast → Darker strokes, lighter paper |
| `digicam` | Grain → More colour speckle | Glow → Brighter, softer highlights |
| `flash` | Vignette → Darker edges | Punch → Stronger colour and contrast |
| `webcam` | Blockiness → Bigger, rougher pixels | Wash-out → Paler colours, greyer blacks |
| `glow` | Softness → Dreamier blur | Glow → Stronger pink haze |
| `glitch` | Shift → Wider colour split | Scan lines → Stronger lines |
| `crossprocess` | Shift → Stronger colour cast | Contrast → Punchier light and shade |
| `polaroid` | Fade → More washed out | Warmth → More golden |
| `sepia` | Age → More dust and scratches | Tone → Deeper brown |
| `vhs` | Noise → More tape static | Bleed → More colour smear |
| `pixel` | Pixel size → Bigger pixels | Posterize → Fewer colours |
| `halftone` | Dot size → Bigger dots | Ink → Darker, bolder print |
| `noir` | Grain → More film grain | Contrast → Deeper blacks, brighter whites |

### 4.4 Filters, Strength and Live (Wave G)

Placeholders: `{Label}` style label, `{n}` count/position, `{total}` filter count, `{order}` labels from filter 1 to top joined with ", ".

| Key | Visible text | Accessible name / announcement |
|---|---|---|
| tray.label | (none; visual order numbers) | `aria-label` "Filters" |
| pill.select | `{n}` · {Label} · {value} % | "{Label}, filter {n} of {total}, strength {value} percent" (+ `aria-current="true"` when selected) |
| pill.moveDown | ◀ (icon) | "Move {Label} down" |
| pill.moveUp | ▶ (icon) | "Move {Label} up" |
| pill.remove | ✕ (icon) | "Remove {Label}" |
| tray.add | ＋ Add Filter | "Add Filter"; at limit also `aria-disabled="true"` + description "Up to 3 filters." |
| addSheet.title | Add a filter | dialog `aria-labelledby` → title |
| addSheet.close | Close | "Close" |
| controls.legend | {Label} settings | same |
| strength.label | Strength | — |
| strength.value | {value} % | `aria-valuetext` "{Label} strength {value} percent" |
| strength.helper | How much of this filter shows | — |
| strength.helper.polaroid | The white frame always shows in full | — |
| controls.reset | Reset | "Reset {Label} settings" |
| live.heading (visually hidden) | Live camera | `<h2>` focused on entry |
| live.exit | ✕ Exit Live | "Exit Live" |
| live.flip | Flip | "Flip camera" |
| live.shutter | (icon only) | "Take photo" |
| live.adjust | Adjust | "Adjust" + `aria-expanded` |
| announce.added | — | "{Label} added. {total} of 3 filters." |
| announce.addedUnderPolaroid | Glow added under Polaroid. Polaroid always stays on top. | same (status line + polite) |
| announce.polaroidTop | Polaroid moved to the top. Its frame always goes on top. | same |
| announce.limit | You can use up to 3 filters. Remove one to add another. | same |
| announce.inUse | — | "{Label} is already one of your filters." |
| announce.moved | — | "{Label} moved up. Order: {order}." / "{Label} moved down. Order: {order}." |
| toast.removed | {Label} removed · Undo | toast text is announced politely |
| announce.cameraOn | — | "Camera on. Filters: {order}." |
| announce.cameraOff | — | "Camera off." |
| announce.flip | — | "Using front camera." / "Using back camera." / "Switched camera." |
| announce.shutter | — | "Photo taken." |
| announce.photoReady | — | "Photo ready. Save it to your gallery." |
| live.waiting | Allow camera access to see filters live. | same (status, polite) |
| live.starting | Starting camera… | same |
| live.switching | Switching camera… | same |
| live.denied | Camera is blocked. Use Choose Photo, or allow the camera in site settings. | `role="alert"` |
| live.noCamera | No camera was found. Use Choose Photo instead. | `role="alert"` |
| live.busy | The camera is busy in another app. Close it and try again. | `role="alert"` |
| live.insecure | The camera needs a secure (https) page. Use Choose Photo instead. | `role="alert"` |
| live.ended | The camera stopped. Tap Resume to try again. | `role="alert"` |
| live.paused | Camera paused while you were away. | polite |
| live.slow | Preview is simplified for speed. / Your photo will be full quality. | polite, once per Live session |
| live.restarted (engine `liveTimeout`) | The preview got stuck, so it restarted. | polite |
| live.filterFail (engine `liveFail`) | A filter hit a problem. Still trying… | polite (once until a frame succeeds) |
| stack.invalid (engine `badStack`) | These filters can't be combined. Remove one and try again. | `role="alert"` |
| live.stopped | Live preview stopped. Try fewer filters, then tap Resume. | `role="alert"` |
| save.title.one | {Label} {noun} | e.g. "VHS photo" |
| save.title.many | {Labels} {noun}, {D Mon YYYY} | e.g. "VHS + Glow photo, 5 Dec 2026" |
| gallery.cardName | — | "{Labels} {noun}, saved {D Mon YYYY}: {title}" (drop ": {title}" when it is the default title) |
| detail.subtitle.many | {Label} {s} % + {Label} {s} % · {D Mon YYYY} | e.g. "VHS 100 % + Glow 70 % · 5 Dec 2026" |

### 4.5 Video (Wave G §8)

`{mm:ss}` = timer format "00:12". `{m:ss}` = duration format "0:12" (cards, info lines). `{secs}` = spoken duration ("12 seconds", "1 minute").

| Key | Visible text | Accessible name / announcement |
|---|---|---|
| capture.legend (visually hidden) | Capture | fieldset legend |
| capture.photo / capture.video | Photo / Video | radio labels |
| capture.unsupported | Video recording isn't available in this browser. Photos still work. | plain text |
| shutter.photo | (icon) | "Take photo" |
| shutter.record | (red circle) | "Start recording" |
| shutter.stop | (red square) | "Stop recording" |
| locked.whileRecording | (dimmed) | description "Not available while recording" |
| rec.timer | ● {mm:ss} | `role="timer"`, `aria-label` "Recording time" (not announced each second) |
| rec.endsCaption | Ends at 01:00 | — (shown from 50 s) |
| rec.started | — | "Recording started." |
| rec.stopped | — | "Recording stopped, {secs}." |
| rec.tenLeft | — | "10 seconds left." |
| rec.finishing | Finishing video… | polite |
| rec.limit | Recording stopped at the 1-minute limit. | toast (announced) |
| rec.tooShort | That video was too short to keep. Try again. | toast |
| rec.fail | Couldn't record a video. Try again, or take a photo. | toast (error, `role="alert"`) |
| rec.partial | Recording stopped because of a problem. Here's what was saved. | line in S2b |
| rec.previewStopped | Recording stopped early because the preview stopped. | line in S2b |
| sound.label | Sound | `<input type="checkbox" role="switch">` → "Sound, switch, on/off" |
| sound.waiting | Allow microphone access to record sound. | polite |
| sound.on / sound.off | — | "Sound on." / "Sound off." |
| sound.denied | Microphone is blocked, so videos will be silent. Allow it in site settings to record sound. | `role="alert"` |
| sound.none | No microphone was found, so videos will be silent. | `role="alert"` |
| sound.busy | The microphone is busy in another app, so videos will be silent. | `role="alert"` |
| review.title | Your video | dialog `aria-labelledby` |
| review.info | {m:ss} · About {size} MB · {Labels} · Sound / No sound | — |
| review.save | Save to Gallery | — |
| review.saving | Saving… | — |
| review.download | Download | — |
| review.discard / review.close | Discard / Close (after a download) | — |
| review.noSpace | There isn't enough space to save this video in your gallery. Download it to keep it. | `role="alert"` |
| review.saveFail | Couldn't save this video. Download it to keep a copy. | `role="alert"` |
| toast.videoDownloaded | Video downloaded | polite |
| toast.videoDiscarded | Video discarded · Undo | polite |
| save.title.video.one | {Label} video | e.g. "VHS video" |
| save.title.video.many | {Labels} video, {D Mon YYYY} | e.g. "VHS + Glow video, 5 Dec 2026" |
| gallery.videoBadge | ▶ {m:ss} | badge is `aria-hidden`; duration is in the card name |
| gallery.cardName.video | — | "{Labels} video, {secs}, saved {D Mon YYYY}" (+ ": {title}" if renamed) |
| detail.subtitle.video | {Label} {s} % [+ …] · {m:ss} · {D Mon YYYY} | e.g. "VHS 100 % + Glow 70 % · 0:12 · 5 Dec 2026" |
| delete.toast.video | Video deleted · Undo | polite |

## 5. Accessibility behaviour (interaction)
- Native elements only: `<button>`, `<input type="range">`, `<input type="radio">` in `<fieldset>`/`<legend>`, `<input type="file">`, `<dialog>`, `<ol>` for the tray. No custom ARIA widgets. The tray is a plain list of buttons, so screen readers announce "list, 2 items".
- **Studio tab order:** filter tray (pills, the selected pill's actions, Add Filter) → group switch → chip grid (1 stop) → Strength → Slider 1 → Slider 2 → mode (if shown) → Reset → Hold to Compare → Save to Gallery → Go Live → New Photo.
- **Live tab order:** Exit Live → Shutter (Take photo / Start recording / Stop recording) → Photo/Video switch → Sound (Video only) → Flip (if shown) → filter tray → group switch → chip strip → Adjust → (Adjust panel controls when open). The shutter comes early because it is the primary action. The recording timer is not focusable.
- **S2b Review:** focus goes to the "Your video" title on open, then to the player, Save to Gallery, Download and Discard. Esc = Discard (with Undo). On close, focus returns to the Record button.
- **Live is modal:** everything outside `#live` is `inert`. Esc exits (or closes S2a first). On exit, focus goes back to the Go Live that opened it.
- **Focus rules:**
  - after add → the new pill;
  - after remove → the filter that took its place;
  - after reorder → the same action button (or its sibling);
  - after group change → stays on the group switch;
  - after Edit Again → the top filter's pill;
  - after shutter → Save to Gallery in the Studio.
  - Focus is never left on a removed element.
- **One polite live region** announces: engine ready, the §4.4 announcements, "Preview updated" (Studio only, at most once per 2 s, and not within 1 s of another announcement), saved, deleted, errors. Camera errors and "Live preview stopped" use `role="alert"`.
- `aria-disabled` (not `disabled`) for Add Filter at the limit, in-use chips and the shutter before the first frame, so they stay focusable and explain themselves.
- Visible focus ring on every control, including over the live video (Sable: ring with a dark outer edge so it shows on any frame). Hit targets ≥ 44 × 44 px; shutter 72 × 72 px.
- Hold to Compare works with Space/Enter held on the focused button.
- **Reduced motion:** no slides or scale; tray pills appear and disappear without animation; the shutter flash becomes a 1-frame dim; the chip strip doesn't smooth-scroll. **Reduced transparency:** opaque panels over the live video (Sable).

## 6. Hand-off notes
- **To Sable:**
  - Components: toolbar; segmented control (groups, nav, mode); **chip** (default, hover, pressed, checked, focus-visible, **in use**/aria-disabled) in a grid (Studio) and a one-row scrolling strip (Live); style hint line; slider with label/value/helper (including Strength with a "%" value); **filter pill** (order number, name, strength; selected with ring + checkmark; action buttons on the selected pill only); **Add Filter pill** (normal, aria-disabled); **Live view** (full-bleed stage, top glass bar with Exit/status/Flip, bottom glass panel, collapsible Adjust panel, 72 px shutter, small "simplified for speed" note, centred camera message with buttons); sheet dialog (Add a filter); alert dialog; toast with action; banner; skeleton card.
  - The canvas must not move when the chip grid changes height. In Live, glass never covers more than ~45 % of the preview on phones.
- **To web-platform-engineer:**
  - Everything in §2.3, §2.4, §2.10, §2.11 and §4.4.
  - One shared filter set for Studio and Live; Strength per filter, sliders per style (§2.5).
  - Stop tracks on exit, on shutter and on page hidden. Mirror the preview only.
  - Debounce 120 ms in the Studio, none in Live. Toast durations: 4 s info, 6 s undo, 8 s error.
  - Video (§2.12, §4.5) lives in `src/recorder.js`:
    - Photo/Video switch, Record/Stop shutter states, timer, 60 s auto-stop, under-1-s discard;
    - Sound switch, asking for the microphone when it is turned on;
    - lock Flip, Sound and the switch while recording;
    - S2b review with a storage estimate before saving, and the Download fallback;
    - video cards and detail.
- **To Sable (video):** Photo/Video segmented control above the shutter; shutter variants (photo ring, red record circle, red stop square, aria-disabled); a top-bar timer with a red dot (pulse, solid under reduced motion) and an amber state from 50 s; Sound switch with a slashed mic icon; the S2b review sheet with a player; a video play badge with duration on cards (dark pill, readable on any thumb).

## 7. Wave H — Lab and creative features

Contract: `docs/handoffs/H-contract.md`; architecture: `docs/architecture.md`. This part **adds to** §1–6 and wins where it disagrees (each place is marked).

### 7.1 Principles for Wave H
- **Nothing changes until you turn it on.** Every feature is off by default (contract §0). Turning a feature on never changes your filters.
- **Progressive disclosure.** The phone layout gets **one** new button, **Lab**. Inside it, each feature is a single row: a switch, a name and one line of description. A feature's controls appear only while it is on.
- **Plain names.** On screen we never say "model", "segmentation", "mask", "landmarks", "optical flow", "k-means", "ONNX", "luma" or "Scene". Downloads are called the **person finder** and the **face finder**.
- **What you see is what you save**, with three marked exceptions:
  - **Compare** and **X-ray** are viewing aids and are never saved or recorded;
  - **Ghost trails** need motion, so they can't be added to an uploaded photo (§7.7). Shutter photos keep the trail you saw.

### 7.2 Final feature names
| Contract name | On-screen name | Why it changed (if it did) |
|---|---|---|
| Ghost trails | **Ghost trails** | — |
| Subject & background | **Person & background** | The finder only detects people. "Subject" suggests it would work on a cat or a cup, and then it would fail with no reason given. |
| Face sparkle | **Face sparkle** | — |
| Living grain | **Living grain** | — |
| Compare | **Compare** | — |
| X-ray | **X-ray** | — |
| Palette | **Colour palette** | Clearer on its own as a row title. |
| Recipes | **Recipes** | — |
| Boomerang & speed | **Boomerang** and **Speed** (two controls) | They are two separate choices. |

### 7.3 Lab panel (S8)

**Where it lives.**
- **Studio, wide screens:** a collapsible section titled **Lab** in the side panel, below the filter controls. It is collapsed by default (a `<button aria-expanded>` heading), and its open/closed state is remembered.
- **Live, wide screens** (≥ 900 px or landscape, decision H-D8): the same collapsible **Lab** section sits in the right-hand column, below the Adjust panel. There is no Lab button and no sheet. The open/closed state is shared with the Studio's section.
- **Studio and Live, phones:** a **Lab** button next to **Adjust** in the bottom row (flask icon + text "Lab"). It opens a **half-height sheet** (`<dialog>`), so the top half of the preview stays visible and live. Adjust and Lab never stay open together: opening one closes the other.
- The **Lab button shows how many features are on**: visible text "Lab · 2", accessible name **"Lab, 2 effects on"** (or "Lab, no effects on").

**Inside the Lab.** Sections in this order. A section heading is plain text (`<h3>`), not a disclosure; feature rows inside are the disclosure.

| Section | Feature rows (switch → controls when on) | Studio photo | Live / video |
|---|---|---|---|
| Looks | Living grain · X-ray | X-ray yes; Living grain switch works but has no visible effect on a still photo (helper says so) | both |
| Motion | Ghost trails | Uploaded photo: **disabled**, "Works in Live". Shutter photo: shows the trail captured in Live (§7.7) | yes (preview, videos and shutter photos) |
| People | Person & background · Face sparkle | yes | yes |
| Colour | Colour palette (swatches + Looks that match) | yes | yes (swatches refresh at most once a second) |
| Share | Recipes | yes | yes |

**Feature row anatomy.**
- `<input type="checkbox" role="switch">` with the visible label = feature name. Its `aria-describedby` points to the one-line description, plus a status line when there is one.
- When on, the row's controls appear **directly under it** (no animation under reduced motion). Turning it off hides them and keeps their values for next time.
- Optional tag on the right: **"Simplified"** when the feature had to skip work for speed (contract §5 budget). Tapping or focusing the row shows the helper "Running at a lower quality to keep the preview smooth. Your photo will be full quality."
- Turning a feature on or off renders immediately. Announce **"{Feature} on."** / **"{Feature} off."**

**"Simplified for speed" (updated from §2.3).**
- The stage note "Preview is simplified for speed." stays as specified.
- In addition, each affected Lab row shows the **Simplified** tag.
- The tag doesn't announce itself; the single stage note per Live session already does.

**Recordings and Lab.**
- While recording, Lab features can be switched on and off, and the change shows in the video (same rule as filters).
- **Exception: Person & background and Face sparkle can't be switched *on* during recording if their finder hasn't been downloaded yet.** The switch is `aria-disabled` with the description "Download it before recording". The download would stall the preview mid-clip.

### 7.4 Downloads for Person & background and Face sparkle
The first time either feature is switched on, the app downloads a finder. It is cached afterwards, so this happens only once.

| State | Row shows | Announcement |
|---|---|---|
| Before first use | Description ends with the size: "(6.2 MB download, first time only)" / "(0.2 MB download, first time only)" | — |
| Downloading | Switch **on**, progress bar + "Downloading the person finder… 2.1 of 6.2 MB". Controls hidden until ready. | "Downloading the person finder." (once) |
| Ready | Progress bar disappears, controls appear, the effect renders | "Person & background is ready." |
| Cancel | Switching **off** during download cancels it | "Download cancelled." |
| Failed (offline, server error) | Switch goes back **off**; inline error: "Couldn't download the person finder. Check your connection, then turn it on again." | `role="alert"` |
| Failed to start (load error inside the engine) | Switch back off: "Person & background couldn't start on this device." + **Open Repair** link | `role="alert"` |

- Use the same wording for the face finder ("face finder", 0.2 MB).
- The progress bar is a native `<progress>`. It is static under reduced motion, and its value still updates.
- Both features keep working when offline once cached.

### 7.5 Compare (split-wipe) — **replaces Hold to Compare**

**Decision.** Compare becomes a **toggle button** that opens a split-wipe curtain. **Hold to Compare is retired** in the Studio, in Live and in the detail sheet (this supersedes §2.5, §2.8 and §1.1).
- Press-and-hold is hidden on touch, hard for people with motor impairments, and conflicts with scrolling.
- The wipe does everything hold did (drag it to the edge to see all of the original) and shows a before/after split as well.
- One compare tool is simpler than two.

**Behaviour.**
- Button **Compare** (`aria-pressed`). On: the curtain appears at **50 %**, with the original on the left and the result on the right.
  - Labels on the stage: "Original" (top left) and "Result" (top right), small glass tags with `aria-hidden` (the slider says it).
- **Drag** the handle, or **tap anywhere on the stage** to move the curtain there.
- Press Compare again, or press Esc while the handle has focus, to close it. Closing returns focus to the Compare button.
- Opening Compare puts focus on the handle. The handle has a 44 × 44 px hit area and a visible grip.
- The handle is a native `<input type="range">` laid over the stage: `0–100`, value = **how much of the width shows the original**.
  - Accessible name: **"Compare: original on the left"**.
  - `aria-valuetext`: **"{value} percent original"**, e.g. "50 percent original". At the ends it reads "All result" (0) and "All original" (100).
  - Keyboard: Left/Right arrows ±2 (contract §1c); Page Up/Down ±10; Home = 0 (all result); End = 100 (all original).
- Works over X-ray: the right side then shows the X-ray view.
- **Live:** Compare works on the live preview. While recording, show once on the stage: **"Videos record the result only."** (polite).
- **Saving and the shutter** are not affected.
- **Reduced motion:** the curtain jumps to the tap point without sliding.
- In the gallery detail (S5), Compare works the same. It is hidden for videos.

### 7.6 X-ray
- Row in Lab › Looks. Turning the switch on shows a segmented control **View: Edges · Brightness**, with Edges first.
  - Edges = the contract's `edges`; Brightness = `luma`. "Final" is what you get with X-ray off.
  - Description: "See the lines and light in your picture. For looking only, never saved."
- While X-ray is on, a small glass badge sits top-left on the stage: **"X-ray: Edges"** with a **✕** button (accessible name "Turn off X-ray"). Users must never wonder why their photo looks wrong.
- Shutter, Save to Gallery and recording always use the final image. If X-ray is on when the shutter is pressed, announce **"Photo taken without X-ray."** If X-ray is on when recording starts, the badge adds "(not recorded)".
- X-ray is never stored in recipes or gallery items (contract §3b), so it is off after Edit Again or applying a recipe.

### 7.7 Ghost trails
- Row in Lab › Motion. Description: "Moving things leave a trail. Works in Live, videos and Live photos."
- **On an uploaded photo (Studio):** the switch is `aria-disabled` and dimmed, and the description says **"Works in Live."** with a **Go Live** link button. Pressing the switch announces "Ghost trails works in Live." There is no motion to trace in a single uploaded image.
- Controls when on:
  1. **Kind:** segmented control with 3 options. The legend (visually hidden) is "Trail kind".

     | Contract `kind` | Label | Helper |
     |---|---|---|
     | `ghost` | **Ghost** | See-through copies follow you |
     | `neon` | **Neon** | Colour shows which way you move |
     | `sketch` | **Pencil** | Motion drawn as pencil strokes |

     "Pencil" avoids confusion with the Sketch style group.
  2. **Trail length** (contract `decay`), 0–100, default 60, higher = longer trail. Helper "How long trails stay".
  3. **Strength**, 0–100 %, default 70. `aria-valuetext` "Trail strength {value} percent". Helper "How bright the trails are".
- **Shutter photos include the trail you see** (decision H-D3: what you see is what you save, as for Face sparkle). The trail at the moment of the shutter is frozen and kept with that photo.
- **In the Studio with a shutter photo:**
  - The Ghost trails switch is on, and its description reads **"Trail captured in Live."**
  - **Turning it off** removes the trail from this photo. **Turning it back on** restores the same frozen trail. Announce "Ghost trails off." / "Ghost trails on."
  - **Kind** and **Trail length** can't change the frozen trail. They are `aria-disabled`, with the description **"Set in Live"**.
  - **Strength** still works if the engine keeps the frozen trail separately (question for webassembly-expert). Otherwise it is also `aria-disabled` with "Set in Live".
- **Edit Again on a saved shutter photo:** the frozen trail can only be restored if it was stored with the item (question for indexeddb-expert). If it wasn't, the row says **"This photo's trail was captured in Live and can't be re-created."**, and the switch is off and disabled.
- Trails restart, with no announcement, when the camera flips, after an engine restart, and on exit.
- **Reduced motion:** trails are the user's own movement and are off by default, so they stay allowed. The helper adds "Adds a lot of movement on screen" when `prefers-reduced-motion` is set.

### 7.8 Person & background

**Turning it on.**
- Row in Lab › People. Description: "Give the person and the background different filters. (6.2 MB download, first time only)"
- After the download (§7.4), the **person filters start as a copy of the current filters, minus Polaroid**. Nothing changes on screen until the user edits one side.
- Announce **"Person & background on. Person filters start as a copy. Choose Person or Background to edit."**
- Controls in the Lab row: **Edge softness** (contract `feather`), 0–100, default 50. Helper "Softer blend around the person".

**Editing two filter sets.**
- When Person & background is on, a segmented control appears **above the filter tray**, in both the Studio and Live:
  - **Edit: Person · Background**. The legend (visually hidden) is "Edit filters for".
  - It defaults to **Person** when first turned on, because that is what the user just asked to change.
- The tray, chips, Strength and sliders all act on the chosen side. Visual cues so you always know which side you're editing:
  1. Each pill shows a small region icon (a person silhouette or a landscape), and the tray gets a thin accent border.
  2. The tray's accessible name becomes **"Person filters"** / **"Background filters"**.
  3. Pill names: **"VHS, person filter 1 of 2, strength 70 percent"**.
  4. The controls legend becomes **"Person: VHS settings"**.
  5. **Region highlight:** for 1 s after switching side, the preview dims the *other* region by 40 %, then fades back (opacity only, so it is also fine under reduced motion).
- Switching side announces **"Editing person filters."** / **"Editing background filters."**
- **Rules** (contract §2c):
  - Max 3 filters per side.
  - Styles are unique **within a side**; the same style may appear on both sides with separate settings. The settings memory key is region + style (see open question 3).
  - **Polaroid isn't allowed on the Person side** (decision H-D10).
    - Its chip there is `aria-disabled` and carries the small tag **"Background only"**, which replaces the "In use" tag position.
    - Its hint (the radio's description) is **"Frames the whole picture, so it goes in Background."**
    - Pressing the chip announces **"Polaroid is background only. Switch to Background to add it."**
  - Polaroid as the top background filter frames the whole picture.
- **Turning it off** keeps the background filters (the normal filters) and remembers the person filters for next time. Announce "Person & background off."

**No person found.**
- When less than 2 % of the picture is a person (`maskCoverage` < 0.02), a stage badge shows **"No person found. The background filters are used everywhere."**
  - Polite announcement once per photo, or once per 10 s in Live.
  - In Live it disappears as soon as someone is found, with no announcement.
- Mixed results (part of a person found) need no message.

### 7.9 Face sparkle
- Row in Lab › People. Description: "Sparkles and frames that follow faces. (0.2 MB download, first time only)"
- **Privacy line**, always visible in the row (not only when on): **"Faces are found on this device only. Nothing is sent anywhere, and no face data is saved."**
- Controls when on:
  1. **Kind:** a radio chip row of 4. The legend (visually hidden) is "Sparkle kind".

     | Contract `kind` | Label | Hint |
     |---|---|---|
     | `starburst` | **Sparkles** | Y2K star twinkles |
     | `pixel` | **Pixel hearts** | 8-bit hearts above you |
     | `frame` | **Chrome frame** | Shiny retro frame |
     | `spotlight` | **Spotlight** | Soft light on your face |
  2. **Strength**, 0–100 %, default 80. `aria-valuetext` "Sparkle strength {value} percent".
- Finds up to 4 faces. Sparkles are part of saved photos and videos (contract §2d).

**No face found.**
- Stage badge **"No face found. Face the camera and make sure your face is well lit."** (Live).
- On a photo: **"No face found in this photo."**
- Same announcement rate as §7.8.

### 7.10 Colour palette and Looks that match
- Row in Lab › Colour. Description: "See the main colours and try looks that match them."
- Controls when on:
  1. **Colours from:** segmented control **Photo · Result** (default Photo). Legend (visually hidden) "Colours from".
  2. **Swatches:** a list (`<ul>`, accessible name "Main colours") of 5 buttons, largest share first.
     - Each is a colour square + hex text "#E8A33C" + a share bar.
     - Accessible name: **"Copy #E8A33C, 34 percent of the picture"**. The hex is read letter by letter, which is fine.
     - Tap copies the hex: toast **"Copied #E8A33C"**.
     - If the clipboard is refused, the toast reads **"Couldn't copy. Select the code and copy it yourself."** and the hex text becomes selectable with focus on it.
     - Colour alone never carries meaning here: the hex is always visible text.
  3. **Looks that match:** up to **3 named buttons** chosen by the match-mood rules, each with a small 3-colour preview. Heading "Looks that match".
- **Live:** swatches refresh at most once a second, without announcements and without moving focus. If focus is on a swatch, that swatch is frozen until focus leaves.
- Saving stores the palette with the item (contract §4). The detail sheet shows the 5 swatches under the subtitle (copyable the same way).

**Look presets.** Names are finalised here; the rules are data in `src/ui/palette.js`.

| Rule (contract §3a) | Look name | Filters | One-line hint |
|---|---|---|---|
| warm + bright | **Golden hour** | Digicam + Glow | Warm, glowing snapshot |
| desaturated + dark | **Midnight** | Noir | Moody black and white |
| high-saturation blues | **Electric blue** | VHS + Glitch | Neon tape glitch |
| pastel | **Pastel day** | Polaroid | Soft instant print |
| muted earthy | **Old soul** | Sepia | Antique brown tones |
| mostly white / high-key | **Clean paper** | Linework (or Blueprint if blue) | Crisp architect lines |

- Pressing a look **replaces** the current filters (on the side being edited when Person & background is on). Other Lab features are unchanged.
- Toast **"Applied Golden hour"** with **Undo** (6 s) restores the previous filters. Focus stays on the look button.
- Accessible name: **"Golden hour look: Digicam and Glow. Replaces your filters."**

### 7.11 Recipes
A recipe is your filters and Lab settings (no photo, and never X-ray), saved by name.

**Lab › Share › Recipes row.** There's no switch here: it's a tool, not an effect. The row has a disclosure button "Recipes" with the description "Save your look and use it again or share it."

When the row is open:
1. **Save Current Look**
   - Opens an inline name field, prefilled with **"{Labels} look"** (e.g. "VHS + Glow look").
   - Enter or **Save** stores it. Toast "Recipe saved".
   - An empty name gives "Please enter a name."
   - At 50 recipes: "You have 50 recipes, the most this app keeps. Delete one to save another." (`role="alert"`).
2. **My recipes:** a list, newest first. Each item has:
   - **Use** (accessible name "Use recipe {name}");
   - a **More** menu button (accessible name "More for {name}"), whose menu is a list of buttons in a popover: **Download File**, **Copy Link**, **Rename**, **Delete** (Delete has Undo, 6 s, toast "Recipe deleted").
   - Empty list: "No saved recipes yet."
3. **Open Recipe File** (file picker, `accept=".json,.lenslab.json,application/json"`) and **Paste Recipe** (a text area plus **Use**).

**Using a recipe.**
- From **your own list:** it applies at once. Toast **"Using {name}"** with **Undo**.
- From a **file, paste or link:** always confirm first with S9.
- If the recipe needs a finder that isn't downloaded yet, the download starts after confirming (§7.4), and the S9 body says so.
- After applying, focus moves to the top filter's pill.

**Share link.**
- **Copy Link** builds `https://<site>/#r=…`. Toast: **"Link copied. It shares your settings, not your photos."**
- Link longer than 2,000 characters: no link is copied. Toast (error) **"This recipe is too big for a link. Download the file instead."** with a **Download** action.
- **Download File** saves `<name>.lenslab.json`. Toast "Recipe downloaded".

**Opening a `#r=` link.**
- The app starts normally. Once the engine is ready, S9 opens.
- The `#r=…` part is removed from the address bar right away (`history.replaceState`), so a reload doesn't ask again. The recipe is held until the user decides.

**S9 "Use this recipe?" (alert dialog).**
- Title **"Use this recipe?"**
- Body, generated from the recipe:
  - "**{name}**"
  - "Filters: VHS 80 %, Glow 70 %"
  - "Effects: Face sparkle (Sparkles), Ghost trails (Neon)", or "Effects: none"
  - "This replaces your current filters and effects. Your photos aren't touched."
  - If a download is needed: "Needs a one-time download of 6.2 MB."
- Buttons: **Not Now** (default focus, safe; Esc) and **Use Recipe**.
  - Use Recipe → applies, then toast "Using {name}" + Undo.
  - There is no "Use and Save" button, to keep S9 simple. Saving it to your list is a separate step afterwards (Save Current Look).

**Errors** (shown in S9 instead of the summary, or as a toast for paste/file; all `role="alert"`):

| Case | Copy |
|---|---|
| Not JSON / not a recipe | That isn't a LensLab recipe. |
| Broken or cut-off link | This recipe link is incomplete. Ask for the link again, or use the recipe file. |
| Unknown style ids | This recipe uses styles this version doesn't have: {list}. |
| Values out of range or missing required parts | This recipe has settings this app can't use. |
| Made by a newer version (`v` > 1) | This recipe was made with a newer version of LensLab Studio. Reload the page to update, then try again. |
| File too large (> 100 KB) | That file is too big to be a recipe. |

- Unknown extra fields are dropped silently (contract §3b); no message is needed.

### 7.12 Boomerang and Speed (S2b review and video detail S5)
- Below the player there's a group with the heading **"Make a new clip"**. It is collapsed behind the button **"Boomerang & Speed"** (`aria-expanded`), so the review stays simple.
- Controls:
  1. **Boomerang** switch. Helper "Plays forward, then backward. Uses the first 6 seconds. No sound."
  2. **Speed**: a segmented control with **0.5× · 1× · 2×**, default 1×. Accessible labels **"Half speed"**, **"Normal speed"**, **"Double speed"**. Helper when not 1×: "Changing speed removes the sound."
  3. **Make Clip** (primary inside the group). It is `aria-disabled` while Boomerang is off and Speed is 1×, with the description "Choose Boomerang or a speed first".
- **Making:**
  - Status "Making your clip… 40 %" with a `<progress>` bar and **Cancel**.
  - It takes about as long as the result plays; set expectations with the hint "This takes about as long as the clip."
  - The player and the other buttons are `aria-disabled` while making.
- **Done:**
  - The sheet now shows the **new clip**, titled **"Your new clip"**. The info line adds "Boomerang · 2×" and "No sound" where that applies.
  - Buttons stay **Save to Gallery / Download / Discard**, plus a link **"Back to original"** that discards only the new clip.
  - Announce **"New clip ready, {secs}."** Focus moves to the player.
  - The original is never changed (contract §3c). From the gallery detail, saving creates a **new** gallery item.
- **Titles:**
  - Boomerang: "{Labels} boomerang, 5 Dec 2026".
  - Speed: "{Labels} video, 2×, 5 Dec 2026".
- **Failure:** "Couldn't make the new clip. Your original video is safe." (`role="alert"`).
- **Unsupported browser** (no `requestVideoFrameCallback` or MediaRecorder): the group is not shown, and one line reads "Boomerang and speed aren't available in this browser."

### 7.13 Draft style group
- The group switch gets a fourth option: **Sketch · Y2K · Retro · Draft**, with Draft last as the contract says. This supersedes the three-option text in §2.4.
- On a 375 px phone the four segments must fit; Sable decides the sizing, but **no scrolling segmented control**.
- Noun **"drawing"**. Updated noun rule (supersedes §2.6):
  - if every filter is from Sketch → "sketch";
  - if every filter is from Sketch or Draft and at least one is Draft → "drawing";
  - anything else → "photo";
  - videos → "video".
  - Examples: "Blueprint drawing", "Pencil + Stipple drawing", "Blueprint + VHS photo".

| id | Label | Hint (≤ 4 words) | Slider 1 → helper | Slider 2 → helper |
|---|---|---|---|---|
| `blueprint` | Blueprint | White lines on blue | Detail → More lines, smaller details | Grid → More drafting grid lines |
| `linework` | Linework | Crisp architect outlines | Detail → More shapes outlined | Weight → Thicker outer lines |
| `crosshatch` | Crosshatch | Crossed pen shading | Density → Closer hatching lines | Contrast → Darker shadows, whiter paper |
| `stipple` | Stipple | Shading made of dots | Dots → More, finer dots | Contrast → Darker shadows, whiter paper |

- Swatches are CSS-only (Sable), as in Wave F.

### 7.14 Living grain
- Row in Lab › Looks. Description: "Grain, dots and scan lines move like real film. Shows in Live and videos."
- In the Studio on a still photo, the switch still works (so a recipe can carry it), with the helper "No change on a still photo."
- It affects Digicam, Sepia, VHS, Noir, Glitch, Comic dots, Webcam, Stipple and Polaroid. If none of the current filters use grain, the row shows "None of your filters use grain right now."
- **Reduced motion:** when `prefers-reduced-motion: reduce` is set, the row shows the helper "Adds constant flicker. You've asked your device for less motion." The switch stays the user's choice; it is off by default.

### 7.15 Saved items and Edit Again (additions to §2.6–2.8)
- Titles don't change because of Lab features (keeps titles short).
- Detail subtitle adds the effects that were on: "VHS 80 % + Glow 70 % · Face sparkle · Person & background · 5 Dec 2026".
- For Person & background items, the filters part reads "Person: VHS 80 % · Background: Noir 100 %".
- **Edit Again** restores the whole look, including Lab features (X-ray off). If a finder needs downloading, the row shows its progress; the photo renders without that feature until it's ready.
- **New: "Save as Recipe"** in the detail sheet's More area saves the item's look as a recipe (name prefilled "{title} look").

### 7.16 Phone layout: how it stays uncluttered
- **One new button** in the bottom row (Lab).
- **Live bottom row**, left to right: Adjust · [Shutter] · Lab. In Video mode the Sound switch moves into the top bar next to Flip, so this row doesn't grow (supersedes §1.2's shutter-row placement).
- **Compare** sits in the top bar in Live (an icon + "Compare" text button) and in the action row in the Studio.
- **Stage badges** (X-ray, No person, No face, Videos record the result only) stack top-left, **at most 2 at once**. Priority: X-ray > No person > No face > recording note.
- The Person/Background "Edit:" switch appears only while that feature is on.
- Only one sheet open at a time: Adjust, Lab, Add a filter or Review.

### 7.17 Keyboard and screen reader (additions to §5)
- **Studio tab order:**
  1. filter tray area ("Edit: Person · Background" first when shown, then the tray)
  2. group switch, chips, Strength, sliders, mode, Reset
  3. **Lab section**
  4. Compare, then the Compare handle when open
  5. Save to Gallery, Go Live, New Photo
- **Live tab order:** Exit Live → Compare → Shutter → Photo/Video → Flip → Sound (Video) → Edit switch (when shown) → tray → group switch → chips → Adjust → Lab.
- **Lab sheet:** focus goes to its title "Lab" on open. Each row has 1 tab stop for the switch, plus its controls when on. Esc closes and returns focus to the Lab button.
- **Focus is never moved by background updates** (palette refresh, "No face found", Simplified tags, download progress).
- **Live region throttling:** at most one Lab-related announcement every 2 s. Download progress is announced only at start, at ready and on failure, never in percentages. Progress bars carry the values for those who look.
- **Reduced motion:**
  - no wipe slide;
  - the region highlight fades with opacity only;
  - progress bars and the recording dot stay static;
  - helpers on Living grain and Ghost trails, as above;
  - the boomerang preview doesn't autoplay (no autoplay anywhere).

### 7.18 Wave H copy deck
Full table: `docs/handoffs/H-wren.md` (paste-ready). Placeholders as in §4.4, plus `{Feature}`, `{name}` (recipe), `{list}` (style ids), `{hex}`.

### 7.19 Hand-off notes (Wave H)
- **To Sable:**
  - Lab button with the on-count, and the Lab half sheet with sections and feature rows (switch, description, "Simplified" tag, inline progress, error).
  - The Compare curtain handle (44 px grip, readable on any image) with Original/Result tags.
  - Stage badges (max 2) and the X-ray badge with ✕.
  - The Edit Person/Background switch, plus pill region icons and the tray accent border.
  - Sparkle kind chips, palette swatches with hex and share bar, look buttons with 3-colour previews.
  - Recipe list rows with a More menu, and the S9 alert.
  - The Boomerang & Speed group with progress.
  - 4-segment group switch that fits 375 px, and Draft swatches.
- **To web-platform-engineer:**
  - Everything in §7. Lab UI in `src/ui/lab-panel.js`, Compare in `src/ui/wipe.js`, palette in `src/ui/palette.js`, recipes in `src/ui/recipes.js`, boomerang and speed in `src/video-fx.js`.
  - Hold to Compare is removed.
