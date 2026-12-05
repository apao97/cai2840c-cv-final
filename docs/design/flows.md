# Flows, states and copy — Photo-to-Sketch Studio

Owner: Wren (ux-designer-apple-hig). Inputs: skills `hig-interaction-design`, `accessibility`, `hang-recovery`, `storage-quota-persistence`, `sketch-style-algorithms`.
Consumers: Sable (`visual-spec.md`, `styles.css`), web-platform-engineer (`index.html`, `src/app.js`).

The image leads; controls recede. Each screen has **one primary action**. Every action answers within 100 ms (a pressed state, progress or a toast).

## 1. Screen inventory

| # | Screen / surface | Element | Primary action | Secondary |
|---|---|---|---|---|
| S0 | Launch (engine loading) | Inline status in the Start screen, not a blocking overlay | — (Choose Photo / Take Photo disabled until ready) | Reload (on failure), Repair |
| S1 | Start (no photo yet) | Main view "Studio", empty state | **Choose Photo** | Take Photo |
| S2 | Camera | `<dialog>` sheet | **Capture** | Cancel, Switch camera (only if > 1 camera) |
| S3 | Studio (photo loaded) | Main view "Studio" | **Save to Gallery** | Style picker, Detail, Contrast, Ink mode, Hold to Compare, New Photo |
| S4 | Gallery | Main view "Gallery" | (open a sketch) | Export all |
| S5 | Sketch detail | `<dialog>` sheet | **Download** | Compare, Rename, Edit Again, Delete |
| S6 | Repair | `<dialog>` sheet | — (list of independent tools) | Restart engine, Request persistent storage, Export gallery, Reset app data, DevTools help |
| S7 | Confirm reset | `<dialog>` alert | **Cancel** (default, safe) | Delete Everything (destructive) |
| — | Toast | Polite live region, bottom centre | Optional action button (Undo, Open Repair) | — |
| — | Banner | Top of main view, persists until resolved | Optional action (Reload) | — |

Top toolbar (always visible): app name "Sketch Studio" · segmented control **Studio | Gallery** · **Repair** button (wrench icon + text label).

## 2. Core flow

```
Launch ─► S1 Start ──Choose Photo──► (file picker) ──► S3 Studio
                 └─Take Photo──► S2 Camera ──Capture──► S3 Studio
S3 Studio: pick style ─► adjust Detail/Contrast (live, debounced) ─► Save to Gallery
          ─► toast "Saved to Gallery" [View] ─► S4 Gallery (newest first)
S4 Gallery ─► tap card ─► S5 Detail ─► Download | Rename | Edit Again (back to S3 with saved style+params) | Delete (+Undo)
Toolbar Repair ─► S6 Repair ─► Reset app data ─► S7 Confirm
```

### 2.1 First visit (OpenCV loading)
1. The page renders at once; the engine loads in the worker.
2. S1 shows the status line **"Getting the sketch engine ready…"** with an indeterminate progress bar (animated stripe; static under reduced motion) and the size hint "(about 3.5 MB, first visit only)".
3. Choose Photo and Take Photo stay visible but disabled (`aria-disabled`, explained by the status line, which is the `aria-describedby` of both buttons).
4. Ready → status changes to **"Ready. Choose a photo to start."**, buttons enable, polite announcement.
5. 30 s timeout or load error → status **"The sketch engine didn't load. Check your connection and reload the page."** with **Reload** and **Repair** buttons.
6. A user who picks a photo before ready is not possible (buttons disabled).

### 2.2 Upload
1. Choose Photo opens the native picker (`accept="image/*"`). Drag-and-drop onto S1 also works.
2. Decoding → S3 appears with the photo and status "Preparing photo…".
3. Large photo (> 2048 px) → silently downscaled; the info line under the canvas shows "2048 × 1536 (resized from 4032 × 3024)".
4. Not an image / undecodable → toast (error): **"That file isn't a photo we can open. Try a JPEG or PNG."** Stay on S1.

### 2.3 Camera
1. Take Photo opens S2 immediately with **"Allow camera access to take a photo."** and a **Cancel** button (the permission prompt may never be answered; we never block on it).
2. Granted → live preview (mirrored for the front camera only on screen), **Capture** enabled.
3. Capture → shutter flash (opacity only) → camera stops (all tracks) → S3 with the frame (not mirrored).
4. Cancel / Esc / closing the sheet → stop all tracks; focus returns to Take Photo.
5. Errors (sheet stays open with the message and **Choose Photo Instead**):

| Error | Copy |
|---|---|
| `NotAllowedError` / `SecurityError` | "Camera is blocked. Use Choose Photo, or allow the camera in site settings." |
| `NotFoundError` / `OverconstrainedError` | "No camera was found. Use Choose Photo instead." |
| `NotReadableError` / `AbortError` | "The camera is busy in another app. Close it and try again." |
| No `navigator.mediaDevices` (insecure page) | "The camera needs a secure (https) page. Use Choose Photo instead." |

### 2.4 Choose style
- Segmented control (native radios) **Pencil · Ink · Charcoal**; arrow keys move and select; the selected segment has a checkmark and heavier weight (not colour alone).
- Changing style re-renders the preview at once (no debounce needed).
- Ink shows an extra two-option control **Lines · Fill** (`params.mode`); hidden for other styles.
- Last used style and slider values are remembered (settings) and restored next visit.

### 2.5 Adjust Detail / Contrast
| Slider | Range | Default | Step | Label | `aria-valuetext` |
|---|---|---|---|---|---|
| Detail | 0–100 | 50 | 1 | "Detail" + value | "Detail 60 of 100" |
| Contrast | 0–100 | 50 | 1 | "Contrast" + value | "Contrast 40 of 100" |
- Helper text under each label: Detail "More lines and finer texture"; Contrast "Darker lines, whiter paper".
- Live preview while dragging: renders are debounced 120 ms and the latest wins; a subtle "Updating…" chip shows only if a render takes > 300 ms (no flashing spinner).
- Keyboard: arrows ±1, Page Up/Down ±10, Home/End (native range input).
- **Reset** link restores 50/50.
- **Hold to Compare** (press-and-hold button, or hold Space while it has focus) shows the original photo; release returns to the sketch.

### 2.6 Save
1. Save to Gallery → button shows "Saving…" and is disabled; the full-size render (≤ 2048 px) runs in the worker.
2. Success → toast **"Saved to Gallery"** with **View** action; gallery badge count updates. After the first save, the app asks for persistent storage once (no UI unless the browser shows its own prompt).
3. Storage full → toast (error, stays 8 s) **"Storage is full. Delete or export some sketches."** with **Open Repair**; Repair offers "Delete Oldest 10" and "Export Gallery".
4. Engine timeout → **"That took too long, so we restarted the engine. Try a smaller photo."**
5. Other failure → **"Couldn't save this sketch. Please try again."**

### 2.7 Gallery
- Grid of cards (thumb + title + style + date), newest first, 24 per page, **Show More** button for the next page.
- First-run note above the grid: **"Sketches are stored only in this browser."**
- Empty: **"Your sketches will appear here."** + "Sketches are stored only in this browser." + button **Go to Studio**.
- Loading: skeleton cards (static under reduced motion), status "Loading your gallery…".
- Error: **"Couldn't open your gallery."** + **Open Repair**.
- Each card is a button; accessible name "Pencil sketch, saved 5 Dec 2026: <title>".

### 2.8 Open / delete sketch (S5)
- Opens a sheet with the sketch; **Hold to Compare** shows the original.
- **Download** (primary) saves the PNG; filename `<title>.png`.
- **Rename** inline text field; Enter saves, Esc cancels; empty name → "Please enter a name."
- **Edit Again** loads the original into the Studio with the saved style and sliders.
- **Delete** (destructive, red text) → sheet closes, card disappears, toast **"Sketch deleted"** with **Undo** for 6 s. Deletion is committed when the toast expires.

### 2.9 Repair panel (S6)
Plain-language list, each row independent:
1. **Sketch engine** — status (Ready / Loading / Stopped), OpenCV version, last render time. Button **Restart Engine** → "Engine restarted."
2. **Storage** — "Using 12.4 MB of 2,048 MB". Persistence line:
   - granted: "Your gallery is protected from automatic cleanup."
   - not granted: "Your browser may clear old sketches if space runs low. Export to keep copies." + **Protect My Gallery** (calls `persist()`).
   - Button **Delete Oldest 10** (confirm via toast Undo is not possible; uses S7-style confirm).
3. **Export Gallery** — downloads `sketch-studio-export-YYYY-MM-DD.zip` (originals, sketches, `sketches.json`). Progress "Exporting 3 of 12…".
4. **Reset App Data** (destructive) → S7: title "Delete all sketches and settings?", body "This removes everything Sketch Studio stored in this browser. Export first if you want to keep your sketches.", buttons **Cancel** (default focus) and **Delete Everything**.
5. **Still stuck?** — short Chrome DevTools steps (Application → Storage → Clear site data) and a link to the README recovery section.

## 3. Required states per screen

| Screen | Empty | Loading | Error | Permission denied |
|---|---|---|---|---|
| S0/S1 Start | Hero: "Turn a photo into a sketch." + Choose Photo / Take Photo | "Getting the sketch engine ready…" + progress | "The sketch engine didn't load. Check your connection and reload the page." + Reload, Repair | n/a (camera handled in S2) |
| S2 Camera | "No camera was found. Use Choose Photo instead." | "Allow camera access to take a photo." + Cancel | "The camera is busy in another app. Close it and try again." | "Camera is blocked. Use Choose Photo, or allow the camera in site settings." |
| S3 Studio | (falls back to S1 when no photo) | "Preparing photo…", "Updating…" chip, "Saving…" | Render error: "Couldn't update the sketch. Try again or restart the engine in Repair." · Timeout copy above | Storage persistence refused: informational only, in Repair |
| S4 Gallery | "Your sketches will appear here." | Skeleton + "Loading your gallery…" | "Couldn't open your gallery." + Open Repair; DB blocked banner | Private mode / storage disabled: "This browser is not letting Sketch Studio store sketches (private window or storage disabled)." |
| S5 Detail | (sketch missing) "That sketch no longer exists." | "Opening sketch…" | "Couldn't open this sketch." | n/a |
| S6 Repair | Storage API missing: "Storage details aren't available in this browser." | "Checking storage…" | Each tool reports its own error inline | Persistence denied: not-granted copy above |

### Cross-cutting banners
| Trigger | Banner copy | Action |
|---|---|---|
| IndexedDB upgrade `blocked` | "Close other Sketch Studio tabs to finish updating." | — (clears itself when unblocked) |
| `versionchange` (another tab upgraded) | "Sketch Studio was updated in another tab. Reload this tab to keep going." | Reload |
| `VersionError` (this tab is old) | "A newer version of Sketch Studio is open in this browser. Reload to update." | Reload |
| Engine failed twice | "The sketch engine stopped. Restart it in Repair or reload the page." | Open Repair |

## 4. Copy deck (single source for UI strings)

| Key | Text |
|---|---|
| app.name | Sketch Studio |
| nav.studio / nav.gallery / nav.repair | Studio / Gallery / Repair |
| start.title | Turn a photo into a sketch. |
| start.subtitle | Pencil, ink or charcoal — processed on your device. Nothing is uploaded. |
| btn.choose | Choose Photo |
| btn.camera | Take Photo |
| btn.capture / btn.cancel | Capture / Cancel |
| btn.save | Save to Gallery |
| btn.saving | Saving… |
| btn.newPhoto | New Photo |
| btn.compare | Hold to Compare |
| btn.reset | Reset |
| style.pencil / ink / charcoal | Pencil / Ink / Charcoal |
| ink.lines / ink.fill | Lines / Fill |
| engine.loading | Getting the sketch engine ready… |
| engine.ready | Ready. Choose a photo to start. |
| engine.failed | The sketch engine didn't load. Check your connection and reload the page. |
| engine.timeout | That took too long, so we restarted the engine. Try a smaller photo. |
| render.updated (SR only) | Sketch updated |
| save.ok | Saved to Gallery |
| save.quota | Storage is full. Delete or export some sketches. |
| save.fail | Couldn't save this sketch. Please try again. |
| gallery.empty | Your sketches will appear here. |
| gallery.note | Sketches are stored only in this browser. |
| delete.toast / undo | Sketch deleted / Undo |
| persist.yes | Your gallery is protected from automatic cleanup. |
| persist.no | Your browser may clear old sketches if space runs low. Export to keep copies. |

## 5. Accessibility behaviour (interaction)
- Native elements only: `<button>`, `<input type="range">`, `<input type="radio">`, `<input type="file">`, `<dialog>`.
- Focus moves into each dialog (first control, or Cancel for destructive alerts) and back to the trigger on close; Esc closes.
- One polite live region announces: engine ready, "Sketch updated" (at most once per 2 s), saved, deleted, errors. Errors in banners use `role="alert"`.
- Visible focus ring on every control; hit targets ≥ 44 × 44 px.
- Gallery cards: buttons inside a list; Delete reachable by keyboard inside the detail sheet.
- Hold to Compare also works with Space/Enter held down on the focused button.
- Reduced motion: no slides or scale; only opacity fades ≤ 150 ms. Reduced transparency: opaque surfaces (Sable).

## 6. Hand-off notes
- To Sable: components = toolbar, segmented control (3 and 2 options), slider with label/value/helper, primary/secondary/destructive/link buttons, status line with progress bar, canvas stage with "Updating…" chip, card grid, sheet dialog, alert dialog, toast with action, banner, skeleton card.
- To web-platform-engineer: states and copy above; debounce 120 ms; toast durations 4 s (info), 6 s (undo), 8 s (error).
