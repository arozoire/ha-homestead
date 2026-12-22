// The plan (plantings for a coming month), the list of every planned activity, periods of activities.
// Methods of the panel (see mixin in core.js).

const V = new URL(import.meta.url).search;
const {
  EVENT_ICONS,
  ZONE_ICONS,
  h,
  addDays,
  addMonths,
  today,
} = await import(`./core.js${V}`);

/** Weeks in a seed tray before planting out when the crop table does not say. */
const TRAY_WEEKS = 8;

class PlannerMethods {
  // ----- planned plantings: shown on the map and in the lists only when asked (per device) -----

  _showPlan() {
    if (this._showPlanValue === undefined) {
      try {
        this._showPlanValue = localStorage.getItem("homestead-show-plan") === "1";
      } catch {
        this._showPlanValue = false;
      }
    }
    return this._showPlanValue;
  }

  _setShowPlan(on) {
    this._showPlanValue = on;
    try {
      localStorage.setItem("homestead-show-plan", on ? "1" : "");
    } catch {
      // private mode: the choice is just not remembered
    }
    this._syncMap();
    this._render();
  }

  /** On the map and in the lists: active ones; planned, dead and removed ones when asked (the selected one always). */
  _visiblePlanting(p) {
    if (p.id === this._selected) return true;
    if (p.status === "planned") return this._showPlan();
    if (p.status && p.status !== "active") return this._showGone();
    return true;
  }

  _planned() {
    return this._data.plantings.filter((p) => p.status === "planned");
  }

  /** "🗓️ Plan (4)": the switch next to the map's tabs. */
  _planToggle() {
    const count = this._planned().length;
    if (!count) return null;
    const on = this._showPlan();
    return h(
      "button",
      { type: "button", className: `chip plan-toggle${on ? " on" : ""}`, "aria-pressed": on ? "true" : "false", onclick: () => this._setShowPlan(!on) },
      `🗓️ ${this.t("showPlan", { count })}`,
    );
  }

  _monthYear(iso) {
    return new Intl.DateTimeFormat(this._lang(), { month: "long", year: "numeric" }).format(new Date(`${iso.slice(0, 7)}-15T12:00:00`));
  }

  /** "🗓️ May 2027 · seed tray in March": what the plan says. */
  _planText(p) {
    if (!p.planned_on) return `🗓️ ${this.t("planned")}`;
    const parts = [`🗓️ ${this._monthYear(p.planned_on)}`];
    if (p.planned_start === "nursery" && p.planned_sow_on) parts.push(this.t("planTrayIn", { month: this._monthName(Number(p.planned_sow_on.slice(5, 7))) }));
    else if (p.planned_start === "direct") parts.push(this.t("ps_direct"));
    return parts.join(" · ");
  }

  /** Sowing month in a seed tray: the crop table's weeks indoors before the planting-out month. */
  _traySowMonth(species, plantedOn) {
    const weeks = this._crop(species)?.indoor_weeks;
    const span = weeks ? (weeks[0] + weeks[1]) / 2 : TRAY_WEEKS;
    return `${addMonths(plantedOn, -Math.max(1, Math.round(span / 4.35))).slice(0, 7)}-01`;
  }

  /** The form: in the ground now, or in the plan for a month (and how it starts). */
  _planFields(f, datesEl) {
    // Only new plantings and planned ones: an active one is ended or changed from its status.
    if (f.id && f.status !== "planned") return datesEl;
    const planned = f.status === "planned" || !!f.planned_on;
    const now = today();
    const first = f.planned_on || `${addMonths(now, 1).slice(0, 7)}-01`;
    const thisYear = Number(now.slice(0, 4));
    const year = Number(first.slice(0, 4));
    const months = h(
      "select",
      { name: "plan_month" },
      Array.from({ length: 12 }, (_, i) => h("option", { value: i + 1, selected: i + 1 === Number(first.slice(5, 7)) }, this._monthName(i + 1))),
    );
    const years = h(
      "select",
      { name: "plan_year" },
      [...new Set([thisYear, thisYear + 1, thisYear + 2, thisYear + 3, year])].sort().map((y) => h("option", { value: y, selected: y === year }, String(y))),
    );
    const start = f.planned_start || "bought";
    const sow = h("span", { className: "sub" });
    const radio = (value, label) =>
      h("label", { className: "plan-start" }, h("input", { type: "radio", name: "planned_start", value, checked: value === start }), h("span", {}, label));
    const plan = h(
      "div",
      { className: "plan-fields" },
      h("div", { className: "row" }, h("label", {}, this.t("planMonth"), months), h("label", {}, this.t("planYear"), years)),
      h("div", { className: "plan-starts" }, h("span", { className: "label" }, this.t("planStart")), radio("bought", `🪴 ${this.t("ps_bought")}`), radio("nursery", `🌱 ${this.t("ps_nursery")}`), sow, radio("direct", `🌰 ${this.t("ps_direct")}`)),
    );
    const stage = h(
      "div",
      { className: "segmented plan-stage" },
      ["now", "plan"].map((value) =>
        h(
          "label",
          {},
          h("input", { type: "radio", name: "stage", value, checked: (value === "plan") === planned }),
          h("span", {}, value === "plan" ? `🗓️ ${this.t("planned")}` : `● ${this.t("inGround")}`),
        ),
      ),
    );
    let wasPlan = null;
    const update = () => {
      const isPlan = stage.querySelector("input:checked")?.value === "plan";
      plan.hidden = !isPlan;
      datesEl.hidden = isPlan;
      plan.querySelectorAll("input, select").forEach((el) => (el.disabled = !isPlan));
      if (isPlan !== wasPlan) {
        wasPlan = isPlan;
        if (isPlan) datesEl.querySelectorAll("input, select").forEach((el) => (el.disabled = true));
        else {
          // Back to the dates: their own switch decides again which ones are in use.
          datesEl.querySelectorAll("select").forEach((el) => (el.disabled = false));
          datesEl.querySelector("select[name=origin]")?.dispatchEvent(new Event("change", { bubbles: true }));
        }
      }
      const form = stage.closest("form");
      const species = form?.elements.species?.value || f.species;
      const planted = `${years.value}-${String(months.value).padStart(2, "0")}-01`;
      sow.textContent = this.t("planTrayIn", { month: this._monthName(Number(this._traySowMonth(species, planted).slice(5, 7))) });
      sow.hidden = plan.querySelector("input[name=planned_start]:checked")?.value !== "nursery";
    };
    for (const el of [stage, plan]) el.addEventListener("change", update);
    setTimeout(update, 0);
    return h("div", { className: "plan-box" }, stage, plan, datesEl);
  }

  /** The plan part of what the form sends. */
  _planFromForm(values) {
    if (values.stage !== "plan") return null;
    const plannedOn = `${values.plan_year}-${String(values.plan_month).padStart(2, "0")}-01`;
    const start = values.planned_start || "bought";
    return {
      status: "planned",
      planned_on: plannedOn,
      planned_start: start,
      planned_sow_on: start === "nursery" ? this._traySowMonth(values.species, plannedOn) : null,
      sown_on: null,
      planted_on: null,
      origin: start === "bought" ? "planted" : "sown",
    };
  }

  // ----- starting a planned planting -----

  _planActions(p, compact = false) {
    const sowLabel = p.planned_start === "direct" ? `🌰 ${this.t("planSownToday")}` : `🌱 ${this.t("planSownToday")}`;
    return h(
      "div",
      { className: "actions plan-actions" },
      p.planned_start === "bought" || !p.planned_start
        ? null
        : h("button", { type: "button", className: "primary", onclick: () => (p.planned_start === "nursery" ? this._openStartSheet(p) : this._startPlanned(p, "sown")) }, sowLabel),
      h("button", { type: "button", className: p.planned_start === "bought" || !p.planned_start ? "primary" : "", onclick: () => this._startPlanned(p, "planted") }, `✔ ${this.t("planPlantedToday")}`),
      h("button", { type: "button", onclick: () => this._postponePlan(p) }, `↪ ${this.t("planPostpone")}`),
      compact ? null : h("button", { type: "button", "aria-label": this.t("planDrop"), title: this.t("planDrop"), onclick: () => this._dropPlan(p) }, "✕"),
    );
  }

  async _startPlanned(p, how, extra = {}) {
    const result = await this._call("start_planned", { id: p.id, how, ...extra });
    if (!result) return null;
    this._showMessage(`✓ ${this.t(how === "planted" ? "planStartedPlanted" : "planStartedSown", { name: p.name })}`);
    return result;
  }

  async _postponePlan(p) {
    const data = { id: p.id, planned_on: addMonths(p.planned_on || `${today().slice(0, 7)}-01`, 1) };
    if (p.planned_sow_on) data.planned_sow_on = addMonths(p.planned_sow_on, 1);
    if (await this._call("update_planting", data)) this._showMessage(`↪ ${this._monthYear(data.planned_on)}`);
  }

  async _dropPlan(p) {
    if (!confirm(this.t("planDropConfirm", { name: p.name }))) return;
    if (await this._call("delete_planting", { id: p.id })) {
      if (this._selected === p.id) this._close();
      this._showMessage(`✓ ${this.t("deleted", { name: p.name })}`);
    }
  }

  /** Sown in a seed tray today: which tray, how many seeds, which lot; its place in the garden is kept. */
  _openStartSheet(p) {
    const trays = this._data.zones.filter((z) => z.kind === "nursery");
    if (!trays.length) {
      this._showMessage(this.t("planNoTray"), true);
      return;
    }
    const lots = this._data.seeds.filter((lot) => !lot.finished && (!p.species || this._cropKey(lot.species) === this._cropKey(p.species)));
    const tray = h("select", { name: "zone_id" }, trays.map((z) => h("option", { value: z.id }, `${ZONE_ICONS.nursery || "🌱"} ${this._zonePath(z.id)}`)));
    const seeds = h("input", { name: "sown_count", type: "number", min: 1, step: 1, inputMode: "numeric", value: p.quantity * 2 });
    const lot = lots.length ? h("select", { name: "seed_lot_id" }, h("option", { value: "" }, "—"), lots.map((l) => h("option", { value: l.id }, `${this._seedName(l)}${l.year ? ` (${l.year})` : ""}`))) : null;
    const form = h(
      "form",
      { className: "sheet-form" },
      h("label", {}, this.t("planWhere"), tray),
      h("div", { className: "row" }, h("label", {}, this.t("planSeeds"), seeds), lot ? h("label", {}, this.t("seed_lot_id"), lot) : null),
      p.zone_id ? h("p", { className: "hint", style: "white-space:normal" }, `📍 ${this.t("planKeepsPlace", { zone: this._zone(p.zone_id)?.name || "" })}`) : null,
      h("button", { type: "submit", className: "primary" }, this.t("save")),
    );
    const close = this._sheet(`🌱 ${this.t("planSownToday")} · ${p.name}${p.quantity > 1 ? ` ×${p.quantity}` : ""}`, form);
    form.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const v = Object.fromEntries(new FormData(form));
      const extra = { zone_id: v.zone_id, sown_count: Number(v.sown_count) || null };
      if (v.seed_lot_id) extra.seed_lot_id = v.seed_lot_id;
      if (await this._startPlanned(p, "nursery", extra)) close();
    });
  }

  /** Diary: what the plan has for this month (and what was left from the months before). */
  _planMonthBox() {
    const month = `${today().slice(0, 7)}-01`;
    const due = (p) => {
      const sowFirst = p.planned_start === "nursery" && p.planned_sow_on;
      return (sowFirst ? p.planned_sow_on : p.planned_on) <= month;
    };
    const items = this._planned()
      .filter((p) => p.planned_on && due(p))
      .sort((a, b) => (a.planned_sow_on || a.planned_on).localeCompare(b.planned_sow_on || b.planned_on));
    if (!items.length) return null;
    return h(
      "div",
      { className: "home-card plan-month" },
      h("h3", {}, `🗓️ ${this.t("planThisMonth")}`),
      items.map((p) => {
        const zone = this._zone(p.zone_id);
        const tray = p.planned_start === "nursery";
        const what = tray ? this.t("planToSowTray", { zone: zone?.name || "—", month: this._monthName(Number(p.planned_on.slice(5, 7))) }) : p.planned_start === "direct" ? this.t("planToSowHere", { zone: zone?.name || "—" }) : this.t("planToPlant", { zone: zone?.name || "—" });
        const late = (tray ? p.planned_sow_on : p.planned_on) < month;
        return h(
          "div",
          { className: "plan-item" },
          h(
            "button",
            { type: "button", className: "link", onclick: () => this._select(p.id) },
            h("strong", {}, `${this._plantIcon(p)} ${p.name}${p.quantity > 1 ? ` ×${p.quantity}` : ""}`),
          ),
          h("div", { className: `sub${late ? " warn" : ""}` }, late ? `${what} · ${this.t("overdue")}` : what),
          this._planActions(p, true),
        );
      }),
    );
  }

  /** Zone page: the plan of this zone and its beds, month by month. */
  _zonePlanBox(zone) {
    const inside = new Set([zone.id, ...this._zoneDescendants(zone.id)]);
    const items = this._planned()
      .filter((p) => inside.has(p.zone_id) && p.planned_on)
      .sort((a, b) => a.planned_on.localeCompare(b.planned_on));
    if (!items.length) return null;
    const byMonth = new Map();
    for (const p of items) byMonth.set(p.planned_on, [...(byMonth.get(p.planned_on) || []), p]);
    return h(
      "div",
      { className: "zone-plan" },
      h("h3", {}, `🗓️ ${this.t("planOfZone")}`),
      [...byMonth].map(([month, plants]) =>
        h(
          "div",
          { className: "plan-row" },
          h("span", { className: "plan-when" }, this._monthYear(month)),
          h(
            "span",
            {},
            plants.flatMap((p, i) => [
              i ? " · " : "",
              h("button", { type: "button", className: "link", onclick: () => this._select(p.id) }, `${this._plantIcon(p)} ${p.name}${p.quantity > 1 ? ` ×${p.quantity}` : ""}`),
              p.planned_start === "nursery" && p.planned_sow_on ? h("span", { className: "sub" }, ` (${this.t("planTrayIn", { month: this._monthName(Number(p.planned_sow_on.slice(5, 7))) })})`) : null,
            ]),
          ),
        ),
      ),
      this._showPlan() ? null : h("button", { type: "button", className: "link", onclick: () => this._setShowPlan(true) }, `🗺️ ${this.t("planOnMap")}`),
    );
  }

  // ----- every planned activity, every year (Other → Activities) -----

  _taskFilter() {
    if (!this._taskFilterValue) this._taskFilterValue = { text: "", zone: "", kind: "", state: "open", plan: true };
    return this._taskFilterValue;
  }

  _renderTasks() {
    const f = this._taskFilter();
    const now = today();
    const picked = (this._tasksPicked ||= new Set());
    const zonesOf = (t) => [t.zone_id, ...(t.zone_ids || []), ...[t.planting_id, ...(t.planting_ids || [])].map((id) => this._planting(id)?.zone_id)].filter(Boolean);
    const inZone = (zoneId) => !f.zone || (zoneId && (zoneId === f.zone || this._zoneDescendants(f.zone).has(zoneId)));
    const text = f.text.trim().toLowerCase();
    const tasks = this._data.tasks
      .filter((t) => (f.state === "open" ? !t.done_on : f.state === "done" ? !!t.done_on : true))
      .filter((t) => !f.kind || t.kind === f.kind)
      .filter((t) => !f.zone || zonesOf(t).some(inZone))
      .filter((t) => !text || this._taskLabel(t).toLowerCase().includes(text));
    const plan = f.plan && f.state !== "done" && (!f.kind || f.kind === "sowing")
      ? this._planned().filter((p) => p.planned_on && inZone(p.zone_id) && (!text || p.name.toLowerCase().includes(text)))
      : [];
    const rows = [
      ...tasks.map((t) => ({ day: t.due_on, task: t })),
      ...plan.map((p) => ({ day: p.planned_start === "nursery" && p.planned_sow_on ? p.planned_sow_on : p.planned_on, plant: p })),
    ].sort((a, b) => (f.state === "done" ? b.day.localeCompare(a.day) : a.day.localeCompare(b.day)));
    const monthName = new Intl.DateTimeFormat(this._lang(), { month: "long", year: "numeric" });
    const groups = new Map();
    for (const row of rows) {
      const late = row.task && !row.task.done_on && (row.task.due_until || row.task.due_on) < now;
      const key = late ? "late" : row.day.slice(0, 7);
      groups.set(key, [...(groups.get(key) || []), row]);
    }
    const order = [...groups.keys()].sort((a, b) => (a === "late" ? -1 : b === "late" ? 1 : 0));
    const kinds = [...new Set(this._data.tasks.map((t) => t.kind))].sort((a, b) => this.t(`ev_${a}`).localeCompare(this.t(`ev_${b}`)));
    const set = (key, value) => {
      f[key] = value;
      this._render();
    };
    const search = h("input", { type: "search", placeholder: `🔍 ${this.t("search")}`, value: f.text, "aria-label": this.t("search") });
    search.addEventListener("change", () => set("text", search.value));
    const state = h(
      "div",
      { className: "segmented" },
      ["open", "done", "all"].map((s) => h("button", { type: "button", className: f.state === s ? "active" : "", onclick: () => set("state", s) }, this.t(`tasksState_${s}`))),
    );
    const filters = h(
      "div",
      { className: "seed-filters task-filters" },
      search,
      h("select", { "aria-label": this.t("zone_id"), onchange: (ev) => set("zone", ev.target.value) }, h("option", { value: "" }, this.t("allZones")), this._zoneOptions().slice(1).map(([id, name]) => h("option", { value: id, selected: id === f.zone }, name))),
      h("select", { "aria-label": this.t("kind"), onchange: (ev) => set("kind", ev.target.value) }, h("option", { value: "" }, this.t("allKinds")), kinds.map((k) => h("option", { value: k, selected: k === f.kind }, `${EVENT_ICONS[k] || "📝"} ${this.t(`ev_${k}`)}`))),
      state,
      this._planned().length ? h("label", { className: "check" }, h("input", { type: "checkbox", checked: f.plan, onchange: (ev) => set("plan", ev.target.checked) }), `🗓️ ${this.t("tasksWithPlan")}`) : null,
    );
    const pickedTasks = [...picked].map((id) => this._data.tasks.find((t) => t.id === id)).filter(Boolean);
    const bulk = pickedTasks.length
      ? h(
          "div",
          { className: "bulk-bar" },
          h("strong", {}, this.t("tasksPicked", { count: pickedTasks.length })),
          h("button", { type: "button", onclick: () => this._moveTasks(pickedTasks) }, `↪ ${this.t("tasksMove")}`),
          h("button", { type: "button", onclick: () => this._tasksDone(pickedTasks) }, `✔ ${this.t("tasksDone")}`),
          h("button", { type: "button", className: "danger", onclick: () => this._deleteTasks(pickedTasks) }, `🗑️ ${this.t("delete")}`),
          h("button", { type: "button", onclick: () => (picked.clear(), this._render()) }, "✕"),
        )
      : null;
    const taskRow = (t) => {
      const late = !t.done_on && (t.due_until || t.due_on) < now;
      const box = h("input", { type: "checkbox", checked: picked.has(t.id), "aria-label": this._taskLabel(t) });
      box.addEventListener("change", () => (box.checked ? picked.add(t.id) : picked.delete(t.id), this._render()));
      return h(
        "div",
        { className: `task-row${picked.has(t.id) ? " picked" : ""}${t.done_on ? " done" : ""}` },
        t.done_on ? h("span", {}, "✔") : box,
        h(
          "button",
          { type: "button", className: "task-main", onclick: () => this._openTask(t) },
          h("span", { className: "task-title" }, `${EVENT_ICONS[t.kind] || "📝"} ${t.title || this.t(`ev_${t.kind}`)}`),
          h("span", { className: "sub" }, [this._isList(t) ? this._listNames(t) : this._targetName(t), t.yearly ? `↻ ${this.t("yearly")}` : null].filter(Boolean).join(" · ")),
        ),
        h("span", { className: `task-when${late ? " warn" : ""}` }, this._periodText(t)),
        t.done_on ? h("span") : h("button", { type: "button", className: "tick", title: this.t("done"), "aria-label": this.t("done"), onclick: () => this._completeFromTask(t) }, "✔"),
      );
    };
    const planRow = (p) =>
      h(
        "div",
        { className: "task-row" },
        h("span", {}, "🗓️"),
        h(
          "button",
          { type: "button", className: "task-main", onclick: () => this._select(p.id) },
          h("span", { className: "task-title" }, `${p.planned_start === "nursery" ? "🌱" : p.planned_start === "direct" ? "🌰" : "↪️"} ${this._plantIcon(p)} ${p.name}${p.quantity > 1 ? ` ×${p.quantity}` : ""}`),
          h("span", { className: "sub" }, [this._zone(p.zone_id)?.name, this._planText(p)].filter(Boolean).join(" · ")),
        ),
        h("span", { className: "task-when" }, this._monthName(Number((p.planned_start === "nursery" && p.planned_sow_on ? p.planned_sow_on : p.planned_on).slice(5, 7)))),
        h("span"),
      );
    return [
      h(
        "div",
        { className: "home-head" },
        h("h2", {}, `📋 ${this.t("tasksTitle")}`),
        h("span", { className: "sub" }, this._plural("calTask", tasks.length)),
        h("button", { type: "button", className: "primary", onclick: () => this._openTask({ kind: "note", due_on: now }) }, this.t("addTask")),
      ),
      filters,
      bulk,
      rows.length
        ? h(
            "div",
            { className: "task-list" },
            order.flatMap((key) => [
              h("div", { className: `task-month${key === "late" ? " warn" : ""}` }, key === "late" ? this.t("overdue") : monthName.format(new Date(`${key}-15T12:00:00`))),
              ...groups.get(key).map((row) => (row.task ? taskRow(row.task) : planRow(row.plant))),
            ]),
          )
        : h("p", { className: "hint" }, this.t("tasksNone")),
    ];
  }

  /** "3 – 31 Mar 2027" or "12 Dec 2026". */
  _periodText(t) {
    return t.due_until ? `${this._date(t.due_on, false)} – ${this._date(t.due_until)}` : this._date(t.due_on);
  }

  async _moveTasks(tasks) {
    const day = prompt(this.t("tasksMoveTo"), addDays(today(), 7));
    if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return;
    for (const t of tasks) {
      const data = { id: t.id, due_on: day };
      if (t.due_until) data.due_until = addDays(day, Math.round((Date.parse(t.due_until) - Date.parse(t.due_on)) / 86400000));
      await this._call("update_task", data);
    }
    this._tasksPicked.clear();
    this._showMessage(`✓ ${this.t("tasksMoved", { count: tasks.length })}`);
  }

  async _tasksDone(tasks) {
    for (const t of tasks) await this._call("complete_task", { id: t.id });
    this._tasksPicked.clear();
    this._showMessage(`✓ ${this.t("tasksMarkedDone", { count: tasks.length })}`);
  }

  async _deleteTasks(tasks) {
    if (!confirm(this.t("tasksDeleteConfirm", { count: tasks.length }))) return;
    for (const t of tasks) await this._call("delete_task", { id: t.id });
    this._tasksPicked.clear();
    this._render();
  }

  // ----- one activity for several plants and zones, with its product (activity form) -----

  /** "＋ More plants or zones": ticks grouped by zone; a list activity shows its whole list here. */
  _taskTargetsField(f) {
    const list = this._isList(f);
    const chosen = new Set(list ? [...(f.zone_ids || []).map((id) => `z:${id}`), ...(f.planting_ids || []).map((id) => `p:${id}`)] : []);
    const box = (value, label) =>
      h("label", { className: "check target-pick" }, h("input", { type: "checkbox", name: "more_targets", value, checked: chosen.has(value) }), label);
    const zones = this._zoneOptions().slice(1);
    const plantsIn = (zoneId) =>
      this._data.plantings
        .filter((p) => (p.status === "active" || chosen.has(`p:${p.id}`)) && (p.zone_id || "") === zoneId)
        .sort((a, b) => a.name.localeCompare(b.name));
    const loose = plantsIn("");
    const groups = [
      ...zones.map(([id, name]) => h("div", { className: "target-group" }, box(`z:${id}`, h("strong", {}, `${ZONE_ICONS[this._zone(id)?.kind] || "📍"} ${name}`)), plantsIn(id).map((p) => box(`p:${p.id}`, `${this._plantIcon(p)} ${p.name}`)))),
      loose.length ? h("div", { className: "target-group" }, loose.map((p) => box(`p:${p.id}`, `${this._plantIcon(p)} ${p.name}`))) : null,
    ];
    return h(
      "details",
      { className: "target-more", open: list },
      h("summary", {}, list ? `${this.t("taskTargets")} (${chosen.size})` : `＋ ${this.t("taskMoreTargets")}`),
      h("p", { className: "hint", style: "white-space:normal" }, this.t("taskMoreHint")),
      groups,
    );
  }

  /** Where the activity applies: one plant or zone, or a list of them. */
  _taskTargetsFromForm(form, v) {
    const picked = [...new Set([v.target, ...new FormData(form).getAll("more_targets")].filter(Boolean))];
    if (picked.length <= 1 && !this._isList(this._taskForm)) {
      const [type, id] = (picked[0] || ":").split(":");
      return { planting_id: type === "p" ? id : null, zone_id: type === "z" ? id : null };
    }
    return {
      planting_ids: picked.filter((x) => x.startsWith("p:")).map((x) => x.slice(2)),
      zone_ids: picked.filter((x) => x.startsWith("z:")).map((x) => x.slice(2)),
    };
  }

  /** Treatment and feeding: the product (from the catalogue or typed) and its dose. */
  _taskProductFields(f) {
    const name = h("input", { name: "product", value: f.product ?? "" });
    const dose = h("input", { name: "dose", value: f.dose ?? "", placeholder: "30 g / 10 L" });
    const pick = h("select", { name: "product_id" });
    const box = h(
      "div",
      { className: "task-product" },
      h("label", {}, this.t("productFromList"), pick),
      h("div", { className: "row" }, h("label", {}, this.t("product"), name), h("label", {}, this.t("dose"), dose)),
    );
    const update = (kind) => {
      const wanted = kind === "fertilizing" ? "fertilizer" : "treatment";
      const list = this._data.products.filter((p) => p.kind === wanted || p.id === f.product_id);
      const current = pick.value || f.product_id;
      pick.replaceChildren(h("option", { value: "" }, "—"), ...list.map((p) => h("option", { value: p.id, selected: p.id === current }, p.name)));
      pick.closest("label").hidden = !list.length;
      box.hidden = !["fertilizing", "treatment"].includes(kind);
      box.querySelectorAll("input, select").forEach((el) => (el.disabled = box.hidden));
    };
    pick.addEventListener("change", () => {
      const p = this._product(pick.value);
      if (!p) return;
      name.value = p.name;
      if (!dose.value && p.dose) dose.value = p.dose;
    });
    box.update = update;
    update(f.kind);
    return box;
  }

  /** ✔ Done from the activity form: one diary entry (filled in) or, for a list, all of it today. */
  async _taskDoneNow() {
    const t = this._data.tasks.find((x) => x.id === this._taskForm.id);
    if (!t) return;
    if (this._isList(t)) {
      if (await this._call("complete_task", { id: t.id })) this._taskDone(t.title || this.t(`ev_${t.kind}`), "taskMarkedDone");
      return;
    }
    this._taskBack = null;
    this._taskForm = null;
    this._completeFromTask(t);
  }

  // ----- a day, a period or a whole month (activity form) -----

  _periodFields(f) {
    const monthStart = f.due_on?.slice(8) === "01";
    const lastDay = f.due_until && addDays(addMonths(`${f.due_on.slice(0, 7)}-01`, 1), -1) === f.due_until;
    let mode = f.due_until ? (monthStart && lastDay ? "month" : "period") : "day";
    const day = this._field(f, "due_on", { type: "date", required: true });
    const until = this._field(f, "due_until", { type: "date" });
    const month = h("label", {}, this.t("periodMonth"), h("input", { type: "month", name: "due_month", value: (f.due_on || today()).slice(0, 7) }));
    const row = h("div", { className: "row" });
    const draw = () => {
      row.replaceChildren(...(mode === "month" ? [month] : mode === "period" ? [day, until] : [day]));
      seg.querySelectorAll("button").forEach((b) => b.classList.toggle("active", b.dataset.mode === mode));
    };
    const seg = h(
      "div",
      { className: "segmented period-kind" },
      ["day", "period", "month"].map((m) => h("button", { type: "button", "data-mode": m, onclick: () => ((mode = m), draw()) }, this.t({ day: "periodDay", period: "periodSpan", month: "periodWholeMonth" }[m]))),
    );
    draw();
    return h("div", { className: "period-box" }, seg, row);
  }

  /** due_on and due_until from the form (a whole month: its first and last day). */
  _periodFromForm(v) {
    if (v.due_month) {
      const first = `${v.due_month}-01`;
      return { due_on: first, due_until: addDays(addMonths(first, 1), -1) };
    }
    return { due_on: v.due_on, due_until: v.due_until && v.due_until > v.due_on ? v.due_until : null };
  }
}

export { PlannerMethods };
