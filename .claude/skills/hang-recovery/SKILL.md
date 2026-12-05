---
name: hang-recovery
description: Keep the app from freezing and recover when it does — load timeouts, a render watchdog that terminates and respawns the worker, blocked-database messages, and the in-app Repair panel. Use when handling stuck spinners, OOM errors, blocked IndexedDB upgrades or designing recovery UI.
---

# Hang recovery (S10)

Co-owners: webassembly-expert, qa-test-engineer · Also used by: indexeddb-expert, Wren, web-platform-engineer
Full research: `docs/05-troubleshooting-hangs.md`

## Failure → defence
| Failure | Defence in code |
|---|---|
| opencv.js never loads | `engine.ready` rejects after 30 s; show Reload + help |
| Filter runs forever / huge image | Downscale to ≤ 2048 px; **watchdog** per render (15 s): `worker.terminate()` (kills it immediately) → spawn a new worker → reject with "Processing took too long and was reset" |
| Wasm out of memory | Worker posts `error`/`fatal` or dies → `engine.restart()` automatically once, then tell the user |
| IndexedDB upgrade blocked by another tab | `request.onblocked` → banner "Close other tabs of Sketch Studio to finish updating"; every connection handles `onversionchange` with `db.close()` |
| Outdated tab (`VersionError`) | Banner "A newer version is open — reload" |
| Camera prompt ignored | Don't await forever: show "Waiting for camera permission…" with Cancel |
| Main thread long tasks | No OpenCV on main thread; `toBlob` (async) instead of `toDataURL` |

## Repair panel (UI contract)
- **Restart engine** → `engine.restart()`
- **Storage**: `usage / quota` from `navigator.storage.estimate()`; **Request persistent storage**
- **Export gallery** (download all sketches)
- **Reset app data** → close DB, `indexedDB.deleteDatabase('sketch-studio')` (handle its `blocked` too), reload

## Tests to run (QA)
- Inject a `while(true)` style in dev → watchdog fires, UI recovers, next render works.
- Render 50× → heap plateaus.
- Open two tabs, bump DB version in one → the other closes its connection; no infinite spinner.
- Block `opencv.js` in DevTools (Network request blocking) → timeout message appears.
