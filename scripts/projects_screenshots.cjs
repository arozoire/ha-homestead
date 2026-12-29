// Screenshots of the projects for the README and the docs: the shed, the irrigation and the hedge of
// docs/projects.md in the fake Home Assistant of the panel tests, with computer-made photos (scripts/demo_photos).
// Run: NODE_PATH=$(npm root -g) node scripts/projects_screenshots.cjs
const http = require("http");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { chromium } = require("playwright");

const ROOT = path.resolve(__dirname, "..");
const OUT = path.join(ROOT, "docs/images");
const PHOTOS = "/docs/images/demo-projects/";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".css": "text/css", ".jpg": "image/jpeg", ".png": "image/png" };
const TODAY = "2026-07-08";

function demo() {
  const views = [{ id: "overview", name: "Overview" }, { id: "detail", name: "Details" }];
  const project = (id, name, status, rest) => ({ id, name, status, budget: null, created_on: "2024-01-10", zone_ids: [], photo_views: views, notes: null, reason: null, ...rest });
  const projects = [
    project("shed", "Tool shed", "done", { budget: 1500, started_on: "2024-03-06", finished_on: "2024-05-10", status_on: "2024-05-10", zone_ids: ["yard"], notes: "Outside 3.00 × 2.40 m, door 95 cm.\nBase: 30 slabs 50 × 50 on 5 cm of sand.\nWalnut stain, outdoor, 2 coats (2.5 L is enough)." }),
    project("water", "Drip irrigation", "active", { budget: 420, started_on: "2026-06-06", status_on: "2026-06-06", zone_ids: ["beds"], notes: "Main tube at 30 cm, 2 m from the fence.\nStill to do: the valve box." }),
    project("hedge", "Hedge along the fence", "done", { budget: 400, started_on: "2025-11-08", finished_on: "2025-11-22", status_on: "2025-11-22", zone_ids: ["hedge"], notes: "17 plants, one every 90 cm, holes 40 cm deep." }),
    project("oven", "Bread oven", "paused", { budget: 800, started_on: "2025-04-12", status_on: "2025-09-20", reason: "Waiting for second-hand bricks" }),
    project("pond", "Small pond", "idea", { budget: 600 }),
    project("pergola", "Pergola on the terrace", "idea", { budget: 900, created_on: "2025-02-01" }),
    project("path", "Stone path to the gate", "idea", { budget: 350, created_on: "2026-03-01" }),
    project("wall", "Willow fence", "abandoned", { budget: 150, started_on: "2023-02-04", status_on: "2023-06-10", reason: "It dried out in one summer" }),
  ];
  const events = [];
  const photos = [];
  const photo = (file, project_id, day, view = "overview", notes = null) => {
    const id = `n${events.length}`;
    events.push({ id, kind: "photo", project_id, done_on: day, view_id: view, notes });
    photos.push({ id: `f${id}`, event_id: id, taken_on: day, file: "x.jpg", thumb: "x.jpg", url: `${PHOTOS}${file}.jpg` });
  };
  ["2024-03-06", "2024-03-16", "2024-04-07", "2024-04-20", "2024-05-10", "2026-06-28"].forEach((day, i) => photo(`shed-${i + 1}`, "shed", day));
  photo("detail-sketch", "shed", "2024-03-06", "detail", "The first sketch");
  photo("detail-stain", "shed", "2024-05-04", "detail", "The stain, for next time");
  ["2026-06-06", "2026-06-13", "2026-06-27"].forEach((day, i) => photo(`trench-${i + 1}`, "water", day, "overview", [null, null, "Tube at 30 cm"][i]));
  ["2025-11-08", "2025-11-22", "2026-05-02", "2026-07-04"].forEach((day, i) => photo(`hedge-${i + 1}`, "hedge", day, "overview", [null, null, "The ninth did not make it", null][i]));
  const expenses = [];
  const spend = (project_id, spent_on, amount, notes, supplier = null, rest = {}) => expenses.push({ id: `x${expenses.length}`, project_id, spent_on, amount, notes, supplier, category: "projects", income: false, upkeep: false, ...rest });
  spend("shed", "2024-03-12", 198, "Slabs and sand", "Garden centre");
  spend("shed", "2024-04-02", 339.8, "Posts, boards, rafters", "Timber yard");
  spend("shed", "2024-04-13", 512, "Cladding", "Timber yard");
  spend("shed", "2024-04-27", 246.2, "Roofing felt, window, hinges", "Hardware shop");
  spend("shed", "2024-05-04", 84, "Walnut stain, brush", "Hardware shop");
  spend("shed", "2026-06-20", 42, "Stain, a new coat", "Hardware shop", { upkeep: true });
  spend("water", "2026-06-06", 118, "Tube 25 mm, 100 m", "Irrigation shop");
  spend("water", "2026-06-13", 45, "Trencher, half a day", "Tool hire");
  spend("water", "2026-06-24", 96.5, "Drippers and fittings", "Irrigation shop");
  spend("hedge", "2025-11-15", 289, "17 plants in pots", "Nursery", { category: "plants" });
  spend("hedge", "2025-11-22", 62, "Bark mulch, stakes", "Garden centre");
  spend("hedge", "2026-05-09", 17, "One plant replaced", "Nursery", { upkeep: true, category: "plants" });
  spend("oven", "2025-05-03", 140, "Fire bricks", "Builders' merchant");
  spend("wall", "2023-02-04", 65, "Willow rods", "Nursery");
  for (const id of ["x1", "x2", "x4", "x6", "x8", "x9"]) photos.push({ id: `r${id}`, expense_id: id, taken_on: "2024-04-02", file: "x.jpg", thumb: "x.jpg", url: `${PHOTOS}detail-receipt.jpg` });
  const zones = [["yard", "Back yard", "other"], ["beds", "Vegetable beds", "vegetable_garden"], ["hedge", "Hedge", "ornamental"]].map(([id, name, kind]) => ({ id, name, kind, photo_views: [] }));
  return { projects, events, photos, expenses, zones, plantings: [], settings: { projects: true, crop_calendar: "reference", map_background: "none", weekly_summary: false } };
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

async function main() {
  const server = await serve();
  const base = `http://127.0.0.1:${server.address().port}/tests/panel/index.html`;
  // The camera of the phone: the trench closed again, with the last photo (open trench) in transparency.
  const film = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "hs-")), "camera.mjpeg");
  const frame = fs.readFileSync(path.join(OUT, "demo-projects/trench-4.jpg"));
  fs.writeFileSync(film, Buffer.concat([frame, frame, frame]));
  const browser = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-video-capture=${film}`] });
  const open = async (viewport, phone) => {
    const context = await browser.newContext({ viewport, deviceScaleFactor: 2, permissions: ["camera"] });
    await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, (route) => route.abort());
    const pg = await context.newPage();
    pg.on("pageerror", (e) => console.error("page error:", e.stack));
    await pg.clock.setFixedTime(new Date(`${TODAY}T10:00:00`));
    await pg.goto(`${base}?manual${phone ? "&phone" : ""}`);
    await pg.waitForFunction(() => window.start && window.hass);
    await pg.evaluate(async (data) => {
      document.body.style.fontFamily = 'Roboto, "Helvetica Neue", Arial, sans-serif';
      // The colours of Home Assistant's light theme.
      const theme = { "primary-text-color": "#212121", "secondary-text-color": "#727272", "divider-color": "#e0e0e0", "card-background-color": "#ffffff", "primary-background-color": "#fafafa", "secondary-background-color": "#e5e5e5", "warning-color": "#ffa600", "error-color": "#db4437" };
      for (const [key, value] of Object.entries(theme)) document.body.style.setProperty(`--${key}`, value);
      Object.assign(window.data, data);
      Object.assign(window.hass, { language: "en", locale: { language: "en", date_format: "DMY" } });
      await window.start();
    }, demo());
    await pg.waitForFunction(() => window.el?._loaded && window.el._map);
    return pg;
  };
  const shot = async (pg, name, step, options = {}) => {
    await pg.evaluate(step);
    await pg.waitForTimeout(700);
    await pg.screenshot({ path: path.join(OUT, `${name}.jpg`), type: "jpeg", quality: 84, ...options });
  };
  const [pc, phone] = await Promise.all([open({ width: 1280, height: 860 }), open({ width: 390, height: 844 }, true)]);
  await shot(pc, "pc-projects", () => el._setTab("projects"));
  await shot(pc, "pc-project", () => el._openProject("shed"));
  await shot(phone, "phone-projects", () => el._setTab("projects"));
  await shot(phone, "phone-project", () => el._openProject("water"));
  await shot(phone, "phone-project-done", () => el._openProject("shed"));
  await shot(phone, "phone-project-camera", () => el._openShot(null, "water"));
  await shot(phone, "phone-project-expense", () => (el._openProject("water"), el._projectExpenseSheet(el._projectOf("water"))));
  await browser.close();
  server.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
