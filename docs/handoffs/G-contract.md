# Wave G contract — Live camera with layered filters (owner: orchestrator)

Allison asked for: turn on the camera and see filters live "on top of you", both **one filter at a time** (swap instantly) and **a stack of up to 3 filters** (e.g. VHS + Glow), each with its own **strength**, reorderable and removable. Strength input: a 0–100 % slider per layer (orchestrator's assumption; she didn't pick).

## 1. Concepts
- **Layer** = `{ style, params: {detail, contrast, mode?, stampText?}, strength }`, `strength` 0–100 (default 100). 0 = layer has no effect, 100 = full filter.
- **Stack** = ordered array of 1–3 layers, applied **bottom to top** (layer 0 first). One filter = a stack of length 1.
- Blend rule per layer: `out = addWeighted(filtered, s, input, 1 − s, 0)` with `s = strength / 100`, on RGBA.
- Layers apply in **both** places: the Studio (uploaded or captured photo) and the new **Live** mode. Existing single-style behaviour = a stack of 1 at 100 %.

## 2. Size-changing styles (Polaroid)
Polaroid is the only style whose output is larger. Rule: Polaroid may only be the **top** layer (UI enforces; worker also moves it to the top if needed). Its strength blends the **photo area** (inner image) with the unframed input; the white frame is always drawn at full strength.

## 3. Worker / engine (webassembly-expert)
- New message page → worker: `{type:'renderStack', id, layers:[…], imageData, live?:boolean}`; reply `{type:'result', id, imageData}` or `{type:'error', id, message}`. Old `render` stays and must keep working (it is a stack of 1 at 100 %).
- `engine.renderStack(layers, imageData, { timeoutMs, live })`.
- Live frames (`live:true`): at most **one frame in flight**; new frames while busy are dropped (latest-wins already covers ids); a timed-out live frame restarts the worker once and the loop resumes; errors on a live frame do not show a modal, only a status line.
- Watchdog: 15 s for normal renders as now; live frames 4 s.

## 4. styles.js (opencv-js-expert)
- Add `self.applyStack(cv, imageData, layers) → ImageData` implementing §1–2 using `self.STYLES`. Skip layers with strength 0 (no work). Unknown style → throw `Error('Unknown style "<id>"')`.
- Live-speed path: when the input is small (≤ 480 px long edge) every style must run in ≤ ~60 ms in a browser; reuse buffers where possible; keep all `track()`/`finally` rules and determinism. Note in hand-off which styles can't meet that.

## 5. Live mode UX (Wren) and visuals (Sable)
- Entry: a **Go Live** button on Start and in the Studio. Uses `getUserMedia` (front camera default, a flip button if more than one camera). Permission/denied/in-use states from existing flows.
- Screen: full-bleed live preview (mirrored for the front camera, **saved image not mirrored**), with Liquid Glass overlays:
  - **Layer tray** (bottom): up to 3 layer pills in order, the selected one highlighted; each pill shows the style name and its strength; buttons to move up/down, remove; an **Add filter** pill (opens the grouped picker in a sheet). With one layer, tapping another style in the picker **swaps** it (one-filter mode); "Add" stacks it.
  - **Selected-layer controls**: Strength slider (0–100 %, labelled "Strength"), then the style's two sliders (per-style labels) and mode toggle if any.
  - **Shutter** button: captures the current camera frame at full resolution (≤ 2048 px), renders the stack, opens it in the Studio ready to save. **Exit Live** returns to Start/Studio and stops the camera tracks.
- Performance text: live preview processes ~480 px frames (Wave L: 360–1280 px, sized for the screen and device speed, see decisions L-D2/L-D3); if fps < 8, show a small "Preview is simplified for speed" note (no numbers needed).
- Accessibility: every control keyboard-reachable; layer list is a list with buttons labelled "Move VHS up", "Remove Glow", "Glow strength 70 percent"; announce add/remove/reorder politely; reduced-motion: no animated tray.
- Markup/classes (Sable styles, web-platform-engineer builds): `#live` section with `.live__stage` (video hidden, canvas visible), `.layer-tray` (`<ol>`), `.layer-pill` (+ `.is-selected`), `.layer-pill__name`, `.layer-pill__strength`, `.layer-pill__actions` buttons, `.layer-add`, `.shutter`, `.live__flip`, `.live__exit`, `.live__status`; the Studio also shows the `.layer-tray` above its sliders.

## 6. Saving (indexeddb-expert)
- Saved item gains `layers: [...]` (the full stack). Keep `style` = top layer's style and `params` = top layer's params for older code. No DB version change.
- Title: labels joined with " + ", then noun: "VHS + Glow photo, 5 Dec 2026"; single layer unchanged.
- Edit Again restores the whole stack.

## 7. Hand-offs
`docs/handoffs/G-<agent>.md`, standard HANDOFF block. Don't commit or push.

## 8. Addendum — Video recording in Live mode (Allison: "let anyone take a picture or a video when live")
- **Photo / Video switch** next to the shutter (segmented, "Photo" default). In Video the shutter becomes a red **Record** button; while recording it shows **Stop** and an elapsed timer (mm:ss) with a pulsing dot (static under reduced motion).
- **What is recorded:** the filtered live canvas exactly as seen, with all layers baked in, via `canvas.captureStream()` + `MediaRecorder`. The recording is **not mirrored** (same rule as photos). Resolution = live preview size (≈ 480–720 px; Wave L: up to 1280 px, or 1920 px in Fast mode); smoothness = live preview fps. Max length **60 s**, then it stops by itself with a toast.
- **Format:** first supported of `video/mp4;codecs=avc1` (Safari, newer Chrome), `video/webm;codecs=vp9`, `video/webm;codecs=vp8`, `video/webm`. If MediaRecorder is missing, hide Video with a one-line explanation.
- **Sound:** a **Sound** toggle, **off by default**. When on, request the microphone (`getUserMedia({audio:true})`) and add its track to the recording; if denied, record silently and say so. `_headers` must allow `microphone=(self)`.
- Changing layers or strengths **while recording** is allowed and shows in the video.
- **After Stop:** a review sheet plays the clip (`<video controls playsinline>`) with **Save to Gallery**, **Download**, **Discard**. Recording never leaves the device.
- **Gallery (indexeddb-expert):** records get `mediaType: 'video'|'image'` (absent = image), plus `durationMs`, `mimeType`. Store the clip as images kind `'video'` and a JPEG `'thumb'` (first frame); no `'original'`/`'sketch'` for videos. Export includes the video file with the right extension (.mp4/.webm). No DB version change. Title: "VHS + Glow video, 5 Dec 2026".
- **Gallery UI:** video cards show a play badge and duration; the detail view plays the video, offers Download and Delete; Edit Again is hidden for videos (layers are still stored for reference).
- **Quota:** check `navigator.storage.estimate()` before saving a video; if the clip won't fit, offer Download instead.
- **Ownership:** recording logic in new `src/recorder.js` (web-platform-engineer).

## 9. Orchestrator decisions on Wren's Wave G questions
- G-D1: Go Live replaces the old plain "Take Photo" camera sheet everywhere; the shutter still saves the raw frame as the original. Label stays **Go Live**.
- G-D2: Titles always include the date, single or stacked: "VHS photo, 5 Dec 2026", "VHS + Glow photo, 5 Dec 2026", "VHS + Glow video, 5 Dec 2026" (consistent with F-D5).
- G-D3: Digicam stamp reading backwards in the mirrored front-camera preview is accepted; saved output is correct.
- G-D4: Added to contract: a style can appear only once in a stack; camera and microphone stop when the tab is hidden (recording stops and opens review); clips under 1 s are discarded.
- G-D5: Wren's decisions 1–11 in docs/handoffs/G-wren.md are accepted (tap = change selected filter, Add Filter adds; group switch no longer picks a style; strength belongs to the position; Studio and Live share one stack; Remove only with ≥ 2 filters; Sound off each time; noun rule).
