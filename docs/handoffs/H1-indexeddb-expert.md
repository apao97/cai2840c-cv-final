## HANDOFF — indexeddb-expert — Wave H: scene, palette, recipes (H-contract §3b, §4)
Status: done
Files changed: `src/db.js`

What I did:
- **`saveSketch({ ..., scene, palette })`**
  - `scene` is optional and must be a plain object. It is stored as a structured-clone copy **without `view`**, and the caller's object is not changed.
  - `layers` is still written for older code, taken from `scene.layers` (the bottom/background stack). `scene.layers` wins over a separate `layers` argument. If the scene has no `layers` but `layers` is passed, it is copied into the stored scene.
  - `style`/`params` still come from the top layer of that stack.
- **`palette`** is optional: an array of 0–8 `'#rrggbb'` strings, stored as given.
- `listSketches`, `getSketch` and `exportAll` return `scene`/`palette` as part of the record. Older items have neither field.
- **`sceneOf(meta)`**: returns `meta.scene`, or `{layers: layersOf(meta)}` for older items. That is a valid Scene with every feature off.
- **Recipes**, stored in settings key `'recipes'` as `[{id, name, created, scene}]`, newest first, max 50 (oldest dropped):
  - `getRecipes()` returns the list, or `[]`.
  - `saveRecipe({name, scene, id?, created?})` returns the stored recipe. `name` is trimmed and capped at 120 characters. `id` defaults to a UUID and `created` to an ISO time of now. `view` is removed from the scene. Saving a recipe with an existing id replaces it and moves it to the front. The read and write happen in one readwrite transaction over `settings`.
  - `deleteRecipe(id)` returns `true` or `false`.
- New exports: `MAX_PALETTE = 8`, `MAX_RECIPES = 50`.
- **Validation:** everything is checked before any transaction opens, and bad input throws a developer `TypeError` with nothing written:
  - The scene and recipe must be plain objects.
  - A scene must hold only cloneable data, so functions are rejected.
  - `scene.layers` follows the same 1–3 layer rules as before, and a recipe must have it.
  - Palette colours must be hex strings.
  - A recipe needs a non-empty name. `id` must be a non-empty string and `created` must parse as a date, when given.
- **Boomerang/speed clips** are ordinary video saves (`mediaType:'video'`, caller title, optional `scene`). No new code was needed.
- No DB version change: `DB_VERSION` is still 1, and no stores or indexes changed.

How I checked it:
- `node --check src/db.js`: OK.
- `cd tests && npm run -s test:unit`: 127/127 pass.
- Ad-hoc fake-indexeddb script `/tmp/f-idb/check-h.mjs` (outside the repo). It checked:
  - A scene with `split`/`grain`/`view` saves without `view`, `layers` comes from `scene.layers`, and the palette round-trips through list and export.
  - An older item has no scene, and `sceneOf` turns it into layers only.
  - A scene with no `layers` plus a `layers` argument gets those layers copied in.
  - A video item saves a scene.
  - 9 bad scene/palette inputs throw `TypeError` and write nothing.
  - Recipes: newest first, replace by id, the 50 cap, delete, and 9 bad inputs throw `TypeError` and change nothing.
- The earlier F, G and video check scripts still pass.

Decisions made:
- db.js does only light validation. Strict validation and dropping unknown fields belong to `src/scene.js` (contract §0, §3b), so db.js stores the scene as given apart from `view`. `meta.layers` is the cleaned copy (strength defaulted).
- Trail pixels (`extras.trail`) are never stored, as H-D11 says. Nothing in db.js handles them.
- Recipes live in the existing `settings` store instead of a new store, so no version bump is needed. `getSettings()` will include a `recipes` key as well.
- The recipe `name` is capped at 120 characters, like titles. That is my assumption; the contract gives no limit.

Needs from: web-platform-engineer
1. Pass `scene: currentScene` (with or without `view`; db strips it) and, if the palette is known, `palette: hexes` to `db.saveSketch`. Do this for photo saves and for video, boomerang and speed saves.
2. Use `db.sceneOf(meta)` for Edit Again.
3. `src/ui/recipes.js` should call `db.getRecipes`/`saveRecipe`/`deleteRecipe` after `scene.js` has strictly validated the recipe.
4. Ignore the `recipes` key in any UI that lists `getSettings()`.

Needs from: qa-test-engineer — No existing tests fail. Suggested additions to `tests/unit/db.test.mjs`:
1. Scene and palette round-trip, with no `view` stored and `layers` equal to `scene.layers`.
2. `sceneOf` on an older item.
3. Bad scene/palette throws `TypeError` and the count does not change.
4. Recipes: order, replace by id, the cap at 50, delete, and bad input.

Open questions for orchestrator: none. No commands were denied, I edited no tests or other files, and I did not commit.
