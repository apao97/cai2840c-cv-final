## HANDOFF — web-platform-engineer — Wave G: Live camera, filter stacks, video recording
Status: done, with one caveat. 8 existing e2e tests fail: each asserts a Wave F or old-camera behaviour that Wave G deliberately replaced (G-D1, G-D5). QA needs to update them; details under "How I checked it".

Files changed:
- `index.html`
- `src/app.js` (restructured)
- `src/camera.js`
- `src/recorder.js` (new)
- `src/style-catalog.js` (unchanged this wave)
- `src/image-input.js` and `src/zip.js` (unchanged)
- No other owner's files, and no tests in the repo.

### What I did
- **One shared filter stack** (G-contract §1, flows.md §2.5, §2.10):
  - The Studio and Live share `state.stack = [{style, strength}]`, bottom → top. `state.selected` is the selected filter.
  - Strength belongs to the position. Slider values belong to the style (Wave F `styleParams`).
  - Saved in settings `stack`, `styleParams` and `style`. The old keys `style`/`lastStyle`/`lastParams` are still read as fallbacks.
  - `normalizeStack()` enforces the rules everywhere: known styles only, no duplicates (G-D4), 3 at most, Polaroid on top (§2), at least 1.
- **Tray:**
  - Select, Move up/down, Remove (only with 2+ filters, with Undo), and Add Filter (S2a sheet), with every announcement from flows.md §4.4.
  - Polaroid rules: adding goes under Polaroid; changing a filter to Polaroid moves it to the top; Polaroid gets no move buttons.
  - The limit is `aria-disabled` plus the description "Up to 3 filters."
  - Actions show only on the selected pill (G-D5).
  - Live tray runs left → right = filter 1 → top, with `--left`/`--right` icons. The Studio list shows the top filter first, with `--up`/`--down` icons (orchestrator d). The badge number comes from `counter-set` via CSSOM, which is CSP-safe.
- **Picker:**
  - The group switch only shows chips (Wren's revised §2.4). A chip changes the selected filter's style.
  - Styles used by another filter are `aria-disabled`, with `.is-in-use`, an "In use" tag and the hint "Already one of your filters".
  - The legend reads "Style for {Label}".
  - Chips update in place when the group is unchanged (see "Decisions made" for why).
- **Selected-filter controls:** a `<fieldset>` "{Label} settings" holding:
  - Strength (`aria-valuetext` "{Label} strength {v} percent"; Polaroid gets its own helper line)
  - the two style sliders and the mode toggle
  - Reset ("Reset {Label} settings"): Strength 100, sliders 50/50, mode unchanged
- **Rendering:**
  - One filter at 100 % keeps the Wave F `engine.render` path, which gives identical output and keeps QA's `trackRenders` working. Every other stack uses `engine.renderStack`.
  - Studio slider input is debounced 120 ms with latest wins; Live is not debounced.
  - Engine errors show Wren's copy: timeout "…or fewer filters", `badStack`.
- **Live (S2):**
  - Go Live on Start (`#go-live`, replacing Take Photo, G-D1) and in the Studio (`#studio-go-live`).
  - While Live is open, the toolbar and `<main>` are `inert`.
  - The tray, picker and controls DOM nodes move into `#live` and back on exit. That way there is one set of ids, and tab order matches flows.md §5.
  - Camera states use Wren's copy and buttons: waiting, starting, denied, none, busy, insecure, ended, paused.
  - Flip shows only with 2 or more cameras and announces front/back.
  - Mirroring: a CSS `scaleX(-1)` on `#live-canvas` for the front camera only. Canvas pixels, photos and recordings stay unmirrored (orchestrator a).
  - Esc closes S2a first, then exits Live. Exit stops the tracks, returns focus to the Go Live that opened it, and announces "Camera off.".
- **Live loop:**
  - Driven by `requestAnimationFrame`, with one frame in flight. `grabFrame()` downscales to 480 px and the frame goes to `renderStack(..., {live:true, transfer:true})`.
  - `StaleRenderError` is ignored.
  - `liveTimeout`: a 3 s status note.
  - `liveFail`: the status line holds the message until a frame succeeds.
  - A second failure within 30 s, or a crash: stop the loop and show "Live preview stopped…" with Resume.
  - Slow note: `engine.stats.liveFps` under 8 for 3 s shows "Preview is simplified for speed. Your photo will be full quality." (announced once) and frames drop to 360 px (orchestrator f). 10 fps or more for 5 s hides the note.
  - On `visibilitychange` hidden: stop the camera and microphone, show "Camera paused…" with Resume. If recording, the clip is kept and the review opens when the page is shown again.
- **Shutter (photo):**
  1. Full-resolution unmirrored frame (`captureFrame`).
  2. Announce "Photo taken."
  3. Stop the tracks.
  4. Studio with the same filters.
  5. After the first render: announce "Photo ready. Save it to your gallery." and focus Save.
- **Video (contract §8, `src/recorder.js`):**
  - Photo/Video switch. Video is hidden if `MediaRecorder`, `captureStream` or a supported type is missing, and the "isn't available" line shows instead.
  - MIME order per contract.
  - Record / Stop with `.shutter--video`/`.is-recording`. Timer `mm:ss` (`role="timer"`). At 50 s: "10 seconds left." and the "Ends at 01:00" caption. At 60 s it stops automatically with a toast.
  - Clips under 1 s are discarded with a toast. Flip, Sound and the switch are locked while recording, with the description "Not available while recording".
  - Sound is off every time Live opens. The microphone is requested when Sound is turned on; denied, none or busy fall back to silent with the right copy. The microphone stops on Sound off, Photo mode, exit and hidden page.
  - The thumb/poster is the first frame as JPEG.
  - Exit or Esc while recording stops the recording and opens the review; Live exits after the review closes.
- **Review (S2b):**
  - Info line "0:12 · About 3.1 MB · VHS + Glow · Sound".
  - Save: first `db.canFit(video + thumb)`. If it won't fit, or the save hits `QuotaExceededError`, Save goes `aria-disabled`, the `role="alert"` message shows, and Download becomes primary and focused.
  - Download: toast; Discard then reads "Close".
  - Discard or Esc: toast "Video discarded" with Undo, which reopens the same clip. URLs are revoked after the toast.
  - Saves `{mediaType:'video', video, thumb, durationMs, mimeType, layers, width, height, title}`.
- **Titles** (G-D2, always dated): "{Labels} {noun}, {D Mon YYYY}". The noun is "sketch" only if every filter is from the Sketch group; videos are always "video".
- **Saving photos:** saves pass `layers` (as rendered, including `params.stampText`) plus the top layer's `style`/`params`.
- **Gallery:**
  - Cards use `db.layersOf()`/`mediaTypeOf()`. Names: "{Labels} {noun}, saved {date}[: {title}]"; videos: "{Labels} video, {12 seconds}, saved {date}…".
  - Video cards get `.card--video`, `.card__play` and `.card__duration` ("0:12").
  - Video detail: a `<video controls playsinline>`, no Compare or Edit Again, and Download as `.mp4`/`.webm`.
  - Detail subtitles follow §2.8 / §4.5 ("VHS 100 % + Glow 70 % · 0:12 · 5 Dec 2026").
  - Edit Again restores the whole stack, including the saved stamp, and focuses the top pill.
  - The export zip adds `videos/<title>.<ext>` and `files.video` in `sketches.json`.
- **Copy:** Wren's G strings in `COPY`: engine ready "Ready. Choose a photo or go live.", meta description, hero subtitle.

### Exact DOM (for QA and Sable)
```html
<!-- Start -->
<button id="choose-photo" class="btn btn--primary btn--large" aria-disabled>Choose Photo</button>
<button id="go-live" class="btn btn--large" aria-disabled aria-describedby="engine-status"><span class="icon-camera"></span><span>Go Live</span></button>

<!-- Studio: form#controls.controls.glass[aria-label="Filter controls"] -->
<div class="controls__group" id="layer-slot">
  <div class="layer-bar" id="layer-bar">                                  <!-- moved into #live while Live is open -->
    <ol class="layer-tray" id="layer-tray" aria-label="Filters">
      <!-- Studio: top filter first; Live: filter 1 first. data-index = stack position (0 = bottom). -->
      <li class="layer-pill is-selected" data-index="1" style="counter-set: layer 2">
        <button type="button" class="layer-pill__select" data-act="select" aria-pressed="true" aria-current="true">
          <span class="layer-pill__name">Glow</span>
          <span class="visually-hidden layer-pill__pos">, filter 2 of 2, strength </span>
          <span class="layer-pill__strength">70 %</span>
        </button>                                                          <!-- name: "Glow, filter 2 of 2, strength 70 %" -->
        <div class="layer-pill__actions">                                  <!-- [hidden] on non-selected pills; only valid moves rendered -->
          <button type="button" data-act="down" aria-label="Move Glow down"><span class="icon-chevron icon-chevron--down|--left"></span></button>
          <button type="button" data-act="up" aria-label="Move Glow up"><span class="icon-chevron icon-chevron--up|--right"></span></button>
          <button type="button" data-act="remove" aria-label="Remove Glow"><span class="icon-close"></span></button>   <!-- only with ≥ 2 filters -->
        </div>
      </li>
    </ol>
    <button type="button" class="layer-add" id="layer-add" aria-haspopup="dialog" aria-disabled="false|true" [aria-describedby="layer-add-desc" at 3]>Add Filter</button>
  </div>
  <span class="visually-hidden" id="layer-add-desc">Up to 3 filters.</span>
</div>
<div class="controls__group" id="picker-block">                           <!-- moved into .live__sheet in Live -->
  <span class="controls__label" id="style-label">Style</span>
  <fieldset class="segmented" id="style-group" aria-labelledby="style-label">… radios name="style-group" ids style-group-{sketch|y2k|retro}</fieldset>
  <fieldset class="chip-grid" id="style-picker" data-group="y2k">
    <legend class="sr-only">Style for Glow</legend>
    <div class="chip [is-in-use]">
      <input type="radio" name="style" id="style-vhs" value="vhs" aria-describedby="hint-vhs" [aria-disabled="true"]>
      <label for="style-vhs"><span class="chip__swatch chip__swatch--vhs" aria-hidden="true"></span><span class="chip__name">VHS</span>[<span class="chip__tag" aria-hidden="true">In use</span>]</label>
      <span class="chip__hint visually-hidden" id="hint-vhs">Fuzzy home video | Already one of your filters</span>
    </div> …
  </fieldset>
  <p class="chip-grid__hint" id="style-hint" aria-hidden="true">…</p>     <!-- [hidden] in Live -->
</div>
<fieldset class="controls__group layer-controls" id="layer-controls">     <!-- moved into #live-adjust-panel in Live -->
  <legend class="controls__label" id="layer-controls-legend">Glow settings</legend>
  <div class="field">… <label for="strength" id="strength-label">Strength</label><output id="strength-out">70 %</output>
    <input type="range" id="strength" min="0" max="100" aria-valuetext="Glow strength 70 percent" aria-describedby="strength-help">
    <p class="field__help" id="strength-help">How much of this filter shows</p></div>
  <div class="field">… #detail / #detail-label / #detail-help</div>
  <div class="field">… #contrast / #contrast-label / #contrast-help</div>
  <fieldset class="segmented" id="style-mode" [hidden]>…</fieldset><p class="field__help" id="style-mode-help" [hidden]></p>
  <div class="controls__row"><button class="btn btn--link" id="reset-sliders" aria-label="Reset Glow settings">Reset</button></div>
</fieldset>
<div class="controls__group">
  <div class="controls__row"><button id="compare" aria-pressed>Hold to Compare</button></div>
  <button id="save" class="btn btn--primary btn--large btn--block">Save to Gallery</button>
  <button id="studio-go-live" class="btn btn--block"><span class="icon-camera"></span><span>Go Live</span></button>
  <button id="new-photo" class="btn btn--plain btn--block">New Photo</button>
</div>

<!-- Live (body child, [hidden] when closed). Children in DOM = tab order. -->
<section id="live" aria-labelledby="live-heading">
  <div class="live__stage" id="live-stage">
    <h2 class="sr-only" id="live-heading" tabindex="-1">Live camera</h2>   <!-- inside the stage so it doesn't take a grid cell -->
    <span class="visually-hidden" id="locked-desc">Not available while recording</span>
    <video id="live-video" muted playsinline hidden></video>
    <canvas id="live-canvas" role="img" aria-label="Live preview" style="transform: scaleX(-1)"></canvas>  <!-- mirror = front camera only -->
    <div class="live__message glass" id="live-message" [hidden]>         <!-- camera states, centred -->
      <p class="live__message-text" id="live-message-text" role="alert"></p>
      <div class="controls__row"><button id="live-choose">Choose Photo Instead</button><button id="live-retry">Try Again</button><button id="live-resume" class="btn btn--primary">Resume</button></div>
    </div>
  </div>
  <button class="live__exit" id="live-exit"><span class="icon-close"></span><span>Exit Live</span></button>
  <button class="shutter [shutter--video] [is-recording]" id="shutter" aria-label="Take photo|Start recording|Stop recording" aria-disabled></button>
  <fieldset class="segmented capture-mode" id="capture-mode" [hidden when unsupported]><legend>Capture</legend> #capture-photo / #capture-video (name="capture-mode")</fieldset>
  <p class="capture-mode capture-mode--note" id="capture-unsupported" [hidden]>Video recording isn't available in this browser. Photos still work.</p>
  <button class="live__sound" id="live-sound" aria-pressed="false|true" aria-label="Sound" [hidden in Photo]><span class="icon-sound"></span></button>
  <button class="live__flip" id="live-flip" aria-label="Flip camera" [hidden < 2 cameras]><span class="icon-flip"></span></button>
  <p class="live__status" id="live-status" role="status" aria-live="polite"></p>
  <p class="rec-timer [rec-timer--ending]" id="rec-timer" role="timer" aria-label="Recording time" [hidden]><span id="rec-time">00:12</span><span class="rec-timer__ends" id="rec-ends" [hidden]> · Ends at 01:00</span></p>
  <!-- #layer-bar inserted here -->
  <div class="live__sheet" id="live-sheet">
    <!-- #picker-block inserted here -->
    <button class="btn btn--plain live__adjust" id="live-adjust" aria-expanded aria-controls="live-adjust-panel" [hidden on wide]>Adjust</button>
    <div class="live__adjust-panel" id="live-adjust-panel" [hidden when collapsed]><!-- #layer-controls --></div>
  </div>
</section>

<dialog id="add-dialog" class="sheet glass" aria-labelledby="add-title">  <!-- "Add a filter", #add-close; #add-group radios name="add-group";
  #add-picker.chip-grid with radios name="add-style" ids add-style-<id>, hints add-hint-<id>. Click/tap or Enter/Space adds; arrow keys only move. -->
<dialog id="review-dialog" class="sheet glass clip-review" aria-labelledby="review-title">  <!-- h2#review-title[tabindex=-1] "Your video";
  video#review-video[controls playsinline]; p#review-info; p#review-note[hidden]; p#review-alert[role=alert][hidden];
  #review-save (.btn--primary) · #review-download · #review-discard ("Discard" → "Close" after a download) -->
<!-- Detail: <img id="detail-img"> + <video id="detail-video" controls playsinline hidden>; #detail-compare / #detail-edit hidden for videos -->
<!-- Gallery video card: <button class="card card--video"><img class="card__img"><span class="card__play" aria-hidden="true"></span>
     <span class="card__duration" aria-hidden="true">0:12</span><div class="card__body">…</div></button> -->
```
Retired (G-D1): `#take-photo`, `#camera-dialog`, `#camera-video`, `#camera-capture`, `#camera-switch`, `#camera-choose`.

### How I checked it
- `node --check` passes on app.js, camera.js, recorder.js, style-catalog.js, image-input.js and zip.js.
- `cd tests && npm run -s test:unit` → **92/92 pass**.
- **E2E** (`PW_CHANNEL=chrome PW_PORT=8091 OPENCV_STUB=1 npx playwright test --project=chromium`):
  - **On the repo as-is**, every test stops at `openApp`, because `tests/e2e/util.mjs` waits for the old text "Ready. Choose a photo to start.". Wren's G copy changed it to "Ready. Choose a photo or go live." I did not edit `tests/`.
  - **On a temp copy** (`/tmp/gtest`, app files symlinked) with only that string patched: **26 pass, 8 fail**. Each failure asserts behaviour that Wave G replaced:
    - `camera.spec` "Take Photo → Capture": the camera sheet is retired (G-D1).
    - wave-f "chips per group": expects the legend "Sketch styles"; it is now "Style for {Label}" (§2.4).
    - wave-f "group switch by keyboard": expects "Digicam selected. Sliders…"; Wren removed that announcement because the group switch no longer selects a style (G-D5).
    - wave-f "per-style slider memory": expects a group switch to re-select the last style in that group.
    - wave-f "Digicam date stamp", "Polaroid", "save titles", "delete focus": they call `pickGroup()` expecting it to select a style.
  - With `pickGroup` changed in the temp copy to "switch group + tap the group's first chip" (the Wave G interaction), Polaroid, save titles and delete focus **pass**. With Edit Again focus changed to the top pill (§2.8), the Digicam stamp test (lastModified → saved `stampText` → Edit Again → No stamp) **passes**. That leaves the legend, the announcement and the "last used in group" tests as pure spec changes.
- **axe** (wcag2a/aa, 21a/aa) found two real bugs in my code, both now fixed:
  1. Pill `aria-label` didn't contain the visible text (`label-content-name-mismatch`, serious).
  2. Re-rendering chips replayed the fade-in, so axe saw mid-fade text at 3.6:1.

  After the fixes: Studio light/dark (all groups) **0 violations**; my scripts on `#live` (390 px, Adjust closed and open) and `#add-dialog` **0 serious/critical**.
- Throwaway headless-Chrome scripts (`/tmp/smoke/*.mjs`) with a fake camera and microphone against the OpenCV stub, no page errors:
  - Opening Live: focus lands on the heading, it announces "Camera on. Filters: Pencil.", the canvas is 480×270 and mirrored, `<main>` is inert, and the blocks move into Live.
  - Tray: Add Glow (focus on the new pill); strength 70 % (valuetext and pill update); Move down; chip → Polaroid moves it to the top with the status note.
  - Polaroid output is larger (512×351); live fps (stub) 12.7.
  - Video: Record 2 s (locks applied) → Stop → review (focus on title, "Recording stopped, 2 seconds.") → Save → count 1, focus back on the shutter.
  - Shutter photo → Studio with focus on Save, tray top-first, then Save. Items are titled "Pencil + Polaroid photo, …" and "… video, …" with layers stored.
  - Gallery: video card name and badge; video detail (player, no Edit or Compare); photo detail subtitle; Edit Again focuses the top pill.
  - Tab order in Live: Exit → shutter → capture → tray → Add → group → chips → Adjust → Strength.
  - Add sheet: an arrow key doesn't add, Enter adds; limit at 3 (status line, `aria-describedby`); Remove + Undo.
  - Esc closes the sheet, then exits Live (0 tracks, focus on `#go-live`, inert removed).
  - Glow added under Polaroid with the message; Polaroid has no move buttons; Polaroid chip "In use" with the hint; pressing it announces "…already one of your filters".
  - Sound on (fake mic) → record → Exit Live → review first ("· Sound") → Discard → Live closes, Undo toast shows, mic released.
- **Not tested:**
  - Firefox and Safari: those browsers aren't installed here. `MediaRecorder` mp4 (Safari) is unverified.
  - Real OpenCV, real cameras, iOS hidden-`<video>` frame drawing (Sable item 7).
  - The `requestVideoFrameCallback` path (I use rAF).
  - Microphone denied/busy states (the fake device always grants).
  - The 60 s auto-stop and slow-note paths ran only as code paths, not end to end.
- No commands were denied. Nothing committed.

### Decisions made
- **Moving DOM blocks instead of a second Live copy of the controls:** one set of ids and listeners, one source of truth, and the tab order follows flows.md §5. Comment anchors put them back on exit.
- **Sound uses Sable's `<button aria-pressed>`** (orchestrator's markup list), not Wren's `<input role="switch">`. Both are accessible; screen readers say "Sound, toggle button, pressed".
- **Pill actions on the selected pill only** (Wren decision, G-D5). This overrides Sable's "always visible". Invalid moves are not rendered (Wren), rather than shown disabled.
- **Live picker placement:** Sable's grid has no area for the group switch and chip strip, so they sit at the top of `.live__sheet`, above the Adjust toggle and its panel. On phones the panel is collapsed by default ("Adjust", `aria-expanded`, remembered for the session); on wide screens (same media query as styles.css §12c) it is always open and the toggle is hidden.
- **Camera states** go in a centred `.live__message` inside the stage (`role="alert"`, polite for "paused"). Transient notes (limit, Polaroid, live errors, slow) go in `.live__status`.
- **Add-sheet chips** are radios for consistent styling. Arrow keys only move between them; click/tap or Enter/Space adds. Otherwise arrowing would add filters by accident.
- **Single filter at 100 % uses `engine.render`** (byte-identical per opencv-js-expert). Stacks use `renderStack`.
- **Live frames 480 px → 360 px** once slow, and they stay at 360 for the session, so the note doesn't flicker. The canvas is never resized while recording.
- **Undo of a removed filter** puts it back in place and announces "{Label} is back." (my wording; not in the copy deck).

### Needs from
- **qa-test-engineer:**
  1. `tests/e2e/util.mjs` → engine ready text "Ready. Choose a photo or go live."
  2. Replace `camera.spec` with a Go Live test: `#go-live` → shutter `aria-disabled="false"` → `#shutter` → `#studio` visible, `#live` hidden, `#live-video.srcObject` null.
  3. wave-f: `pickGroup` must also check a chip; the legend is "Style for {Label}"; no group-change announcement; no "last used in group"; Edit Again focuses the top pill.
  4. New tests: tray add/move/remove/undo/limit, Polaroid rules, in-use chips, Strength valuetext, video record → review → save/download/discard, `canFit` false → Download, `.card--video`, export `videos/…`, Esc order, axe on `#live`.
- **ui-designer-apple-liquid-glass (Sable)** — please add or confirm styles for:
  - `.live__message` (centred glass box in the stage) and `.live__message-text`
  - `.live__adjust` and `.live__adjust-panel` inside `.live__sheet`
  - `#picker-block` inside `.live__sheet`: Wren wants a one-row horizontal chip strip in Live (`#live .chip-grid`)
  - `.chip.is-in-use` and `.chip__tag`
  - `.capture-mode--note` (the unsupported line, which reuses the `mode` grid area)
  - `.rec-timer--ending` (amber) and `.rec-timer__ends`
  - `fieldset.layer-controls` legend styling
  - `.layer-pill__actions[hidden]` on non-selected pills: check the Live pill height stays even
  - The sheet now contains the picker too: check `max-height: 30dvh` still leaves room
- **webassembly-expert:** `MESSAGES.timeout` should read "…Try a smaller photo or fewer filters." (Wren's G copy). The UI already shows Wren's text, so this is for consistency.
- **indexeddb-expert:** (carried from F) `db.MESSAGES.quota`/`unavailable` copy. The UI shows Wren's text from app.js.
- **ux-designer-apple-hig (Wren):** confirm "{Label} is back." for Undo of a removed filter, and Sound as a toggle button (not a switch).

### Open questions for orchestrator
- The 8 failing e2e tests are the expected result of G-D1/G-D5 and need QA's rewrite before the Chromium suite is green again on the real repo. Please route item 1 above to QA first.
