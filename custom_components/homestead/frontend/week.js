// The week: what the Sunday notification cannot hold (More → The week, or a tap on the notification).
// Alerts and to-do with their buttons, the weather that was, harvest, eggs and what was done; past weeks with ‹ ›.
// Methods of the panel (see mixin in core.js).

const V = new URL(import.meta.url).search;
const {
  EVENT_ICONS,
  ZONE_ICONS,
  h,
  addDays,
  weekday,
  daysBetween,
  today,
  deg,
  rainText,
} = await import(`./core.js${V}`);

const TO_KG = { kg: 1, g: 0.001, q: 100, lb: 0.4536, oz: 0.02835 };
const EGG_WEEKS = 8;
const RAIN_DAY = 1; // mm: a rainy day, as the server counts the forecasts that were right
const DONE_ROWS = 12;
// Shown in their own card, or as photos.
const OWN_CARD = ["eggs", "harvest", "photo"];
const WEEK_BACK = { week: true };

class WeekMethods {
  /** Monday of the week of a day. */
  _mondayOf(iso) {
    return addDays(iso, -((weekday(iso) + 6) % 7));
  }

  _openWeek(day = null) {
    this._weekStart = this._mondayOf(day && /^\d{4}-\d{2}-\d{2}$/.test(day) && day <= today() ? day : today());
    this._setTab("week");
  }

  _setWeek(start) {
    this._weekStart = start;
    this._render();
  }

  _renderWeek() {
    const now = today();
    const current = this._mondayOf(now);
    const start = this._weekStart && this._weekStart <= current ? this._weekStart : current;
    const end = addDays(start, 6);
    const live = start === current;
    const cards = [
      live ? this._weekTodo() : null,
      this._weekWeather(start, end),
      this._weekHarvest(start, end),
      this._weekEggs(start),
      this._weekDone(start, end),
    ];
    return [
      h("div", { className: "home-head" }, h("h2", {}, `📬 ${this.t("weekTitle")}`), this._weekNav(start, end, current)),
      live ? this._alertsBox() : null,
      cards.some(Boolean) ? h("div", { className: "week-cards" }, cards) : h("p", { className: "hint" }, this.t("weekEmpty")),
    ];
  }

  _weekNav(start, end, current) {
    const first = this._weekFirst();
    const back = Math.round(daysBetween(start, current) / 7);
    const button = (label, text, to, off) => h("button", { type: "button", className: "week-arrow", "aria-label": label, title: label, disabled: off, onclick: () => this._setWeek(to) }, text);
    return h(
      "div",
      { className: "week-nav" },
      button(this.t("weekPrev"), "‹", addDays(start, -7), start <= first),
      h("div", {}, h("strong", {}, `${this._date(start, false)} – ${this._date(end, start.slice(0, 4) !== today().slice(0, 4))}`), h("div", { className: "sub" }, back ? this._plural("weekAgo", back) : this.t("weekThis"))),
      button(this.t("weekNext"), "›", addDays(start, 7), !back),
    );
  }

  /** The oldest week with something in it. */
  _weekFirst() {
    let first = today();
    for (const e of this._data.events) if (e.done_on < first) first = e.done_on;
    for (const x of this._data.expenses) if (x.spent_on < first) first = x.spent_on;
    const day = this._outlook?.water?.days?.[0]?.date;
    return this._mondayOf(day && day < first ? day : first);
  }

  _weekCard(title, link, onlink, ...content) {
    return h(
      "section",
      { className: "home-card week-card" },
      h("div", { className: "week-head" }, h("h3", {}, title), link ? h("button", { type: "button", className: "link", onclick: onlink }, `${link} ›`) : null),
      ...content,
    );
  }

  _weekRow(icon, title, sub, onclick, { warn = false, buttons = [] } = {}) {
    return h(
      "div",
      { className: "week-item" },
      h(
        "button",
        { type: "button", className: "week-row", onclick },
        h("span", { className: "week-icon" }, icon),
        h("span", { className: "main" }, h("strong", {}, title), sub ? h("span", { className: `sub${warn ? " warn" : ""}` }, sub) : null),
        "›",
      ),
      buttons.length ? h("div", { className: "row week-actions" }, buttons) : null,
    );
  }

  // ----- to do: overdue, the next seven days, water, compost, tools, the plan -----

  _weekTodo() {
    const now = today();
    const until = addDays(now, 7);
    const button = (label, onclick, primary = false) => h("button", { type: "button", className: primary ? "primary" : "", onclick }, label);
    const tasks = this._data.tasks
      .filter((t) => !t.done_on && t.due_on <= until)
      .sort((a, b) => a.due_on.localeCompare(b.due_on))
      .map((t) => this._weekTask(t, now));
    const water = this._outlook?.water || {};
    const watered = (target, name) => async () => {
      if (await this._call("add_event", { kind: "watering", done_on: today(), ...target })) this._showMessage(this.t("waterLogged", { name }));
    };
    const dryZones = Object.entries(water.zones || {})
      .filter(([, b]) => b.verdict === "water")
      .map(([id, b]) => [this._zone(id), b])
      .filter(([zone]) => zone)
      .map(([zone, b]) =>
        this._weekRow("💧", `${this.t("ev_watering")} · ${zone.name}`, b.reason === "soil_dry" ? this.t("waterSoil", { value: Math.round(b.soil) }) : `−${rainText(b.deficit_mm)}`, () => this._selectZone(zone.id), {
          buttons: [button(`💧 ${this.t("waterLog")}`, watered({ zone_id: zone.id }, zone.name), true)],
        }),
      );
    const seen = new Set();
    const dryPlants = [...(water.plants || []), ...(water.young || [])]
      .filter((x) => x.verdict === "water" && !seen.has(x.planting_id) && seen.add(x.planting_id))
      .map((x) => [this._planting(x.planting_id), x])
      .filter(([p]) => p)
      .map(([p, x]) =>
        this._weekRow("💧", `${this.t("ev_watering")} · ${p.name}`, x.moisture != null ? this.t("waterSoil", { value: Math.round(x.moisture) }) : this.t("youngDry", { days: x.dry_days }), () => this._select(p.id), {
          buttons: [button(`💧 ${this.t("waterLog")}`, watered({ planting_id: p.id }, p.name), true)],
        }),
      );
    const compost = this._compostDue().map(({ zone, days }) =>
      this._weekRow("♻️", `${this.t("ev_compost_turn")} · ${zone.name}`, this.t("compostDays", { days }), () => this._selectZone(zone.id), {
        buttons: [button(`✔ ${this.t("done")}`, () => this._call("add_event", { kind: "compost_turn", zone_id: zone.id, done_on: today() }), true)],
      }),
    );
    const tools = this._data.tools
      .filter((t) => t.next_service_on && t.next_service_on <= until && t.status !== "broken")
      .map((t) =>
        this._weekRow("🔧", `${this.t("toolService")} · ${t.name}`, this._date(t.next_service_on, false), () => this._openTool(t), {
          warn: t.next_service_on < now,
          buttons: [button(`✔ ${this.t("done")}`, () => this._toolServiced(t), true)],
        }),
      );
    const month = `${until.slice(0, 7)}-01`;
    const plan = this._planned()
      .filter((p) => p.planned_on && (p.planned_start === "nursery" && p.planned_sow_on ? p.planned_sow_on : p.planned_on) <= month)
      .map((p) => {
        const row = this._weekRow("🗓️", `${p.name}${p.quantity > 1 ? ` ×${p.quantity}` : ""}`, this._planText(p), () => this._select(p.id));
        row.append(this._planActions(p, true));
        return row;
      });
    const rows = [...tasks, ...dryZones, ...dryPlants, ...compost, ...tools, ...plan];
    return this._weekCard(this.t("tabTodo"), this.t("tasksTitle"), () => this._setTab("tasks"), ...(rows.length ? rows : [h("p", { className: "hint" }, this.t("nothingToDo"))]));
  }

  _weekTask(t, now) {
    const late = this._taskLate(t, now);
    const verdict = late ? null : this._outlook?.advice?.[t.id];
    const issues = verdict?.issues.length ? `⚠️ ${verdict.issues.map((x) => this.t(`issue_${x}`)).join(", ")}` : null;
    const target = this._isList(t) ? this._listNames(t) : t.planting_id || t.zone_id ? this._targetName(t) : null;
    const actions = h("div", { className: "row week-actions" });
    const primary = (label, onclick) => h("button", { type: "button", className: "primary", onclick }, label);
    // A harvest asks how much, seeds open the sowing, photos the camera: their own page. The rest is done here.
    const own = t.kind === "photo" || t.seed_ids?.length;
    const done = own
      ? null
      : async () => {
          if (t.kind === "harvest" && this._isList(t)) return this._openTask(t, WEEK_BACK);
          if (t.kind === "harvest") return this._completeFromTask(t, WEEK_BACK);
          if (await this._call("complete_task", { id: t.id })) this._showMessage(`✓ ${this.t("taskMarkedDone", { name: t.title || this.t(`ev_${t.kind}`) })}`);
        };
    const better = issues && verdict.best && verdict.best >= now ? verdict.best : null;
    const show = () => {
      const move = better
        ? primary(`↪ ${this._weekDay(better)}`, async () => (await this._call("postpone_task", { id: t.id, due_on: better })) && this._showMessage(`✓ ${this.t("listMoved", { date: this._date(better) })}`))
        : h("button", { type: "button", onclick: () => this._postponeMenu(t, actions, show) }, `↪ ${this.t("listMove")}`);
      const tick = done ? h("button", { type: "button", className: better ? "" : "primary", onclick: done }, `✔ ${this.t(this._isList(t) ? "listAllDone" : "done")}`) : null;
      actions.replaceChildren(...(better ? [move, tick] : [tick, move]).filter(Boolean));
      if (late && !own) actions.append(this._skipButton(t));
    };
    show();
    const sub = [late ? `${this.t("noticeLate")} · ${this._taskWhen(t)}` : this._taskWhen(t), issues].filter(Boolean).join(" · ");
    const row = this._weekRow(EVENT_ICONS[t.kind] || "📝", [t.title || this.t(`ev_${t.kind}`), target].filter(Boolean).join(" · "), sub, () => this._openTask(t, WEEK_BACK), { warn: late || !!issues });
    row.append(actions);
    return row;
  }

  /** "fri 16/07" */
  _weekDay(iso) {
    return `${new Intl.DateTimeFormat(this._lang(), { weekday: "short" }).format(new Date(`${iso}T12:00:00`)).replace(".", "")} ${this._date(iso, false)}`;
  }

  // ----- the weather that was -----

  /** Checked days (forecast of the day before, own sensors), as far back as the week shown. */
  _weekChecked(start) {
    const count = Math.min(400, Math.max(14, daysBetween(start, today())));
    const have = this._weekDays;
    if (this._outlook?.trust && !this._weekLoading && (!have || have.count < count || have.of !== this._outlook.updated)) {
      this._weekLoading = true;
      const of = this._outlook.updated;
      this._hass
        .callWS({ type: "homestead/forecast/days", count })
        .then((reply) => (this._weekDays = { count, of, days: reply.days || [] }))
        .catch(() => (this._weekDays = { count, of, days: have?.days || [] }))
        .finally(() => {
          this._weekLoading = false;
          if (this._tab === "week" && !this._anyForm()) this._render();
        });
    }
    return have?.days || [];
  }

  /** Each day over: the own sensors first, Open-Meteo for what they lack. */
  _weekWeatherDays(start, end) {
    const checked = new Map(this._weekChecked(start).map((d) => [d.date, d]));
    const remote = new Map((this._outlook?.water?.days || []).map((d) => [d.date, d]));
    const days = [];
    for (let day = start; day <= end; day = addDays(day, 1)) {
      if (day > today()) {
        days.push({ day });
        continue;
      }
      const { forecast, actual } = checked.get(day) || {};
      const other = remote.get(day) || {};
      const value = (key) => actual?.[key] ?? other[key] ?? null;
      const right = forecast?.rain_mm != null && actual?.rain_mm != null ? forecast.rain_mm >= RAIN_DAY === actual.rain_mm >= RAIN_DAY : null;
      days.push({ day, min: value("t_min"), max: value("t_max"), rain: value("rain_mm"), right });
    }
    return days;
  }

  _weekWeather(start, end) {
    const days = this._weekWeatherDays(start, end);
    const temps = days.filter((d) => d.min != null && d.max != null);
    const rains = days.filter((d) => d.rain != null);
    if (!temps.length && !rains.length) return null;
    const low = temps.length ? Math.min(...temps.map((d) => d.min)) : null;
    const high = temps.length ? Math.max(...temps.map((d) => d.max)) : null;
    const wettest = Math.max(0, ...rains.map((d) => d.rain));
    const judged = days.filter((d) => d.right != null);
    const line = [
      rains.length ? `🌧️ ${rainText(rains.reduce((sum, d) => sum + d.rain, 0))}` : null,
      temps.length ? `${this.t("weekHigh")} ${deg(high)}°` : null,
      temps.length ? `${this.t("weekLow")} ${deg(low)}°` : null,
      judged.length ? this.t("weekRight", { right: judged.filter((d) => d.right).length, days: judged.length }) : null,
    ].filter(Boolean);
    const px = 84 / Math.max(high - low, 1);
    const highDay = temps.find((d) => d.max === high)?.day;
    const lowDay = temps.find((d) => d.min === low)?.day;
    const name = new Intl.DateTimeFormat(this._lang(), { weekday: "short" });
    const column = (d) => {
      const has = d.min != null && d.max != null;
      const rain = d.rain ? Math.max(2, (d.rain / Math.max(wettest, 5)) * 34) : 0;
      const label = [
        this._weekDay(d.day),
        has ? `${deg(d.min)}°–${deg(d.max)}°` : null,
        d.rain != null ? rainText(d.rain) : null,
        d.right != null ? this.t(d.right ? "weekForecastOk" : "weekForecastWrong") : null,
      ]
        .filter(Boolean)
        .join(" · ");
      return h(
        "button",
        { type: "button", className: "week-day", title: label, "aria-label": label, disabled: d.day > today(), onclick: () => this._showForecastDay(d.day) },
        h(
          "span",
          { className: "week-temp" },
          has ? h("i", { style: `top:${18 + (high - d.max) * px}px;height:${Math.max(4, (d.max - d.min) * px)}px` }) : null,
          d.day === highDay ? h("b", { style: "top:0" }, `${deg(high)}°`) : null,
          d.day === lowDay ? h("b", { style: "bottom:0" }, `${deg(low)}°`) : null,
        ),
        h("span", { className: "week-rain" }, d.rain >= RAIN_DAY ? h("b", {}, rainText(d.rain).replace(/\s*(mm|in)$/, "")) : null, rain ? h("i", { style: `height:${rain}px` }) : null),
        h("span", { className: "sub" }, name.format(new Date(`${d.day}T12:00:00`)).replace(".", "")),
        judged.length ? h("span", { className: d.right === false ? "week-wrong" : "sub" }, d.right == null ? "·" : d.right ? "✓" : "✗") : null,
      );
    };
    return this._weekCard(
      `🌦️ ${this.t("weekWeather")}`,
      this.t("weekForecasts"),
      () => this._setTab("analysis"),
      h("div", {}, line.join(" · ")),
      h("div", { className: "week-chart" }, days.map(column)),
      h(
        "div",
        { className: "sub week-legend" },
        h("span", {}, h("i", { className: "temp" }), this.t("weekLegendTemp")),
        h("span", {}, h("i", { className: "rain" }), this.t("weekLegendRain")),
        judged.length ? h("span", {}, `✓ ✗ ${this.t("weekLegendCheck")}`) : null,
      ),
    );
  }

  // ----- harvest and eggs -----

  _weekEvents(start, end) {
    return this._data.events.filter((e) => e.done_on >= start && e.done_on <= end);
  }

  _weekKilos(start) {
    return this._weekEvents(start, addDays(start, 6)).reduce((sum, e) => sum + (e.kind === "harvest" && e.quantity ? e.quantity * (TO_KG[e.unit || "kg"] || 0) : 0), 0);
  }

  _weekDiff(value, text) {
    return h("span", { className: "sub" }, this.t("weekDiff", { diff: `${value > 0 ? "+" : "−"}${text}` }));
  }

  _weekHarvest(start, end) {
    const rows = new Map();
    for (const e of this._weekEvents(start, end)) {
      if (e.kind !== "harvest" || !e.quantity) continue;
      const planting = this._planting(e.planting_id);
      const zone = planting ? null : this._zone(e.zone_id);
      const key = `${planting?.id || zone?.id || ""}|${e.unit || "kg"}`;
      const row = rows.get(key) || { planting, zone, unit: e.unit || "kg", total: 0 };
      row.total += e.quantity;
      rows.set(key, row);
    }
    if (!rows.size) return null;
    const kilos = (r) => (TO_KG[r.unit] ? r.total * TO_KG[r.unit] : null);
    const list = [...rows.values()].sort((a, b) => (kilos(b) ?? -1) - (kilos(a) ?? -1) || b.total - a.total);
    const total = this._weekKilos(start);
    const before = this._weekKilos(addDays(start, -7));
    const pound = this._weekPounds();
    const weight = (kg) => (pound ? this._quantity(kg / TO_KG.lb, "lb") : this._quantity(kg, "kg"));
    const diff = Math.round((total - before) * 10) / 10;
    const max = Math.max(...list.map((r) => kilos(r) ?? 0), 0);
    return this._weekCard(
      `🧺 ${this.t("ev_harvest")}`,
      this.t("tabAnalysis"),
      () => this._setTab("analysis"),
      total ? h("div", { className: "week-total" }, h("strong", {}, weight(total)), before && diff ? this._weekDiff(diff, weight(Math.abs(diff))) : null) : null,
      list.map((r) =>
        h(
          "button",
          { type: "button", className: "week-bar", onclick: () => (r.planting ? this._select(r.planting.id) : r.zone ? this._selectZone(r.zone.id) : this._setTab("diary")) },
          h("span", { className: "week-bar-name" }, `${r.planting ? this._plantIcon(r.planting) : ZONE_ICONS[r.zone?.kind] || "📍"} ${r.planting?.name || r.zone?.name || "?"}`),
          // Only weights share a scale: pieces and litres are a number.
          h("span", { className: "week-bar-line" }, kilos(r) != null ? h("i", { style: `width:${(kilos(r) / max) * 70}%` }) : null, h("b", {}, this._quantity(r.total, r.unit))),
        ),
      ),
    );
  }

  /** Pounds when the user weighs the harvest in pounds. */
  _weekPounds() {
    const units = this._data.events.filter((e) => e.kind === "harvest" && e.quantity).map((e) => e.unit || "kg");
    return units.filter((u) => u === "lb" || u === "oz").length > units.filter((u) => u === "kg" || u === "g").length;
  }

  _weekEggs(start) {
    const zones = new Set();
    const weeks = Array.from({ length: EGG_WEEKS }, (_, i) => addDays(start, (i - EGG_WEEKS + 1) * 7));
    const counts = weeks.map((from) =>
      this._weekEvents(from, addDays(from, 6)).reduce((sum, e) => {
        if (e.kind !== "eggs") return sum;
        zones.add(e.zone_id);
        return sum + (e.quantity || 0);
      }, 0),
    );
    if (!counts.some(Boolean)) return null;
    const now = counts.at(-1);
    const diff = now - counts.at(-2);
    const max = Math.max(...counts);
    const zone = [...zones].map((id) => this._zone(id)).find(Boolean);
    return this._weekCard(
      `🥚 ${this.t("ev_eggs")}`,
      zone?.name,
      () => this._selectZone(zone.id),
      h("div", { className: "week-total" }, h("strong", {}, String(now)), diff && counts.at(-2) ? this._weekDiff(diff, String(Math.abs(diff))) : null),
      h(
        "div",
        { className: "week-eggs", role: "img", "aria-label": counts.join(", ") },
        counts.map((n, i) => h("span", { title: `${this._date(weeks[i], false)} – ${this._date(addDays(weeks[i], 6), false)}: ${n}` }, i === counts.length - 1 ? h("b", {}, String(n)) : null, h("i", { className: i === counts.length - 1 ? "now" : "", style: `height:${(n / max) * 52}px` }))),
      ),
      h("div", { className: "sub week-ends" }, h("span", {}, `${this._date(weeks[0], false)}`), h("span", {}, this._date(addDays(start, 6), false))),
    );
  }

  // ----- what was done -----

  _weekDone(start, end) {
    const events = this._weekEvents(start, end);
    const groups = new Map();
    for (const e of events) {
      if (OWN_CARD.includes(e.kind)) continue;
      const key = `${e.kind}|${e.project_id || e.card_id || e.planting_id || e.zone_id || ""}`;
      groups.set(key, [...(groups.get(key) || []), e]);
    }
    const rows = [...groups.values()].map((list) => {
      list.sort((a, b) => a.done_on.localeCompare(b.done_on));
      const e = list.at(-1);
      const days = [...new Set(list.map((x) => this._weekDay(x.done_on)))].join(", ");
      const amount = list.length > 1 && list.every((x) => x.quantity && !["estimated", "incomplete"].includes(x.measure) && x.unit === e.unit) ? this._quantity(list.reduce((sum, x) => sum + x.quantity, 0), e.unit) : list.length === 1 && e.quantity ? this._eventQuantity(e) : null;
      const product = e.kind === "treatment" ? this._product(e.product_id) : null;
      const wait = product?.pre_harvest_days ? this.t("weekWait", { date: this._date(addDays(e.done_on, product.pre_harvest_days), false) }) : null;
      const target = this._weekTarget(e);
      return {
        day: e.done_on,
        el: this._weekRow(EVENT_ICONS[e.kind] || "📝", [`${this._eventLabel(e)}${list.length > 1 ? ` ×${list.length}` : ""}`, target].filter(Boolean).join(" · "), [days, amount, e.product, wait].filter(Boolean).join(" · "), () =>
          list.length === 1 ? this._openEvent(e, WEEK_BACK) : this._weekDiary(e.kind, start),
        ),
      };
    });
    // Sown and planted: they are in the planting's own dates, not in the diary.
    for (const p of this._data.plantings)
      for (const [kind, icon, day] of [["sowing", "🌱", p.sown_on], ["planted", "🪴", p.planted_on]])
        if (day >= start && day <= end)
          rows.push({ day, el: this._weekRow(icon, `${this.t(kind === "planted" && p.sown_on ? "ev_transplanted" : `ev_${kind}`)} · ${p.name}${p.quantity > 1 ? ` ×${p.quantity}` : ""}`, this._weekDay(day), () => this._select(p.id)) });
    rows.sort((a, b) => b.day.localeCompare(a.day));
    const hidden = rows.length - DONE_ROWS;
    const list = rows.slice(0, DONE_ROWS).map((r) => r.el);
    if (hidden > 0) list.push(h("button", { type: "button", className: "link", onclick: () => this._weekDiary("", start) }, this.t("diaryMore", { count: hidden })));
    const shots = events.filter((e) => e.kind === "photo" && this._data.photos.some((p) => p.event_id === e.id));
    if (shots.length) {
      const names = [...new Set(shots.map((e) => this._weekTarget(e)))].filter(Boolean);
      const one = names.length === 1 ? shots[0].project_id || shots[0].card_id || shots[0].zone_id || shots[0].planting_id : null;
      list.push(this._weekRow("📸", this._plural("weekPhoto", shots.length), names.slice(0, 4).join(", ") + (names.length > 4 ? " …" : ""), () => (one ? this._backToTarget(one) : this._weekDiary("photo", start))));
    }
    const money = this._data.expenses.filter((x) => x.spent_on >= start && x.spent_on <= end);
    if (money.length) {
      const sum = (income) => money.filter((x) => !!x.income === income).reduce((total, x) => total + x.amount, 0);
      list.push(this._weekRow("💶", this.t("tabExpenses"), [sum(false) ? `−${this._money(sum(false))}` : null, sum(true) ? `+${this._money(sum(true))}` : null].filter(Boolean).join(" · "), () => this._setTab("expenses")));
    }
    return list.length ? this._weekCard(`✔ ${this.t("weekDone")}`, this.t("tabDiary"), () => this._weekDiary("", start), ...list) : null;
  }

  _weekTarget(e) {
    return (this._projectOf(e.project_id) || this._animalCard(e.card_id) || this._planting(e.planting_id) || this._zone(e.zone_id))?.name || null;
  }

  _weekDiary(kind, start) {
    this._diaryFilter = { kind, zone: "", year: start.slice(0, 4) };
    this._setTab("diary");
  }
}

export { WeekMethods };
