// README screenshots: the King's kitchen garden (Potager du Roi, Versailles) as demo data, drawn over its aerial
// photo (docs/images/demo-aerial.jpg: IGN BD ORTHO, Licence Ouverte 2.0), in the fake Home Assistant of the panel
// tests (tests/panel/index.html). Run: NODE_PATH=$(npm root -g) node scripts/readme_screenshots.cjs
const http = require("http");
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");

const ROOT = path.resolve(__dirname, "..");
const OUT = path.join(ROOT, "docs/images");
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".css": "text/css", ".jpg": "image/jpeg", ".png": "image/png", ".svg": "image/svg+xml" };
// The aerial photo covers this box (a WMS GetMap in EPSG:4326, 2000 × 1523 px after resizing).
const BOX = { west: 2.1185, east: 2.1255, south: 48.797, north: 48.8005, w: 2000, h: 1523 };
const lonlat = ([x, y]) => [+(BOX.west + (x / BOX.w) * (BOX.east - BOX.west)).toFixed(7), +(BOX.north - (y / BOX.h) * (BOX.north - BOX.south)).toFixed(7)];
const ring = (pts) => ({ type: "Polygon", coordinates: [[...pts.map(lonlat), lonlat(pts[0])]] });
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const shrink = (pts, f) => {
  const c = [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
  return pts.map((p) => mix(c, p, f));
};
const centre = (pts) => [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];

function demo(today) {
  const day = (n) => new Date(Date.parse(today) + n * 86400e3).toISOString().slice(0, 10);
  // Corners of the Grand Carré and the fountain in the middle, in pixels of the photo.
  const TL = [510, 515], TR = [1135, 700], BR = [960, 1285], BL = [325, 1000], C = [728, 860];
  const T = mix(TL, TR, 0.5), R = mix(TR, BR, 0.5), B = mix(BR, BL, 0.5), Lf = mix(BL, TL, 0.5);
  const quarters = [[TL, T, C, Lf], [T, TR, R, C], [Lf, C, B, BL], [C, R, BR, B]].map((q) => shrink(q, 0.86));
  const espalier = [[1205, 735], [1462, 810], [1350, 1045], [1100, 955]];
  const zones = [
    { id: "zr", name: "Potager du Roi", kind: "vegetable_garden", geometry: ring([[500, 500], [1470, 785], [1352, 1050], [965, 1295], [318, 1003]]), watering: "hose", photo_views: [] },
    ...quarters.map((q, i) => ({ id: `c${i + 1}`, name: `Carré ${i + 1}`, kind: "vegetable_garden", parent_id: "zr", geometry: ring(q), photo_views: [] })),
    { id: "es", name: "Espaliers", kind: "orchard", parent_id: "zr", geometry: ring(espalier), photo_views: [] },
    { id: "gh", name: "Greenhouses", kind: "greenhouse", shelter: "unheated", geometry: ring([[960, 460], [1125, 520], [1105, 635], [925, 585]]), photo_views: [] },
    { id: "co", name: "Hens", kind: "coop", photo_views: [] },
    { id: "wd", name: "Woodland", kind: "woodland", photo_views: [] },
    { id: "cp", name: "Compost", kind: "compost", photo_views: [] },
  ];
  const crops = [
    ["Tomato", "Cœur de bœuf", "Solanum lycopersicum", 12], ["Basil", null, "Ocimum basilicum", 10],
    ["Lettuce", "Merveille d'hiver", "Lactuca sativa", 18], ["Leek", "Bleu de Solaise", "Allium porrum", 30],
    ["Savoy cabbage", null, "Brassica oleracea", 12], ["Strawberries", "Gariguette", "Fragaria × ananassa", 20],
    ["Asparagus", null, "Asparagus officinalis", 30], ["Artichoke", "Gros vert de Laon", "Cynara cardunculus", 6],
  ];
  const plantings = crops.map(([name, variety, species, quantity], i) => {
    const q = quarters[Math.floor(i / 2)];
    const at = lonlat(mix(centre(q), i % 2 ? q[1] : q[3], 0.45));
    return { id: `p${i + 1}`, name: variety ? `${name} ${variety}` : name, variety, species, plant_type: name === "Basil" ? "herb" : "vegetable", kind: "group", quantity, origin: "planted", planted_on: `${today.slice(0, 4)}-04-${String(10 + i).padStart(2, "0")}`, status: "active", zone_id: `c${Math.floor(i / 2) + 1}`, longitude: at[0], latitude: at[1], positions: [], photo_views: [] };
  });
  const trees = [["Pear", "Bon-Chrétien", "Pyrus communis"], ["Pear", "Bon-Chrétien", "Pyrus communis"], ["Pear", "Bon-Chrétien", "Pyrus communis"], ["Pear", "Doyenné du Comice", "Pyrus communis"], ["Pear", "Doyenné du Comice", "Pyrus communis"], ["Pear", "Louise-Bonne", "Pyrus communis"], ["Apple", "Calville blanc", "Malus domestica"], ["Apple", "Reinette du Mans", "Malus domestica"], ["Apple", "Api étoilé", "Malus domestica"]];
  trees.forEach(([name, variety, species], i) => {
    const at = lonlat(mix([1222, 752], [1440, 816], i / 8));
    plantings.push({ id: `t${i + 1}`, name: `${name} ${variety} ${i + 1}`, variety, species, plant_type: "fruit_tree", origin: "existing", birth_year: 1990 + i, status: "active", zone_id: "es", longitude: at[0], latitude: at[1], positions: [], photo_views: [] });
  });
  const tasks = [
    { id: "k1", kind: "harvest", due_on: today, planting_id: "p4", title: null },
    { id: "k2", kind: "pruning", due_on: day(-10), planting_ids: trees.slice(0, 6).map((_, i) => `t${i + 1}`), done_ids: [], title: "Winter pruning of the espaliers" },
    { id: "k3", kind: "treatment", due_on: day(-5), zone_id: "es", title: "Copper before bud break" },
  ];
  const events = [
    { id: "e1", kind: "harvest", done_on: day(-1), planting_id: "p4", quantity: 4.5, unit: "kg" },
    { id: "e2", kind: "harvest", done_on: day(-3), planting_id: "p3", quantity: 2.2, unit: "kg" },
    { id: "e3", kind: "watering", done_on: day(-4), zone_id: "c1" },
    { id: "e4", kind: "mulching", done_on: day(-6), zone_id: "c2" },
    { id: "e5", kind: "harvest", done_on: day(-8), planting_id: "p5", quantity: 6, unit: "kg" },
    { id: "e6", kind: "eggs", done_on: day(-1), zone_id: "co", quantity: 7 },
  ];
  // The aerial photo under the map, as the app keeps it (0.32): three corners and the house's background.
  const map_images = [{ id: "aerial", name: "Potager du Roi", file: "map/aerial.jpg", corners: [[BOX.west, BOX.north], [BOX.east, BOX.north], [BOX.west, BOX.south]], source: "IGN BD ORTHO", width: BOX.w, height: BOX.h, opacity: 1 }];
  return { zones, plantings, tasks, events, map_images, photos: [], photo_plans: [], taxa: [], expenses: [], tools: [], seeds: [], crops: [], fish_species: [], fish_lots: [], supplies: [], products: [], settings: { crop_calendar: "reference", map_background: "image:aerial" } };
}

function outlook(today) {
  const day = (n) => new Date(Date.parse(today) + n * 86400e3).toISOString().slice(0, 10);
  const days = Array.from({ length: 17 }, (_, i) => ({ date: day(i - 13), rain_mm: [0, 1.5, 6.2, 0, 0, 0.4, 0, 3.1, 0, 0, 2.6, 0.2, 0, 0, 0, 0.8][i] ?? 0, et0_mm: [0.6, 0.5, 0.4, 0.7, 0.5, 0.6, 0.4, 0.3, 0.5, 0.6, 0.4, 0.5, 0.4, 0.5, 0.6, 0.4, 0.5][i] }));
  const forecast = Array.from({ length: 14 }, (_, i) => ({ date: day(i), t_min: [2, 1, -1, 0, 3, 4, 2, 1, 0, -2, -1, 1, 3, 4][i], t_max: [8, 7, 5, 6, 9, 10, 8, 7, 6, 4, 5, 7, 9, 10][i], rain_mm: [0, 0, 0, 2.4, 6, 1, 0, 0, 0, 0, 0, 3, 0, 0][i], rain_prob: [10, 5, 5, 60, 80, 40, 10, 5, 5, 0, 5, 50, 10, 5][i], code: [2, 1, 0, 61, 63, 3, 2, 1, 0, 0, 1, 61, 2, 1][i], wind_kmh: 12 }));
  return {
    forecast,
    alerts: [{ kind: "frost", start: day(2), end: day(2), value: -1, plantings: ["p3"] }],
    advice: {},
    trust: { days: {} },
    water: { zones: { zr: { verdict: "ok", reason: "low_deficit", rain_mm: 14.2, et0_mm: 5.1, deficit_mm: 0, since: day(-7), sensor: null } }, days, young: [], plants: [], fetched: new Date().toISOString() },
    updated: new Date().toISOString(),
  };
}

function serve() {
  const server = http.createServer((req, res) => {
    const file = path.join(ROOT, decodeURIComponent(new URL(req.url, "http://x").pathname));
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return res.writeHead(404).end();
    res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream" });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server)));
}

async function open(browser, base, viewport, phone) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 2 });
  // Map tiles from the internet are not needed (and may be blocked): the aerial photo is the background.
  await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, (route) => route.abort());
  const pg = await context.newPage();
  pg.on("pageerror", (e) => console.error("page error:", e.stack));
  await pg.goto(`${base}?manual${phone ? "&phone" : ""}`);
  await pg.waitForFunction(() => window.start && window.hass);
  const today = new Date().toISOString().slice(0, 10);
  await pg.evaluate(
    async ({ data, outlook }) => {
      document.body.style.fontFamily = 'Roboto, "Helvetica Neue", Arial, sans-serif';
      Object.assign(window.data, data);
      window.outlookDemo = outlook;
      window.mapImageUrls = { aerial: "/docs/images/demo-aerial.jpg" };
      Object.assign(window.hass, { language: "en", locale: { language: "en", date_format: "language" } });
      window.hass.config = { ...window.hass.config, latitude: 48.7987, longitude: 2.1215 };
      await window.start();
    },
    { data: demo(today), outlook: outlook(today) },
  );
  await pg.waitForFunction(() => window.el?._loaded && window.el._map);
  return pg;
}

// Let the page settle, then show the zone on the map as large as its frame allows.
async function settle(pg, zoneId) {
  await pg.waitForTimeout(800);
  await pg.evaluate(async (id) => {
    const L = await import("/custom_components/homestead/frontend/vendor/leaflet.js");
    const zone = window.el._zone(id);
    window.el._map.invalidateSize();
    if (zone?.geometry) window.el._map.fitBounds(L.geoJSON(zone.geometry).getBounds(), { padding: [10, 10] });
  }, zoneId);
  await pg.waitForTimeout(800);
}

async function main() {
  const server = await serve();
  const base = `http://127.0.0.1:${server.address().port}/tests/panel/index.html`;
  const browser = await chromium.launch();
  const pc = await open(browser, base, { width: 1280, height: 800 });
  await pc.evaluate(() => el._selectZone("zr"));
  await settle(pc, "zr");
  await pc.screenshot({ path: path.join(OUT, "pc-zone.png") });
  await pc.evaluate(() => el._select("t1"));
  await settle(pc, "es");
  await pc.screenshot({ path: path.join(OUT, "pc-plant.png") });
  await pc.evaluate(() => el._setTab("diary"));
  await settle(pc, null);
  await pc.screenshot({ path: path.join(OUT, "pc-diary.png") });
  const phone = await open(browser, base, { width: 390, height: 844 }, true);
  await phone.evaluate(() => el._setTab("diary"));
  await settle(phone, null);
  await phone.screenshot({ path: path.join(OUT, "phone-diary.png") });
  // EXTRA=<folder>: the 0.32 pages too, to look at them (not in the README).
  if (process.env.EXTRA) {
    await phone.evaluate(() => el._setTab("backgrounds"));
    await phone.waitForTimeout(500);
    await phone.screenshot({ path: path.join(process.env.EXTRA, "phone-backgrounds.png"), fullPage: true });
    await phone.evaluate(() => el._openAlign({ image: el._data.map_images[0] }));
    await phone.waitForTimeout(1500);
    await phone.screenshot({ path: path.join(process.env.EXTRA, "phone-align.png") });
    await phone.evaluate(() => {
      el._closeAlign();
      el._layerSheet(null);
    });
    await phone.waitForTimeout(300);
    await phone.screenshot({ path: path.join(process.env.EXTRA, "phone-layer.png") });
  }
  await browser.close();
  server.close();
  console.log("written to docs/images");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
