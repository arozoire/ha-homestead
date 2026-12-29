# Panel design rules

How the "Garden" panel looks and behaves. Read this before proposing a UI change; for anything beyond a small fix, open an issue with a sketch first. Design proposals that go against these rules will be asked to change.

## Who uses it, and where

- **Mostly on a phone, outdoors**: one hand, gloves or dirty fingers, sun on the screen. A computer is the second case.
- The user wants to **log something in a few seconds** and leave. Every extra tap or field costs.
- Many users are not technical. No jargon in the interface ("sensor entity", "payload"…).

## Navigation (fixed)

- **Five sections, never more**: 📓 Diary · 📅 Calendar · 🗺️ Map (🏡 Garden on a computer) · 📈 Analysis · ⋯ More. On a phone they are the bottom bar; on a computer a menu on the left (it can be collapsed to icons).
- New features go **inside** an existing section: a box in the zone or plant card, a box in the Diary, a page in More. Do not add a sixth tab.
- Shortcuts (pinned zones and modules) are the user's own: a row of chips under the header on a phone, "My zones" under the menu on a computer. Do not put features there.
- **Back and forward** (browser, mouse buttons) move between the panel's pages: every page (section, zone page, plant page, plan) is a history entry, an open form one more (back closes it). A new page must keep this working.

## Pages (computer)

- A **top bar** over every page: the page title ("Garden – Orchard"), 🔔 notices with their number (weather alerts, late and today's tasks, zones to water, supplies running out or expiring; a tap opens the list, each line opens its page) and ⚙️ settings. New things that want attention go into the notices, not into a new button.

- **Garden**: the map, with weather, today, to do, in harvest, the zones and the latest events beside it.
- **Zone page**, the same for **every kind of zone**: the plan (if the zone is drawn) above a small map on the left; on the right the box of the zone's kind first (hens, compost, firewood, bees, water…), then what the zone holds: plants, harvest, today here (soil, water), to do, supplies, diary, photos. A box shows up because there is something in it (a plant, a bag), not because of the zone kind. The fields of the zone are behind "Zone card".
- **Plant page**: its zone's plan and a small map on the left; on the right its data (now, to do, diary, seasons, crop sheet, photos); the fields are in a closed "Edit" box at the bottom.
- An event on a **plant** offers the plant jobs wherever the plant grows (an apple tree in the hen yard is pruned and harvested); an event on a **zone** offers the jobs of its kind.
- **Modules** (backyard animals, bees, water and fish, woodland, houseplants, compost) can be switched off. A switched-off module must disappear from menus, zone kinds and event kinds. A new animal or zone family goes into a module, existing or new.
- **Projects** are an extra: a switch of their own (`settings.projects`), off until chosen. They stay an archive (one budget figure, photos, receipts, notes): no steps, deadlines, shopping lists or notifications.

## Look

- **Home Assistant theme variables only**: `--primary-color`, `--primary-text-color`, `--secondary-text-color`, `--card-background-color`, `--secondary-background-color`, `--divider-color`, `--error-color`, `--warning-color`, `--success-color`, `--info-color`, `--deep-orange-color` (temperature in charts), plus the panel's `--homestead-accent`. The panel must look right in light **and** dark themes. No hard-coded backgrounds. On a computer the ground is `--hs-ground` and the selected item `--hs-soft`, both mixed from theme variables.
- Semantic colours only where they mean something: green = fine / done, orange = soon / careful, red = late / problem, blue = water and rain.
- **Emoji as icons** (🍅 🐔 💧 📸…). No icon fonts, no image icons, no external assets.
- Cards: rounded corners, generous spacing. On a computer: white cards (16 px corners, a light shadow, no border) on a grey ground; on a phone a thin divider border. Dense tables only in Analysis.
- The weather strip stays compact on a computer: one short line of numbers per day.
- No animations beyond what helps understanding (a bar filling, a sheet opening). Blinking is only for urgent alerts on the map (`alerts.js`: frost or cold today or tomorrow, heat over a crop's limit, a cold shelter), slow (2 s) and off with `prefers-reduced-motion`; everything else keeps a still border. Colour never speaks alone: a small icon and the reason in words go with it.

## Touch and layout

- **Touch targets at least 44 px high** (40 px for secondary buttons in a row). Big primary buttons for the main action of a screen.
- Must work at **390 px wide** without horizontal scrolling, and on a wide screen (the map sits beside the content).
- While typing, the bottom bar hides (the keyboard is up); after leaving a field it comes back with a short delay. Do not break this.
- Forms: the fewest fields possible; everything else prefilled (today's date, last unit used, the zone you came from). Optional fields go in a closed `<details>`.
- Overlays: use the existing sheet pattern (`_sheet`) for small editors, the lightbox for pictures.
- Long lists: show the recent items first and a "show older" button; never render thousands of rows.

## Words

- Short labels, plain words, one idea per line. Numbers with their unit.
- Every visible text goes through `this.t(...)` with keys in all 6 `frontend/i18n/*.json` files.
- Dates through the panel's date helper (it follows the user's HA date format); units through `deg`, `rainText`, `formatArea`… (metric or imperial).

## Behaviour

- **Show what can be computed** instead of asking for it (counts, balances, seasons, the next good day). A setting the whole house shares is asked once, in a card that disappears once answered (map background, crop calendar), and can be changed later under *More*.
- **Map backgrounds**: the built-in satellite, streets and blank plan, plus the house's own (internet WMS/XYZ, aerial photos). The house chooses the default; each device may keep its own through the map's layer button. Zones and plants never move with the background.
- Advice says **why** and **from what data** when possible ("rain 2 mm from Open-Meteo, soil sensor unavailable").
- Writes go through Home Assistant services (`call_service` with `return_response`); the panel never edits storage directly.
- Data updates arrive live; a redraw must not lose what the user is typing or where they scrolled.
- Photos: every picture goes into the phone's queue first and leaves it only once the server has it (same path for the round, "Photo now", a redo and any new page that takes photos). The queue is always visible (diary, bell, the zone's photos) with send, save and discard; a picture the server refuses stays with the reason. A zone or plant can have several viewpoints: each shot, guide, comparison and time-lapse belongs to one.

## Technical constraints

- One vanilla web component, `frontend/homestead-panel.js`, built with the small `h()` helper. **No framework, no build step, no CDN**; Leaflet is vendored in `frontend/vendor/`.
- The component is split in browser modules, moved out one area at a time when that area is worked on (never in one big move): `core.js` (texts, units, dates, small helpers, the phone's photo store), `styles.js` (CSS), `photos.js` (camera, queue, viewpoints, history), `plan.js` (zone in plan), `calendar.js` (calendar and weather strip), `analysis.js` (analysis over the years), `csv.js` (CSV import), `maps.js` (map backgrounds, aerial photos), `geotiff.js` (reads a GeoTIFF), `planner.js` (the plan, all activities), `animals.js` (animal cards), `week.js` (the week), `storms.js` (storms and their damage), `alerts.js` (alerts on the map, skip), `projects.js` (garden projects). A part is a class whose methods are added to the panel (`mixin` in `core.js`), so its code reads like the rest of the panel.
- Every module is imported with the version of the integration: ``await import(`./core.js${V}`)`` with `V = new URL(import.meta.url).search`. A plain `import "./core.js"` would load a second copy (other URL) and an update could mix old and new files from the browser cache.
- A module imports from `core.js` each name it uses; `tests/test_panel_modules.py` checks it, and `tests/panel/panel.test.cjs` opens every page in a browser.
- Per-device choices (shortcuts, map shown or not) live in `localStorage`, wrapped in try/catch. Choices for the whole house live in the stored data.
- Test the screens you touch at phone and computer width. A screenshot in the PR helps the review.
