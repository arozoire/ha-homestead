// The calendar: weather strip, the year as a line per zone and plant, the work of the weekend, history.
// Methods of the panel (see mixin in core.js).

const V = new URL(import.meta.url).search;
const {
  UNITS,
  EVENT_ICONS,
  ZONE_ICONS,
  ZONE_SEASONS,
  CAL_COLOR,
  CROP_MONTHS,
  CROP_COLOR,
  h,
  addDays,
  addMonths,
  daysBetween,
  weekday,
  today,
  deg,
  rainText,
  degDiff,
  pressureText,
} = await import(`./core.js${V}`);

class CalendarMethods {

  _renderCalendar() {
    if (!this._calendarOn || !this._calWrap) return;
    const mode = this._calendarMode || "plan";
    const tab = (name, label) =>
      h(
        "button",
        {
          className: mode === name ? "active" : "",
          onclick: () => {
            this._calendarMode = name;
            this._renderCalendar();
          },
        },
        label,
      );
    const scroll = this._calWrap.scrollTop;
    this._calWrap.replaceChildren(
      this._workBox(),
      this._actionsBox(),
      h(
        "div",
        { className: "cal-box" },
        h("div", { className: "cal-head" }, h("div", { className: "tabs" }, tab("plan", this.t("calPlan")), tab("history", this.t("calHistory")))),
        mode === "history" ? null : this._calControls(),
        mode === "history" ? null : this._calFilters(),
        mode === "history" ? this._historyTimeline() : this._planTimeline(),
      ),
    );
    this._calWrap.scrollTop = scroll;
  }

  // ----- top: what to do in the next two weeks -----

  _actionsBox() {
    const now = today();
    const end = addDays(now, 14);
    const advice = this._outlook?.advice || {};
    const tasks = this._data.tasks
      .filter((t) => !t.done_on && t.due_on <= end)
      .sort((a, b) => a.due_on.localeCompare(b.due_on));
    const weekday = new Intl.DateTimeFormat(this._lang(), { weekday: "short" });
    const cards = tasks.slice(0, 8).map((t) => {
      const verdict = advice[t.id];
      const late = this._taskLate(t, now);
      const state = late ? "late" : !verdict ? "" : verdict.issues.length ? "warn" : "good";
      const verdictText = late
        ? this.t("overdue")
        : !verdict
          ? ""
          : verdict.issues.length
            ? `⚠️ ${verdict.issues.map((issue) => this.t(`issue_${issue}`)).join(", ")}${verdict.best ? ` · ${this.t("better_on", { date: this._date(verdict.best, false) })}` : ""}`
            : this.t("goodDay");
      return h(
        "div",
        { className: `action-card ${state}` },
        h(
          "button",
          { type: "button", className: "action-main", onclick: () => this._openTask(t) },
          h("span", { className: "action-date" }, t.due_until ? this._taskWhen(t) : `${weekday.format(new Date(`${t.due_on}T12:00:00`))} ${this._date(t.due_on, false)}`),
          h("span", { className: "action-title" }, `${EVENT_ICONS[t.kind] || "📝"} ${t.title || this.t(`ev_${t.kind}`)}`),
          this._isList(t) || t.planting_id || t.zone_id ? h("span", { className: "sub" }, this._isList(t) ? this._listNames(t) : this._targetName(t)) : null,
          verdictText ? h("span", { className: "action-verdict" }, verdictText) : null,
        ),
        h("button", { type: "button", className: "tick", title: this.t("done"), onclick: () => this._completeFromTask(t) }, "✔"),
      );
    });
    const turns = this._compostDue().map(({ zone, days }) =>
      h(
        "div",
        { className: "action-card warn" },
        h(
          "button",
          { type: "button", className: "action-main", onclick: () => this._selectZone(zone.id) },
          h("span", { className: "action-date" }, this.t("compostDays", { days })),
          h("span", { className: "action-title" }, `♻️ ${this.t("ev_compost_turn")}`),
          h("span", { className: "sub" }, zone.name),
        ),
        h("button", { type: "button", className: "tick", title: this.t("done"), onclick: () => this._openEvent({ kind: "compost_turn", done_on: today(), zone_id: zone.id }) }, "✔"),
      ),
    );
    const services = this._data.tools
      .filter((t) => t.next_service_on && t.next_service_on <= end && t.status !== "broken")
      .sort((a, b) => a.next_service_on.localeCompare(b.next_service_on))
      .map((t) =>
        h(
          "div",
          { className: `action-card${t.next_service_on < now ? " late" : ""}` },
          h(
            "button",
            { type: "button", className: "action-main", onclick: () => this._openTool(t) },
            h("span", { className: "action-date" }, `${weekday.format(new Date(`${t.next_service_on}T12:00:00`))} ${this._date(t.next_service_on, false)}`),
            h("span", { className: "action-title" }, `🔧 ${this.t("toolService")}`),
            h("span", { className: "sub" }, t.name),
            t.next_service_on < now ? h("span", { className: "action-verdict" }, this.t("overdue")) : null,
          ),
          h("button", { type: "button", className: "tick", title: this.t("done"), onclick: () => this._toolServiced(t) }, "✔"),
        ),
      );
    const alerts = this._outlook?.alerts || [];
    const when = (a) => (a.start === a.end ? this._date(a.start, false) : `${this._date(a.start, false)}–${this._date(a.end, false)}`);
    return h(
      "div",
      { className: "cal-box" },
      this._weatherStrip(),
      h(
        "div",
        { className: "cal-head" },
        h("h3", {}, this.t("calNext")),
        h("button", { type: "button", onclick: () => this._openTask({ kind: "note", due_on: today() }) }, this.t("addTask")),
      ),
      cards.length || turns.length || services.length ? h("div", { className: "action-cards" }, cards, turns, services) : h("p", { className: "hint" }, this.t("nothingToDo")),
      tasks.length > cards.length ? h("div", { className: "sub" }, this.t("calMore", { count: tasks.length - cards.length })) : null,
      alerts.map((a) => {
        const names = a.plantings.map((id) => this._planting(id)?.name).filter(Boolean);
        const everyone = ["heatwave", "heat_extreme"].includes(a.kind);
        return h(
          "div",
          { className: "alert-line" },
          `${this.t(`al_${a.kind}`, { when: when(a), value: deg(a.value) })}${names.length && !everyone ? ` — ${names.slice(0, 5).join(", ")}` : ""}`,
        );
      }),
    );
  }

  _weatherIcon(day) {
    const code = day.code;
    if (code != null) {
      if (code >= 95) return "⛈️";
      if (code >= 71 && code <= 86 && !(code >= 80 && code <= 82)) return "🌨️";
      if (code >= 51) return "🌧️";
      if (code === 45 || code === 48) return "🌫️";
      if (code === 3) return "☁️";
      if (code === 2) return "⛅";
      return "☀️";
    }
    const byCondition = {
      sunny: "☀️",
      "clear-night": "☀️",
      partlycloudy: "⛅",
      cloudy: "☁️",
      fog: "🌫️",
      rainy: "🌧️",
      pouring: "🌧️",
      snowy: "🌨️",
      "snowy-rainy": "🌨️",
      lightning: "⛈️",
      "lightning-rainy": "⛈️",
      hail: "⛈️",
      windy: "💨",
    };
    return byCondition[day.condition] || ((day.rain_mm || 0) >= 1 ? "🌧️" : "☀️");
  }

  /** Next 14 days: weather, alerts and the planned activities (green/orange by the weather verdict, ↪ on a better day). */
  _weatherStrip() {
    const days = (this._outlook?.forecast || []).slice(0, 14);
    if (!days.length) return h("p", { className: "hint" }, this.t("calNoForecast"));
    const alerts = this._outlook?.alerts || [];
    const advice = this._outlook?.advice || {};
    const tasks = this._data.tasks.filter((t) => !t.done_on);
    const weekday = new Intl.DateTimeFormat(this._lang(), { weekday: "short" });
    const alertIcon = { frost: "❄️", cold: "🥶", heatwave: "🔥", heat_extreme: "🔥", heat_stress: "🥵", shelter_cold: "🥶" };
    const now = today();
    const columns = days.map((day) => {
      const dayAlerts = alerts.filter((a) => a.start <= day.date && day.date <= a.end);
      const due = tasks.filter((t) => t.due_on === day.date);
      const better = tasks.filter((t) => advice[t.id]?.best === day.date);
      return h(
        "div",
        { className: `day-col${dayAlerts.length ? " alert" : ""}${day.date === now ? " today" : ""}` },
        h("div", { className: "day-name" }, `${weekday.format(new Date(`${day.date}T12:00:00`)).replace(".", "")} ${Number(day.date.slice(8))}`),
        h("div", { className: "wx" }, this._weatherIcon(day)),
        h(
          "div",
          { className: "t-line" },
          h("span", { className: "t-max" }, `${day.t_max != null ? deg(day.t_max) : "–"}°`),
          " ",
          h("span", { className: "t-min" }, `${day.t_min != null ? deg(day.t_min) : "–"}°`),
        ),
        h("div", { className: "sub rain" }, day.rain_mm ? rainText(day.rain_mm) : ""),
        this._trustBars(day.date),
        h(
          "div",
          { className: "day-chips" },
          dayAlerts.map((a) =>
            h("span", { className: `alert-chip ${a.kind}`, title: this.t(`al_${a.kind}`, { when: this._date(a.start, false), value: deg(a.value) }) }, alertIcon[a.kind]),
          ),
          due.map((t) => {
            const verdict = advice[t.id];
            const state = !verdict ? "" : verdict.issues.length ? " warn" : " good";
            return h("button", { type: "button", className: `task-chip${state}`, title: this._taskLabel(t), onclick: () => this._openTask(t) }, EVENT_ICONS[t.kind] || "📝");
          }),
          better.map((t) => h("button", { type: "button", className: "task-chip better", title: `↪ ${this._taskLabel(t)}`, onclick: () => this._openTask(t) }, "↪")),
        ),
      );
    });
    return h("div", { className: "days" }, columns);
  }

  // ----- how far the forecast can be trusted -----

  /** Five little bars under a day of the strip: tap for the versions of its forecast. */
  _trustBars(day) {
    const trust = this._outlook?.trust?.days?.[day];
    if (!trust) return null;
    const label = `${this.t(`trust_${trust.score}`)} · ${trust.changes ? this._plural("trustChanges", trust.changes) : this.t("trustStable")}`;
    return h(
      "button",
      { type: "button", className: `trust-bars s${trust.score}`, title: label, "aria-label": label, onclick: () => this._showForecastDay(day) },
      [1, 2, 3, 4, 5].map((i) => h("i", { className: i <= trust.score ? "on" : "" })),
    );
  }

  /** Today so far against yesterday's forecast for today, from the own sensors. */
  /** The last days over (forecast of the day before against the sensors), fetched once per outlook update. */
  _pastDaysData() {
    if (this._pastDays === undefined && !this._pastLoading && this._outlook?.trust) {
      this._pastLoading = true;
      this._hass
        .callWS({ type: "homestead/forecast/days", count: 14 })
        .then((reply) => {
          this._pastDays = reply.days || [];
          if (["diary", "analysis"].includes(this._tab) && !this._eventForm && !this._taskForm && !this._shot && !this._form && !this._zoneForm) this._render();
        })
        .catch(() => (this._pastDays = []))
        .finally(() => (this._pastLoading = false));
    }
    return this._pastDays || [];
  }

  /** One past day: "🌧️ 31 mm → 13 mm · 🌡️ 12°/5° → 11°/6°", tap = all its versions. */
  _pastDayLine(d, label) {
    const f = d.forecast || {};
    const a = d.actual || {};
    const rain = (v) => (v == null ? "–" : rainText(v));
    const temp = (v) => (v == null ? "–" : `${deg(v)}°`);
    const rainOff = f.rain_mm != null && a.rain_mm != null && ((f.rain_mm >= 1) !== (a.rain_mm >= 1) || Math.abs(f.rain_mm - a.rain_mm) >= Math.max(5, a.rain_mm / 2));
    const tempOff = ["t_max", "t_min"].some((k) => f[k] != null && a[k] != null && Math.abs(f[k] - a[k]) >= 2);
    return h(
      "button",
      { type: "button", className: "trust-past", onclick: () => this._showForecastDay(d.date) },
      h("b", {}, label),
      h("span", { className: rainOff ? "off" : "" }, `🌧️ ${rain(f.rain_mm)} → ${rain(a.rain_mm)}`),
      h("span", { className: tempOff ? "off" : "" }, `🌡️ ${temp(f.t_max)}/${temp(f.t_min)} → ${temp(a.t_max)}/${temp(a.t_min)}`),
      d.actual ? null : h("span", { className: "sub" }, this.t("trustNotMeasured")),
    );
  }

  _trustTodayBox() {
    const trust = this._outlook?.trust;
    const check = trust?.today;
    const correction = trust?.correction;
    const yesterday = this._pastDaysData().find((d) => d.date === addDays(today(), -1) && d.forecast && d.actual);
    if (!check && correction == null && !yesterday) return null;
    const value = (item) => (item.kind === "pressure" ? pressureText(item.value) : item.kind === "rain" ? rainText(item.value) : `${deg(item.value)}°`);
    const forecast = (item) => (item.forecast == null ? "" : this.t("trustForecast", { value: item.kind === "rain" ? rainText(item.forecast) : `${deg(item.forecast)}°` }));
    return h(
      "div",
      { className: "trust-today" },
      check
        ? [
            h(
              "div",
              { className: "row header" },
              h("h3", {}, `🌦️ ${this.t("trustTodayTitle")}`),
              h("span", { className: `trust-verdict${check.off ? " off" : ""}` }, this.t(check.off ? "trustOff" : "trustOk")),
            ),
            h(
              "div",
              { className: "trust-items" },
              check.items.map((item) =>
                h(
                  "div",
                  { className: `trust-item${item.off ? " off" : ""}` },
                  h("span", { className: "sub" }, this.t(`trust_${item.kind}`)),
                  h("b", {}, value(item)),
                  h("span", { className: "sub" }, forecast(item)),
                  h("span", { className: "sub verdict" }, this.t(item.off ? `trustOff_${item.kind}` : "trustAsForecast")),
                ),
              ),
            ),
          ]
        : null,
      yesterday ? this._pastDayLine(yesterday, this.t("trustYesterday")) : null,
      correction != null ? h("p", { className: "hint", style: "white-space:normal" }, this.t("trustCorrection", { value: degDiff(correction) })) : null,
    );
  }

  /** The versions of one day's forecast, newest first, and what the sensors measured. */
  async _showForecastDay(day) {
    let reply;
    try {
      reply = await this._hass.callWS({ type: "homestead/forecast/day", date: day });
    } catch {
      return;
    }
    const sky = { sun: "☀️", cloud: "☁️", rain: "🌧️", snow: "🌨️", storm: "⛈️" };
    const versions = [...(reply.versions || [])].reverse();
    const ahead = (lead) => (lead === 0 ? this.t("trustSameDay") : this._plural("trustAhead", lead));
    const line = (when, sub, v, strong) =>
      h(
        "div",
        { className: `trust-version${strong ? " actual" : ""}` },
        h("span", {}, h("b", {}, when), h("span", { className: "sub" }, sub)),
        h("span", { className: "wx" }, sky[v.sky] || ""),
        h("span", {}, `${v.t_max != null ? deg(v.t_max) : "–"}° / ${v.t_min != null ? deg(v.t_min) : "–"}°`),
        h("span", { className: "rain" }, v.rain_mm != null ? rainText(v.rain_mm) : ""),
      );
    const issued = (on) => `${this._date(on.slice(0, 10), false)} ${on.slice(11, 16)}`;
    const trust = this._outlook?.trust?.days?.[day];
    const close = () => overlay.remove();
    const overlay = h(
      "div",
      { className: "lightbox trust-sheet", onclick: (ev) => ev.target === overlay && close() },
      h(
        "div",
        { className: "trust-card" },
        h("h3", {}, `${this.t("trustDayTitle")} · ${this._date(day)}`),
        trust ? h("p", { className: "sub" }, `${this.t(`trust_${trust.score}`)} · ${trust.changes ? this._plural("trustChanges", trust.changes) : this.t("trustStable")}${trust.learned ? "" : ` ${this.t("trustGeneric")}`}`) : null,
        reply.actual ? line(this.t("trustMeasured"), "", reply.actual, true) : null,
        versions.map((v) => line(issued(v.on), ahead(v.lead), v, false)),
        versions.length ? null : h("p", { className: "hint" }, this.t("trustNoVersions")),
        h("button", { type: "button", onclick: close }, this.t("close")),
      ),
    );
    this.shadowRoot.append(overlay);
  }

  /** Analysis: errors by days ahead, the garden's own offset, the pressure rule. */
  _trustAnalysisBox() {
    const trust = this._outlook?.trust;
    if (!trust?.stats) return null;
    const stats = trust.stats;
    const past = this._pastDaysData().filter((d) => d.forecast);
    const leads = Object.entries(stats.leads || {}).sort((a, b) => Number(a[0]) - Number(b[0]));
    const pct = (v) => (v == null ? "–" : `${v}%`);
    const err = (v) => (v == null ? "–" : `±${degDiff(v).replace(/^[+−]/, "")}`);
    const tone = (v) => (v == null ? "" : v >= 80 ? "good" : v >= 60 ? "mid" : "bad");
    const lines = [
      stats.night_bias != null ? this.t("anTrustNight", { value: degDiff(stats.night_bias) }) : null,
      stats.day_bias != null ? this.t("anTrustDay", { value: degDiff(stats.day_bias) }) : null,
      stats.pressure ? this.t("anTrustPressure", { rained: stats.pressure.rained, drops: stats.pressure.drops }) : null,
    ].filter(Boolean);
    return h(
      "div",
      { className: "an-box" },
      h("h3", {}, this.t("anTrust")),
      !trust.sensors
        ? h("p", { className: "hint", style: "white-space:normal" }, this.t("anTrustNoSensors"))
        : stats.days < 21
          ? h("p", { className: "hint", style: "white-space:normal" }, this.t("anTrustFew", { count: stats.days }))
          : h("p", { className: "sub" }, this.t("anTrustDays", { count: stats.days })),
      leads.length
        ? h(
            "div",
            { className: "trust-table-wrap" },
            h(
              "table",
              { className: "trust-table" },
              h("thead", {}, h("tr", {}, [this.t("anTrustAhead"), this.t("anTrustMax"), this.t("anTrustMin"), this.t("anTrustRain"), this.t("anTrustChanges")].map((x) => h("th", { scope: "col" }, x)))),
              h(
                "tbody",
                {},
                leads.map(([lead, row]) =>
                  h(
                    "tr",
                    {},
                    h("th", { scope: "row" }, this._plural("trustAhead", Number(lead))),
                    h("td", {}, err(row.max_err)),
                    h("td", {}, err(row.min_err)),
                    h("td", { className: `trust-pct ${tone(row.rain_ok)}` }, pct(row.rain_ok)),
                    h("td", {}, String(row.changes).replace(".", UNITS.comma ? "," : ".")),
                  ),
                ),
              ),
            ),
          )
        : null,
      lines.map((text) => h("p", { style: "margin:4px 0;white-space:normal;font-size:14px" }, text)),
      trust.pressure ? null : h("p", { className: "hint", style: "white-space:normal" }, this.t("anTrustNoPressure")),
      past.length ? [h("h4", { style: "margin:10px 0 2px" }, this.t("anTrustPast")), h("p", { className: "hint", style: "white-space:normal;margin:0" }, this.t("anTrustPastHint")), ...past.map((d) => this._pastDayLine(d, this._date(d.date, false)))] : null,
      leads.length ? h("p", { className: "hint", style: "white-space:normal" }, this.t("anTrustHint")) : null,
    );
  }

  // ----- the year as one continuous line, grouped by zone -----

  /** Fraction of the year (0–1) of an ISO date. */
  _yearFraction(iso) {
    const [y, m, d] = iso.split("-").map(Number);
    const start = Date.UTC(y, 0, 1);
    const length = Date.UTC(y + 1, 0, 1) - start;
    return (Date.UTC(y, m - 1, d) - start + 43200000) / length;
  }

  // ----- the months shown: a first month and 3, 6 or 12 months, moved one month at a time -----

  _calSpan() {
    let span = null;
    try {
      span = Number(localStorage.getItem("homestead-cal-span")) || null;
    } catch {
      // not remembered
    }
    return [3, 6, 12].includes(span) ? span : this._narrow ? 3 : 12;
  }

  _setCalSpan(span) {
    try {
      localStorage.setItem("homestead-cal-span", String(span));
    } catch {
      // not remembered
    }
    this._renderCalendar();
  }

  /** The months on screen, this month in the middle: 12 = 6 before and 5 after, 6 = 2 and 3, 3 = 1 and 1. */
  _calWindow() {
    const months = this._calSpan();
    const before = { 12: 6, 6: 2, 3: 1 }[months];
    const first = addMonths(`${today().slice(0, 7)}-01`, -before);
    return { first, end: addMonths(first, months), months };
  }

  /** Position (0–1) of the start of a day in the months shown; outside them below 0 or above 1. */
  _winFraction(iso, win) {
    return daysBetween(win.first, iso) / daysBetween(win.first, win.end);
  }

  /** Months of a crop (1–12) → continuous segments of the months shown, consecutive ones merged. */
  _winSegments(months, win) {
    const wanted = new Set(months);
    const segments = [];
    for (let i = 0; i < win.months; i++) {
      if (!wanted.has(Number(addMonths(win.first, i).slice(5, 7)))) continue;
      const from = i / win.months;
      if (segments.length && Math.abs(segments.at(-1)[1] - from) < 1e-9) segments.at(-1)[1] = (i + 1) / win.months;
      else segments.push([from, (i + 1) / win.months]);
    }
    return segments;
  }

  _winHeader(win) {
    const name = new Intl.DateTimeFormat(this._lang(), { month: this._narrow && win.months > 6 ? "narrow" : "short" });
    const now = this._winNow(win);
    return h(
      "div",
      { className: "tl-row tl-months" },
      h("div"),
      h(
        "div",
        { className: "tl-track" },
        Array.from({ length: win.months }, (_, i) => {
          const first = addMonths(win.first, i);
          const label = name.format(new Date(`${first}T12:00:00`)).replace(".", "");
          // On a phone the twelve letters leave no room for the year.
          const year = first.slice(5, 7) === "01" && !(this._narrow && win.months > 6) ? `'${first.slice(2, 4)}` : "";
          return h("span", { className: "tl-month", style: `left:${(i / win.months) * 100}%` }, `${label}${year}`);
        }),
        now == null ? null : h("span", { className: "tl-now-label", style: `left:${now * 100}%` }, this.t("calToday")),
      ),
    );
  }

  /** Where today is in the months shown (0–1), drawn in each line and not over the zone headers. */
  _winNow(win) {
    const x = this._winFraction(today(), win) + 0.5 / daysBetween(win.first, win.end);
    return x < 0 || x > 1 ? null : x;
  }

  _calControls() {
    const win = this._calWindow();
    const range = new Intl.DateTimeFormat(this._lang(), { month: "short", year: "numeric" });
    const last = addMonths(win.end, -1);
    const label = `${range.format(new Date(`${win.first}T12:00:00`))} – ${range.format(new Date(`${last}T12:00:00`))}`;
    const span = h(
      "div",
      { className: "segmented cal-span" },
      [3, 6, 12].map((n) =>
        h("button", { type: "button", className: n === win.months ? "active" : "", onclick: () => this._setCalSpan(n) }, this.t("calMonths", { count: n })),
      ),
    );
    return h(
      "div",
      { className: "cal-controls" },
      span,
      h("span", { className: "sub cal-range" }, label),
      h("button", { type: "button", className: "cal-list", onclick: () => this._setTab("tasks") }, `☰ ${this.t("tasksTitle")}`),
    );
  }

  // ----- which kinds of activity the calendar shows (per device) -----

  _calHidden() {
    if (!this._calHiddenSet) {
      try {
        this._calHiddenSet = new Set(JSON.parse(localStorage.getItem("homestead-cal-hidden") || "[]"));
      } catch {
        this._calHiddenSet = new Set();
      }
    }
    return this._calHiddenSet;
  }

  _toggleCalKind(kind) {
    const hidden = this._calHidden();
    hidden.has(kind) ? hidden.delete(kind) : hidden.add(kind);
    try {
      localStorage.setItem("homestead-cal-hidden", JSON.stringify([...hidden]));
    } catch {
      // not remembered
    }
    this._renderCalendar();
  }

  /** Switches (crop data, activities, the plan, only the plan) and, under Filters, one chip per kind. */
  _calFilters() {
    const hidden = this._calHidden();
    const chip = (key, label, on = !hidden.has(key)) =>
      h("button", { type: "button", className: `chip${on ? " on" : ""}`, "aria-pressed": on ? "true" : "false", onclick: () => this._toggleCalKind(key) }, label);
    const kinds = [...new Set(this._data.tasks.filter((t) => !t.done_on).map((t) => t.kind))].sort((a, b) =>
      this.t(`ev_${a}`).localeCompare(this.t(`ev_${b}`)),
    );
    const planned = this._data.plantings.some((p) => p.status === "planned");
    const shown = kinds.filter((k) => !hidden.has(k)).length;
    return h(
      "div",
      { className: "chips cal-filters" },
      chip("crop", `🌿 ${this.t("calCropData")}`),
      chip("tasks", `📋 ${this.t("calActivities")}`),
      planned ? chip("only-plan", `🗓️ ${this.t("calOnlyPlan")}`, hidden.has("only-plan")) : null,
      kinds.length && !hidden.has("tasks")
        ? h("button", { type: "button", className: "chip", "aria-expanded": this._calFiltersOpen ? "true" : "false", onclick: () => ((this._calFiltersOpen = !this._calFiltersOpen), this._renderCalendar()) }, `⚙︎ ${this.t("calFilters")} · ${shown}/${kinds.length}`)
        : null,
      this._calFiltersOpen && !hidden.has("tasks") ? kinds.map((k) => chip(k, `${EVENT_ICONS[k] || "📝"} ${this.t(`ev_${k}`)}`)) : null,
    );
  }

  /** The crop data that still matters for a plant: its sowing and planting out only while planned or in a tray. */
  _cropBandKeys(p) {
    if (p.status === "planned") {
      return { nursery: ["sow_indoor", "plant_out"], direct: ["sow_outdoor"], bought: ["plant_out"] }[p.planned_start] || ["sow_indoor", "sow_outdoor", "plant_out"];
    }
    if (this._inNursery(p)) return ["plant_out"];
    return CROP_MONTHS.filter((key) => !["sow_indoor", "sow_outdoor", "plant_out"].includes(key));
  }

  _calClosed() {
    if (!this._calClosedSet) {
      try {
        this._calClosedSet = new Set(JSON.parse(localStorage.getItem("homestead-cal-closed") || "[]"));
      } catch {
        this._calClosedSet = new Set();
      }
    }
    return this._calClosedSet;
  }

  _toggleGroup(id) {
    const closed = this._calClosed();
    closed.has(id) ? closed.delete(id) : closed.add(id);
    try {
      localStorage.setItem("homestead-cal-closed", JSON.stringify([...closed]));
    } catch {
      // not remembered
    }
    this._renderCalendar();
  }

  /** Zones in tree order (with their path) and the plantings and tasks of each; then what has no zone. */
  _calendarGroups() {
    const groups = [];
    const seen = new Set();
    const walk = (parent) =>
      this._data.zones
        .filter((z) => (z.parent_id || null) === parent || (parent === null && z.parent_id && !this._zone(z.parent_id)))
        .sort((a, b) => a.name.localeCompare(b.name))
        .forEach((z) => {
          if (seen.has(z.id)) return;
          seen.add(z.id);
          groups.push({ id: z.id, zone: z, name: this._zonePath(z.id), plantings: this._data.plantings.filter((p) => p.zone_id === z.id) });
          walk(z.id);
        });
    walk(null);
    const loose = this._data.plantings.filter((p) => !p.zone_id || !this._zone(p.zone_id));
    groups.push({ id: "", zone: null, name: this.t("calNoZone"), plantings: loose });
    return groups;
  }

  _timelineHeader() {
    const letters = new Intl.DateTimeFormat(this._lang(), { month: this._narrow ? "narrow" : "short" });
    return h(
      "div",
      { className: "tl-row tl-months" },
      h("div"),
      h(
        "div",
        { className: "tl-track" },
        Array.from({ length: 12 }, (_, i) =>
          h("span", { className: "tl-month", style: `left:${(i / 12) * 100}%` }, letters.format(new Date(2025, i, 15)).replace(".", "")),
        ),
        this._nowX == null ? null : h("span", { className: "tl-now-label", style: `left:${this._nowX * 100}%` }, this.t("calToday")),
      ),
    );
  }

  _groupHeader(group, summary, addTask = null) {
    const open = !this._calClosed().has(group.id);
    return h(
      "div",
      { className: "tl-group-row" },
      h(
        "button",
        { type: "button", className: "tl-group", onclick: () => this._toggleGroup(group.id), "aria-expanded": open ? "true" : "false" },
        h("span", { className: "tl-arrow" }, open ? "▾" : "▸"),
        h("strong", {}, group.zone ? `${ZONE_ICONS[group.zone.kind] || "📍"} ${group.name}` : group.name),
        h("span", { className: "sub" }, summary),
      ),
      addTask ? h("button", { type: "button", className: "tl-add", title: this.t("addTask"), "aria-label": this.t("addTask"), onclick: addTask }, "+") : null,
    );
  }

  _bandRow(label, onclick, bands, pills, extra = null, faded = "") {
    const now = this._nowX;
    const lanes = [...new Set(bands.map((b) => b.lane))];
    const pillRows = Math.max(0, ...pills.map((pill) => Number(pill.dataset.row ?? -1) + 1));
    const height = Math.max(30, 10 + lanes.length * 7, 6 + pillRows * 20);
    return h(
      "div",
      { className: `tl-row${faded}` },
      h("button", { type: "button", className: "tl-label", title: label, onclick }, label),
      h(
        "div",
        { className: "tl-track", style: `height:${height}px` },
        bands.map((b) =>
          h("i", {
            className: "tl-band",
            title: b.title,
            style: `left:${b.from * 100}%;width:${Math.max((b.to - b.from) * 100, 0.8)}%;top:${5 + lanes.indexOf(b.lane) * 7}px;background:${b.color}`,
          }),
        ),
        pills,
        extra,
        now == null ? null : h("i", { className: "tl-now", style: `left:${now * 100}%` }),
      ),
    );
  }

  /** Planned activities at their date (a period as a bar); too close to each other → the next line. */
  _taskPills(tasks, win) {
    const now = today();
    const hidden = this._calHidden();
    const days = daysBetween(win.first, win.end);
    const lastAt = [];
    if (hidden.has("tasks") || hidden.has("only-plan")) return [];
    // Overdue from before the months shown: on today's line, in red.
    const overdue = (t) => (t.due_until || t.due_on) < win.first && (t.due_until || t.due_on) < now;
    return tasks
      .filter((t) => !t.done_on && !hidden.has(t.kind) && t.due_on < win.end && ((t.due_until || t.due_on) >= win.first || overdue(t)))
      .sort((a, b) => a.due_on.localeCompare(b.due_on))
      .map((t) => {
        const verdict = this._outlook?.advice?.[t.id];
        const state = (t.due_until || t.due_on) < now ? " late" : verdict?.issues.length ? " warn" : "";
        const label = `${EVENT_ICONS[t.kind] || "📝"} ${t.title || this.t(`ev_${t.kind}`)}`;
        const title = `${t.due_until ? `${this._date(t.due_on, false)} – ${this._date(t.due_until)}` : this._date(t.due_on)} · ${this._taskLabel(t)}`;
        if (t.due_until && !overdue(t)) {
          const from = Math.max(0, this._winFraction(t.due_on, win));
          const to = Math.min(1, this._winFraction(addDays(t.due_until, 1), win));
          let row = lastAt.findIndex((end) => from - end > 0.01);
          if (row < 0) row = lastAt.length;
          lastAt[row] = to;
          return h(
            "button",
            { type: "button", className: `tl-pill span${state}`, "data-row": row, style: `left:${from * 100}%;width:${(to - from) * 100}%;top:${4 + row * 20}px`, title, onclick: () => this._openTask(t) },
            label,
          );
        }
        const x = overdue(t) ? this._winNow(win) ?? 0 : this._winFraction(t.due_on, win) + 0.5 / days;
        let row = lastAt.findIndex((end) => x - end > 0.09);
        if (row < 0) row = lastAt.length;
        lastAt[row] = x;
        return h(
          "button",
          { type: "button", className: `tl-pill${state}`, "data-row": row, style: `left:${x * 100}%;top:${4 + row * 20}px`, title, onclick: () => this._openTask(t) },
          label,
        );
      });
  }

  /** A planting of the plan: its sowing and planting-out months as dashed bars. */
  _planPills(p, win) {
    const months = [];
    if (p.planned_start === "nursery" && p.planned_sow_on) months.push([p.planned_sow_on, `🌱 ${this.t("planSow")}`]);
    if (p.planned_on) months.push([p.planned_on, p.planned_start === "direct" ? `🌰 ${this.t("planSowHere")}` : `↪️ ${this.t("planPlantOut")}`]);
    return months
      .filter(([first]) => first < win.end && addMonths(first, 1) > win.first)
      .map(([first, label]) => {
        const from = Math.max(0, this._winFraction(first, win));
        const to = Math.min(1, this._winFraction(addMonths(first, 1), win));
        const year = first.slice(0, 4) === today().slice(0, 4) ? "" : ` '${first.slice(2, 4)}`;
        return h(
          "button",
          { type: "button", className: "tl-pill span plan", "data-row": 0, style: `left:${from * 100}%;width:${(to - from) * 100}%;top:4px`, title: `${this._monthYear(first)} · ${p.name}`, onclick: () => this._select(p.id) },
          `${label}${year}`,
        );
      });
  }

  /** The year to come per zone: crop calendar bands, typical zone work, and the planned activities as pills. */
  _planTimeline() {
    const win = this._calWindow();
    const hidden = this._calHidden();
    const onlyPlan = hidden.has("only-plan");
    const showPlan = onlyPlan || !hidden.has("plan");
    const crop = !hidden.has("crop");
    this._nowX = this._winNow(win);
    // A job chosen in "What do I do…": the other plants fade.
    const highlight =
      this._work && this._work !== "sowing"
        ? new Set(this._workItems(this._work, this._rangeDays(this._workRange())).filter((i) => !i.done).map((i) => i.id))
        : null;
    const openTasks = this._data.tasks.filter((t) => !t.done_on);
    const rows = [this._winHeader(win)];
    const legendKeys = new Set();
    for (const group of this._calendarGroups()) {
      if (group.zone && this._zoneFamily({ zone_id: group.zone.id }) === "indoor") continue;
      const plantings = group.plantings.filter((p) => (p.status === "active" && !onlyPlan) || (showPlan && p.status === "planned"));
      const zoneTasks = group.zone
        ? openTasks.filter((t) => t.zone_id === group.zone.id || t.zone_ids?.includes(group.zone.id))
        : openTasks.filter((t) => !t.planting_id && !t.zone_id && !this._isList(t));
      const plantTasks = openTasks.filter((t) => plantings.some((p) => p.id === t.planting_id || t.planting_ids?.includes(p.id)));
      const zoneBands = group.zone && crop && !onlyPlan ? ZONE_SEASONS[group.zone.kind] || [] : [];
      if (!plantings.length && !zoneTasks.length && !zoneBands.length) continue;
      const count = zoneTasks.length + plantTasks.length;
      rows.push(
        this._groupHeader(
          group,
          [plantings.length ? this._plural("calPlant", plantings.length) : null, count ? this._plural("calTask", count) : null].filter(Boolean).join(" · "),
          () => this._openTask({ kind: "note", due_on: today(), ...(group.zone ? { zone_id: group.zone.id } : {}) }),
        ),
      );
      if (this._calClosed().has(group.id)) continue;
      if (zoneBands.length || (zoneTasks.length && !onlyPlan && !hidden.has("tasks"))) {
        const bands = zoneBands.map(([key, months]) => {
          legendKeys.add(key);
          if (hidden.has(`band:${key}`)) return [];
          return this._winSegments(months, win).map(([from, to]) => ({ from, to, lane: key, color: CAL_COLOR[key], title: this.t(`cal_${key}`) }));
        });
        rows.push(
          this._bandRow(
            group.zone ? `🗺️ ${this.t("calWholeZone")}` : this.t("calGeneral"),
            () => group.zone && this._selectZone(group.zone.id),
            bands.flat(),
            this._taskPills(zoneTasks, win),
          ),
        );
      }
      for (const p of plantings.sort((a, b) => a.name.localeCompare(b.name))) {
        const data = crop ? this._crop(p) : null;
        const bands = this._cropBandKeys(p)
          .filter((key) => data?.[key]?.length)
          .flatMap((key) => {
            legendKeys.add(key);
            if (hidden.has(`band:${key}`)) return [];
            return this._winSegments(data[key], win).map(([from, to]) => ({ from, to, lane: key, color: CROP_COLOR[key], title: this.t(key) }));
          });
        const planned = p.status === "planned";
        const label = `${planned ? "🗓️ " : ""}${this._plantIcon(p)} ${p.name}${p.kind === "group" && p.quantity > 1 ? ` (${p.quantity})` : ""}`;
        const pills = planned ? this._planPills(p, win) : this._taskPills(openTasks.filter((t) => t.planting_id === p.id || t.planting_ids?.includes(p.id)), win);
        rows.push(this._bandRow(label, () => this._select(p.id), bands, pills, null, `${highlight && !highlight.has(p.id) ? " faded" : ""}${planned ? " planned" : ""}`));
      }
    }
    const tools = hidden.has("tasks") || onlyPlan ? [] : this._data.tools.filter((t) => t.next_service_on && t.status !== "broken" && t.next_service_on < win.end);
    if (tools.length) {
      const group = { id: "_tools", name: `🔧 ${this.t("tabTools")}` };
      rows.push(this._groupHeader(group, this._plural("calTask", tools.length)));
      if (!this._calClosed().has(group.id))
        for (const t of tools.sort((a, b) => a.name.localeCompare(b.name))) {
          const late = t.next_service_on < today();
          const x = late ? this._winNow(win) ?? 0 : Math.max(0, this._winFraction(t.next_service_on, win));
          const pill = h(
            "button",
            { type: "button", className: `tl-pill${late ? " late" : ""}`, "data-row": 0, style: `left:${x * 100}%;top:4px`, title: `${this._date(t.next_service_on)} · ${t.name}`, onclick: () => this._openTool(t) },
            `🔧 ${this.t("toolService")}`,
          );
          rows.push(this._bandRow(t.name, () => this._openTool(t), [], [pill]));
        }
    }
    // The legend is also the filter: a tap hides that kind of band (or the activities, the plan) on this device.
    const item = (key, sample, label) =>
      h(
        "button",
        { type: "button", className: `chip${hidden.has(key) ? " off" : ""}`, "aria-pressed": hidden.has(key) ? "false" : "true", title: this.t("calLegendTap"), onclick: () => this._toggleCalKind(key) },
        sample,
        label,
      );
    const legend = h(
      "div",
      { className: "chips legend" },
      [...legendKeys].map((key) => item(`band:${key}`, h("i", { style: `background:${CROP_COLOR[key] || CAL_COLOR[key]}` }), CROP_COLOR[key] ? this.t(key) : this.t(`cal_${key}`))),
      onlyPlan ? null : item("tasks", h("b", { className: "tl-pill-sample" }), this.t("calPlanned")),
      this._data.plantings.some((p) => p.status === "planned") ? item("plan", h("b", { className: "tl-pill-sample plan" }), this.t("planKind")) : null,
    );
    const grid = h("div", { className: "timeline-grid" }, rows);
    this._nowX = null;
    return h("div", {}, legend, grid);
  }

  /** A past year: what was really done, at its date, under that year's weather extremes. */
  _historyTimeline() {
    const extremes = this._outlook?.climate?.extremes || [];
    const events = this._data.events;
    const years = [...new Set([...events.map((e) => e.done_on.slice(0, 4)), ...extremes.map((x) => x.start.slice(0, 4))])].sort().reverse();
    const year = this._calendarYear && years.includes(this._calendarYear) ? this._calendarYear : years[0] || String(new Date().getFullYear());
    const yearSelect = h(
      "select",
      {
        style: "flex:none",
        onchange: (ev) => {
          this._calendarYear = ev.target.value;
          this._renderCalendar();
        },
      },
      years.map((y) => h("option", { value: y, selected: y === year }, y)),
    );
    const extremeIcon = { frost: "❄️", heatwave: "🔥", heat_extreme: "🔥", hail: "🧊", heavy_rain: "🌧️" };
    const extremeColor = { frost: "#4a90d9", heatwave: "#d84315", heat_extreme: "#d84315", hail: "#7e57c2", heavy_rain: "#1e88e5" };
    const ofYear = extremes.filter((x) => x.start.startsWith(year));
    this._nowX = year === today().slice(0, 4) ? this._yearFraction(today()) : null;
    const rows = [this._timelineHeader()];
    rows.push(
      h(
        "div",
        { className: "tl-row" },
        h("div", { className: "tl-label static" }, `🌦️ ${this.t("calWeather")}`),
        h(
          "div",
          { className: "tl-track" },
          this._nowX == null ? null : h("i", { className: "tl-now", style: `left:${this._nowX * 100}%` }),
          ofYear.map((x) => {
            const from = this._yearFraction(x.start);
            const to = this._yearFraction(x.end.startsWith(year) ? x.end : `${year}-12-31`);
            const title = `${extremeIcon[x.kind]} ${this.t(`xt_${x.kind}`)} ${this._date(x.start, false)}${x.end !== x.start ? `–${this._date(x.end, false)}` : ""}${x.value != null ? ` (${x.kind === "heavy_rain" ? rainText(x.value) : `${deg(x.value)} ${UNITS.imperial ? "°F" : "°C"}`})` : ""}`;
            return h("span", { className: "tl-mark", title, style: `left:${from * 100}%;min-width:${Math.max((to - from) * 100, 0)}%;border-color:${extremeColor[x.kind]}` }, extremeIcon[x.kind]);
          }),
        ),
      ),
    );
    const ofYearEvents = events.filter((e) => e.done_on.startsWith(year));
    const marks = (list) =>
      list.map((e) =>
        h(
          "button",
          {
            type: "button",
            className: "tl-mark event",
            style: `left:${this._yearFraction(e.done_on) * 100}%`,
            title: `${this._date(e.done_on)} ${this._eventLabel(e)}${e.quantity ? ` ${this._eventQuantity(e)}` : ""}`,
            onclick: () => this._openEvent(e),
          },
          EVENT_ICONS[e.kind] || "📝",
        ),
      );
    let any = false;
    for (const group of this._calendarGroups()) {
      const zoneEvents = group.zone ? ofYearEvents.filter((e) => e.zone_id === group.zone.id) : [];
      const plantRows = group.plantings
        .map((p) => ({ p, list: ofYearEvents.filter((e) => e.planting_id === p.id) }))
        .filter((r) => r.list.length);
      if (!zoneEvents.length && !plantRows.length) continue;
      any = true;
      rows.push(this._groupHeader(group, this.t("calEvents", { count: zoneEvents.length + plantRows.reduce((n, r) => n + r.list.length, 0) })));
      if (this._calClosed().has(group.id)) continue;
      if (zoneEvents.length) rows.push(this._bandRow(`🗺️ ${this.t("calWholeZone")}`, () => this._selectZone(group.zone.id), [], marks(zoneEvents)));
      for (const { p, list } of plantRows) rows.push(this._bandRow(`${this._plantIcon(p)} ${p.name}`, () => this._select(p.id), [], marks(list)));
    }
    return h(
      "div",
      {},
      h("div", { className: "row", style: "margin-bottom:6px" }, yearSelect),
      (() => {
        const grid = h("div", { className: "timeline-grid" }, rows);
        this._nowX = null;
        return grid;
      })(),
      any ? null : h("p", { className: "hint" }, this.t("emptyDiary")),
    );
  }
}

export { CalendarMethods };
