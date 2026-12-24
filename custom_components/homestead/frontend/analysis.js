// Analysis over the years: yields per crop and zone, weather, pruning months, moon, lessons, eggs, honey.
// Methods of the panel (see mixin in core.js).

const V = new URL(import.meta.url).search;
const {
  UNITS,
  h,
  capitalize,
  median,
  weatherText,
  ageOf,
} = await import(`./core.js${V}`);

class AnalysisMethods {

  /** One row per crop and zone: harvests per year (main unit), plants per year, reviews, expenses. */
  _cropRows() {
    const rows = new Map();
    for (const p of this._data.plantings) {
      const key = `${p.zone_id || ""}|${p.taxon_id ? `t:${p.taxon_id}` : this._cropKey(p.species)}`;
      if (!rows.has(key)) {
        const taxon = this._taxon(p.taxon_id);
        rows.set(key, {
          key,
          zone_id: p.zone_id && this._zone(p.zone_id) ? p.zone_id : "",
          name: capitalize(taxon?.common_names?.[this._lang()]) || p.name.replace(/\s*\b(19|20)\d\d\b/, "").trim() || p.species,
          plantings: [],
        });
      }
      rows.get(key).plantings.push(p);
    }
    const thisYear = new Date().getFullYear();
    for (const row of rows.values()) {
      const ids = new Set(row.plantings.map((p) => p.id));
      const harvests = this._data.events.filter((e) => e.kind === "harvest" && ids.has(e.planting_id) && e.quantity);
      const units = {};
      harvests.forEach((e) => (units[e.unit || "kg"] = (units[e.unit || "kg"] || 0) + 1));
      row.unit = Object.entries(units).sort((a, b) => b[1] - a[1])[0]?.[0] || "kg";
      row.years = {};
      for (const e of harvests.filter((e) => (e.unit || "kg") === row.unit)) {
        const year = e.done_on.slice(0, 4);
        const y = (row.years[year] ||= { total: 0, plants: new Map(), ratings: [] });
        y.total += e.quantity;
        const p = this._planting(e.planting_id);
        y.plants.set(p.id, this._plantsAt(p, year));
      }
      for (const e of this._data.events.filter((e) => e.kind === "review" && ids.has(e.planting_id) && e.rating)) {
        const y = (row.years[e.done_on.slice(0, 4)] ||= { total: 0, plants: new Map(), ratings: [] });
        y.ratings.push(e.rating);
      }
      const young = row.plantings.some((p) => ["tree", "fruit_tree"].includes(p.plant_type) && ageOf(p) != null && ageOf(p) < 5);
      const sorted = Object.keys(row.years).sort();
      for (const year of sorted) {
        const y = row.years[year];
        const plants = [...y.plants.values()].reduce((a, b) => a + b, 0);
        y.perPlant = y.total && plants ? y.total / plants : null;
        y.plantCount = plants;
        const before = sorted.filter((other) => other < year).map((other) => row.years[other].perPlant).filter((v) => v != null);
        const ratio = !young && y.perPlant != null && before.length ? y.perPlant / median(before) : null;
        const rating = y.ratings.length ? y.ratings.reduce((a, b) => a + b, 0) / y.ratings.length : null;
        const parts = [ratio != null ? Math.min(ratio, 1.5) : null, rating != null ? rating / 3.5 : null].filter((v) => v != null);
        y.index = parts.length ? parts.reduce((a, b) => a + b, 0) / parts.length : null;
        y.ratio = ratio;
        y.rating = rating;
      }
      const spent = this._data.expenses.filter((e) => !e.income && ids.has(e.planting_id)).reduce((sum, e) => sum + e.amount, 0);
      const amount = Object.values(row.years).reduce((sum, y) => sum + y.total, 0);
      row.costPerUnit = spent && amount ? spent / amount : null;
      row.current = row.plantings.some((p) => p.status === "active") || sorted.includes(String(thisYear));
    }
    // A crop never harvested shows too when a storm damaged it: a lost harvest is worth seeing. Damage noted on
    // the whole zone counts for what is grown to be harvested.
    const crop = (p) => {
      const type = p.plant_type || this._plantTypeFor(p.species);
      return type ? ["fruit_tree", "vine", "vegetable", "herb"].includes(type) : !!this._crop(p)?.harvest?.length;
    };
    const damaged = this._data.events.filter((e) => e.kind === "storm_damage");
    const hit = (row) =>
      damaged.some((e) => row.plantings.some((p) => (e.planting_id ? e.planting_id === p.id : crop(p) && this._inZone(p, e.zone_id) && this._grewOn(p, e.done_on))));
    return [...rows.values()].filter((row) => Object.keys(row.years).length || hit(row));
  }

  _tone(index) {
    if (index == null) return "";
    return index >= 0.9 ? "good" : index >= 0.7 ? "mid" : "bad";
  }

  _renderAnalysis() {
    const zone = this._analysisZone || "";
    const perPlant = !!this._analysisPerPlant;
    const inZone = (zoneId) => !zone || zoneId === zone || this._zoneDescendants(zone).has(zoneId);
    const rows = this._cropRows().filter((row) => inZone(row.zone_id));
    const extremes = this._weatherExtremes();
    const allYears = new Set([
      ...rows.flatMap((row) => Object.keys(row.years)),
      ...this._data.expenses.map((e) => e.spent_on.slice(0, 4)),
      ...this._data.events.map((e) => e.done_on.slice(0, 4)),
    ]);
    const years = [...allYears].sort().slice(-5);
    if (!years.length) return [h("p", { className: "hint" }, this.t("anEmpty")), this._trustAnalysisBox()];
    const zoneSelect = h(
      "select",
      {
        onchange: (ev) => {
          this._analysisZone = ev.target.value;
          this._render();
        },
      },
      [["", this.t("allZones")], ...this._zoneOptions().slice(1)].map(([v, text]) => h("option", { value: v, selected: v === zone }, text)),
    );
    const weatherOf = (year) => {
      const ofYear = extremes.filter((x) => x.start.startsWith(year));
      const days = (kind) => ofYear.filter((x) => x.kind === kind).reduce((n, x) => n + (Date.parse(x.end) - Date.parse(x.start)) / 86400000 + 1, 0);
      return {
        heat: days("heatwave"),
        frost: ofYear.filter((x) => x.kind === "frost").length,
        hail: ofYear.filter((x) => x.kind === "hail").map((x) => this._date(x.start, false)),
      };
    };
    const weatherText = (w) =>
      [
        w.heat ? this.t("anHeatDays", { count: w.heat }) : null,
        w.frost ? this.t("anFrosts", { count: w.frost }) : null,
        w.hail.length ? this._hailText(w.hail) : null,
      ]
        .filter(Boolean)
        .join(" · ") || this.t("anNoExtremes");
    const tiles = years.map((year) => {
      const indices = rows.map((row) => row.years[year]?.index).filter((v) => v != null);
      const index = indices.length ? indices.reduce((a, b) => a + b, 0) / indices.length : null;
      // Weight of the year in the user's unit: kg and lb rows together.
      const toKg = { kg: 1, lb: 0.4536, oz: 0.02835 };
      const kgTotal = rows.filter((row) => toKg[row.unit]).reduce((sum, row) => sum + (row.years[year]?.total || 0) * toKg[row.unit], 0);
      const kg = UNITS.imperial ? Math.round((kgTotal / 0.4536) * 10) / 10 : Math.round(kgTotal * 10) / 10;
      const money = this._data.expenses.filter((e) => e.spent_on.startsWith(year));
      const balance = money.reduce((sum, e) => sum + (e.income ? e.amount : -e.amount), 0);
      const tone = this._tone(index);
      return h(
        "div",
        { className: "an-tile" },
        h("div", { className: "an-tile-head" }, h("strong", {}, year), tone ? h("span", { className: `an-badge ${tone}` }, this.t(`an_${tone}`)) : null),
        h("div", { className: "sub" }, `${index != null ? `${this.t("anIndex")} ${index.toFixed(2).replace(".", UNITS.comma ? "," : ".")}` : ""}${index != null && kg ? " · " : ""}${kg ? this._quantity(kg, UNITS.imperial ? "lb" : "kg") : ""}`),
        money.length ? h("div", { className: "sub" }, `${this.t("balance")} ${balance >= 0 ? "+" : ""}${this._money(balance)}`) : null,
        h("div", { className: "sub" }, weatherText(weatherOf(year))),
      );
    });
    const toggle = h(
      "div",
      { className: "segmented" },
      h("button", { type: "button", className: perPlant ? "" : "active", onclick: () => ((this._analysisPerPlant = false), this._render()) }, this.t("anTotal")),
      h("button", { type: "button", className: perPlant ? "active" : "", onclick: () => ((this._analysisPerPlant = true), this._render()) }, this.t("anPerPlant")),
    );
    const groups = new Map();
    rows.forEach((row) => {
      if (!groups.has(row.zone_id)) groups.set(row.zone_id, []);
      groups.get(row.zone_id).push(row);
    });
    const table = h(
      "div",
      { className: "an-table", style: `grid-template-columns: minmax(110px, 1.4fr) repeat(${years.length}, minmax(52px, 1fr)) minmax(60px, auto)` },
      h("div"),
      years.map((y) => h("div", { className: "an-th" }, y)),
      h("div", { className: "an-th" }, this.t("anCost")),
      [...groups.entries()].flatMap(([zoneId, list]) => [
        h("div", { className: "an-zone" }, zoneId ? this._zonePath(zoneId) : this.t("calNoZone")),
        ...list.flatMap((row) => [
          h(
            "button",
            { type: "button", className: "an-name", onclick: () => ((this._analysisRow = row.key), this._render()) },
            row.name,
          ),
          ...years.map((year) => {
            const y = row.years[year];
            const value = y ? (perPlant ? y.perPlant : y.total) : null;
            const damage = this._stormDamage(row.plantings, year)?.damage;
            const title = [damage ? this.t(`stormDamage_${damage}`) : null, y ? `${y.plantCount} ${this.t("anPlants")}` : null, y?.rating ? `${y.rating.toFixed(1)} ★` : null, y?.ratio ? `×${y.ratio.toFixed(2)}` : null].filter(Boolean).join(" · ");
            return h("div", { className: `an-cell ${this._tone(y?.index)}`, title }, `${value != null ? this._quantity(value, row.unit) : "—"}${damage ? " 🌩️" : ""}`);
          }),
          h("div", { className: "an-cost" }, row.costPerUnit ? `${this._money(row.costPerUnit)}/${this.t(`u_${row.unit}`)}` : "—"),
        ]),
      ]),
    );
    const selected = rows.find((row) => row.key === this._analysisRow) || rows.find((row) => Object.keys(row.years).length) || rows[0];
    return [
      h(
        "div",
        { className: "row filters", style: "align-items:center" },
        h("h2", { style: "flex:2" }, this.t("anTitle")),
        zoneSelect,
      ),
      h("div", { className: "an-tiles" }, tiles),
      h(
        "div",
        { className: "an-box" },
        h("div", { className: "cal-head" }, h("h3", {}, this.t("anYields")), toggle),
        rows.length ? table : h("p", { className: "hint" }, this.t("anNoHarvest")),
        h("p", { className: "hint" }, this.t("anYieldsHint")),
      ),
      this._eggsBox(years),
      this._honeyBox(years),
      this._germinationBox(),
      this._lossesBox(),
      this._data.events.some((e) => e.kind === "wood_burned") ? h("div", { className: "an-box" }, this._woodStockBox()) : null,
      selected ? this._weatherYieldBox(selected, years, weatherOf, perPlant) : null,
      this._timingBox(rows),
      this._moonBox(),
      this._lessonsBox(),
      this._trustAnalysisBox(),
    ];
  }

  /** "🧊 hail 28/08": the days, the first two when there are more. */
  _hailText(days) {
    return `${this.t("anHail")} ${days.slice(0, 2).join(", ")}${days.length > 2 ? " …" : ""}`;
  }

  _weatherYieldBox(row, years, weatherOf, perPlant) {
    const values = years.map((year) => {
      const y = row.years[year];
      return { year, value: y ? (perPlant ? y.perPlant : y.total) : null, index: y?.index, weather: weatherOf(year), damage: this._stormDamage(row.plantings, year)?.damage };
    });
    const max = Math.max(...values.map((v) => v.value || 0), 0.0001);
    const hot = values.filter((v) => v.value != null && v.weather.heat >= 5);
    const mild = values.filter((v) => v.value != null && v.weather.heat < 5);
    const avg = (list) => list.reduce((s, v) => s + v.value, 0) / list.length;
    const note =
      hot.length && mild.length
        ? this.t("anHeatEffect", { pct: Math.round((1 - avg(hot) / avg(mild)) * 100) })
        : null;
    return h(
      "div",
      { className: "an-box" },
      h("h3", {}, this.t("anWeatherYield", { name: row.name })),
      h(
        "div",
        { className: "an-bars" },
        values.map((v) =>
          h(
            "div",
            { className: "an-bar" },
            h("span", { className: "sub" }, v.value != null ? this._quantity(v.value, row.unit) : "—"),
            h("i", { className: this._tone(v.index), style: `height:${v.value ? Math.max((v.value / max) * 120, 3) : 0}px` }),
            h("strong", {}, v.year),
            h("span", { className: "sub" }, v.weather.heat ? this.t("anHeatDays", { count: v.weather.heat }) : ""),
            h("span", { className: "sub" }, v.weather.frost ? this.t("anFrosts", { count: v.weather.frost }) : ""),
            h("span", { className: "sub" }, v.weather.hail.length ? this._hailText(v.weather.hail) : ""),
            v.damage ? h("span", { className: `sub storm-hurt ${v.damage}` }, this.t(`stormDamage_${v.damage}`)) : null,
          ),
        ),
      ),
      note ? h("div", { className: "alert-line" }, note) : null,
      h("p", { className: "hint" }, this.t("anPickCrop")),
    );
  }

  /** Yield per plant by the month the work was done (pruning, planting out), when there are at least two cases. */
  _timingBox(rows) {
    const lines = [];
    const monthName = new Intl.DateTimeFormat(this._lang(), { month: "long" });
    for (const row of rows) {
      const ids = new Set(row.plantings.map((p) => p.id));
      for (const kind of ["pruning", "planted"]) {
        const byMonth = {};
        for (const [year, y] of Object.entries(row.years)) {
          if (y.perPlant == null) continue;
          let dates = [];
          if (kind === "planted") dates = row.plantings.filter((p) => p.planted_on?.startsWith(year)).map((p) => p.planted_on);
          else
            dates = this._data.events
              .filter((e) => e.kind === kind && ids.has(e.planting_id))
              .filter((e) => e.done_on.startsWith(year) || e.done_on.startsWith(String(Number(year) - 1)) && Number(e.done_on.slice(5, 7)) >= 9)
              .map((e) => e.done_on);
          if (!dates.length) continue;
          const month = Number(dates.sort()[0].slice(5, 7));
          (byMonth[month] ||= []).push(y.perPlant);
        }
        const groups = Object.entries(byMonth).map(([m, list]) => ({ month: Number(m), avg: list.reduce((a, b) => a + b, 0) / list.length, n: list.length }));
        if (groups.length < 2 || groups.reduce((n, g) => n + g.n, 0) < 2) continue;
        groups.sort((a, b) => b.avg - a.avg);
        const best = groups[0];
        const worst = groups.at(-1);
        lines.push({ row, kind, best, worst });
      }
    }
    if (!lines.length) return h("div", { className: "an-box" }, h("h3", {}, this.t("anTiming")), h("p", { className: "hint" }, this.t("anTimingEmpty")));
    return h(
      "div",
      { className: "an-box" },
      h("h3", {}, this.t("anTiming")),
      lines.slice(0, 6).map(({ row, kind, best, worst }) =>
        h(
          "div",
          { className: "an-timing" },
          h("strong", {}, `${kind === "planted" ? this.t("ev_planted") : this.t(`ev_${kind}`)} · ${row.name}`),
          h("div", { className: "an-cmp" }, h("span", {}, monthName.format(new Date(2025, best.month - 1, 15))), h("i", { className: "good", style: "width:100%" }), h("span", {}, `${this._quantity(best.avg, row.unit)}/${this.t("anPlantShort")}`)),
          h("div", { className: "an-cmp" }, h("span", {}, monthName.format(new Date(2025, worst.month - 1, 15))), h("i", { style: `width:${Math.max((worst.avg / best.avg) * 100, 4)}%` }), h("span", {}, `${this._quantity(worst.avg, row.unit)}/${this.t("anPlantShort")}`)),
          h("span", { className: "sub" }, this.t("anSeasons", { a: best.n, b: worst.n })),
        ),
      ),
      h("p", { className: "hint" }, this.t("anTimingHint")),
    );
  }

  /** Average season rating by the moon phase at sowing (or planting), with how many cases. */
  _moonBox() {
    const group = { new_moon: "new", waxing_crescent: "waxing", first_quarter: "waxing", waxing_gibbous: "waxing", full_moon: "full", waning_gibbous: "waning", last_quarter: "waning", waning_crescent: "waning" };
    const stats = { new: [], waxing: [], full: [], waning: [] };
    for (const p of this._data.plantings) {
      const phase = p.sown_moon_phase || p.moon_phase;
      const start = p.sown_on || p.planted_on;
      if (!phase || !start) continue;
      const review = this._data.events.find((e) => e.kind === "review" && e.planting_id === p.id && e.rating && e.done_on.slice(0, 4) === start.slice(0, 4));
      if (review) stats[group[phase]].push(review.rating);
    }
    const total = Object.values(stats).reduce((n, list) => n + list.length, 0);
    const avg = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : null);
    const values = Object.entries(stats).map(([key, list]) => ({ key, avg: avg(list), n: list.length }));
    const known = values.filter((v) => v.avg != null).map((v) => v.avg);
    const spread = known.length > 1 ? Math.max(...known) - Math.min(...known) : 0;
    return h(
      "div",
      { className: "an-box" },
      h("h3", {}, this.t("anMoon")),
      total
        ? h(
            "div",
            { className: "an-bars moon" },
            values.map((v) =>
              h(
                "div",
                { className: "an-bar" },
                h("span", { className: "sub" }, v.avg != null ? `${v.avg.toFixed(1).replace(".", UNITS.comma ? "," : ".")} ★` : "—"),
                h("i", { className: "moon", style: `height:${v.avg ? (v.avg / 5) * 90 : 0}px` }),
                h("strong", {}, this.t(`anMoon_${v.key}`)),
                h("span", { className: "sub" }, this.t("anCases", { count: v.n })),
              ),
            ),
          )
        : null,
      h("p", { className: "hint" }, !total ? this.t("anMoonEmpty") : total < 20 || spread < 0.6 ? this.t("anMoonWeak") : this.t("anMoonNote")),
    );
  }

  _lessonsBox() {
    const reviews = this._data.events
      .filter((e) => e.kind === "review" && (e.keep || e.avoid))
      .sort((a, b) => b.done_on.localeCompare(a.done_on))
      .slice(0, 8);
    if (!reviews.length) return null;
    const line = (e, text) => h("div", { className: "sub", style: "white-space:normal" }, `${e.done_on.slice(0, 4)} · ${this._targetName(e)}: ${text}`);
    return h(
      "div",
      { className: "an-box an-lessons" },
      h("h3", {}, this.t("anLessons")),
      h("div", { className: "keep" }, h("strong", {}, this.t("keep")), reviews.filter((e) => e.keep).map((e) => line(e, e.keep))),
      h("div", { className: "avoid" }, h("strong", {}, this.t("avoid")), reviews.filter((e) => e.avoid).map((e) => line(e, e.avoid))),
    );
  }
}

export { AnalysisMethods };
