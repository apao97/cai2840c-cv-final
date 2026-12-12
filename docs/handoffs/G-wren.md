## HANDOFF — Wren (ux-designer-apple-hig) — Wave G: Live camera, filter layers, video recording
Status: done (spec only; nothing is built yet, and the contract suggestions below need the orchestrator's decision)
Files changed: `docs/design/flows.md` (only)

What I did:
- **Live camera** (`flows.md` §1.2, §2.3): specified the S2 screen, covering:
  - entry from Start and the Studio, and every camera permission and device state;
  - stopping the camera when the page is hidden, and flipping the camera;
  - mirroring (preview mirrored, saved photo not), shutter → Studio, and Exit Live;
  - the slow-device note with hysteresis, plus the `liveTimeout`, `liveFail` and `badStack` messages.
- **Filter tray** (§2.10): select, swap vs add, reorder, remove with Undo, the 3-filter limit, and the Polaroid-on-top rule with its messages.
- **Selected-filter controls** (§2.11): Strength first, then the style's two sliders, then the mode toggle.
- **Video in Live** (§2.12, contract §8):
  - Photo/Video switch; Record and Stop shutter states; timer; 60 s limit; clips under 1 s are discarded;
  - Sound switch with microphone permission states; what is locked while recording;
  - review sheet (Save to Gallery / Download / Discard with Undo) and the storage-full path that offers Download;
  - the unsupported-browser line, and video cards and detail in the gallery.
- **Copy and accessibility:** all copy, accessible names and announcements are in §4.4 and §4.5; keyboard and focus rules in §5.

How I checked it:
- Compared against `docs/handoffs/G-contract.md` §1–8, item by item: names, max 3 filters, Polaroid on top, strength 0–100 at default 100, 60 s limit, Sound off by default, Edit Again hidden for videos, and the title formats.
- Walked through the keyboard paths for Studio, Live, S2a and S2b. No action leaves focus on a removed element.
- Checked that no jargon appears on screen ("layer", "stack", "fps", "worker", "Wasm").

Decisions made:
- **Chips always change the selected filter.** "Add Filter" (a sheet) is the only way to add one. With one filter, this is the "swap instantly" mode.
- **Revised my Wave F rule: the group switch no longer picks a style.** It only shows that group's chips. Otherwise a group change would silently replace a filter the user built, and in Live it would change the picture.
- **No duplicate styles in one set of filters.** A style already in use shows as "In use", with `aria-disabled` so it stays focusable and explains itself.
  - Reason: slider values are remembered per style, so two copies would share one set of values.
- **Strength belongs to the filter position.** It is kept when the style changes, and a new filter starts at 100 %.
- **The Studio and Live share one set of filters.** It is remembered across visits.
- **Remove is offered only when there are 2 or more filters.** The contract requires at least one; the plain photo is Strength 0 % or Hold to Compare.
- **Move and Remove buttons appear only on the selected pill.** Three pills with four 44 px targets each don't fit a 375 px phone.
- **"Up" means toward the top of the stack**, matching contract §5's names. Order numbers on the pills make the left-to-right order clear.
- **The old Take Photo / Camera sheet is retired; Go Live replaces it.** Two camera paths would duplicate every permission state (open question 1).
- **Stop the camera and microphone when the page is hidden.** The user sees "Camera paused while you were away." with Resume.
- **Video, Exit Live or a hidden page while recording** stops the recording and opens the review. A clip is never thrown away silently.
- **Locked while recording:** Flip, Sound and the Photo/Video switch. Filters, Strength and sliders stay live and show in the video, as the contract says.
- **Sound** is a native switch, off every time Live opens (we don't remember it). The microphone is requested when the switch is turned on, not at Record time.
- **Spoken durations differ from the orchestrator's example.** Announcements say "Recording stopped, 12 seconds." instead of "Recording stopped, 0:12". Screen readers read "0:12" as "zero twelve" or a time of day. The screen still shows 00:12.
- **Single-filter titles** stay "VHS photo" / "VHS video", as contract §6 says. 2–3 filters get the date: "VHS + Glow photo, 5 Dec 2026".
- **Noun rule:** "sketch" only if every filter is from the Sketch group, otherwise "photo"; videos are always "video".
- **Mirroring:** the preview mirrors the processed frame, so the Digicam date stamp shows reversed in the front-camera preview, but correct in the saved photo or video. I chose this so the saved result is exactly what was filtered.

Copy table (paste into the app's strings; placeholders: `{Label}` style label, `{Labels}` labels in applied order joined " + ", `{n}`/`{total}` positions, `{order}` labels from filter 1 to the top joined ", ", `{mm:ss}` "00:12", `{m:ss}` "0:12", `{secs}` "12 seconds"):

| Key | Text (visible, or spoken where marked SR) |
|---|---|
| btn.goLive | Go Live |
| engine.ready | Ready. Choose a photo or go live. |
| engine.timeout | That took too long, so we restarted the engine. Try a smaller photo or fewer filters. |
| tray.label (SR) | Filters |
| pill.select (SR) | {Label}, filter {n} of {total}, strength {value} percent |
| pill.moveDown / moveUp / remove (SR) | Move {Label} down / Move {Label} up / Remove {Label} |
| tray.add | Add Filter |
| tray.add.limitDesc (SR) | Up to 3 filters. |
| addSheet.title / close | Add a filter / Close |
| picker.legend (SR) | Style for {Label} |
| picker.inUseTag / inUseHint | In use / Already one of your filters |
| controls.legend | {Label} settings |
| strength.label / value | Strength / {value} % |
| strength.valuetext (SR) | {Label} strength {value} percent |
| strength.helper | How much of this filter shows |
| strength.helper.polaroid | The white frame always shows in full |
| controls.reset (SR name) | Reset {Label} settings |
| announce.added (SR) | {Label} added. {total} of 3 filters. |
| announce.addedUnderPolaroid | {Label} added under Polaroid. Polaroid always stays on top. |
| announce.polaroidTop | Polaroid moved to the top. Its frame always goes on top. |
| announce.limit | You can use up to 3 filters. Remove one to add another. |
| announce.inUse (SR) | {Label} is already one of your filters. |
| announce.moved (SR) | {Label} moved up. Order: {order}. / {Label} moved down. Order: {order}. |
| toast.removed | {Label} removed · Undo |
| live.heading (SR) | Live camera |
| live.exit | Exit Live |
| live.flip / SR name | Flip / Flip camera |
| live.adjust | Adjust |
| live.waiting | Allow camera access to see filters live. |
| live.starting / switching | Starting camera… / Switching camera… |
| live.denied | Camera is blocked. Use Choose Photo, or allow the camera in site settings. |
| live.noCamera | No camera was found. Use Choose Photo instead. |
| live.busy | The camera is busy in another app. Close it and try again. |
| live.insecure | The camera needs a secure (https) page. Use Choose Photo instead. |
| live.ended | The camera stopped. Tap Resume to try again. |
| live.paused | Camera paused while you were away. |
| btn.chooseInstead / tryAgain / resume | Choose Photo Instead / Try Again / Resume |
| live.slow (fps < 8 note) | Preview is simplified for speed. / Your photo will be full quality. |
| engine `liveTimeout` | The preview got stuck, so it restarted. |
| engine `liveFail` | A filter hit a problem. Still trying… |
| engine `badStack` | These filters can't be combined. Remove one and try again. |
| live.stopped | Live preview stopped. Try fewer filters, then tap Resume. |
| announce.cameraOn / cameraOff (SR) | Camera on. Filters: {order}. / Camera off. |
| announce.flip (SR) | Using front camera. / Using back camera. / Switched camera. |
| shutter.photo (SR) | Take photo |
| announce.shutter / photoReady (SR) | Photo taken. / Photo ready. Save it to your gallery. |
| capture.legend (SR) / options | Capture / Photo · Video |
| capture.unsupported | Video recording isn't available in this browser. Photos still work. |
| shutter.record / stop (SR) | Start recording / Stop recording |
| locked.whileRecording (SR desc) | Not available while recording |
| rec.timer | ● {mm:ss} (SR label "Recording time", `role="timer"`) |
| rec.endsCaption | Ends at 01:00 |
| rec.started / stopped (SR) | Recording started. / Recording stopped, {secs}. |
| rec.tenLeft (SR) | 10 seconds left. |
| rec.finishing | Finishing video… |
| rec.limit | Recording stopped at the 1-minute limit. |
| rec.tooShort | That video was too short to keep. Try again. |
| rec.fail | Couldn't record a video. Try again, or take a photo. |
| rec.partial | Recording stopped because of a problem. Here's what was saved. |
| rec.previewStopped | Recording stopped early because the preview stopped. |
| sound.label | Sound |
| sound.waiting | Allow microphone access to record sound. |
| sound.on / off (SR) | Sound on. / Sound off. |
| sound.denied | Microphone is blocked, so videos will be silent. Allow it in site settings to record sound. |
| sound.none | No microphone was found, so videos will be silent. |
| sound.busy | The microphone is busy in another app, so videos will be silent. |
| review.title | Your video |
| review.info | {m:ss} · About {size} MB · {Labels} · Sound / No sound |
| review.save / saving / download | Save to Gallery / Saving… / Download |
| review.discard / close | Discard / Close |
| review.noSpace | There isn't enough space to save this video in your gallery. Download it to keep it. |
| review.saveFail | Couldn't save this video. Download it to keep a copy. |
| toast.videoDownloaded | Video downloaded |
| toast.videoDiscarded | Video discarded · Undo |
| save.title.one | {Label} photo / {Label} sketch / {Label} video |
| save.title.many | {Labels} photo, {D Mon YYYY} (or sketch / video), e.g. VHS + Glow video, 5 Dec 2026 |
| gallery.cardName (SR) | {Labels} {noun}, saved {D Mon YYYY}[: {title}] |
| gallery.cardName.video (SR) | {Labels} video, {secs}, saved {D Mon YYYY}[: {title}] |
| gallery.videoBadge | ▶ {m:ss} |
| detail.subtitle.many | {Label} {s} % + {Label} {s} % · {D Mon YYYY} |
| detail.subtitle.video | {Label} {s} % [+ …] · {m:ss} · {D Mon YYYY} |
| delete.toast.video | Video deleted · Undo |
| meta.description | LensLab Studio turns photos into pencil, ink or charcoal sketches, or gives them Y2K and retro looks like VHS, Polaroid and 8-bit, even live on your camera. Runs in your browser; nothing is uploaded. |
| start.subtitle | Pencil, ink and charcoal sketches, plus Y2K and retro photo looks. Try them live on your camera. Made on your device. Nothing is uploaded. |

Contract changes I'd suggest (I did not edit `G-contract.md`):
1. **Titles:** single-filter titles have no date, but multi-filter titles do (§6, §8). Pick one rule. I'd drop the date: the card and detail already show it, and screen readers then hear "saved 5 Dec 2026" twice.
2. **§5 "Go Live":** "Live Camera" is plainer (Go Live sounds like streaming). This is cosmetic; I used Go Live.
3. **§5:** add "no duplicate styles in one stack" so the worker and DB can rely on it.
4. **§8:** add stopping the camera and microphone on `visibilitychange`, and a minimum clip length (1 s).

Needs from:
- **web-platform-engineer:** build `flows.md` §2.3, §2.4 (revised group switch), §2.10–§2.12, §4.4, §4.5 and §5 in `index.html`, `src/app.js`, `src/camera.js` and `src/recorder.js`. Remove the old Camera sheet if open question 1 is accepted. Update the Wave F group-switch behaviour (it no longer selects a style).
- **Sable:** build the Live layout (§1.2) and the components listed in `flows.md` §6, including:
  - filter pills, the Add Filter pill, the in-use chip state and the chip strip;
  - the shutter variants, the timer, the Sound switch, the S2b sheet and the video badge;
  - focus rings readable over live video, glass covering at most ~45 % of the preview on phones, and reduced-motion variants.
- **webassembly-expert:** use the final copy above for `liveTimeout`, `liveFail` and `badStack` in the `src/engine.js` MESSAGES.
- **indexeddb-expert:** default titles as above; video cards need `durationMs` for "{secs}" and the badge; export the video files. Check the storage estimate before a video save.
- **netlify-static-deploy-expert:** `_headers` `Permissions-Policy` must allow `camera=(self), microphone=(self)` (contract §8).
- **qa-test-engineer:** test these by keyboard and screen reader:
  - Live (tray add/remove/reorder, limit message, Polaroid rule);
  - Video (Record/Stop announcements, 60 s auto-stop, microphone denied, storage-full review offering Download);
  - the old strings ("Take Photo", "Capture", "The preview restarted.") are gone.

Open questions for orchestrator:
1. Can the old "Take Photo" camera sheet be retired in favour of Go Live? It removes a plain no-filter camera capture, but the shutter keeps the raw frame as the original, so nothing is lost.
2. Which title rule (suggestion 1)?
3. Is it acceptable that the Digicam stamp shows reversed in the mirrored front-camera preview? The alternative breaks "what you see is what you save".
