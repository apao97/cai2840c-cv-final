## HANDOFF — Wren (ux-designer-apple-hig) — Wave H: Lab panel and creative CV features
Status: done (design spec and copy only; nothing is built; 6 open questions below need the orchestrator, some need Allison)
Files changed: `docs/design/flows.md` (new §7 "Wave H"; S2b, S8, S9 rows in the screen inventory; `btn.compare` copy row)

What I did:
- Added `flows.md` §7, covering:
  - Lab panel placement, rows, Live-only features, finder downloads and their failures, and "Simplified" tags;
  - Compare (split-wipe), X-ray, Ghost trails, Person & background, Face sparkle;
  - Colour palette and Looks that match, Recipes (including the S9 confirm and errors);
  - Boomerang & Speed, the Draft group, Living grain;
  - Edit Again and the detail sheet, the phone layout, keyboard and screen-reader behaviour, and reduced motion.
- Finalised on-screen names, all copy, accessible names and announcements (table below).

How I checked it:
- Compared against `docs/handoffs/H-contract.md` §0–3, item by item: every feature off by default, the Live-only trails rule, X-ray never saved, `maskCoverage` < 2 % and `faces` = 0 hints, Polaroid rules inside the split, the 2,000-character link cap, the 50-recipe cap, the 6 s / 120-frame boomerang limit, and dropping audio.
- Checked that no jargon appears on screen ("model", "mask", "segmentation", "landmarks", "k-means", "luma", "Scene").
- Walked through the keyboard paths for the Lab sheet, Compare handle, S9 and the review sheet. Background updates never move focus.

Decisions made:
- **Compare replaces Hold to Compare** in the Studio, Live and the detail view.
  - Hold is hidden on touch and hard for motor-impaired users; the wipe covers its use when dragged to the edge.
  - The handle is a native range input whose value = percent of the width showing the original: arrows ±2, Page ±10, Home = all result, End = all original.
- **Progressive disclosure on phones.**
  - One new bottom-row button, **Lab · n**, opens a half sheet.
  - Each feature is one switch row, and its controls appear only when it is on.
  - Adjust and Lab are never open together. In Video mode, Sound moves to the top bar so the bottom row stays at 3 items.
  - At most 2 stage badges show at once.
- **Renamed:** "Subject & background" → **Person & background** (the finder only detects people); Palette → **Colour palette**; trail kind `sketch` → **Pencil** (avoids clashing with the Sketch group); `luma` → **Brightness**.
- **Person & background starts the person filters as a copy** of the current filters (minus Polaroid), so turning it on changes nothing until the user edits a side. This follows contract §0, "defaults never change output".
  - A required **Edit: Person · Background** switch sits above the tray.
  - Region icons on the pills, a "person filter 1 of 2" accessible name, a "Person: VHS settings" legend and a 1 s dim of the other region make the side being edited clear.
- **Ghost trails are not in shutter photos** (contract: Live and recording only). An info line tells the user. The switch is disabled on photos, with "Works in Live" and a Go Live link.
- **Finders are downloaded only after the user turns the feature on.** The size is shown in the row beforehand.
  - Turning the switch off cancels a download; a failure turns the switch back off with a reason.
  - A finder that isn't downloaded can't be turned on during recording.
- **Recipes from files, pasted text or links always go through S9**, with Not Now as the default focus. Recipes from your own list apply at once with Undo. The `#r=` part is stripped from the URL straight away.
- **Looks that match replace the current filters, with Undo.** They show at most 3 named looks.
- **Boomerang & Speed** sit behind a disclosure in the review sheet. The result is a separate new clip, the original is never changed, and "Back to original" drops the new clip.
- **Noun rule:** all Sketch → sketch; Sketch/Draft with any Draft → drawing; anything else → photo; video → video.
- **Draft is the 4th segment:** Sketch · Y2K · Retro · Draft, with no scrolling segmented control.

Copy table (paste into the strings; SR = accessible name or announcement only):

| Key | Text |
|---|---|
| **Lab** | |
| lab.button | Lab · {n} |
| lab.button (SR) | Lab, {n} effects on / Lab, no effects on |
| lab.title | Lab |
| lab.section.looks / motion / people / colour / share | Looks / Motion / People / Colour / Share |
| lab.on / off (SR) | {Feature} on. / {Feature} off. |
| lab.simplifiedTag | Simplified |
| lab.simplifiedHelp | Running at a lower quality to keep the preview smooth. Your photo will be full quality. |
| lab.lockedRecording (SR desc) | Download it before recording |
| **Downloads** | |
| dl.size.person / face | (6.2 MB download, first time only) / (0.2 MB download, first time only) |
| dl.progress | Downloading the {finder}… {loaded} of {total} MB |
| dl.start (SR) | Downloading the {finder}. |
| dl.ready (SR) | {Feature} is ready. |
| dl.cancel (SR) | Download cancelled. |
| dl.fail | Couldn't download the {finder}. Check your connection, then turn it on again. |
| dl.startFail | {Feature} couldn't start on this device. |
| finder names | person finder / face finder |
| **Compare** | |
| compare.button | Compare (`aria-pressed`) |
| compare.tags | Original / Result |
| compare.handle (SR name) | Compare: original on the left |
| compare.valuetext (SR) | {value} percent original / All result / All original |
| compare.recNote | Videos record the result only. |
| **X-ray** | |
| xray.name / desc | X-ray / See the lines and light in your picture. For looking only, never saved. |
| xray.view.legend (SR) / options | View / Edges · Brightness |
| xray.badge | X-ray: {view} / X-ray: {view} (not recorded) |
| xray.badgeClose (SR) | Turn off X-ray |
| xray.shutter (SR) | Photo taken without X-ray. |
| **Ghost trails** | |
| trails.name / desc | Ghost trails / Moving things leave a trail. Works in Live, videos and Live photos. |
| trails.disabled | Works in Live. |
| trails.disabled (SR on press) | Ghost trails works in Live. |
| trails.kind.legend (SR) | Trail kind |
| trails.kind | Ghost · Neon · Pencil |
| trails.kind.helpers | See-through copies follow you / Colour shows which way you move / Motion drawn as pencil strokes |
| trails.length / helper | Trail length / How long trails stay |
| trails.strength / helper | Strength / How bright the trails are |
| trails.strength.valuetext (SR) | Trail strength {value} percent |
| trails.captured (desc, shutter photo in Studio) | Trail captured in Live. |
| trails.setInLive (SR desc on locked Kind / Trail length) | Set in Live |
| trails.cantRecreate (Edit Again, trail not stored) | This photo's trail was captured in Live and can't be re-created. |
| trails.reducedMotion | Adds a lot of movement on screen |
| **Person & background** | |
| split.name / desc | Person & background / Give the person and the background different filters. |
| split.on (SR) | Person & background on. Person filters start as a copy. Choose Person or Background to edit. |
| split.edit.legend (SR) / options | Edit filters for / Person · Background |
| split.edit visible label | Edit: |
| split.switch (SR) | Editing person filters. / Editing background filters. |
| split.tray (SR) | Person filters / Background filters |
| split.pill (SR) | {Label}, {person/background} filter {n} of {total}, strength {value} percent |
| split.controls.legend | Person: {Label} settings / Background: {Label} settings |
| split.feather / helper | Edge softness / Softer blend around the person |
| split.polaroidTag | Background only |
| split.polaroidHint (radio description) | Frames the whole picture, so it goes in Background. |
| split.polaroidPress (SR) | Polaroid is background only. Switch to Background to add it. |
| split.noPerson | No person found. The background filters are used everywhere. |
| split.off (SR) | Person & background off. |
| **Face sparkle** | |
| face.name / desc | Face sparkle / Sparkles and frames that follow faces. |
| face.privacy | Faces are found on this device only. Nothing is sent anywhere, and no face data is saved. |
| face.kind.legend (SR) | Sparkle kind |
| face.kinds | Sparkles · Pixel hearts · Chrome frame · Spotlight |
| face.kind.hints | Y2K star twinkles / 8-bit hearts above you / Shiny retro frame / Soft light on your face |
| face.strength.valuetext (SR) | Sparkle strength {value} percent |
| face.noFace.live | No face found. Face the camera and make sure your face is well lit. |
| face.noFace.photo | No face found in this photo. |
| **Colour palette** | |
| palette.name / desc | Colour palette / See the main colours and try looks that match them. |
| palette.from.legend (SR) / options | Colours from / Photo · Result |
| palette.list (SR) | Main colours |
| palette.swatch (SR) | Copy {hex}, {share} percent of the picture |
| palette.copied | Copied {hex} |
| palette.copyFail | Couldn't copy. Select the code and copy it yourself. |
| palette.looks.heading | Looks that match |
| look.button (SR) | {Look} look: {Filters joined by "and"}. Replaces your filters. |
| look.applied | Applied {Look} · Undo |
| looks | Golden hour (Digicam + Glow, "Warm, glowing snapshot") · Midnight (Noir, "Moody black and white") · Electric blue (VHS + Glitch, "Neon tape glitch") · Pastel day (Polaroid, "Soft instant print") · Old soul (Sepia, "Antique brown tones") · Clean paper (Linework or Blueprint, "Crisp architect lines") |
| **Recipes** | |
| recipes.name / desc | Recipes / Save your look and use it again or share it. |
| recipes.save | Save Current Look |
| recipes.defaultName | {Labels} look |
| recipes.saved | Recipe saved |
| recipes.nameEmpty | Please enter a name. |
| recipes.full | You have 50 recipes, the most this app keeps. Delete one to save another. |
| recipes.empty | No saved recipes yet. |
| recipes.use (SR) | Use recipe {name} |
| recipes.more (SR) | More for {name} |
| recipes.menu | Download File · Copy Link · Rename · Delete |
| recipes.deleted | Recipe deleted · Undo |
| recipes.open / paste | Open Recipe File / Paste Recipe |
| recipes.using | Using {name} · Undo |
| recipes.linkCopied | Link copied. It shares your settings, not your photos. |
| recipes.linkTooLong | This recipe is too big for a link. Download the file instead. |
| recipes.downloaded | Recipe downloaded |
| detail.saveAsRecipe | Save as Recipe |
| **S9** | |
| s9.title | Use this recipe? |
| s9.filters / effects | Filters: {Label} {s} %, … / Effects: {list} (or "Effects: none") |
| s9.replace | This replaces your current filters and effects. Your photos aren't touched. |
| s9.download | Needs a one-time download of {size} MB. |
| s9.buttons | Not Now · Use Recipe |
| err.notRecipe | That isn't a LensLab recipe. |
| err.badLink | This recipe link is incomplete. Ask for the link again, or use the recipe file. |
| err.unknownStyle | This recipe uses styles this version doesn't have: {list}. |
| err.badValues | This recipe has settings this app can't use. |
| err.newer | This recipe was made with a newer version of LensLab Studio. Reload the page to update, then try again. |
| err.tooBig | That file is too big to be a recipe. |
| **Boomerang & Speed** | |
| vfx.disclosure | Boomerang & Speed |
| vfx.heading | Make a new clip |
| vfx.boomerang / helper | Boomerang / Plays forward, then backward. Uses the first 6 seconds. No sound. |
| vfx.speed options | 0.5× · 1× · 2× (SR: Half speed · Normal speed · Double speed) |
| vfx.speed.helper | Changing speed removes the sound. |
| vfx.make / disabledDesc | Make Clip / Choose Boomerang or a speed first |
| vfx.progress / hint | Making your clip… {pct} % / This takes about as long as the clip. |
| vfx.cancel | Cancel |
| vfx.title | Your new clip |
| vfx.back | Back to original |
| vfx.ready (SR) | New clip ready, {secs}. |
| vfx.fail | Couldn't make the new clip. Your original video is safe. |
| vfx.unsupported | Boomerang and speed aren't available in this browser. |
| vfx.saveTitle | {Labels} boomerang, {D Mon YYYY} / {Labels} video, {speed}, {D Mon YYYY} |
| **Draft** | |
| group.draft | Draft |
| picker.legend.draft (SR) | Draft styles |
| noun | drawing |
| hints | blueprint "White lines on blue" · linework "Crisp architect outlines" · crosshatch "Crossed pen shading" · stipple "Shading made of dots" |
| helpers | blueprint: Detail "More lines, smaller details" / Grid "More drafting grid lines" · linework: Detail "More shapes outlined" / Weight "Thicker outer lines" · crosshatch: Density "Closer hatching lines" / Contrast "Darker shadows, whiter paper" · stipple: Dots "More, finer dots" / Contrast "Darker shadows, whiter paper" |
| **Living grain** | |
| grain.name / desc | Living grain / Grain, dots and scan lines move like real film. Shows in Live and videos. |
| grain.photo | No change on a still photo. |
| grain.noneUse | None of your filters use grain right now. |
| grain.reducedMotion | Adds constant flicker. You've asked your device for less motion. |
| **Detail sheet** | |
| detail.effects | {filters} · {Feature} · {Feature} · {D Mon YYYY} |
| detail.split | Person: {Label} {s} % · Background: {Label} {s} % |

Contract changes I'd suggest (I did not edit `H-contract.md`):
1. §0 names: use **Person & background** instead of "Subject & background" (the person finder only finds people).
2. §2c: **styles are unique within a side**, not across both; settings memory is keyed by region + style. Add `scene.split.subject` per-layer params so the two sides can differ (they already carry params, so this may need no change).
3. §1c: record that **Compare replaces Hold to Compare**.
4. §2b: say explicitly that **shutter photos never include trails**, and that the Studio shows the info line.
5. §3b: add a 100 KB file-size cap on imported recipes, and say that the `#r=` hash is cleared on load.
6. §3c: add titles for derived clips ("{Labels} boomerang, date") and say that saving from the gallery detail creates a new item.

Needs from:
- **web-platform-engineer:** build `flows.md` §7 in `src/ui/lab-panel.js`, `wipe.js`, `palette.js`, `recipes.js`, `src/video-fx.js` and `src/style-catalog.js` (Draft group, hints and helpers above). Remove Hold to Compare, apply the new noun rule and the S9 dialog, and strip the hash.
- **Sable:** build the components in `flows.md` §7.19: the 4-segment group switch at 375 px, Lab sheet rows, the Compare handle, stage badges, Person/Background cues, swatches, the recipe list and S9, and the Boomerang group.
- **webassembly-expert:** the progress events need `loaded`/`total` in bytes for "2.1 of 6.2 MB". The load-failure reason should tell a network failure apart from an engine failure (they have different copy, §7.4). Also confirm whether a download can be cancelled.
- **indexeddb-expert:** the detail subtitle needs the saved `scene` (effects list) and `palette`. Store the derived-clip titles. Saving from the gallery detail is a new item.
- **opencv-js-expert:** the match-mood rules are mapped to the names above; the data lives in `src/ui/palette.js`.
- **qa-test-engineer:**
  - keyboard and screen-reader checks for the Lab sheet, the Compare handle (Home/End/arrows), the Edit Person/Background switch, S9 (default focus Not Now, Esc), recipe errors (each row in §7.11), a download failing offline, "No person/face found" announcement throttling, and Make Clip cancel;
  - remove the "Hold to Compare" tests.

Open questions for orchestrator:
1. **Ghost trails in shutter photos** (needs Allison): the contract says no. A photo with a frozen trail could look great, though, and is technically possible if the shutter reuses the current trail buffer. Do we keep "no"?
2. **Hold to Compare retirement:** do you accept it? If not, both stay, and Compare becomes "Split view".
3. **Uniqueness and settings with Person & background:** I chose unique styles per side, with per-side settings. This needs a settings shape change in `scene.js`. The alternative is unique across the whole picture, which is simpler but stops "Noir person on a Noir background with different grain".
4. **"Person & background" rename:** does it conflict with anything in Allison's spec wording? If her spec needs "Subject", I'll revert the name and keep the explanation in the description.
5. **Look presets** replace the current filters. Should they also switch on Lab features (for example Golden hour + Living grain)? I kept them filters-only so the result is predictable.
6. **Recipe links** carry settings only. Do you agree there should be no "Use and Save" in S9 (I left it out to keep the dialog short)?

---

## Follow-up note — applied orchestrator decisions H-D3, H-D8, H-D10 (H-contract §6)
Status: done (docs only, no commit). Files changed: `docs/design/flows.md` §7.1, §7.3, §7.7, §7.8; this file's copy table.

- **H-D3 (shutter photos include the current Ghost trail):**
  - Removed "Trails show in Live and videos, not photos." and the "(not photos)" note.
  - Trails are now unavailable only for **uploaded** photos ("Works in Live.").
  - A shutter photo keeps the frozen trail. In the Studio its switch can turn the trail off and back on, and the description reads "Trail captured in Live."
  - Kind and Trail length are locked, with the description "Set in Live".
  - New copy: `trails.captured`, `trails.setInLive`, `trails.cantRecreate`. Open question 1 above is closed.
- **H-D8 (wide Live):** Lab is a collapsible section in the right-hand column below Adjust, with no Lab button and no sheet. Its open/closed state is shared with the Studio's section. Phones keep the Lab button and half sheet.
- **H-D10 (Polaroid on the Person side):** "Background only" is confirmed. It is short, factual and fits a chip tag.
  - It replaces my earlier hint. The radio description is "Frames the whole picture, so it goes in Background."
  - Pressing the chip announces "Polaroid is background only. Switch to Background to add it."

New needs from:
- **webassembly-expert:** confirm whether the frozen trail from the shutter is kept separately from the stack result. If it is, Strength stays adjustable in the Studio; if not, Strength is locked as well ("Set in Live").
- **indexeddb-expert:** confirm whether a saved shutter photo stores its frozen trail, so that Edit Again can restore it. If not, Edit Again shows `trails.cantRecreate`, with the switch off and disabled.
