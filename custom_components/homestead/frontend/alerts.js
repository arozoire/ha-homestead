// Alerts on the map: which plants and zones need something now, from what is already computed (weather alerts,
// late activities, water balance). Urgent ones blink (frost or cold today or tomorrow, heat over a crop's limit,
// a cold shelter); late work and water keep a still, coloured border. And "skip": not this year, or not this time.
// Methods of the panel (see mixin in core.js).

import * as L from "./vendor/leaflet.js";

const V = new URL(import.meta.url).search;
const {
  EVENT_ICONS,
  h,
  addDays,
  daysBetween,
  today,
  deg,
} = await import(`./core.js${V}`);

const LEVELS = {
  cold: { rank: 4, badge: "❄️", blink: true },
  heat: { rank: 3, badge: "🔥", blink: true },
  late: { rank: 2, badge: "⏰", blink: false },
  water: { rank: 1, badge: "💧", blink: false },
};
const LATE_DAYS = 30; // later than this the border goes off by itself: the activity stays in the list
// The night's minimum and the day's maximum are over by then: only tomorrow counts.
const NIGHT_OVER = 10;
const DAY_OVER = 20;

class AlertMethods {
  /** {plantings: Map(id → alerts), zones: Map(id → alerts)}, the most serious first. */
  _mapAlerts() {
    const out = { plantings: new Map(), zones: new Map() };
    const add = (where, id, level, text, task = null) => {
      const list = out[where].get(id) || [];
      if (!list.some((a) => a.text === text)) list.push({ level, ...LEVELS[level], text, task });
      out[where].set(id, list.sort((a, b) => b.rank - a.rank));
    };
    const now = today();
    for (const alert of this._outlook?.alerts || []) {
      if (alert.kind === "shelter_cold") {
        if (alert.end >= now) add("zones", alert.zone_id, "cold", this.t("al_shelter_cold", { value: deg(alert.value) }));
        continue;
      }
      const cold = ["frost", "cold"].includes(alert.kind);
      const days = this._alertDays(alert, cold, now);
      if (!days.length) continue;
      for (const [id, limit] of Object.entries(alert.limits || {})) {
        const hit = days.filter((d) => (cold ? d.value < limit : d.value >= limit));
        if (!hit.length) continue;
        const worst = hit.reduce((a, b) => ((cold ? b.value < a.value : b.value > a.value) ? b : a));
        const what = this.t(cold ? (worst.value <= 0 ? "al_frost" : "al_cold") : "al_heat_stress", { when: this._date(worst.date, false), value: deg(worst.value) });
        add("plantings", id, cold ? "cold" : "heat", `${what} · ${this.t(cold ? "limitCold" : "limitHeat", { value: deg(limit) })}`);
      }
    }
    for (const t of this._data.tasks) {
      if (!this._taskLate(t, now) || daysBetween(t.due_until || t.due_on, now) > LATE_DAYS) continue;
      const text = `${EVENT_ICONS[t.kind] || "📝"} ${t.title || this.t(`ev_${t.kind}`)} · ${this.t("overdue")} · ${this._taskWhen(t)}`;
      const left = this._isList(t) ? this._listItems(t).filter((id) => !(t.done_ids || []).includes(id)) : [t.planting_id || t.zone_id];
      for (const id of left) {
        if (this._zone(id)) add("zones", id, "late", text, t);
        else if (this._planting(id)?.status === "active") add("plantings", id, "late", text, t);
      }
    }
    const water = this._outlook?.water || {};
    for (const [id, b] of Object.entries({ ...water.zones, ...water.beds }))
      if (b.verdict === "water" && this._zone(id)) add("zones", id, "water", `💧 ${this.t("noticeWater")}`);
    return out;
  }

  /** Today and tomorrow inside the alert, with the minimum (corrected like the alert) or the maximum. */
  _alertDays(alert, cold, now) {
    const from = new Date().getHours() < (cold ? NIGHT_OVER : DAY_OVER) ? now : addDays(now, 1);
    const until = addDays(now, 1);
    const correction = (cold && this._outlook.trust?.correction) || 0;
    return (this._outlook.forecast || [])
      .filter((d) => d.date >= from && d.date <= until && d.date >= alert.start && d.date <= alert.end && d[cold ? "t_min" : "t_max"] != null)
      .map((d) => ({ date: d.date, value: cold ? d.t_min + correction : d.t_max }));
  }

  /** The ring and the small icon over a marker of the map. */
  _alertRing(alert) {
    return alert ? `<span class="hs-ring hs-${alert.level}${alert.blink ? " hs-blink" : ""}"></span><span class="hs-badge">${alert.badge}</span>` : "";
  }

  /** The border of a zone in its colour and, over it, a label with its name. */
  _markZone(polygon, zone, alert, selected) {
    const path = polygon.getElement();
    if (path) {
      for (const level of Object.keys(LEVELS)) path.classList.toggle(`hs-${level}`, !selected && alert?.level === level);
      path.classList.toggle("hs-blink", !selected && !!alert?.blink);
    }
    if (!alert) return;
    const bounds = polygon.getBounds();
    const icon = L.divIcon({ className: "hs-zone-label", html: h("span", {}, `${alert.badge} ${zone.name}`), iconSize: [0, 0] });
    L.marker([bounds.getNorth(), bounds.getCenter().lng], { icon, interactive: false, keyboard: false }).addTo(this._alertLayer);
  }

  /** Under a name in the lists: the most serious reason. */
  _alertLine(alert) {
    return alert ? h("div", { className: `sub hs-text hs-${alert.level}` }, alert.text) : null;
  }

  /** First thing on the page of a plant or a zone: why its border is coloured (late work can be skipped here). */
  _alertCards(where, id) {
    const alerts = this._mapAlerts()[where].get(id) || [];
    if (!alerts.length) return null;
    return h(
      "div",
      { className: "hs-cards" },
      alerts.map((a) =>
        h(
          "div",
          { className: `hs-card hs-${a.level}` },
          a.task ? h("button", { type: "button", className: "task-main", onclick: () => this._openTask(a.task, where === "plantings" ? { planting_id: id } : null) }, a.text) : h("span", {}, a.text),
          a.task && a.task.kind !== "photo" ? this._skipButton(a.task, this._isList(a.task) ? id : null) : null,
        ),
      ),
    );
  }

  /** The same, kept up to date while the page stays open (its form is not drawn again). */
  _alertCardsBox(where, id) {
    this._alertCardsEl = h("div", {});
    this._alertCardsOf = [where, id];
    this._refreshAlertCards();
    return this._alertCardsEl;
  }

  _refreshAlertCards() {
    if (this._alertCardsOf) this._alertCardsEl.replaceChildren(...[this._alertCards(...this._alertCardsOf)].filter(Boolean));
  }

  /** Zones with an alert, over the list of plants. */
  _zoneAlertRows() {
    return [...this._mapAlerts().zones]
      .map(([id, [alert]]) => ({ zone: this._zone(id), alert }))
      .filter((x) => x.zone)
      .sort((a, b) => b.alert.rank - a.alert.rank || a.zone.name.localeCompare(b.zone.name))
      .map(({ zone, alert }) =>
        h(
          "li",
          { onclick: () => this._selectZone(zone.id) },
          h("span", { className: "swatch" }),
          h("div", { className: "main" }, h("div", {}, zone.name), this._alertLine(alert)),
        ),
      );
  }

  // ----- skip -----

  _skipLabel(t) {
    return this.t(t.yearly ? "skipYear" : "skipOnce");
  }

  /** ⏭ for the whole activity, or for one plant or zone of a list. */
  _skipButton(t, item = null, short = false) {
    const label = this._skipLabel(t);
    return h(
      "button",
      { type: "button", className: `skip${short ? " short" : ""}`, title: label, "aria-label": item ? `${label}: ${this._itemName(item)}` : label, onclick: () => this._skipTask(t, item) },
      short ? "⏭" : `⏭ ${label}`,
    );
  }

  async _skipTask(t, item = null) {
    const left = this._listItems(t).filter((id) => !(t.done_ids || []).includes(id));
    // The last one of a list is the whole activity.
    const one = item && left.length > 1;
    const name = t.title || this.t(`ev_${t.kind}`);
    const question = one
      ? this.t(t.yearly ? "skipItemYear" : "skipItemOnce", { item: this._itemName(item) })
      : this.t(t.yearly ? "skipConfirmYear" : t.repeat_weeks ? "skipConfirmRepeat" : "skipConfirmOnce", { name, weeks: t.repeat_weeks });
    if (!confirm(question)) return false;
    const reply = await this._call("skip_task", one ? { id: t.id, items: [item] } : { id: t.id });
    if (!reply) return false;
    if (this._taskForm) this._taskDone();
    const next = reply.next;
    const what = one ? this._itemName(item) : name;
    this._showMessage(`✓ ${next ? this.t("skipDoneNext", { name: what, date: this._date(next) }) : this.t("skipDone", { name: what })}`);
    return true;
  }
}

export { AlertMethods };
