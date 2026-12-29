// Browser tests of the panel (tests/panel/index.html: a fake Home Assistant): every page opens without an error
// (the panel is split in modules: a name not imported only fails on the page that uses it), and the photo flow.
// Run: node tests/panel/panel.test.cjs   (needs Playwright with Chromium; CI installs them)
const http = require("http");
const fs = require("fs");
const path = require("path");
const os = require("os");
const assert = require("assert/strict");
const { chromium } = require("playwright");

const ROOT = path.resolve(__dirname, "../..");
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".css": "text/css" };

function serve() {
  let state = {};
  const server = http.createServer((req, res) => {
    // The fake Home Assistant shared by every page of a ?shared test (see index.html).
    if (req.url.startsWith("/fake/state")) {
      if (req.method === "POST") {
        let body = "";
        req.on("data", (chunk) => (body += chunk));
        req.on("end", () => {
          state = JSON.parse(body);
          res.writeHead(200).end("{}");
        });
      } else res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(state));
      return;
    }
    if (req.url === "/fake/reset") {
      state = {};
      res.writeHead(200).end("{}");
      return;
    }
    const file = path.join(ROOT, decodeURIComponent(new URL(req.url, "http://x").pathname));
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream" });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server)));
}

async function main() {
  const server = await serve();
  const base = `http://127.0.0.1:${server.address().port}/tests/panel/index.html`;
  const browser = await chromium.launch();
  const errors = [];
  const results = [];

  async function page(query = "", viewport = { width: 1280, height: 900 }) {
    const context = await browser.newContext({ viewport });
    const pg = await context.newPage();
    pg.on("pageerror", (e) => errors.push(e.message));
    await pg.goto(base + query);
    await pg.waitForFunction(() => window.el?._map && (window.el._loaded || location.search.includes("slow")));
    return pg;
  }

  async function test(name, run, query = "", viewport) {
    const pg = await page(query, viewport);
    try {
      await run(pg);
      results.push(`ok   ${name}`);
    } catch (err) {
      results.push(`FAIL ${name}\n     ${err.message}`);
      process.exitCode = 1;
    } finally {
      await pg.context().close();
    }
  }

  // Home Assistant creates the element and sets hass before the module (and its imports) has finished loading.
  {
    const pg = await page("?late");
    const ok = await pg.evaluate(() => !!el.shadowRoot && el._loaded);
    results.push(ok ? "ok   panel opens when HA creates it before the module is loaded" : "FAIL panel opens when HA creates it before the module is loaded");
    if (!ok) process.exitCode = 1;
    await pg.context().close();
  }

  for (const [label, query, viewport] of [
    ["computer", "", undefined],
    ["phone", "?phone", { width: 390, height: 844 }],
    ["before the data arrives", "?slow&phone", { width: 390, height: 844 }],
  ]) {
    const pg = await page(query, viewport);
    const before = errors.length;
    const failed = await pg.evaluate(async () => {
      const out = [];
      const wait = () => new Promise((r) => setTimeout(r, 30));
      const tabs = ["diary", "calendar", "garden", "plantings", "zones", "analysis", "more", "tasks", "seeds", "expenses", "tools", "photos", "supplies", "backgrounds", "modules", "report", "week", "storms", "projects"];
      const steps = [
        ...tabs.map((tab) => [`tab ${tab}`, () => el._setTab(tab)]),
        ...data.zones.flatMap((z) => [
          [`zone ${z.name}`, () => el._selectZone(z.id)],
          [`zone form ${z.name}`, () => el._selectZone(z.id, null, true)],
        ]),
        ["plant page", () => el._select("p1")],
        ["photo now", () => el._openShot(null, "z1")],
        ["viewpoints", () => el._openViews("z1")],
        ["project", () => ((el._projectId = "none"), el._setTab("project"))],
      ];
      for (const [name, step] of steps) {
        try {
          el._clearSelection();
          step();
          await wait();
        } catch (err) {
          out.push(`${name}: ${err.message}`);
        }
      }
      return out;
    });
    await pg.context().close();
    const pageErrors = errors.splice(before);
    const problems = [...failed, ...pageErrors];
    results.push(problems.length ? `FAIL every page opens (${label})\n     ${problems.join("\n     ")}` : `ok   every page opens (${label})`);
    if (problems.length) process.exitCode = 1;
  }

  // 0.33 — the plan: a planting for a coming month, made from the form (sowing month from the crop table),
  // hidden on the map until asked, offered in the Diary in its month, sown in a seed tray in one sheet.
  {
    const pg = await page("");
    const got = await pg.evaluate(async () => {
      const wait = (ms = 80) => new Promise((r) => setTimeout(r, ms));
      const now = new Date().toISOString().slice(0, 7);
      data.zones.push({ id: "z9", name: "Semenzaio", kind: "nursery", photo_views: [] });
      push();
      await wait();
      // New planting in the vegetable garden, planned for three months from now, from a seed tray.
      el._form = { name: "", species: "", kind: "group", quantity: 4, status: "active", origin: "planted", planted_on: new Date().toISOString().slice(0, 10), zone_id: "z1", latitude: 45.0001, longitude: 7.0001 };
      el._render();
      await wait();
      const form = el.shadowRoot.querySelector("form");
      form.elements.name.value = "Pomodori 2027";
      form.elements.species.value = "Solanum lycopersicum";
      form.querySelector('input[name="stage"][value="plan"]').click();
      const target = new Date();
      target.setMonth(target.getMonth() + 3);
      form.elements.plan_month.value = String(target.getMonth() + 1);
      form.elements.plan_year.value = String(target.getFullYear());
      form.querySelector('input[name="planned_start"][value="nursery"]').click();
      await wait();
      const datesHidden = form.querySelector(".dates").hidden;
      form.requestSubmit();
      await wait(200);
      const add = window.calls.filter((c) => c[0] === "add_planting").at(-1)?.[1] || {};
      const planned = data.plantings.find((p) => p.name === "Pomodori 2027");
      // The map: hidden until the plan switch is on, then a dashed marker.
      el._setTab("plantings");
      await wait();
      const hiddenBefore = !el._markers.has(planned.id);
      el._setShowPlan(true);
      await wait();
      const marker = el._markers.get(planned.id)?.getElement()?.querySelector(".pin.plan");
      el._setShowPlan(false);
      // Due this month: the Diary offers it; sown in the seed tray from the sheet.
      planned.planned_sow_on = `${now}-01`;
      push();
      el._setTab("diary");
      await wait();
      const box = el.shadowRoot.querySelector(".plan-month");
      box.querySelector(".plan-actions button.primary").click();
      await wait();
      const sheet = el.shadowRoot.querySelector(".sheet-form");
      sheet.elements.zone_id.value = "z9";
      sheet.requestSubmit();
      await wait(200);
      const start = window.calls.filter((c) => c[0] === "start_planned").at(-1)?.[1] || {};
      return { add, datesHidden, hiddenBefore, marker: !!marker, box: !!box, start, after: data.plantings.find((p) => p.id === planned.id) };
    });
    const sowMonth = (() => {
      const d = new Date();
      d.setMonth(d.getMonth() + 1);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
    })();
    const ok =
      got.add.status === "planned" && got.add.planned_start === "nursery" && got.add.planned_sow_on === sowMonth && got.add.planted_on === null &&
      got.datesHidden && got.hiddenBefore && got.marker && got.box &&
      got.start.how === "nursery" && got.start.zone_id === "z9" && got.after.status === "active" && got.after.target_zone_id === "z1";
    results.push(ok ? "ok   plan: planned from the form, hidden on the map until asked, sown in a seed tray from the Diary" : `FAIL plan\n     ${JSON.stringify(got).slice(0, 600)}`);
    if (!ok) process.exitCode = 1;
    await pg.context().close();
  }

  // 0.33 — calendar: months moved one at a time, a period drawn as a bar, a kind hidden by its chip;
  // every activity of every year in Other → Activities; a whole month from the activity form.
  for (const [label, query, viewport] of [["computer", "", undefined], ["phone", "?phone", { width: 390, height: 844 }]]) {
    const pg = await page(query, viewport);
    const got = await pg.evaluate(async () => {
      const wait = (ms = 80) => new Promise((r) => setTimeout(r, ms));
      const day = (months, d) => {
        const x = new Date();
        x.setDate(1);
        x.setMonth(x.getMonth() + months);
        return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      };
      data.tasks.push(
        { id: "tp", kind: "pruning", due_on: day(0, 3), due_until: day(0, 25), zone_id: "z2" },
        { id: "tf", kind: "fertilizing", due_on: day(1, 5), zone_id: "z1" },
        { id: "tl", kind: "treatment", due_on: day(-2, 2), zone_id: "z1" },
        { id: "ty", kind: "harvest", due_on: day(18, 10), zone_id: "z2" },
      );
      push();
      await wait();
      el._setTab("calendar");
      await wait();
      const root = el.shadowRoot;
      // The months around today: 3 months = the month before, this one and the next.
      [...root.querySelectorAll(".cal-span button")].find((b) => b.textContent.startsWith("3")).click();
      await wait();
      const monthLabels = [...root.querySelectorAll(".tl-months .tl-month")].map((m) => m.textContent);
      const range = root.querySelector(".cal-range")?.textContent;
      const span = root.querySelector(".tl-pill.span");
      const width = span ? parseFloat(span.style.width) : 0;
      // The overdue one (two months ago) sits on today's line, in red.
      const late = [...root.querySelectorAll(".tl-pill.late")].some((p) => p.textContent.includes(el.t("ev_treatment")));
      // Today is drawn in each line, never across the zone headers.
      const nowInGroups = root.querySelectorAll(".tl-group-row .tl-now").length;
      const nowLines = root.querySelectorAll(".tl-track .tl-now").length;
      // Kinds under Filters: hiding pruning removes its bar; Activities hides them all.
      [...root.querySelectorAll(".cal-filters .chip")].find((c) => c.textContent.includes(el.t("calFilters"))).click();
      await wait();
      const chip = [...root.querySelectorAll(".cal-filters .chip")].find((c) => c.textContent.includes(el.t("ev_pruning")));
      chip.click();
      await wait();
      const hidden = !root.querySelector(".tl-pill.span");
      chip.click();
      await wait();
      [...root.querySelectorAll(".cal-filters .chip")].find((c) => c.textContent.includes(el.t("calActivities"))).click();
      await wait();
      const noTasks = !root.querySelector(".tl-pill");
      [...root.querySelectorAll(".cal-filters .chip")].find((c) => c.textContent.includes(el.t("calActivities"))).click();
      [...root.querySelectorAll(".cal-span button")].find((b) => b.textContent.startsWith("12")).click();
      await wait();
      // Every activity, every year: late first, the one in 18 months too.
      el._setTab("tasks");
      await wait();
      const months = [...root.querySelectorAll(".task-month")].map((m) => m.textContent);
      const rows = root.querySelectorAll(".task-row").length;
      const lateGroup = root.querySelector(".task-month.warn")?.textContent === el.t("overdue");
      // A whole month from the form.
      el._openTask(data.tasks.find((t) => t.id === "tf"));
      await wait();
      const form = root.querySelector("form");
      [...form.querySelectorAll(".period-kind button")].find((b) => b.dataset.mode === "month").click();
      form.elements.due_month.value = day(2, 1).slice(0, 7);
      form.requestSubmit();
      await wait(200);
      const saved = data.tasks.find((t) => t.id === "tf");
      const end = new Date(new Date().getFullYear(), new Date().getMonth() + 3, 0);
      const last = `${end.getFullYear()}-${String(end.getMonth() + 1).padStart(2, "0")}-${String(end.getDate()).padStart(2, "0")}`;
      const month = (n) => new Intl.DateTimeFormat(el._lang(), { month: "short" }).format(new Date(`${day(n, 15)}T12:00:00`)).replace(".", "");
      return { monthLabels, expectMonths: [month(-1), month(0), month(1)], range, width, late, nowInGroups, nowLines, hidden, noTasks, months: months.length, rows, lateGroup, saved: [saved.due_on, saved.due_until], expect: [day(2, 1), last] };
    });
    const ok =
      got.monthLabels.map((m) => m.replace(/'\d\d$/, "")).join() === got.expectMonths.join() && got.range && got.width > 0 && got.late && got.nowInGroups === 0 && got.nowLines > 2 &&
      got.hidden && got.noTasks && got.rows === 4 && got.months >= 3 && got.lateGroup && got.saved[0] === got.expect[0] && got.saved[1] === got.expect[1];
    results.push(ok ? `ok   calendar around today, periods, overdue on today, filters; all activities; a whole month (${label})` : `FAIL calendar and activities (${label})\n     ${JSON.stringify(got)}`);
    if (!ok) process.exitCode = 1;
    await pg.context().close();
  }

  // 0.34 — one treatment for a plant and a zone with a product from the catalogue (#91); ✔ Done from the
  // activity form: a list closes at once, a single one opens its diary entry with the product (#93).
  {
    const pg = await page("");
    const got = await pg.evaluate(async () => {
      const wait = (ms = 80) => new Promise((r) => setTimeout(r, ms));
      data.products.push({ id: "pr1", name: "Rame", kind: "treatment", dose: "30 g / 10 L" });
      push();
      await wait();
      el._openTask({ kind: "treatment", due_on: "2027-03-10" });
      await wait();
      const form = el.shadowRoot.querySelector("form");
      form.querySelector("details.target-more").open = true;
      form.querySelector('input[name="more_targets"][value="p:p1"]').click();
      form.querySelector('input[name="more_targets"][value="z:z3"]').click();
      form.elements.product_id.value = "pr1";
      form.elements.product_id.dispatchEvent(new Event("change"));
      form.requestSubmit();
      await wait(200);
      const add = window.calls.filter((c) => c[0] === "add_task").at(-1)?.[1] || {};
      // ✔ Done on the list: closed today.
      el._openTask(data.tasks.find((t) => t.product === "Rame"));
      await wait();
      el.shadowRoot.querySelector("button.done-now").click();
      await wait(200);
      const done = window.calls.filter((c) => c[0] === "complete_task").at(-1)?.[1] || {};
      // A single activity: its diary entry opens filled in, with the product.
      data.tasks.push({ id: "ts", kind: "treatment", due_on: "2027-04-01", planting_id: "p1", product: "Rame", product_id: "pr1", dose: "20 g" });
      push();
      await wait();
      el._openTask(data.tasks.find((t) => t.id === "ts"));
      await wait();
      el.shadowRoot.querySelector("button.done-now").click();
      await wait();
      const event = el._eventForm || {};
      return { add, done, event: { kind: event.kind, task_id: event.task_id, product: event.product, dose: event.dose } };
    });
    const ok =
      got.add.kind === "treatment" && JSON.stringify(got.add.planting_ids) === '["p1"]' && JSON.stringify(got.add.zone_ids) === '["z3"]' &&
      got.add.product_id === "pr1" && got.add.product === "Rame" && got.add.dose === "30 g / 10 L" && !("planting_id" in got.add) &&
      got.done.id && got.event.task_id === "ts" && got.event.product === "Rame" && got.event.dose === "20 g";
    results.push(ok ? "ok   one activity for plants and zones with a product; ✔ Done from the form" : `FAIL activity list, product, done\n     ${JSON.stringify(got)}`);
    if (!ok) process.exitCode = 1;
    await pg.context().close();
  }

  // Issue #90: a phone without the newer emoji gets older ones (map, list, diary), none of the new ones left.
  {
    const pg = await page("?oldemoji");
    const got = await pg.evaluate(async () => {
      const wait = (ms = 80) => new Promise((r) => setTimeout(r, ms));
      data.plantings.push({ id: "pb", name: "Ribes", species: "Ribes rubrum", kind: "single", quantity: 1, status: "active", zone_id: "z2", planted_on: "2026-03-01", latitude: 45.0001, longitude: 7.0002, photo_views: [] });
      push();
      await wait();
      const pages = [];
      for (const tab of ["plantings", "diary", "calendar"]) {
        el._setTab(tab);
        await wait();
        pages.push(el.shadowRoot.textContent);
      }
      const marker = el._markers.get("pb")?.getElement()?.textContent || "";
      return { left: [..."🪴🫐🫑🫒🪵🪣🪱🫘🫛🪻🪿"].filter((e) => pages.some((t) => t.includes(e)) || marker.includes(e)), grapes: marker.includes("🍇") };
    });
    const ok = !got.left.length && got.grapes;
    results.push(ok ? "ok   older phone: newer emoji replaced everywhere (#90)" : `FAIL emoji fallback\n     ${JSON.stringify(got)}`);
    if (!ok) process.exitCode = 1;
    await pg.context().close();
  }

  // 0.37 — the week: opened by the notification's address, every block, its buttons, a past week, and back to it
  // after a form.
  for (const [label, query, viewport] of [["phone", "?phone&week", { width: 390, height: 844 }], ["computer", "?week", { width: 1280, height: 1000 }]]) {
    const pg = await page(query, viewport);
    const got = await pg.evaluate(async () => {
      const wait = (ms = 80) => new Promise((r) => setTimeout(r, ms));
      const iso = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
      const now = iso(new Date());
      const plus = (day, k) => new Date(Date.parse(`${day}T00:00:00Z`) + k * 864e5).toISOString().slice(0, 10);
      const monday = plus(now, -((new Date(`${now}T00:00:00Z`).getUTCDay() + 6) % 7));
      const last = plus(monday, -7);
      data.zones.push({ id: "zy", name: "Pollaio", kind: "coop", photo_views: [] });
      data.plantings.push({ id: "pv", name: "Vite", species: "Vitis vinifera", kind: "single", quantity: 1, status: "active", zone_id: "z1", plant_type: "vine", origin: "existing", photo_views: [] });
      data.products.push({ id: "cu", name: "Rame", kind: "treatment", npk: [], pre_harvest_days: 21 });
      data.tasks.push({ id: "wl", kind: "fertilizing", due_on: plus(now, -3), planting_id: "p1" }, { id: "wb", kind: "pruning", due_on: plus(now, 1), planting_id: "pv" }, { id: "wh", kind: "harvest", due_on: plus(now, 2), planting_id: "p1" });
      const ev = (id, kind, done_on, rest) => data.events.push({ id, kind, done_on, ...rest });
      ev("h1", "harvest", monday, { planting_id: "p1", quantity: 3, unit: "kg" });
      ev("h2", "harvest", monday, { planting_id: "p1", quantity: 1.2, unit: "kg" });
      ev("h3", "harvest", monday, { planting_id: "pv", quantity: 5, unit: "pieces" });
      ev("h4", "harvest", last, { planting_id: "p1", quantity: 2, unit: "kg" });
      ev("g1", "eggs", monday, { zone_id: "zy", quantity: 12 });
      ev("g2", "eggs", last, { zone_id: "zy", quantity: 9 });
      ev("t1", "treatment", monday, { planting_id: "pv", product: "Rame", product_id: "cu" });
      ev("w1", "watering", monday, { zone_id: "z1", quantity: 100, unit: "l" });
      ev("w2", "watering", monday, { zone_id: "z1", quantity: 40, unit: "l" });
      data.expenses.push({ id: "x1", spent_on: monday, amount: 23.5, category: "animals" });
      push();
      const days = Array.from({ length: 22 }, (_, i) => ({ date: plus(monday, i - 14), t_min: 10 + (i % 7), t_max: 22 + (i % 7), rain_mm: i % 7 === 0 ? 14 : 0, et0_mm: 4 }));
      el._outlook = { updated: "u1", forecast: [], alerts: [{ kind: "frost", start: plus(now, 1), end: plus(now, 1), value: -2, plantings: ["pv"], key: "frost:x" }], advice: { wb: { issues: ["frost_next"], best: plus(now, 4) } }, water: { days, zones: { z1: { verdict: "water", deficit_mm: 28, reason: "deficit" } }, young: [], plants: [] }, trust: { days: {} }, climate: {} };
      history.replaceState(null, "", `${location.pathname}?week=${now}`);
      el._openTaskFromUrl();
      await wait(150);
      const root = el.shadowRoot;
      const text = () => root.querySelector(".week-cards")?.textContent || "";
      const click = async (label, scope = root) => {
        [...scope.querySelectorAll("button")].find((b) => b.textContent.trim().startsWith(label)).click();
        await wait(150);
      };
      const item = (name) => [...root.querySelectorAll(".week-item")].find((x) => x.textContent.includes(name));
      const out = { tab: el._tab, url: location.search, first: text() };
      out.wait = `dal ${plus(monday, 21).slice(8)}/${plus(monday, 21).slice(5, 7)}`; // Rame: 21 days
      out.wide = root.querySelector(".week-cards").scrollWidth <= root.querySelector(".week-cards").clientWidth + 1;
      window.weekReady = true;
      await click("✔", item(el.t("ev_fertilizing")));
      out.done = window.calls.some((c) => c[0] === "complete_task" && c[1].id === "wl");
      await click("↪", item(el.t("ev_pruning")));
      out.moved = window.calls.find((c) => c[0] === "postpone_task")?.[1]?.due_on === plus(now, 4);
      await click(`💧 ${el.t("waterLog")}`, item("28 mm"));
      out.watered = window.calls.some((c) => c[0] === "add_event" && c[1].kind === "watering" && c[1].zone_id === "z1");
      item(el.t("ev_treatment")).querySelector(".week-row").click();
      await wait();
      out.form = !!el._eventForm;
      await click(el.t("cancel"));
      out.back = el._tab === "week";
      await click("‹", root.querySelector(".week-nav"));
      out.past = text();
      out.pastTodo = out.past.includes(el.t("ev_pruning"));
      await click("›", root.querySelector(".week-nav"));
      out.again = text().includes(el.t("ev_pruning"));
      return out;
    });
    const has = (t, ...words) => words.every((w) => t.includes(w));
    const ok = got.tab === "week" && got.url === "" && got.wide && has(got.first, "4,2 kg", "+2,2 kg", "12", "+3", "14 mm", "140 L", "23,50", got.wait) && got.done && got.moved && got.watered && got.form && got.back && has(got.past, "2 kg", "14 mm") && !got.pastTodo && got.again;
    results.push(ok ? `ok   the week (${label}): from the notification, blocks, buttons, past weeks` : `FAIL the week (${label})\n     ${JSON.stringify(got)}`);
    if (!ok) process.exitCode = 1;
    if (process.env.SHOTS) {
      await pg.evaluate(() => el._setTab("week"));
      await pg.waitForTimeout(150);
      await pg.screenshot({ path: `${process.env.SHOTS}/week-${label}.png` });
      const box = await pg.evaluateHandle(() => el._content);
      await box.asElement().screenshot({ path: `${process.env.SHOTS}/week-${label}-full.png` });
    }
    await pg.context().close();
  }

  // Storm damage — the notification opens the page of its storm; a tap says how bad; photos, diary, analysis; the
  // question in the Diary for a guess; hail reported by the user; what else to check, off until switched on.
  for (const [label, query, viewport] of [
    ["computer", "", undefined],
    ["phone", "?phone", { width: 390, height: 844 }],
  ]) {
    const pg = await page(query, viewport);
    const shot = async (name) => process.env.SHOTS && pg.screenshot({ path: `${process.env.SHOTS}/storm-${name}-${label}.png` });
    await pg.evaluate(async () => {
      window.wait = (ms = 120) => new Promise((r) => setTimeout(r, ms));
      window.root = el.shadowRoot;
      window.button = (text, scope = root) => [...scope.querySelectorAll("button")].find((b) => b.textContent.trim().startsWith(text));
      const ago = (hours) => new Date(Date.now() - hours * 36e5).toISOString();
      window.year = ago(24).slice(0, 4);
      hass.entities = { "sensor.last_hail": { entity_id: "sensor.last_hail", platform: "hail_watch" } };
      data.plantings.push({ id: "pc", name: "Ciliegio", species: "Prunus avium", kind: "single", quantity: 1, status: "active", zone_id: "z2", plant_type: "tree", planted_on: "2019-03-01", photo_views: [] });
      data.events.push({ id: "hc", kind: "harvest", done_on: ago(24).slice(0, 10), planting_id: "pc", quantity: 6, unit: "kg" });
      data.storms.push({ id: "s-hail", day: ago(24).slice(0, 10), kind: "hail", source: "hail_watch", started_at: ago(24), ended_at: ago(23.8), probability: 82 });
      push();
      await wait();
      el._setTab("diary");
      await wait();
    });
    await shot("question");
    const got = await pg.evaluate(async () => {
      const out = { asked: root.querySelector(".storm-ask")?.textContent || "" };
      history.replaceState(null, "", `${location.pathname}?storm=s-hail`);
      el._openTaskFromUrl();
      await wait();
      out.url = location.search;
      out.checksOff = !root.querySelector('[data-storm^="o:"]');
      out.first = !!button(el.t("stormNoDamage"));
      button(el.t("hail_heavy")).click();
      const tap = async (key) => {
        root.querySelector(`[data-storm="${key}"]`).click();
        await wait(40);
      };
      await tap("p:pc");
      await tap("p:pc");
      await tap("z:z1");
      const input = root.querySelector('[data-storm="p:pc"]').parentElement.querySelector("input");
      const canvas = Object.assign(document.createElement("canvas"), { width: 40, height: 30 });
      const blob = await new Promise((r) => canvas.toBlob(r, "image/jpeg"));
      const files = new DataTransfer();
      files.items.add(new File([blob], "a.jpg", { type: "image/jpeg" }));
      input.files = files.files;
      input.dispatchEvent(new Event("change"));
      await wait();
      out.count = root.querySelector(".storm-photo").textContent;
      out.fits = el._content.scrollWidth <= el._content.clientWidth + 1;
      return out;
    });
    await shot("page");
    Object.assign(
      got,
      await pg.evaluate(async () => {
        const out = {};
        button(el.t("stormSave")).click();
        await wait(400);
        out.sent = window.calls.find((c) => c[0] === "answer_storm")[1];
        out.photo = window.upload.received.map((u) => data.events.find((e) => e.id === u.event_id)?.planting_id);
        el._setTab("diary");
        await wait();
        out.quiet = !root.querySelector(".storm-ask");
        out.diary = el._content.textContent.includes(el.t("ev_storm_damage"));
        // The entry opens its storm, with the answers in it
        el._openEvent(data.events.find((e) => e.storm_id === "s-hail" && e.planting_id === "pc"));
        await wait();
        out.reopened = root.querySelector('[data-storm="p:pc"]')?.textContent || "";
        // A guess of the weather model: "it did not hail"
        const day = new Date(Date.now() - 48 * 36e5).toISOString().slice(0, 10);
        data.storms.push({ id: "s-guess", day, kind: "hail", source: "open_meteo" });
        push();
        el._setTab("diary");
        await wait();
        button(el.t("stormNoHail")).click();
        await wait();
        out.guess = data.storms.find((s) => s.id === "s-guess").hail;
        // More → Storms: what else to check, then hail reported by the user
        el._setTab("storms");
        await wait();
        out.watch = el._content.textContent.includes(el.t("stormSourceWatch"));
        root.querySelectorAll(".module-row input")[1].click();
        await wait();
        const bell = () => [...root.querySelectorAll(".module-row")].find((r) => r.textContent.includes(el.t("stormNotify"))).querySelector("input");
        out.bellOn = bell().checked;
        bell().click();
        await wait();
        out.bellOff = !bell().checked && data.settings.storm_notify === false && data.settings.storm_checks.length === 1;
        return out;
      }),
    );
    await shot("list");
    Object.assign(
      got,
      await pg.evaluate(async () => {
        const out = { checks: data.settings.storm_checks };
        button(`🧊 ${el.t("stormNew")}`).click();
        await wait();
        root.querySelector('[data-storm="o:car"]').click();
        await wait();
        button(el.t("stormSave")).click();
        await wait(300);
        out.manual = data.storms.at(-1);
        // Analysis: the damage next to the harvest of the year
        el._setTab("analysis");
        await wait(200);
        out.analysis = el._content.textContent.includes("🌩️");
        return out;
      }),
    );
    await shot("analysis");
    const ok =
      got.asked.includes("82") && got.url === "" && got.checksOff && got.first && got.count === "📷 1" && got.fits &&
      got.sent.id === "s-hail" && got.sent.hail === "heavy" && got.sent.plantings.pc === "heavy" && got.sent.zones.z1 === "light" &&
      got.photo?.[0] === "pc" && got.quiet && got.diary && got.reopened.includes("Grave") && got.guess === "none" && got.watch &&
      got.checks?.[0] === "car" && got.manual.other.car === "light" && got.manual.source === "manual" && got.analysis && got.bellOn && got.bellOff;
    results.push(ok ? `ok   storm damage (${label}): notification, page, photo, diary, guess, own report, analysis` : `FAIL storm damage (${label})\n     ${JSON.stringify(got)}`);
    if (!ok) process.exitCode = 1;
    await pg.context().close();
  }

  // Damage photos take the phone's queue: kept at once, sent after the save, kept when the network is down or the app
  // is closed; a thing of the house back to "none" asks and loses its photos. A lost harvest shows in the analysis.
  {
    const pg = await page("?phone&fast", { width: 390, height: 844 });
    const got = await pg.evaluate(async () => {
      const out = {};
      const wait = (ms = 150) => new Promise((r) => setTimeout(r, ms));
      const root = el.shadowRoot;
      const button = (text) => [...root.querySelectorAll("button")].find((b) => b.textContent.trim().startsWith(text));
      const asked = [];
      let answer = true;
      window.confirm = (text) => (asked.push(text), answer);
      const canvas = Object.assign(document.createElement("canvas"), { width: 40, height: 30 });
      const blob = await new Promise((r) => canvas.toBlob(r, "image/jpeg"));
      const row = (key) => root.querySelector(`[data-storm="${key}"]`);
      const pick = async (key) => {
        const files = new DataTransfer();
        files.items.add(new File([blob], "a.jpg", { type: "image/jpeg" }));
        const input = row(key).parentElement.querySelector("input");
        input.files = files.files;
        input.dispatchEvent(new Event("change"));
        await wait();
      };
      const tap = async (key) => (row(key).click(), await wait(40));
      const day = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
      data.settings = { storm_checks: ["car"] };
      data.storms.push({ id: "s1", day, kind: "hail", source: "hail_watch", started_at: `${day}T10:00:00Z`, ended_at: `${day}T10:10:00Z` });
      // A photo round is open: a damage photo of the zone must not tick it.
      data.tasks.push({ id: "round", kind: "photo", due_on: day, zone_ids: ["z1"], planting_ids: [], plan_id: "x" });
      push();
      await wait();
      el._openStorm("s1");
      await wait();
      await tap("z:z1");
      await pick("z:z1");
      out.keptAtOnce = el._pendingList.length === 1 && !window.upload.received.length;
      // The app is closed before saving: the list is read from the phone again, the photo is back in its row.
      el._pendingList = [];
      el._setTab("diary");
      await el._retryPending();
      await wait();
      out.notSent = !window.upload.received.length;
      out.visible = root.querySelector(".pending-box")?.textContent.includes(el.t("stormPhotoWaits"));
      el._openStorm("s1");
      await wait(300);
      out.back = row("z:z1").textContent.includes(el.t("dmg_light")) && root.querySelector(".storm-photo").textContent;
      await tap("o:car");
      await pick("o:car");
      // No network while sending: saved in the diary, the photos stay on the phone with the reason.
      window.upload.mode = "down";
      button(el.t("stormSave")).click();
      await wait(500);
      out.down = el._pendingList.length === 2 && data.photos.length === 0 && data.events.some((e) => e.damage === "light");
      window.upload.mode = "ok";
      await el._retryPending({ manual: true });
      await wait(300);
      out.sent = el._pendingList.length === 0 && data.photos.some((p) => p.storm_id === "s1" && p.caption === "car") && data.photos.some((p) => p.event_id);
      out.round = !window.calls.some((c) => c[0] === "complete_task");
      // The car is fine after all: asked first, "no" keeps everything, "yes" drops its photo only.
      el._openStorm("s1");
      await wait(300);
      await tap("o:car");
      await tap("o:car");
      asked.length = 0;
      answer = false;
      button(el.t("stormSave")).click();
      await wait();
      out.asked = asked[0] === el.t("stormDropPhotos") && data.photos.length === 2;
      answer = true;
      button(el.t("stormSave")).click();
      await wait(300);
      out.dropped = data.photos.length === 1 && !!data.photos[0].event_id;
      // Cancel: the photos just picked are discarded only after asking.
      el._openStorm("s1");
      await wait(300);
      await pick("z:z1");
      answer = false;
      button(el.t("cancel")).click();
      await wait();
      out.stays = !!el._stormForm && el._pendingList.length === 1;
      answer = true;
      button(el.t("cancel")).click();
      await wait();
      out.discarded = !el._stormForm && el._pendingList.length === 0;
      // The tomatoes of the damaged zone gave nothing this year: the storm shows with "—".
      out.harvests = data.events.filter((e) => e.kind === "harvest").length;
      el._setTab("analysis");
      await wait(200);
      out.cell = [...root.querySelectorAll(".an-cell")].map((c) => c.textContent).find((t) => t.includes("🌩️"));
      return out;
    });
    const { back, cell, harvests, ...flags } = got;
    const ok = back === "📷 1" && cell === "— 🌩️" && harvests === 0 && Object.values(flags).every(Boolean);
    results.push(ok ? "ok   storm photos: the phone's queue, closed app, no network, house back to none; lost harvest in the analysis" : `FAIL storm photos\n     ${JSON.stringify(got)}`);
    if (!ok) process.exitCode = 1;
    await pg.context().close();
  }

  // Two phones on one storm, "it hailed" right after the radar, photos that remember how bad it is and never get
  // stuck, damage on a zone whose plants have no type.
  {
    const pg = await page("?phone&fast", { width: 390, height: 844 });
    const got = await pg.evaluate(async () => {
      const out = {};
      const wait = (ms = 150) => new Promise((r) => setTimeout(r, ms));
      const root = el.shadowRoot;
      const button = (text) => [...root.querySelectorAll("button")].find((b) => b.textContent.trim().startsWith(text));
      const row = (key) => root.querySelector(`[data-storm="${key}"]`);
      const tap = async (key) => (row(key).click(), await wait(40));
      const blob = await new Promise((r) => Object.assign(document.createElement("canvas"), { width: 40, height: 30 }).toBlob(r, "image/jpeg"));
      const pick = (key) => el._stormPick(key, [new File([blob], "a.jpg", { type: "image/jpeg" })]);
      const asked = [];
      let answer = true;
      window.confirm = (text) => (asked.push(text), answer);
      // The app is closed and opened again: only what the phone kept.
      const restart = async () => {
        el._stormForm = null;
        el._pendingList = [];
        el._setTab("diary");
        await el._retryPending();
        await wait();
      };
      const damage = (id) => Object.fromEntries(data.events.filter((e) => e.storm_id === id).map((e) => [e.planting_id || e.zone_id, e.damage]));
      const ago = (hours) => new Date(Date.now() - hours * 36e5).toISOString();
      const day = ago(24).slice(0, 10);
      const plant = data.plantings.find((p) => p.zone_id === "z1" && p.status === "active").id;
      data.storms.push({ id: "two", day, kind: "hail", source: "hail_watch", started_at: ago(24), ended_at: ago(23.8) });
      push();
      await wait();
      // The other phone saves while this page is open.
      el._openStorm("two");
      await wait(300);
      await tap("z:z1");
      await el._call("answer_storm", { id: "two", hail: "heavy", plantings: { [plant]: "heavy" } });
      await wait();
      button(el.t("stormSave")).click();
      await wait(300);
      const both = damage("two");
      out.both = both.z1 === "light" && both[plant] === "heavy";
      // Ended a moment ago (its notification has yet to come): "it hailed" is that storm.
      const today = new Date().toISOString().slice(0, 10);
      data.storms.push({ id: "fresh", day: today, kind: "hail", source: "hail_watch", started_at: ago(0.1), ended_at: ago(0.05) });
      push();
      await wait();
      el._setTab("storms");
      await wait();
      button(`🧊 ${el.t("stormNew")}`).click();
      await wait(300);
      out.fresh = el._stormForm?.storm?.id === "fresh";
      // Heavy, a photo, the app closed: heavy again.
      await tap("z:z1");
      await pick("z:z1");
      await tap("z:z1");
      await wait();
      await restart();
      el._openStorm("fresh");
      await wait(300);
      out.level = row("z:z1").textContent.includes(el.t("dmg_heavy"));
      // "No damage" in the Diary asks before dropping it.
      await restart();
      answer = false;
      asked.length = 0;
      data.storms.find((s) => s.id === "fresh").ended_at = ago(1);
      push();
      await wait();
      el._setTab("diary");
      await wait();
      button(el.t("stormNoDamage")).click();
      await wait();
      out.kept = asked.length === 1 && el._pendingList.length === 1 && !data.storms.find((s) => s.id === "fresh").answered_at;
      // The storm goes away (deleted elsewhere): its photo opens a page of that day, and is sent.
      data.storms = data.storms.filter((s) => s.id !== "fresh");
      push();
      await wait();
      await restart();
      root.querySelector(".pending-row button").click();
      await wait(300);
      out.orphan = !!el._stormForm && !el._stormForm.storm && row("z:z1").textContent.includes(el.t("dmg_heavy"));
      // And again after a restart, now that the radar knows a storm of that day.
      await restart();
      data.storms.push({ id: "late", day: today, kind: "hail", source: "hail_watch", started_at: ago(0.1), ended_at: ago(0.05) });
      push();
      await wait();
      root.querySelector(".pending-row button").click();
      await wait(300);
      out.adopted = el._stormForm?.storm?.id === "late" && row("z:z1").textContent.includes(el.t("dmg_heavy"));
      await el._retryPending();
      button(el.t("stormSave")).click();
      await wait(500);
      out.sent = el._pendingList.length === 0 && data.photos.some((p) => data.events.find((e) => e.id === p.event_id)?.storm_id === "late");
      // Deleted elsewhere with this page open: nothing typed is lost.
      el._openStorm("late");
      await wait(300);
      await tap(`p:${plant}`);
      data.storms = data.storms.filter((s) => s.id !== "late");
      data.events = data.events.filter((e) => e.storm_id !== "late");
      push();
      button(el.t("stormSave")).click();
      await wait(300);
      const again = data.storms.at(-1);
      out.again = again.source === "manual" && damage(again.id).z1 === "heavy" && damage(again.id)[plant] === "light";
      // A vegetable without its type, never harvested, in the damaged zone.
      data.plantings.push({ id: "untyped", name: "Untyped", species: "Solanum lycopersicum", kind: "single", quantity: 1, status: "active", zone_id: "z1", taxon_id: "tx", photo_views: [] });
      push();
      await wait();
      out.untyped = el._cropRows().some((r) => r.plantings.some((p) => p.id === "untyped"));
      return out;
    });
    const ok = Object.values(got).every(Boolean);
    results.push(ok ? "ok   storm: two phones, reported right after the radar, photos never stuck, plants without type" : `FAIL storm: two phones, stuck photos\n     ${JSON.stringify(got)}`);
    if (!ok) process.exitCode = 1;
    await pg.context().close();
  }

  // The storm notification with the app closed.
  {
    const pg = await page("?phone&slow&storm=sx", { width: 390, height: 844 });
    await pg.evaluate(() => {
      data.storms.push({ id: "sx", day: new Date().toISOString().slice(0, 10), kind: "hail", source: "hail_watch" });
      push();
    });
    const opened = await pg.waitForFunction(() => el._stormForm?.storm?.id === "sx" && !location.search && el.shadowRoot.querySelector(".storm-row"), null, { timeout: 5000 }).then(() => true, () => false);
    results.push(opened ? "ok   the damage page opens from the notification with the app closed" : "FAIL the damage page from the notification with the app closed");
    if (!opened) process.exitCode = 1;
    await pg.context().close();
  }

  // The Sunday notification with the app closed: the address is there before the data (`?slow` = the data come when pushed).
  for (const slow of ["", "&slow"]) {
    const pg = await page(`?phone&week=${new Date().toISOString().slice(0, 10)}${slow}`, { width: 390, height: 844 });
    if (slow) await pg.evaluate(() => push());
    const opened = await pg.waitForFunction(() => el._loaded && el._tab === "week" && !location.search && el.shadowRoot.querySelector(".week-nav"), null, { timeout: 5000 }).then(() => true, () => false);
    results.push(opened ? `ok   the week opens from the notification with the app closed${slow ? " (slow data)" : ""}` : `FAIL the week from the notification with the app closed${slow}`);
    if (!opened) process.exitCode = 1;
    await pg.context().close();
  }

  // 0.36.1 audit — a period not over is not late; a list of zones shows in the calendar, on its plants and with the
  // zone filter; a note on a metered watering keeps its litres; an old plant without dates stays "already here".
  {
    const pg = await page("?phone", { width: 390, height: 844 });
    const got = await pg.evaluate(async () => {
      const wait = (ms = 80) => new Promise((r) => setTimeout(r, ms));
      const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
      const zone = { id: "za", name: "AuditZone", kind: "orchard", photo_views: [] };
      data.zones.push(zone);
      data.plantings.push({ id: "pa", name: "AuditPlant", species: "Malus domestica", kind: "single", quantity: 1, status: "active", zone_id: "za", photo_views: [] });
      data.tasks.push({ id: "ta", kind: "pruning", title: "AuditPeriod", due_on: day(-5), due_until: day(5), planting_id: "pa" });
      data.tasks.push({ id: "tb", kind: "treatment", title: "AuditZones", due_on: day(1), zone_ids: ["za"], planting_ids: [], done_ids: [] });
      data.events.push({ id: "ew", kind: "watering", zone_id: "za", done_on: day(-1), quantity: 120, unit: "l", valve_minutes: 20 });
      push();
      el._setTab("diary");
      await wait();
      const row = [...el.shadowRoot.querySelectorAll(".task")].find((x) => x.textContent.includes("AuditPeriod"));
      const late = row?.classList.contains("late");
      const notice = el._notices().some((n) => n.text.includes("AuditPeriod") && n.icon === "⏰");
      el._setTab("calendar");
      await wait();
      const card = [...el.shadowRoot.querySelectorAll(".action-card")].find((x) => x.textContent.includes("AuditPeriod"));
      const cardLate = card?.classList.contains("late");
      const inYear = [...el.shadowRoot.querySelectorAll(".tl-pill")].some((x) => x.textContent.includes("AuditZones"));
      el._setTab("tasks");
      el._taskFilter().zone = "za";
      el._render();
      await wait();
      const filtered = el.shadowRoot.textContent.includes("AuditZones");
      el._taskFilter().zone = "";
      el._select("pa");
      await wait();
      const onPlant = el._todoEl?.textContent.includes("AuditZones");
      const origin = el.shadowRoot.querySelector("select[name=origin]")?.value;
      el._openEvent(data.events.find((e) => e.id === "ew"));
      await wait();
      el.shadowRoot.querySelector("textarea[name=notes]").value = "x";
      el.shadowRoot.querySelector("form").requestSubmit();
      await wait(200);
      const sent = window.calls.filter((c) => c[0] === "update_event").at(-1)?.[1];
      const w = data.events.find((e) => e.id === "ew");
      return { late, notice, cardLate, inYear, filtered, onPlant, origin, notes: sent?.notes, litres: w.quantity, unit: w.unit };
    });
    const ok = got.late === false && !got.notice && got.cardLate === false && got.inYear && got.filtered && got.onPlant && got.origin === "existing" && got.notes === "x" && got.litres === 120 && got.unit === "l";
    results.push(ok ? "ok   audit: periods not late, lists of zones everywhere, metered litres kept, old plants stay" : `FAIL audit\n     ${JSON.stringify(got)}`);
    if (!ok) process.exitCode = 1;
    await pg.context().close();
  }

  // Projects: off until switched on; an idea starts, gets a photo and an expense with its receipt, ends, is opened again.
  {
    const pg = await page("?phone", { width: 390, height: 844 });
    pg.on("dialog", (d) => d.accept("Impregnante noce"));
    const got = await pg.evaluate(async () => {
      const wait = (ms = 80) => new Promise((r) => setTimeout(r, ms));
      const root = el.shadowRoot;
      const button = (text, from = root) => [...from.querySelectorAll("button")].find((b) => b.textContent.includes(text));
      const last = (service) => window.calls.filter((c) => c[0] === service).at(-1)?.[1];
      const sheet = () => root.querySelector(".fish-sheet");
      const jpeg = () => new Promise((r) => { const c = document.createElement("canvas"); c.width = 40; c.height = 30; c.toBlob(r, "image/jpeg"); });
      el._setTab("more");
      const hidden = !button("Progetti");
      el._setTab("modules");
      [...root.querySelectorAll(".module-row")].find((r) => r.textContent.includes("Progetti")).querySelector("input").click();
      await wait(150);
      el._setTab("more");
      button("Progetti").click();
      await wait();
      // An idea: a name and a rough cost.
      button("Nuovo progetto").click();
      const inputs = [...sheet().querySelectorAll("input")];
      inputs[0].value = "Capanna";
      inputs[1].value = "1500";
      button("Salva", sheet()).click();
      await wait(150);
      const idea = { ...last("add_project") };
      const listed = root.querySelector(".project-idea")?.textContent.includes("1500") || root.querySelector(".project-idea")?.textContent.includes("1.500");
      button("Inizia").click();
      await wait(150);
      const card = !!root.querySelector(".project-card");
      // Straight to the camera, on the first viewpoint; the photo goes out with project_id.
      button("Foto", root.querySelector(".project-card")).click();
      await wait(150);
      const camera = el._shot?.view;
      await el._savePlanPhoto(await jpeg(), "x.jpg", true);
      await wait(400);
      const sent = window.upload.received.at(-1);
      const page = el._tab === "project" && root.querySelector(".project-head h2")?.textContent;
      const id = el._projectId;
      // Caption on the photo.
      root.querySelector(".project-strip button").click();
      await wait();
      button("Didascalia", root.querySelector(".lightbox")).click();
      await wait(150);
      const caption = root.querySelector(".project-strip")?.textContent;
      // An expense over the budget, with its receipt.
      button("Spesa").click();
      const fields = [...sheet().querySelectorAll("input")];
      fields[0].value = "1600";
      fields[2].value = "Legno";
      const files = new DataTransfer();
      files.items.add(new File([await jpeg()], "scontrino.jpg", { type: "image/jpeg" }));
      const pick = sheet().querySelector("input[type=file]");
      pick.files = files.files;
      pick.dispatchEvent(new Event("change"));
      button("Salva", sheet()).click();
      await wait(500);
      const expense = last("add_expense");
      const receipt = window.upload.received.at(-1);
      const row = root.querySelector(".project-expense")?.textContent;
      const over = !!root.querySelector(".project-bar.over");
      // Paused with a reason, taken up again: the reason goes to the notes.
      const state = async (name, why) => {
        root.querySelector(".project-pill").click();
        [...sheet().querySelectorAll(".project-option")].find((o) => o.textContent.includes(name)).querySelector("input").click();
        if (why) [...sheet().querySelectorAll("label:not(.project-option) input")].at(-1).value = why;
        button("Salva", sheet()).click();
        await wait(150);
      };
      await state("In pausa", "Inverno");
      const reason = data.projects[0].reason;
      button("Riprendi").click();
      await wait(150);
      const notes = data.projects[0].notes;
      await state("Finito");
      const done = !!root.querySelector(".project-result") && root.textContent.includes("Dopo la fine");
      // Linked to a zone: on the page of the zone.
      data.projects[0].zone_ids = ["z1"];
      push();
      await wait();
      el._selectZone("z1");
      await wait();
      const onZone = !!root.querySelector(".project-row.done");
      return { hidden, idea, listed, card, camera, sentTo: sent?.project_id === id, page, caption, expense, receipt: !!receipt?.expense_id && !receipt.project_id, row, over, reason, notes, done, onZone, wide: el.shadowRoot.querySelector("aside").scrollWidth - el.shadowRoot.querySelector("aside").clientWidth };
    });
    const ok =
      got.hidden && got.idea.status === "idea" && got.idea.budget === 1500 && got.listed && got.card && got.camera === "overview" && got.sentTo && got.page === "Capanna" && got.caption.includes("Impregnante noce") &&
      got.expense.amount === 1600 && got.expense.upkeep === false && got.receipt && got.row.includes("🧾") && got.over && got.reason === "Inverno" && got.notes.includes("Inverno") && got.done && got.onZone && got.wide <= 0;
    results.push(ok ? "ok   projects: switched on, idea started, photo with caption, receipt, over budget, paused and resumed, finished, on its zone" : `FAIL projects\n     ${JSON.stringify(got)}`);
    if (!ok) process.exitCode = 1;
    await pg.context().close();
  }

  // Zones inside a zone can be tapped whatever was created first (#111).
  {
    const pg = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
    await pg.goto(base);
    await pg.waitForFunction(() => window.el?._loaded && window.el._map);
    const got = await pg.evaluate(async () => {
      const wait = (ms = 80) => new Promise((r) => setTimeout(r, ms));
      const square = (x, y, size) => ({ type: "Polygon", coordinates: [[[x, y], [x + size, y], [x + size, y + size], [x, y + size], [x, y]]] });
      const zone = (id, geometry, parent_id = null) => ({ id, name: id, kind: "orchard", parent_id, geometry, photo_views: [] });
      const parent = zone("around", square(10, 45, 0.001));
      const before = zone("before", square(10.0001, 45.0001, 0.0002), "around");
      const inner = zone("inner", square(10.00015, 45.00015, 0.0001), "before");
      const after = zone("after", square(10.0006, 45.0006, 0.0002), "around");
      data.zones = [inner, before, parent, after];
      data.plantings = [];
      push();
      el._setTab("zones");
      await wait(300);
      el._map.invalidateSize();
      el._map.fitBounds([[45, 10], [45.001, 10.001]], { animate: false });
      await wait(200);
      const at = (lat, lng) => {
        const box = el._map.getContainer().getBoundingClientRect();
        const p = el._map.latLngToContainerPoint([lat, lng]);
        const path = el.shadowRoot.elementFromPoint(box.left + p.x, box.top + p.y);
        return [...el._polygons].find(([, polygon]) => polygon.getElement() === path)?.[0];
      };
      const points = () => [at(45.0002, 10.0002), at(45.00012, 10.00012), at(45.0007, 10.0007), at(45.0005, 10.0004)].join();
      const first = points();
      // A larger zone added afterwards goes under the others.
      data.zones = [...data.zones, zone("land", square(9.9995, 44.9995, 0.002))];
      push();
      await wait(200);
      return { first, later: points() };
    });
    const ok = got.first === "inner,before,after,around" && got.later === got.first;
    results.push(ok ? "ok   zones inside a zone can be tapped, whatever was created first" : `FAIL nested zones\n     ${JSON.stringify(got)}`);
    if (!ok) process.exitCode = 1;
    await pg.context().close();
  }

  // The phone's own bars: HA leaves room for them around a custom panel (ha-panel-custom.ts), the menu stays on the screen.
  {
    const pg = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
    await pg.goto(`${base}?phone`);
    await pg.waitForFunction(() => window.el?._loaded);
    const got = await pg.evaluate(async () => {
      const wait = (ms = 80) => new Promise((r) => setTimeout(r, ms));
      const style = document.documentElement.style;
      style.setProperty("--safe-area-inset-top", "39px");
      style.setProperty("--safe-area-inset-bottom", "20px");
      Object.assign(document.body.style, { paddingTop: "var(--safe-area-inset-top)", paddingBottom: "var(--safe-area-inset-bottom)" });
      await wait();
      const root = el.shadowRoot;
      const bars = { scroll: document.documentElement.scrollHeight - innerHeight, menu: Math.round(root.querySelector(".tabs-bar").getBoundingClientRect().bottom) };
      // Projects among the shortcuts: there when switched on, also over a list chosen before; gone when switched off.
      const chips = () => [...root.querySelectorAll(".chip-short")].map((c) => c.textContent);
      localStorage.setItem("homestead-shortcuts", JSON.stringify(["z:z1"]));
      el._setTab("modules");
      const before = chips().some((c) => c.includes("Progetti"));
      const box = () => [...root.querySelectorAll(".module-row")].find((r) => r.textContent.includes("Progetti")).querySelector("input");
      box().click();
      await wait(200);
      const on = chips().some((c) => c.includes("Progetti"));
      [...root.querySelectorAll(".chip-short")].find((c) => c.textContent.includes("Progetti")).click();
      await wait();
      const opened = el._tab;
      const active = root.querySelector(".chip-short.active")?.textContent;
      el._setShortcuts(["z:z1"]);
      el._setTab("modules");
      const offered = [...root.querySelectorAll("option")].some((o) => o.value === "m:projects");
      el._setShortcuts(["z:z1", "m:projects"]);
      box().click();
      await wait(200);
      return { bars, before, on, opened, active, offered, off: chips().some((c) => c.includes("Progetti")) };
    });
    const ok = got.bars.scroll <= 0 && got.bars.menu === 844 - 20 && !got.before && got.on && got.opened === "projects" && got.active?.includes("Progetti") && got.offered && !got.off;
    results.push(ok ? "ok   phone bars: the menu stays on the screen; projects among the shortcuts" : `FAIL phone bars and shortcuts\n     ${JSON.stringify(got)}`);
    if (!ok) process.exitCode = 1;
    await pg.context().close();
  }

  // 0.36 — animal cards: one bought from the yard (one more in the count), Photo now on the card, care, left.
  {
    const pg = await page("?phone", { width: 390, height: 844 });
    const got = await pg.evaluate(async () => {
      const wait = (ms = 80) => new Promise((r) => setTimeout(r, ms));
      const yard = { id: "zc", name: "Pollaio", kind: "coop", photo_views: [] };
      data.zones.push(yard);
      data.events.push({ id: "ein", kind: "flock_in", zone_id: "zc", quantity: 2, done_on: "2026-03-01" });
      push();
      el._selectZone("zc");
      await wait();
      const box = !!el.shadowRoot.querySelector(".animal-cards");
      el.shadowRoot.querySelector(".card-tile.add").click();
      await wait();
      const sheet = el.shadowRoot.querySelector(".fish-sheet");
      sheet.querySelector("input").value = "Rosina";
      const selects = [...sheet.querySelectorAll("select")];
      selects.find((s) => [...s.options].some((o) => o.value === "bought")).value = "bought";
      [...sheet.querySelectorAll("button")].find((b) => b.classList.contains("primary")).click();
      await wait(200);
      const add = window.calls.filter((c) => c[0] === "add_animal_card").at(-1)?.[1];
      const page = el._tab === "animal" && el.shadowRoot.querySelector(".card-head h2")?.textContent;
      const count = el._animalsAt(new Set(["zc"]), "2099-01-01").hens;
      // Photo now: the camera on the card, sent with card_id
      [...el.shadowRoot.querySelectorAll("button")].find((b) => b.textContent.includes(el.t("shotNow"))).click();
      await wait(200);
      const camera = !!el._shot && el._shot.item === el._card;
      const blob = await new Promise((r) => { const c = document.createElement("canvas"); c.width = 40; c.height = 30; c.toBlob(r, "image/jpeg"); });
      await el._savePlanPhoto(blob, "x.jpg", true);
      await wait(400);
      const sent = window.upload.received.at(-1);
      // Back on the card: care, then left
      el._openCard(add && data.animal_cards.at(-1).id);
      await wait();
      [...el.shadowRoot.querySelectorAll("button")].find((b) => b.textContent.includes("↩")).click();
      await wait();
      [...el.shadowRoot.querySelectorAll(".fish-sheet button.primary")].at(-1).click();
      await wait(200);
      const left = window.calls.filter((c) => c[0] === "leave_animal_card").at(-1)?.[1];
      const faded = !!el.shadowRoot.querySelector(".card-head.gone");
      return { box, add, page, count, camera, sentCard: sent?.card_id, left, faded };
    });
    const ok = got.box && got.add?.name === "Rosina" && got.add?.arrival === "bought" && got.page === "Rosina" && got.count === 3 && got.camera && got.left?.reason && got.faded;
    results.push(ok ? `ok   animal card: bought from the yard (3 hens), its page, Photo now on it${got.sentCard ? " (sent with card_id)" : ""}, left and faded` : `FAIL animal cards\n     ${JSON.stringify(got)}`);
    if (!ok) process.exitCode = 1;
    await pg.context().close();
  }

  // 0.35 — the Sunday summary is offered once in the Diary; the calendar legend hides a kind of band.
  {
    const pg = await page("?phone", { width: 390, height: 844 });
    const got = await pg.evaluate(async () => {
      const wait = (ms = 80) => new Promise((r) => setTimeout(r, ms));
      el._setTab("diary");
      await wait();
      const card = el.shadowRoot.querySelector(".summary-ask");
      card?.querySelector("button.primary").click();
      await wait(200);
      const call = window.calls.filter((c) => c[0] === "set_weekly_summary").at(-1)?.[1];
      const gone = !el.shadowRoot.querySelector(".summary-ask");
      el._setTab("modules");
      await wait();
      const switchOn = el.shadowRoot.querySelector(".summary-set input[type=checkbox]")?.checked;
      // Calendar: a tap on "Harvest" in the legend hides the harvest bands of every plant.
      data.plantings[0].planted_on = "2026-04-20";
      push();
      el._setTab("calendar");
      await wait();
      [...el.shadowRoot.querySelectorAll(".cal-span button")].find((b) => b.textContent.startsWith("12")).click();
      await wait();
      const harvestColor = "rgb(255, 160, 0)";
      const bands = () => [...el.shadowRoot.querySelectorAll(".tl-band")].filter((b) => getComputedStyle(b).backgroundColor === harvestColor).length;
      const before = bands();
      [...el.shadowRoot.querySelectorAll(".legend button.chip")].find((c) => c.textContent.includes(el.t("harvest"))).click();
      await wait();
      const after = bands();
      const header = [...el.shadowRoot.querySelectorAll(".tl-months .tl-month")].map((m) => m.textContent);
      return { card: !!card, call, gone, switchOn, before, after, yearOnPhone: header.some((m) => m.includes("'")) };
    });
    const ok = got.card && got.call?.enabled === true && got.gone && got.switchOn && got.before > 0 && got.after === 0 && !got.yearOnPhone;
    results.push(ok ? "ok   Sunday summary offered once; the legend hides a kind of band; no year squeezed on a phone" : `FAIL summary and legend\n     ${JSON.stringify(got)}`);
    if (!ok) process.exitCode = 1;
    await pg.context().close();
  }

  // Crop card: months worked out from the garden's weather say so (not "temperate climate").
  {
    const pg = await page("");
    const text = await pg.evaluate(async () => {
      el._select("p1");
      await new Promise((r) => setTimeout(r, 50));
      const box = [...el.shadowRoot.querySelectorAll(".seasons")].find((b) => b.textContent.includes(el.t("cropClimate")));
      return { box: box ? box.textContent : "", temperate: el.t("cropDefault") };
    });
    const ok = text.box && !text.box.includes(text.temperate);
    results.push(ok ? "ok   crop card: months from the garden's own weather" : `FAIL crop card: months from the garden's own weather\n     ${text.box.slice(0, 200)}`);
    if (!ok) process.exitCode = 1;
    await pg.context().close();
  }

  // Crop card: the needs (days to harvest with the expected dates, indoor weeks, soil, feeding); "nothing fits"
  // is said, with no months; "~" on estimated values.
  {
    const pg = await page("");
    const got = await pg.evaluate(async () => {
      const wait = () => new Promise((r) => setTimeout(r, 50));
      el._data.plantings[0].planted_on = "2026-03-01";
      el._select("p1");
      await wait();
      const tomato = [...el.shadowRoot.querySelectorAll(".seasons")].find((b) => b.textContent.includes(el.t("cropBox")))?.textContent || "";
      const garlic = el._cropBox({ species: "Allium sativum", name: "Garlic" });
      return {
        tomato,
        expected: el.t("cropExpected", { from: el._date("2026-04-30"), to: el._date("2026-05-25") }),
        indoor: el.t("cropIndoor", { from: 6, to: 8 }),
        feed: el.t("cropFeed", { n: 3 }),
        garlic: garlic.textContent,
        none: el.t("cropNoWindow", { why: `${el.t("why_frost")}, ${el.t("why_heat")}` }),
        months: !!garlic.querySelector(".crop-months"),
        tilde: garlic.textContent.includes("~") && garlic.textContent.includes(el.t("cropEstimated")),
      };
    });
    const ok = got.tomato.includes(got.expected) && got.tomato.includes(got.indoor) && got.tomato.includes(got.feed) && got.garlic.includes(got.none) && !got.months && got.tilde;
    results.push(ok ? "ok   crop card: needs, expected harvest, no window said, ~ on estimates" : `FAIL crop card needs\n     ${JSON.stringify(got).slice(0, 400)}`);
    if (!ok) process.exitCode = 1;
    await pg.context().close();
  }

  // The crop calendar is asked once in the Diary when the history is ready; the choice changes the months
  // and the question goes away; it stays in More → Modules.
  {
    const pg = await page("");
    const got = await pg.evaluate(async () => {
      const wait = (ms = 80) => new Promise((r) => setTimeout(r, ms));
      el._setTab("diary");
      await wait();
      const title = el.t("calTitle");
      const asked = el.shadowRoot.textContent.includes(title);
      const radios = [...el.shadowRoot.querySelectorAll('input[name="crop-calendar"]')];
      radios[1].click(); // reference table
      await wait(200);
      const call = window.calls.find((c) => c[0] === "set_crop_calendar");
      const after = el.shadowRoot.textContent.includes(title);
      const tomato = el._crop("Solanum lycopersicum");
      el._setTab("modules");
      await wait();
      const modules = el.shadowRoot.textContent.includes(el.t("calHead"));
      const checked = el.shadowRoot.querySelector('input[name="crop-calendar"]:checked');
      return { asked, call, after, source: tomato?.source, modules, checked: checked ? [...el.shadowRoot.querySelectorAll('input[name="crop-calendar"]')].indexOf(checked) : -1 };
    });
    const ok = got.asked && got.call?.[1]?.calendar === "reference" && !got.after && got.source === "default" && got.modules && got.checked === 1;
    results.push(ok ? "ok   crop calendar: asked once, the choice wins, changeable in Modules" : `FAIL crop calendar choice\n     ${JSON.stringify(got)}`);
    if (!ok) process.exitCode = 1;
    await pg.context().close();
  }

  // At home with nothing queued here: the photos waiting on the other address show up by themselves.
  {
    const pg = await page("?otherqueue");
    let ok = true;
    try {
      await pg.waitForFunction(() => (el._otherQueues || []).length === 1, null, { timeout: 5000 });
    } catch {
      ok = false;
    }
    results.push(ok ? "ok   photos waiting on another address show up on opening" : "FAIL photos waiting on another address show up on opening");
    if (!ok) process.exitCode = 1;
    await pg.context().close();
  }

  // A shot: what the camera button does, with a small picture.
  const shoot = (pg, task, item, view) =>
    pg.evaluate(
      async ([task, item, view]) => {
        const t = task ? window.data.tasks.find((x) => x.id === task) : null;
        el._openShot(t, item, view === undefined ? {} : { view });
        const blob = await (await fetch(window.picture("h"))).blob();
        await el._savePlanPhoto(blob, "shot.jpg", true);
      },
      [task, item, view],
    );
  const settle = (pg) => pg.waitForFunction(() => !(el._pendingList || []).length || el._pendingList.every((p) => p.error));

  await test("photo now: queued, sent, event created, queue empty", async (pg) => {
    await shoot(pg, null, "z1");
    await settle(pg);
    const state = await pg.evaluate(() => ({ events: data.events.length, pending: el._pendingList.length, client: upload.received[0].client_id }));
    assert.equal(state.events, 1);
    assert.equal(state.pending, 0);
    assert.ok(state.client);
  });

  await test("slow network: timeout keeps the photo, visible in the diary and the bell, sent later", async (pg) => {
    await pg.evaluate(() => {
      upload.mode = "hang";
      el._sendTimeout = () => 300;
    });
    await shoot(pg, null, "z1");
    await settle(pg);
    let state = await pg.evaluate(() => {
      el._setTab("diary");
      return {
        pending: el._pendingList.length,
        error: el._pendingList[0].error,
        box: !!el.shadowRoot.querySelector(".pending-box"),
        bell: el._notices().some((n) => n.icon === "⏳"),
      };
    });
    assert.equal(state.pending, 1);
    assert.match(state.error, /Home Assistant/);
    assert.ok(state.box, "pending box in the diary");
    assert.ok(state.bell, "notice in the bell");
    await pg.evaluate(async () => {
      upload.mode = "ok";
      await el._retryPending({ manual: true });
    });
    state = await pg.evaluate(() => ({ pending: el._pendingList.length, photos: data.photos.length, box: !!el.shadowRoot.querySelector(".pending-box") }));
    assert.deepEqual(state, { pending: 0, photos: 1, box: false });
  });

  await test("a try that reached the server is not saved twice", async (pg) => {
    await shoot(pg, null, "z1");
    await settle(pg);
    const again = await pg.evaluate(async () => {
      const item = { ...upload.received[0] };
      const blob = await (await fetch(window.picture("h"))).blob();
      return el._sendPending({ id: item.client_id, blob, name: "x.jpg", item: "z1", target: { zone_id: "z1" }, done_on: item.done_on });
    });
    assert.equal(again, null);
    assert.equal(await pg.evaluate(() => data.photos.length), 1);
  });

  await test("refused (413): kept with the reason, not sent again, discard removes it", async (pg) => {
    await pg.evaluate(() => (upload.mode = "413"));
    await shoot(pg, null, "z1");
    await settle(pg);
    const tries = await pg.evaluate(async () => {
      const before = upload.received.length;
      await el._retryPending();
      return [el._pendingList[0].rejected, upload.received.length - before];
    });
    assert.deepEqual(tries, [true, 0]);
    await pg.evaluate(async () => {
      window.confirm = () => true;
      el._setTab("diary");
      el.shadowRoot.querySelector(".pending-box button[aria-label]:last-of-type").click();
    });
    await pg.waitForFunction(() => !el._pendingList.length);
  });

  await test("round with two viewpoints: one shot each, the zone is ticked once both are on the server", async (pg) => {
    await pg.evaluate(() => {
      data.tasks.push({ id: "t1", kind: "photo", due_on: new Date().toISOString().slice(0, 10), zone_ids: ["z2"], planting_ids: [], plan_id: "pl1", done_ids: [] });
      push();
    });
    await pg.waitForFunction(() => el._data.tasks.length === 1);
    await shoot(pg, "t1", "z2");
    let shot = await pg.evaluate(() => el._shot && { item: el._shot.item, view: el._shot.view });
    assert.deepEqual(shot, { item: "z2", view: "vb" }, "the camera moves to the second viewpoint");
    await settle(pg);
    assert.equal(await pg.evaluate(() => calls.filter(([s]) => s === "complete_task").length), 0, "not ticked after one viewpoint");
    await pg.evaluate(async () => {
      const blob = await (await fetch(window.picture("v"))).blob();
      await el._savePlanPhoto(blob, "b.jpg", true);
    });
    await settle(pg);
    await pg.waitForFunction(() => data.tasks[0].done_ids.includes("z2"));
    const views = await pg.evaluate(() => data.events.map((e) => e.view_id).sort());
    assert.deepEqual(views, ["va", "vb"]);
    assert.equal(await pg.evaluate(() => calls.filter(([s]) => s === "complete_task").length), 1);
  });

  await test("pictures show the small copy first, the original only where it is needed", async (pg) => {
    await shoot(pg, null, "z1");
    await settle(pg);
    const result = await pg.evaluate(async () => {
      const photo = el._data.photos[0];
      const list = document.createElement("img");
      el._showProgressive(list, photo, { full: false });
      const big = document.createElement("img");
      el._showProgressive(big, photo);
      await new Promise((r) => setTimeout(r, 300));
      return { list: list.src.split("#")[1], big: big.src.split("#")[1], sharp: big.dataset.sharp };
    });
    assert.deepEqual(result, { list: "thumb", big: "original", sharp: "1" });
  });

  await test("weak network: a light copy reaches the plant at once, the original follows later", async (pg) => {
    await pg.evaluate(() => {
      upload.mode = "light";
      el._sendTimeout = (blob) => ((blob?.size || 0) > 1.5 * 2 ** 20 ? 400 : 5000);
    });
    await pg.evaluate(async () => {
      // A big picture (noise does not compress): over the light-copy threshold.
      const c = document.createElement("canvas");
      c.width = 2400;
      c.height = 1800;
      const g = c.getContext("2d");
      const img = g.createImageData(2400, 1800);
      for (let i = 0; i < img.data.length; i++) img.data[i] = (Math.random() * 256) | 0;
      g.putImageData(img, 0, 0);
      const blob = await new Promise((r) => c.toBlob(r, "image/jpeg", 1));
      el._openShot(null, "z1");
      await el._savePlanPhoto(blob, "big.jpg", true);
    });
    await settle(pg);
    let state = await pg.evaluate(() => ({
      photos: data.photos.length,
      pendingOriginal: data.photos[0]?.original_pending,
      light: upload.received.filter((f) => f.full === "0").length,
      sent: el._pendingList[0]?.sent,
    }));
    assert.deepEqual(state, { photos: 1, pendingOriginal: true, light: 1, sent: true });
    await pg.evaluate(async () => {
      upload.mode = "ok";
      await el._retryPending({ manual: true });
    });
    state = await pg.evaluate(() => ({ photos: data.photos.length, pendingOriginal: data.photos[0].original_pending, queue: el._pendingList.length, light: upload.received.filter((f) => f.full === "0").length }));
    assert.deepEqual(state, { photos: 1, pendingOriginal: false, queue: 0, light: 1 });
  });

  await test("photos missing from another address of HA are shown, with the gallery to pick them", async (pg) => {
    await pg.evaluate(async () => {
      window.serverQueues["https://fuori.example"] = [{ id: "x1", item: "z1", view_id: null, done_on: "2026-12-07", sent: false }, { id: "x2", item: "p1", view_id: null, done_on: "2026-12-07", sent: true }];
      el._reportQueue();
      await new Promise((r) => setTimeout(r, 600));
      el._setTab("diary");
    });
    const state = await pg.evaluate(() => ({
      rows: el.shadowRoot.querySelectorAll(".pending-other").length,
      text: [...el.shadowRoot.querySelectorAll(".pending-box > strong")].map((x) => x.textContent).join(" "),
      gallery: !!el.shadowRoot.querySelector(".pending-box input[type=file]"),
      bell: el._notices().find((n) => n.icon === "📸")?.text,
    }));
    assert.equal(state.rows, 2);
    assert.match(state.text, /2 foto da caricare/);
    assert.ok(state.gallery, "gallery button");
    // Also in the photo options, next to "Wi-Fi only".
    const row = await pg.evaluate(() => {
      el._setTab("modules");
      return el.shadowRoot.querySelector(".gallery-row")?.textContent || "";
    });
    assert.match(row, /2 da caricare/);
    assert.match(row, /Scegli dalla galleria/);
    assert.ok(state.bell, "notice in the bell");
  });

  await test("a missing photo shows its name, and 'Not there any more' takes it off the list", async (pg) => {
    await pg.evaluate(async () => {
      window.serverQueues["https://fuori.example"] = [{ id: "x1", item: "z1", done_on: "2026-12-07", sent: false, size: 3 * 2 ** 20, name: "homestead-Orto-2026-12-07-ab12.jpg" }];
      await el._syncQueue();
      el._setTab("diary");
    });
    const text = await pg.evaluate(() => el.shadowRoot.querySelector(".pending-other")?.textContent || "");
    assert.match(text, /homestead-Orto-2026-12-07-ab12\.jpg/);
    assert.match(text, /3 MB/);
    pg.once("dialog", (d) => d.accept());
    await pg.evaluate(() => [...el.shadowRoot.querySelectorAll(".pending-other button")].find((b) => b.textContent.includes("Non c'è più")).click());
    await pg.waitForFunction(() => !el.shadowRoot.querySelector(".pending-other"));
    assert.deepEqual(await pg.evaluate(() => window.forgotten), ["x1"]);
  });

  await test("phone: the camera opened from a plant takes the whole page (no map above the shutter)", async (pg) => {
    await pg.evaluate(() => {
      el._select("p1");
      el._openShot(null, "p1");
    });
    const state = await pg.evaluate(() => ({ shot: !!el._shot, wide: el._layout.classList.contains("wide-tab") }));
    assert.deepEqual(state, { shot: true, wide: true });
  }, "?phone", { width: 390, height: 844 });

  await test("0.30 microclimate: the zone form sends the heated shelter, the seed tray shows its temperature and germination", async (pg) => {
    const sent = await pg.evaluate(async () => {
      el._selectZone("z1", null, true);
      await new Promise((r) => setTimeout(r, 50));
      const form = el.shadowRoot.querySelector("form");
      form.querySelector("select[name=shelter]").value = "heated";
      form.querySelector("select[name=shelter]").dispatchEvent(new Event("change"));
      form.querySelector("input[name=heated_c]").value = "22";
      form.querySelector("input[name=grow_light]").checked = true;
      form.requestSubmit();
      await new Promise((r) => setTimeout(r, 50));
      const [, d] = calls.filter(([s]) => s === "update_zone").at(-1) || [];
      return d && { shelter: d.shelter, heated_c: d.heated_c, grow_light: d.grow_light, air: d.air_entity };
    });
    assert.deepEqual(sent, { shelter: "heated", heated_c: 22, grow_light: true, air: [] });
    const state = await pg.evaluate(() => {
      data.zones.push({ id: "zn", name: "Semenzaio", kind: "nursery", shelter: "heated", heated_c: 22, grow_light: true, photo_views: [] });
      push();
      el._cropDefaults["solanum lycopersicum"].soil_c = [16, 35];
      return { line: el._shelterLine("zn")?.textContent || "", germ: el._germCheck("Solanum lycopersicum", "zn"), outdoor: el._shelterLine("z3") };
    });
    assert.match(state.line, /22 °C/);
    assert.match(state.line, /growlight/);
    assert.match(state.germ, /^✅ .*22 °C.*16.*35/);
    assert.equal(state.outdoor, null);
  });

  await test("0.30 explained advice: why the water balance and a frost alert say so", async (pg) => {
    const text = await pg.evaluate(() => {
      const b = { reason: "deficit", verdict: "water", since: "2026-12-01", et0_mm: 18, rain_mm: 6, deficit_mm: 12, rain_next_mm: 0, sensor: "unavailable" };
      el._outlook = { ...(el._outlook || {}), water: { zones: {}, days: [], fetched: new Date(Date.now() - 2 * 3600e3).toISOString() }, forecast: [{ date: "2026-12-20", t_min: -2.4 }], trust: { correction: -0.8 }, updated: new Date().toISOString() };
      const water = el._whyWater(b).textContent;
      const frost = el._whyAlert({ kind: "frost", start: "2026-12-20", end: "2026-12-20", value: -3.2, plantings: ["p1"] }).textContent;
      return { water, frost };
    });
    assert.match(text.water, /18.*6.*12/);
    assert.match(text.water, /2 h fa/);
    assert.match(text.water, /non risponde/);
    assert.match(text.frost, /-2 °C.*Open-Meteo/);
    assert.match(text.frost, /0,8|0\.8/);
  });

  await test("water to give: litres and minutes in the zone, why, the zone form sends the rate and the percent", async (pg) => {
    const b = { reason: "deficit", verdict: "water", since: "2026-12-01", days: 7, gauge_days: 5, et0_mm: 35, rain_mm: 0, given_mm: 5, deficit_mm: 30, need_mm: 30, rain_next_mm: 0, soil: null, sensor: null, watered: "2026-12-10", restart: null, area_m2: 40, percent: 60, litres: 720, rate: 24.4, rate_from: "learned", minutes: 29.5, suggested: { percent: 45, from: "2026-11-20", to: "2026-12-14", given_mm: 27, need_mm: 60 } };
    const box = await pg.evaluate((b) => {
      el._outlook = { ...(el._outlook || {}), water: { zones: { z1: b }, beds: {}, days: [], fetched: new Date().toISOString() } };
      return el._waterBox(el._zone("z1")).textContent;
    }, b);
    assert.match(box, /720 l \(18 l\/m²\).*≈ 30 min/);
    assert.match(box, /Acqua data/);
    assert.match(box, /60 %/);
    assert.match(box, /24,4 l al minuto/);
    assert.doesNotMatch(box, /riparte/);
    assert.match(box, /tuo sensore in 5 giorni su 7/);
    assert.match(box, /il 45 % del calcolo \(ora 60 %\).*27.*60/);
    const used = await pg.evaluate(async () => {
      el._waterBox(el._zone("z1")).querySelector(".water-suggestion button").click();
      await new Promise((r) => setTimeout(r, 50));
      return calls.filter(([s]) => s === "update_zone").at(-1)?.[1];
    });
    assert.deepEqual(used, { id: "z1", water_percent: 45 });
    const sent = await pg.evaluate(async () => {
      el._selectZone("z1", null, true);
      await new Promise((r) => setTimeout(r, 50));
      const form = el.shadowRoot.querySelector("form");
      const hint = form.querySelector("input[name=flow_rate]").placeholder;
      form.querySelector("input[name=flow_rate]").value = "12.5";
      form.querySelector("input[name=water_percent]").value = "60";
      form.querySelector("input[name=flow_rate]").closest("details").open = true;
      const wide = el.shadowRoot.querySelector("form").scrollWidth > el.shadowRoot.querySelector("form").clientWidth + 1;
      form.requestSubmit();
      await new Promise((r) => setTimeout(r, 50));
      const [, d] = calls.filter(([s]) => s === "update_zone").at(-1) || [];
      return { hint, wide, rate: d?.flow_rate, percent: d?.water_percent };
    });
    assert.deepEqual(sent, { hint: "24,4 (dalle ultime annaffiature)", wide: false, rate: 12.5, percent: 60 });
    const fits = await pg.evaluate(async () => {
      el._openHome("z:z1");
      await new Promise((r) => setTimeout(r, 50));
      const water = el.shadowRoot.querySelector(".water-box");
      water.querySelector(".why").open = true;
      water.scrollIntoView();
      return water.scrollWidth <= water.clientWidth;
    });
    assert.ok(fits, "the water box is wider than the phone");
    if (process.env.SHOTS) {
      await pg.screenshot({ path: `${process.env.SHOTS}/water-box.png` });
    }
    // For a look at it (SHOTS): the valve box of the form.
    await pg.evaluate(async () => {
      el._selectZone("z1", null, true);
      await new Promise((r) => setTimeout(r, 50));
      const box = el.shadowRoot.querySelector("input[name=flow_rate]").closest("details");
      box.open = true;
      box.scrollIntoView();
    });
    if (process.env.SHOTS) await pg.screenshot({ path: `${process.env.SHOTS}/valve-form.png` });
  }, "?phone", { width: 390, height: 844 });

  await test("0.30 yearly report: the climate of the year next to the normals and Milan, with the calendar in use", async (pg) => {
    const text = await pg.evaluate(() => {
      el._outlook = { ...(el._outlook || {}), climate: { years: { 2026: { last_spring: "03-20", summer_max: 34.1, coldest: -5.2, until: "2026-12-08" } } } };
      el._cropCalendar = { garden: { last_spring: "03-25", summer_max: 31.5, coldest: -6 }, reference: { last_spring: "04-10", summer_max: 30, coldest: -7 }, suggested: "reference", uses: "reference" };
      return el._reportClimate("2026").textContent;
    });
    assert.match(text, /Il clima dell'anno/);
    assert.match(text, /Notte più fredda/);
    assert.match(text, /più calda della tua media di 2,6|più calda della tua media di 2\.6/);
    assert.match(text, /Cambia/);
  });

  await test("0.31 grow lamp: the zone form sends it, the zone shows it on, its hours and a short day, the report adds it up", async (pg) => {
    const sent = await pg.evaluate(async () => {
      el._hass.states["light.shelf"] = { entity_id: "light.shelf", state: "on", attributes: { friendly_name: "Shelf lamp" } };
      el._hass.states["sensor.shelf_power"] = { entity_id: "sensor.shelf_power", state: "120", attributes: { unit_of_measurement: "W", friendly_name: "Shelf power" } };
      el._selectZone("z1", null, true);
      await new Promise((r) => setTimeout(r, 50));
      const form = el.shadowRoot.querySelector("form");
      form.querySelector("select[name=light_entity]").value = "light.shelf";
      form.querySelector("input[name=light_hours]").value = "12";
      form.querySelector("select[name=light_power_entity]").value = "sensor.shelf_power";
      form.requestSubmit();
      await new Promise((r) => setTimeout(r, 50));
      const [, d] = calls.filter(([s]) => s === "update_zone").at(-1) || [];
      return d && { light: d.light_entity, hours: d.light_hours, power: d.light_power_entity, mat: d.mat_entity };
    });
    assert.deepEqual(sent, { light: "light.shelf", hours: 12, power: "sensor.shelf_power", mat: null });
    const state = await pg.evaluate(async () => {
      const yesterday = new Date(Date.now() - 86400e3).toISOString().slice(0, 10);
      const year = yesterday.slice(0, 4);
      window.lights = { today: { z1: { h: 5.2, kwh: 0.6 } }, days: { z1: { [yesterday]: { h: 3, kwh: 0.4, cost: 0.1 }, [`${year}-01-02`]: { h: 12, kwh: 1.4, cost: 0.35 } } }, price: 0.25, currency: "EUR" };
      Object.assign(data.zones.find((z) => z.id === "z1"), { light_entity: "light.shelf", light_hours: 12, light_power_entity: "sensor.shelf_power" });
      push();
      el._loadLights(true);
      await new Promise((r) => setTimeout(r, 50));
      const zone = el._zone("z1");
      const line = el._lightLine(zone);
      let opened = null;
      el.addEventListener("hass-more-info", (e) => (opened = e.detail.entityId), { once: true });
      line.querySelector("button.lamp").click();
      return {
        line: line.textContent,
        on: line.querySelector("button.lamp").classList.contains("on"),
        opened,
        notice: el._notices().some((n) => n.icon === "💡"),
        report: el._reportLights(year)?.textContent || "",
      };
    });
    assert.match(state.line, /Lampada accesa/);
    assert.match(state.line, /oggi 5,2 h/);
    assert.match(state.line, /ieri 3 h su 12 h/);
    assert.match(state.line, /0,6 kWh/);
    assert.equal(state.on, true);
    assert.equal(state.opened, "light.shelf");
    assert.equal(state.notice, true);
    assert.match(state.report, /Lampade e tappetini/);
    assert.match(state.report, /15/);
    const warn = await pg.evaluate(async () => {
      const yesterday = new Date(Date.now() - 86400e3).toISOString().slice(0, 10);
      window.lights.days.z1[yesterday] = { h: 24 };
      Object.assign(data.zones.find((z) => z.id === "z1"), { light_hours: 20 });
      data.plantings.push({ id: "pt", name: "Cuore di bue", species: "Solanum lycopersicum", zone_id: "z1", status: "active", origin: "sown", positions: [], photo_views: [] });
      push();
      el._loadLights(true);
      await new Promise((r) => setTimeout(r, 50));
      return { line: el._lightLine(el._zone("z1")).textContent, placeholder: (el._selectZone("z1", null, true), await new Promise((r) => setTimeout(r, 50)), el.shadowRoot.querySelector("input[name=light_hours]").placeholder) };
    });
    assert.match(warn.line, /accesa tutto il giorno ieri/);
    assert.match(warn.line, /20 h sono troppe per .*Cuore di bue/);
    assert.equal(warn.placeholder, "16");
  });

  await test("0.32 map backgrounds: asked once, a WMS from the internet, chosen for the house", async (pg) => {
    const state = await pg.evaluate(async () => {
      el._setTab("zones");
      const asked = !!el.shadowRoot.querySelector(".bg-card");
      el.shadowRoot.querySelector(".bg-card button.primary").click();
      await new Promise((r) => setTimeout(r, 50));
      const [, first] = calls.filter(([s]) => s === "set_map_backgrounds").at(-1);
      el._setTab("backgrounds");
      el._layerSheet(null);
      const sheet = el.shadowRoot.querySelector(".fish-sheet");
      sheet.querySelector("input[name=name]").value = "IGN";
      const type = sheet.querySelector("select[name=type]");
      type.value = "wms";
      type.dispatchEvent(new Event("change"));
      sheet.querySelector("input[name=url]").value = "https://data.geopf.fr/wms-r/wms";
      sheet.querySelector("input[name=layers]").value = "ORTHOIMAGERY.ORTHOPHOTOS";
      sheet.querySelector("input[name=max_zoom]").value = "21";
      const preview = el._previewUrl({ type: "wms", url: "https://data.geopf.fr/wms-r/wms", layers: "ORTHOIMAGERY.ORTHOPHOTOS" });
      [...sheet.querySelectorAll("button")].find((b) => b.textContent === "Salva").click();
      await new Promise((r) => setTimeout(r, 50));
      const [, second] = calls.filter(([s]) => s === "set_map_backgrounds").at(-1);
      el._render();
      const labels = el._backgrounds().map((b) => b.label);
      return { asked, again: !!el.shadowRoot.querySelector(".bg-card"), first, layer: second.layers[0], preview, labels, page: el.shadowRoot.textContent.includes("Per tutta la casa") };
    });
    assert.equal(state.asked, true);
    assert.equal(state.again, false);
    assert.deepEqual(state.first, { background: "satellite" });
    assert.deepEqual(state.layer, { name: "IGN", type: "wms", url: "https://data.geopf.fr/wms-r/wms", layers: "ORTHOIMAGERY.ORTHOPHOTOS", max_zoom: 21 });
    assert.match(state.preview, /request=GetMap&layers=ORTHOIMAGERY.ORTHOPHOTOS.*srs=EPSG%3A3857/);
    assert.ok(state.labels.includes("🌐 IGN"));
    assert.equal(state.page, true);
  });

  await test("0.32 a GeoTIFF is cut around the garden in the browser and becomes the house's background", async (pg) => {
    const out = await pg.evaluate(async () => {
      // A zone over the Potager du Roi, inside the fixture (UTM 31N, LZW)
      data.zones.push({ id: "zp", name: "Potager", kind: "vegetable_garden", photo_views: [], geometry: { type: "Polygon", coordinates: [[[2.1205, 48.7995], [2.1225, 48.7995], [2.1225, 48.7985], [2.1205, 48.7985], [2.1205, 48.7995]]] } });
      push();
      await new Promise((r) => setTimeout(r, 50));
      const results = {};
      for (const kind of ["lzw", "jpeg", "raw"]) {
        const blob = await (await fetch(`/tests/panel/fixtures/potager-utm-${kind}.tif`)).blob();
        await el._importAerial(new File([blob], `potager-${kind}.tif`));
        await new Promise((r) => setTimeout(r, 50));
        results[kind] = calls.filter(([s]) => s === "map_image").at(-1)?.[1];
      }
      el._setTab("backgrounds");
      await new Promise((r) => setTimeout(r, 50));
      return { results, background: data.settings.map_background, keys: el._backgrounds().map((b) => b.key), text: el.shadowRoot.textContent };
    });
    for (const kind of ["lzw", "jpeg", "raw"]) {
      const [tl, tr, bl] = out.results[kind].corners;
      // the zone with 40 m around it, on the photo's 3 m pixels
      assert.ok(tl[0] < 2.1205 && tl[0] > 2.1195 && tl[1] > 48.7995 && tl[1] < 48.8002, JSON.stringify(tl));
      assert.ok(tr[0] > 2.1225 && tr[0] < 2.1235, JSON.stringify(tr));
      assert.ok(bl[1] < 48.7985 && bl[1] > 48.7978, JSON.stringify(bl));
      assert.ok(out.results[kind].size > 500);
    }
    assert.match(out.background, /^image:m\d+$/);
    assert.ok(out.keys.includes(out.background));
    assert.match(out.text, /potager-lzw/);
  });

  await test("0.32 a photo without coordinates is placed with two points", async (pg) => {
    const out = await pg.evaluate(async () => {
      const { cornersFromPoints } = await import("/custom_components/homestead/frontend/maps.js?v=test");
      // A 1000 × 500 px photo, north up, 0.1 m a pixel: its points 1 and 2 are 100 m apart on the map
      const lat = 48.8;
      const lon = 2.12;
      const dLon = 100 / (111320 * Math.cos((lat * Math.PI) / 180));
      const corners = cornersFromPoints([[0, 0], [1000, 0]], [[lon, lat], [lon + dLon, lat]], 1000, 500);
      // A photo drawn in a canvas goes through the steps
      const canvas = new OffscreenCanvas(200, 100);
      canvas.getContext("2d").fillRect(0, 0, 200, 100);
      const blob = await canvas.convertToBlob({ type: "image/jpeg" });
      await el._importAerial(new File([blob], "drone.jpg", { type: "image/jpeg" }));
      const step = el._align.step;
      Object.assign(el._align, { photoPts: [[10, 10], [190, 90]], mapPts: [[2.1205, 48.7995], [2.1225, 48.7985]] });
      el._align.corners = cornersFromPoints(el._align.photoPts, el._align.mapPts, 200, 100);
      el._align.step = "check";
      el._render();
      await new Promise((r) => setTimeout(r, 100));
      const mapShown = !!el.shadowRoot.querySelector(".align-map.leaflet-container");
      // Leaving by another tab closes the page (it must not stay over every other page)
      await el._importAerial(new File([blob], "again.jpg", { type: "image/jpeg" }));
      const opened = !!el._align;
      el._setTab("diary");
      const left = !el._align && !el.shadowRoot.querySelector(".align-photo");
      await el._importAerial(new File([blob], "drone.jpg", { type: "image/jpeg" }));
      Object.assign(el._align, { photoPts: [[10, 10], [190, 90]], mapPts: [[2.1205, 48.7995], [2.1225, 48.7985]], step: "check" });
      el._align.corners = cornersFromPoints(el._align.photoPts, el._align.mapPts, 200, 100);
      await el._saveAlign();
      await new Promise((r) => setTimeout(r, 50));
      return { corners, step, mapShown, opened, left, sent: calls.filter(([s]) => s === "map_image").at(-1)[1], closed: !el._align };
    });
    const [tl, tr, bl] = out.corners;
    assert.ok(Math.abs(tl[0] - 2.12) < 1e-9 && Math.abs(tl[1] - 48.8) < 1e-9);
    assert.ok(Math.abs(tr[1] - 48.8) < 1e-9);
    assert.ok(Math.abs((48.8 - bl[1]) * 111320 - 50) < 0.01, JSON.stringify(bl));
    assert.equal(out.step, "photo");
    assert.equal(out.mapShown, true);
    assert.equal(out.opened, true);
    assert.equal(out.left, true);
    assert.equal(out.sent.name, "drone");
    assert.equal(out.sent.corners.length, 3);
    assert.equal(out.closed, true);
  });

  await test("photo now with several viewpoints asks which one", async (pg) => {
    await pg.evaluate(() => el._openShot(null, "z2"));
    const chooser = await pg.evaluate(() => ({ chooser: !!el._shot.chooser, buttons: el.shadowRoot.querySelectorAll(".view-choice").length }));
    assert.deepEqual(chooser, { chooser: true, buttons: 2 });
  });

  await test("old photos sorted by likeness into viewpoints, saved in one call", async (pg) => {
    await pg.evaluate(() => {
      const day = (i) => `2025-0${i}-10`;
      ["h", "v", "h", "v"].forEach((drawing, i) => {
        const e = { id: `old${i}`, kind: "photo", zone_id: "z3", done_on: day(i + 3) };
        data.events.push(e);
        data.photos.push({ id: `oph${i}`, event_id: e.id, taken_on: e.done_on, file: "x.jpg", thumb: "t.jpg", drawing });
      });
      push();
      el._openViews("z3");
    });
    await pg.waitForFunction(() => el._viewsPage && !el._viewsPage.loading);
    const groups = await pg.evaluate(() => el._viewsPage.groups.map((g) => g.photos.map((p) => p.id).sort()));
    assert.deepEqual(groups, [["oph0", "oph2"], ["oph1", "oph3"]]);
    await pg.evaluate(() => [...el.shadowRoot.querySelectorAll("button.primary")].find((b) => b.textContent.startsWith("✔")).click());
    await pg.waitForFunction(() => !el._viewsPage);
    const saved = await pg.evaluate(() => {
      const [, d] = calls.find(([s]) => s === "set_photo_views");
      return { views: d.views.length, assigned: Object.keys(d.assign).length, zone: data.zones[2].photo_views.length };
    });
    assert.deepEqual(saved, { views: 2, assigned: 4, zone: 2 });
  });

  // The whole story, end to end: photos taken outside home on a weak 4G (the app on its external address),
  // then the app at home on Wi-Fi (internal address, another browser storage), then sent from there.
  // 127.0.0.1 and localhost are the two addresses; one Home Assistant (shared state) for both.
  {
    const port = server.address().port;
    await fetch(`http://127.0.0.1:${port}/fake/reset`);
    const flags = "?shared&fast&phone";
    const outside = `http://127.0.0.1:${port}/tests/panel/index.html${flags}`;
    const home = `http://localhost:${port}/tests/panel/index.html${flags}`;
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const pg = await context.newPage();
    const before = errors.length;
    pg.on("pageerror", (e) => errors.push(e.message));
    const open = async (url) => {
      await pg.goto(url);
      await pg.waitForFunction(() => window.el?._loaded && window.el._map);
    };
    const gallery = {};
    const steps = [];
    const step = async (name, run) => {
      try {
        await run();
        steps.push(`ok   ${name}`);
      } catch (err) {
        steps.push(`FAIL ${name}\n       ${err.message.replace(/\n/g, " ")}`);
        throw err;
      }
    };
    try {
      await step("outside, weak 4G: the light copy of a big photo reaches the zone, the original waits", async () => {
        await open(`${outside}&mode=light`);
        await pg.evaluate(async () => {
          const c = document.createElement("canvas");
          c.width = 2400;
          c.height = 1800;
          const g = c.getContext("2d");
          const img = g.createImageData(2400, 1800);
          for (let i = 0; i < img.data.length; i++) img.data[i] = (Math.random() * 256) | 0;
          g.putImageData(img, 0, 0);
          const blob = await new Promise((r) => c.toBlob(r, "image/jpeg", 1));
          el._openShot(null, "z1");
          await el._savePlanPhoto(blob, "big.jpg", true);
        });
        gallery.big = await pg.evaluate(() => new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result.split(",")[1]); f.readAsDataURL(el._pendingList[0].blob); }));
        await pg.waitForFunction(() => el._pendingList?.[0]?.sent && el._pendingList[0].error, null, { timeout: 15000 });
      });
      await step("outside, no network: a second photo stays on the phone", async () => {
        await pg.evaluate(async () => {
          upload.mode = "down";
          el._openShot(null, "p1");
          await el._savePlanPhoto(await (await fetch(window.picture("v"))).blob(), "small.jpg", true);
        });
        await pg.waitForFunction(() => el._pendingList.length === 2 && el._pendingList.every((p) => p.error), null, { timeout: 10000 });
        gallery.small = await pg.evaluate(() => new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result.split(",")[1]); f.readAsDataURL(el._pendingList[1].blob); }));
        await pg.waitForTimeout(800); // the queue report leaves
      });
      await step("outside again, the network drops after 2 MB: the pieces that arrived stay on the server", async () => {
        // (each piece is counted once in pieceBytes: a restart from zero would count the first 2 MB twice)
        await open(`${outside}&mode=pieces2`);
        await pg.waitForFunction(() => Object.values(window.serverParts).some((n) => n >= 2 * 2 ** 20), null, { timeout: 20000 });
        await pg.waitForFunction(() => !el._retrying, null, { timeout: 20000 });
        await pg.waitForTimeout(800);
      });
      await step("the app is closed, Home Assistant restarts after the update", async () => {
        await pg.goto("about:blank");
      });
      await step("at home on Wi-Fi: both photos are on their zone and plant, the missing original shows up by itself", async () => {
        await open(`${home}&mode=ok`);
        // The small photo went whole when the network came back; the big one waits for the rest of its original.
        await pg.waitForFunction(() => (el._otherQueues || [])[0]?.items.length === 1, null, { timeout: 5000 });
        const state = await pg.evaluate(() => {
          el._setTab("diary");
          return {
            own: el._pendingList.length,
            box: !!el.shadowRoot.querySelector(".pending-other"),
            bell: !!el._notices().find((n) => n.icon === "📸"),
            onZone: el._planPhotos("z1").length,
            onPlant: el._planPhotos("p1").length,
          };
        });
        assert.deepEqual(state, { own: 0, box: true, bell: true, onZone: 1, onPlant: 1 });
      });
      await step("the day's photos chosen in the gallery (duplicates and other photos too): only the missing one is uploaded", async () => {
        // The gallery of the phone: the two copies, the small one saved twice, a photo of something else.
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gallery-"));
        const file = (name, bytes) => (fs.writeFileSync(path.join(dir, name), bytes), path.join(dir, name));
        gallery.big = Buffer.from(gallery.big, "base64");
        gallery.small = Buffer.from(gallery.small, "base64");
        const other = Buffer.concat([gallery.small, Buffer.from([0, 1, 2])]);
        const files = [file("Orto-2026-12-08.jpg", gallery.big), file("Pomodoro-2026-12-08.jpg", gallery.small), file("Pomodoro-2026-12-08 (1).jpg", gallery.small), file("IMG_0001.jpg", other)];
        await pg.setInputFiles("homestead-panel >> .pending-box input[type=file]", files);
        await pg.waitForFunction(() => /1 trovate.*3 ignorate/.test(el._message.text), null, { timeout: 5000 });
        await pg.waitForFunction(() => !el._galleryBusy && !el._pendingList.length, null, { timeout: 20000 });
        await pg.waitForTimeout(800);
        const server = await pg.evaluate(() => ({ photos: data.photos.length, pending: data.photos.filter((p) => p.original_pending).length, others: (el._otherQueues || []).length, box: !!el.shadowRoot.querySelector(".pending-other"), message: el._message.text }));
        assert.deepEqual({ ...server, message: undefined }, { photos: 2, pending: 0, others: 0, box: false, message: undefined });
      });
      await step("outside again on 4G: the queue there empties by itself, no original sent again", async () => {
        await open(`${outside}&mode=light`);
        await pg.waitForFunction(() => el._pendingList && !el._pendingList.length, null, { timeout: 20000 });
        const state = await pg.evaluate(() => ({ photos: data.photos.length, uploads: upload.received.length, pieces: upload.pieceCount || 0 }));
        assert.deepEqual(state, { photos: 2, uploads: 0, pieces: 0 });
      });
    } catch {
      process.exitCode = 1;
    }
    await context.close();
    const pageErrors = errors.splice(before);
    results.push(`${steps.every((x) => x.startsWith("ok")) && !pageErrors.length ? "ok  " : "FAIL"} photos taken outside home, then at home (end to end)\n     ${[...steps, ...pageErrors].join("\n     ")}`);
    if (pageErrors.length) process.exitCode = 1;
  }

  await test(
    "alerts on the map: urgent ones blink, late work and water stay still, and a late job can be skipped",
    async (pg) => {
      const seen = await pg.evaluate(async () => {
        const plus = (iso, n) => new Date(Date.parse(iso) + n * 86400e3).toISOString().slice(0, 10);
        const local = new Date();
        const now = `${local.getFullYear()}-${String(local.getMonth() + 1).padStart(2, "0")}-${String(local.getDate()).padStart(2, "0")}`;
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        const square = (x) => ({ type: "Polygon", coordinates: [[[x, 45], [x + 0.001, 45], [x + 0.001, 45.001], [x, 45.001], [x, 45]]] });
        data.zones[0].geometry = square(10);
        data.zones[1].geometry = square(10.002);
        const at = (id, name, zone_id, x) => ({ id, name, species: name, kind: "single", quantity: 1, status: "active", zone_id, plant_type: "vegetable", photo_views: [], latitude: 45.0005, longitude: x });
        data.plantings = [at("p1", "Pomodoro", "z1", 10.0003), at("cool", "Lattuga", "z1", 10.0007), at("later", "Basilico", "z1", 10.0005), at("a1", "Pero", "z2", 10.0022), at("a2", "Melo", "z2", 10.0026), at("old", "Vite", "z2", 10.0028)];
        data.tasks = [
          { id: "k1", kind: "pruning", due_on: plus(now, -4), yearly: true, planting_ids: ["a1", "a2"], zone_ids: [], seed_ids: [], done_ids: [], skipped_ids: [] },
          { id: "k2", kind: "pruning", due_on: plus(now, -45), planting_id: "old" },
        ];
        push();
        // Frost tomorrow: under the tomato's limit, not under the basil's of this test (hit by a later night only).
        el._outlook = {
          forecast: [{ date: now, t_min: 6, t_max: 12 }, { date: plus(now, 1), t_min: 1, t_max: 34 }, { date: plus(now, 2), t_min: -3, t_max: 12 }],
          alerts: [
            { kind: "cold", start: plus(now, 1), end: plus(now, 2), value: -3, plantings: ["p1", "later"], limits: { p1: 2, later: 0 } },
            { kind: "heat_extreme", start: plus(now, 1), end: plus(now, 1), value: 34, plantings: ["p1", "cool"], limits: { cool: 28 } },
          ],
          advice: {}, trust: { days: {} }, water: { zones: { z1: { verdict: "water" }, z2: { verdict: "ok" } } },
        };
        el._setTab("plantings");
        el._syncMap();
        await sleep(200);
        const mark = (id) => {
          const ring = el._markers.get(id).getElement().querySelector(".hs-ring");
          return ring ? `${[...ring.classList].find((c) => /^hs-(cold|heat|late|water)$/.test(c)).slice(3)}${ring.classList.contains("hs-blink") ? "!" : ""}` : "";
        };
        const zone = (id) => [...el._polygons.get(id).getElement().classList].filter((c) => c.startsWith("hs-")).join(" ");
        const marks = Object.fromEntries(["p1", "cool", "later", "a1", "a2", "old"].map((id) => [id, mark(id)]));
        const labels = [...el.shadowRoot.querySelectorAll(".hs-zone-label")].map((x) => x.textContent);
        const first = [...el._content.querySelectorAll("li")].slice(0, 3).map((x) => x.querySelector(".main > div").textContent);
        const zones = [zone("z1"), zone("z2")];
        // Skipping one pear leaves the apple; the last one is the whole job, back next year.
        const asked = [];
        window.confirm = (text) => (asked.push(text), true);
        el._select("a1");
        await sleep(50);
        const card = el._content.querySelector(".hs-card.hs-late");
        card.querySelector("button.skip").click();
        await sleep(200);
        const after = [mark("a1"), mark("a2"), !!el._content.querySelector(".hs-card")];
        el._select("a2");
        await sleep(50);
        el._content.querySelector(".hs-card button.skip").click();
        await sleep(200);
        return { marks, zones, labels, first, after, done: mark("a2"), asked: asked.length, calls: window.calls.filter((c) => c[0] === "skip_task").map((c) => c[1].items || "all"), due: data.tasks.find((t) => t.yearly).due_on.slice(0, 4) - now.slice(0, 4), tasks: data.tasks.length };
      });
      assert.deepEqual(seen.marks, { p1: "cold!", cool: "heat!", later: "", a1: "late", a2: "late", old: "" });
      assert.deepEqual(seen.zones, ["hs-water", ""]);
      assert.deepEqual(seen.labels, ["💧 Orto"]);
      assert.deepEqual(seen.first, ["Orto", "Pomodoro", "Lattuga"]);
      assert.deepEqual(seen.after, ["", "late", false]);
      assert.equal(seen.done, "");
      assert.deepEqual(seen.calls, [["a1"], "all"]);
      assert.equal(seen.asked, 2);
      assert.ok(seen.due >= 0 && seen.due <= 1);
      assert.equal(seen.tasks, 2);
    },
    "?phone",
    { width: 390, height: 844 },
  );

  await browser.close();
  server.close();
  console.log(results.join("\n"));
  if (errors.length) {
    console.log(`page errors:\n${errors.join("\n")}`);
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
