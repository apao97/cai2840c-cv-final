## HANDOFF — indexeddb-expert — Wave A: gallery database
Status: done
Files changed: src/db.js
What I did:
- sketch-studio v1 schema exactly as skill indexeddb-schema-migrations (sketches, images, settings, history + indexes), fall-through switch on oldVersion.
- Contract API: saveSketch, listSketches, getImage, renameSketch, deleteSketch, getSettings, setSetting, exportAll, storageInfo, requestPersistence, resetAll. Extras: getSketch, countSketches, deleteOldest, logHistory, openDB, closeDB, dbEvents, MESSAGES, _setIndexedDB (tests).
- saveSketch = ONE readwrite tx over sketches+images+history; Blobs are validated to exist before the tx; no non-IDB await inside any tx.
- onblocked / onversionchange (close + 'outdated') / VersionError → dbEvents; QuotaExceededError → friendly message with name preserved.
How I checked it: node --check; fake-indexeddb tests (tests/unit/db.test.mjs, wave D).
Decisions made:
- listSketches reads metadata via a createdAt 'prev' cursor, then thumbs in a second readonly tx (two short txs; no Blob reads for the full images).
- exportAll uses one short readonly tx per sketch so the caller can await zip-building between items.
- Retry once after AbortError/InvalidStateError (browser-closed connection), never after quota errors.
Needs from: web-platform-engineer — call requestPersistence() once after the first successful save; listen to dbEvents for banners; revoke object URLs for thumbs.
Open questions for orchestrator: none
