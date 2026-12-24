// After a storm: "any damage?" in the Diary, the page to answer it, the list of storms with its settings
// (More → Storms and damage), and hail for the analysis.
// Methods of the panel (see mixin in core.js).

const V = new URL(import.meta.url).search;
const {
  UNITS,
  ZONE_ICONS,
  PHOTO_MAX_PX,
  h,
  addDays,
  daysBetween,
  today,
  shrinkImage,
} = await import(`./core.js${V}`);

const HAIL = ["none", "light", "heavy"];
const LEVELS = ["none", "light", "heavy"];
const CHECKS = { house: "🏠", car: "🚗", solar: "☀️" };
// Zones a storm cannot damage, or without anything to note.
const SHELTERED = ["indoor", "compost"];
const ASK_DAYS = 14; // after that the question leaves the Diary (the storm stays in its list)
const ASK_AFTER_MS = 30 * 60000;
const OPEN_ALL = 8; // plants: up to here the list starts open
const STORM_ROWS = 20;
const GUST_KMH = 70;
const KMH_PER_MPH = 1.609344;

class StormMethods {
  _stormOf(id) {
    return (id && (this._data.storms || []).find((s) => s.id === id && !s.hidden)) || null;
  }

  _stormEvents(id) {
    return id ? this._data.events.filter((e) => e.storm_id === id) : [];
  }

  _speed(kmh) {
    return UNITS.imperial ? `${Math.round(kmh / KMH_PER_MPH)} mph` : `${Math.round(kmh)} km/h`;
  }

  _stormWhen(s) {
    const time = s.started_at ? new Date(s.started_at).toLocaleTimeString(this._lang(), { hour: "2-digit", minute: "2-digit" }) : null;
    return [this._date(s.day, s.day.slice(0, 4) !== today().slice(0, 4)), time].filter(Boolean).join(", ");
  }

  /** What is known about it: radar, gust, or only a guess. */
  _stormFacts(s) {
    return [
      s.probability != null ? this.t("stormRadar", { value: s.probability }) : null,
      s.gust_kmh ? this.t("stormGust", { value: this._speed(s.gust_kmh) }) : null,
      s.source === "open_meteo" ? this.t("stormGuess") : null,
    ]
      .filter(Boolean)
      .join(" · ");
  }

  // ----- the question -----

  /** Storms over and not answered, latest first. */
  _stormsOpen() {
    const oldest = addDays(today(), -ASK_DAYS);
    return (this._data.storms || [])
      .filter((s) => !s.hidden && !s.answered_at && s.day >= oldest && (!s.ended_at || Date.now() - Date.parse(s.ended_at) >= ASK_AFTER_MS))
      .sort((a, b) => (b.started_at || b.day).localeCompare(a.started_at || a.day));
  }

  _stormQuestion(s) {
    const key = s.kind === "wind" ? "stormAskWind" : s.source === "open_meteo" ? "stormAskGuess" : "stormAskHail";
    return this.t(key, { when: this._stormWhen(s), gust: s.gust_kmh ? this._speed(s.gust_kmh) : "" });
  }

  _stormAskBox() {
    const [s, ...more] = this._stormsOpen();
    if (!s) return null;
    // A guess may be wrong: "no hail" answers it. Otherwise the storm is known, only the damage is not.
    const none = async () => {
      const data = s.source === "open_meteo" ? { id: s.id, hail: "none" } : { id: s.id };
      if (await this._call("answer_storm", data)) this._showMessage(`✓ ${this.t("saved", { name: this.t("stormTitle") })}`);
    };
    return h(
      "div",
      { className: "home-card storm-ask" },
      h("h3", {}, `${s.kind === "wind" ? "💨" : "🧊"} ${this._stormQuestion(s)}`),
      this._stormFacts(s) ? h("p", { className: "hint", style: "white-space:normal" }, this._stormFacts(s)) : null,
      h(
        "div",
        { className: "actions" },
        h("button", { type: "button", className: "primary", onclick: () => this._openStorm(s.id) }, this.t("stormAnswer")),
        h("button", { type: "button", onclick: none }, this.t(s.source === "open_meteo" ? "stormNoHail" : "stormNoDamage")),
      ),
      more.length ? h("button", { type: "button", className: "link", onclick: () => this._setTab("storms") }, this._plural("stormMore", more.length)) : null,
    );
  }

  // ----- the page of one storm -----

  /** Without an id: hail reported by the user (today's storm, when one is waiting for an answer). */
  _openStorm(id = null, back = null) {
    const storm = this._stormOf(id) || (id ? null : this._stormsOpen().find((s) => s.day === today())) || null;
    if (id && !storm) return this._setTab("storms");
    this._clearSelection();
    this._eventBack = back;
    this._showMessage("");
    if (this._tab !== "storms") this._tab = "diary";
    const form = { storm, day: storm?.day || today(), hail: storm?.hail ?? (storm?.kind === "wind" ? "none" : null), levels: {}, notes: storm?.notes || "", files: new Map(), open: new Set() };
    for (const e of this._stormEvents(storm?.id)) form.levels[e.planting_id ? `p:${e.planting_id}` : `z:${e.zone_id}`] = e.damage || "light";
    for (const [key, level] of Object.entries(storm?.other || {})) form.levels[`o:${key}`] = level;
    // Open where something is damaged; everything in a small garden.
    const plants = this._stormPlants();
    const openUp = (zoneId) => {
      for (let z = this._zone(zoneId), guard = 0; z && guard < 20; z = this._zone(z.parent_id), guard++) form.open.add(z.id);
    };
    for (const p of plants) if (plants.length <= OPEN_ALL || form.levels[`p:${p.id}`]) openUp(p.zone_id);
    for (const z of this._data.zones) if (form.levels[`z:${z.id}`]) openUp(z.parent_id);
    this._stormForm = form;
    this._syncMap();
    this._render();
    this._aside.scrollTop = 0;
  }

  _leaveStorm(message = "") {
    if (message) return this._eventDone(message);
    const back = this._eventBack;
    this._eventBack = null;
    if (back?.week) this._setTab("week");
    else if (back?.planting_id) this._select(back.planting_id);
    else if (back?.zone_id) this._selectZone(back.zone_id);
    else this._close();
  }

  _stormPlants() {
    return this._data.plantings.filter((p) => p.status === "active" && !this._isIndoor(p));
  }

  _stormZones(parent = null) {
    const inside = (z) => (parent ? z.parent_id === parent : !z.parent_id || !this._zone(z.parent_id));
    return this._data.zones.filter((z) => inside(z) && !SHELTERED.includes(z.kind) && this._zoneKindOn(z.kind)).sort((a, b) => a.name.localeCompare(b.name));
  }

  _stormPhotos(key) {
    const f = this._stormForm;
    const id = key.slice(2);
    if (key.startsWith("o:")) return this._data.photos.filter((p) => f.storm && p.storm_id === f.storm.id && p.caption === id);
    const event = this._stormEvents(f.storm?.id).find((e) => (key.startsWith("p:") ? e.planting_id === id : e.zone_id === id && !e.planting_id));
    return event ? this._data.photos.filter((p) => p.event_id === event.id) : [];
  }

  /** One thing that may be damaged: a tap goes none → light → heavy; a damaged one takes photos. */
  _stormRow(key, icon, name, sub, { depth = 0, toggle = null } = {}) {
    const f = this._stormForm;
    const level = f.levels[key] || "none";
    const next = () => {
      f.levels[key] = LEVELS[(LEVELS.indexOf(level) + 1) % LEVELS.length];
      if (f.levels[key] === "none") delete f.levels[key];
      this._render();
      this._content.querySelector(`[data-storm="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
    };
    const input = h("input", {
      type: "file",
      accept: "image/*",
      multiple: true,
      hidden: true,
      onchange: () => {
        f.files.set(key, [...(f.files.get(key) || []), ...input.files]);
        this._render();
      },
    });
    const count = level === "none" ? 0 : this._stormPhotos(key).length + (f.files.get(key)?.length || 0);
    const photo = this.t("stormPhoto", { name });
    return h(
      "div",
      { className: "storm-row", style: depth ? `padding-left:${depth * 16}px` : "" },
      toggle
        ? h("button", { type: "button", className: "storm-toggle", "aria-expanded": String(toggle.open), "aria-label": this.t("stormInside", { name }), onclick: toggle.run }, toggle.open ? "▾" : "▸")
        : h("span", { className: "storm-toggle" }),
      h(
        "button",
        { type: "button", className: "storm-item", "data-storm": key, onclick: next },
        h("span", { className: "main" }, h("strong", {}, `${icon} ${name}`), sub ? h("span", { className: "sub" }, sub) : null),
        h("span", { className: `storm-level ${level}` }, this.t(`dmg_${level}`)),
      ),
      level === "none" ? null : h("button", { type: "button", className: "storm-photo", "aria-label": photo, title: photo, onclick: () => input.click() }, count ? `📷 ${count}` : "📷"),
      input,
    );
  }

  _stormZoneRows(zone, depth = 0) {
    const f = this._stormForm;
    const zones = this._stormZones(zone.id);
    const plants = this._stormPlants()
      .filter((p) => p.zone_id === zone.id)
      .sort((a, b) => a.name.localeCompare(b.name));
    const open = f.open.has(zone.id);
    const run = () => {
      if (open) f.open.delete(zone.id);
      else f.open.add(zone.id);
      this._render();
    };
    const count = this._stormPlants().filter((p) => this._inZone(p, zone.id)).length;
    const sub = zone.kind === "woodland" ? this.t("stormTrees") : count ? this._plural("homePlants", count) : zone.kind ? this.t(zone.kind) : null;
    return [
      this._stormRow(`z:${zone.id}`, ZONE_ICONS[zone.kind] || "📍", zone.name, sub, { depth, toggle: zones.length || plants.length ? { open, run } : null }),
      ...(open ? [...plants.map((p) => this._stormPlantRow(p, depth + 1)), ...zones.flatMap((z) => this._stormZoneRows(z, depth + 1))] : []),
    ];
  }

  _stormPlantRow(p, depth) {
    return this._stormRow(`p:${p.id}`, this._plantIcon(p), p.name, p.quantity > 1 ? `×${p.quantity}` : null, { depth });
  }

  _renderStorm() {
    const f = this._stormForm;
    const s = f.storm;
    const manual = !s || s.source === "manual";
    const loose = this._stormPlants().filter((p) => !this._zone(p.zone_id));
    const checks = Object.keys(CHECKS).filter((c) => (this._data.settings?.storm_checks || []).includes(c) || f.levels[`o:${c}`]);
    const rows = [...this._stormZones().flatMap((z) => this._stormZoneRows(z)), ...loose.map((p) => this._stormPlantRow(p, 0))];
    const photos = Object.keys(f.levels).flatMap((key) => this._stormPhotos(key));
    const damaged = Object.keys(f.levels).length > 0;
    return [
      h("h2", {}, `🌩️ ${this.t("stormTitle")}`),
      manual
        ? h("label", {}, this.t("stormDay"), h("input", { type: "date", value: f.day, max: today(), onchange: (ev) => (f.day = ev.target.value || f.day) }))
        : h("div", { className: "storm-head" }, h("strong", {}, `${s.kind === "wind" ? "💨" : "🧊"} ${this._stormWhen(s)}`), h("span", {}, this._stormFacts(s))),
      h(
        "div",
        { className: "home-card storm-card" },
        h("h3", {}, this.t("stormHailAsk")),
        h("div", { className: "storm-hail" }, HAIL.map((v) => h("button", { type: "button", className: f.hail === v ? "active" : "", "aria-pressed": String(f.hail === v), onclick: () => ((f.hail = v), this._render()) }, this.t(`hail_${v}`)))),
      ),
      h(
        "div",
        { className: "home-card storm-card" },
        h("div", { className: "cal-head" }, h("h3", {}, this.t("stormWhat")), h("span", { className: "sub" }, this.t("stormTap"))),
        rows.length ? rows : h("p", { className: "hint" }, this.t("stormNoZones")),
      ),
      checks.length ? h("div", { className: "home-card storm-card" }, h("h3", {}, this.t("stormOther")), checks.map((c) => this._stormRow(`o:${c}`, CHECKS[c], this.t(`chk_${c}`), null))) : null,
      photos.length
        ? h(
            "div",
            { className: "photos" },
            photos.map((photo) => {
              const img = h("img", { alt: this._date(photo.taken_on), loading: "lazy" });
              this._showProgressive(img, photo, { full: false });
              return h("button", { type: "button", className: "thumb", onclick: () => this._showPhoto(photo, img) }, img);
            }),
          )
        : null,
      h("label", {}, this.t("notes"), h("textarea", { rows: 2, value: f.notes, oninput: (ev) => (f.notes = ev.target.value) })),
      h(
        "div",
        { className: "row" },
        h("button", { type: "button", className: "primary", disabled: !!f.saving, onclick: () => this._saveStorm() }, this.t(damaged || s?.answered_at ? "stormSave" : "stormNoDamage")),
        h("button", { type: "button", onclick: () => this._leaveStorm() }, this.t("cancel")),
      ),
      s ? h("div", { className: "row" }, h("button", { type: "button", className: "danger", onclick: () => this._deleteStorm(s) }, this.t("delete"))) : null,
    ];
  }

  async _saveStorm() {
    const f = this._stormForm;
    if (f.saving) return;
    const of = (type) => Object.fromEntries(Object.entries(f.levels).filter(([k]) => k.startsWith(`${type}:`)).map(([k, level]) => [k.slice(2), level]));
    const data = { hail: f.hail, zones: of("z"), plantings: of("p"), other: of("o"), notes: f.notes.trim() || null };
    if (f.storm) data.id = f.storm.id;
    if (!f.storm || f.storm.source === "manual") data.day = f.day;
    // Set back to "none": its entry goes, with its photos.
    const events = this._stormEvents(f.storm?.id).filter((e) => !(e.planting_id ? data.plantings[e.planting_id] : data.zones[e.zone_id]));
    if (events.some((e) => this._data.photos.some((p) => p.event_id === e.id)) && !confirm(this.t("stormDropPhotos"))) return;
    f.saving = true;
    this._render();
    try {
      const reply = await this._call("answer_storm", data);
      if (!reply) return;
      // From here on it exists: a photo that fails can be sent again without a second storm.
      f.storm = this._stormOf(reply.id) || { id: reply.id, source: "manual", kind: "hail", day: f.day };
      for (const [key, files] of f.files) {
        const target = key.startsWith("o:") ? { storm_id: reply.id, caption: key.slice(2) } : { event_id: reply.events[key.slice(2)] };
        if (!f.levels[key]) continue;
        while (files.length) {
          const content = await shrinkImage(files[0], PHOTO_MAX_PX);
          await this._hass.callWS({ type: "homestead/photo/upload", ...target, content, taken_on: f.storm.day });
          files.shift();
        }
      }
    } catch (err) {
      this._showMessage(err.message || String(err), true);
      return;
    } finally {
      f.saving = false;
      if (this._stormForm === f) this._render();
    }
    if (this._stormForm === f) this._leaveStorm(this.t("stormTitle"));
  }

  async _deleteStorm(s) {
    if (!confirm(this.t("stormDelete"))) return;
    if (await this._call("delete_storm", { id: s.id })) this._leaveStorm();
  }

  // ----- More → Storms and damage -----

  _stormSummary(s) {
    if (!s.answered_at) return this.t("stormTodo");
    const levels = [...this._stormEvents(s.id).map((e) => e.damage), ...Object.values(s.other || {})];
    const count = (level) => levels.filter((l) => l === level).length;
    return [
      s.hail ? `${this.t("stormHail")}: ${this.t(`hail_${s.hail}`).toLowerCase()}` : null,
      count("heavy") ? this._plural("stormHeavy", count("heavy")) : null,
      count("light") ? this._plural("stormLight", count("light")) : null,
      levels.length ? null : this.t("stormNoDamage").toLowerCase(),
    ]
      .filter(Boolean)
      .join(" · ");
  }

  _stormsMenuSub() {
    const open = this._stormsOpen().length;
    return open ? this._plural("stormMore", open) : this.t("stormsSub");
  }

  _renderStorms() {
    const storms = (this._data.storms || []).filter((s) => !s.hidden).sort((a, b) => (b.started_at || b.day).localeCompare(a.started_at || a.day));
    const shown = storms.slice(0, this._stormLimit || STORM_ROWS);
    const settings = this._data.settings || {};
    const checks = settings.storm_checks || [];
    const save = async (data) => {
      const reply = await this._call("set_storm_settings", data);
      if (reply) this._data.settings = { ...this._data.settings, storm_checks: reply.checks || [], ...(reply.gust_kmh ? { storm_gust_kmh: reply.gust_kmh } : {}) };
      this._render();
    };
    const factor = UNITS.imperial ? KMH_PER_MPH : 1;
    const watch = Object.values(this._hass.entities || {}).some((e) => e.platform === "hail_watch");
    return [
      h("h2", {}, `🌩️ ${this.t("stormsTitle")}`),
      h("button", { type: "button", className: "primary", onclick: () => this._openStorm() }, `🧊 ${this.t("stormNew")}`),
      h(
        "div",
        { className: "home-card", style: "margin:12px 0" },
        shown.length
          ? shown.map((s) => this._weekRow(s.kind === "wind" ? "💨" : "🧊", this._stormWhen(s), this._stormSummary(s), () => this._openStorm(s.id), { warn: !s.answered_at }))
          : h("p", { className: "hint" }, this.t("stormEmpty")),
        storms.length > shown.length
          ? h("button", { type: "button", className: "link", onclick: () => ((this._stormLimit = shown.length + STORM_ROWS), this._render()) }, this.t("diaryMore", { count: storms.length - shown.length }))
          : null,
      ),
      h(
        "div",
        { className: "home-card", style: "margin-bottom:12px" },
        h("h3", {}, this.t("stormOther")),
        h("p", { className: "hint", style: "white-space:normal" }, this.t("stormOtherHint")),
        Object.entries(CHECKS).map(([c, icon]) =>
          h(
            "label",
            { className: "module-row" },
            h("span", { className: "main" }, h("strong", {}, `${icon} ${this.t(`chk_${c}`)}`)),
            h("input", { type: "checkbox", checked: checks.includes(c), onchange: (ev) => save({ checks: ev.target.checked ? [...checks, c] : checks.filter((x) => x !== c) }) }),
          ),
        ),
      ),
      h(
        "div",
        { className: "home-card" },
        h("h3", {}, this.t("stormSources")),
        h("p", { className: "hint", style: "white-space:normal" }, this.t(watch ? "stormSourceWatch" : "stormSourceNone")),
        h(
          "label",
          {},
          `${this.t("stormGustFrom")} (${UNITS.imperial ? "mph" : "km/h"})`,
          h("input", {
            type: "number",
            min: Math.ceil(30 / factor),
            max: Math.floor(200 / factor),
            step: 1,
            inputMode: "numeric",
            value: Math.round((settings.storm_gust_kmh || GUST_KMH) / factor),
            onchange: (ev) => ev.target.reportValidity() && ev.target.value && save({ gust_kmh: Math.round(Number(ev.target.value) * factor * 10) / 10 }),
          }),
        ),
        h("p", { className: "hint", style: "white-space:normal" }, this.t("stormGustHint")),
      ),
    ];
  }

  // ----- hail in the analysis, the history and the report -----

  /** The extremes of the climate history, with hail as the radar and the user know it. */
  _weatherExtremes() {
    const extremes = this._outlook?.climate?.extremes || [];
    const storms = (this._data.storms || []).filter((s) => !s.hidden);
    const hailed = new Set(storms.filter((s) => (s.hail ? s.hail !== "none" : s.source === "hail_watch" || (s.source === "manual" && s.kind === "hail"))).map((s) => s.day));
    const denied = new Set(storms.filter((s) => s.hail === "none" && !hailed.has(s.day)).map((s) => s.day));
    const has = (x, day) => x.start <= day && x.end >= day;
    const known = extremes.filter((x) => !(x.kind === "hail" && x.start === x.end && denied.has(x.start)));
    const added = [...hailed].filter((day) => !known.some((x) => x.kind === "hail" && has(x, day))).map((day) => ({ kind: "hail", start: day, end: day }));
    return [...known, ...added].sort((a, b) => a.start.localeCompare(b.start));
  }

  /** The worst storm damage of a year on these plantings, their own or on the whole zone. */
  _stormDamage(plantings, year) {
    const ids = new Set(plantings.map((p) => p.id));
    const hit = this._data.events.filter(
      (e) => e.kind === "storm_damage" && e.done_on.startsWith(year) && (e.planting_id ? ids.has(e.planting_id) : plantings.some((p) => this._inZone(p, e.zone_id) && this._grewOn(p, e.done_on))),
    );
    return hit.find((e) => e.damage === "heavy") || hit[0] || null;
  }

  /** In the ground that day, as far as its dates and its end say. */
  _grewOn(p, day) {
    const start = p.planted_on || p.sown_on;
    if (start && start > day) return false;
    if (p.status === "planned") return false;
    const end = this._data.events.find((e) => e.kind === "removal" && e.planting_id === p.id && e.removed_positions == null);
    if (end) return end.done_on >= day;
    return p.status === "active" || !start || daysBetween(start, day) < 365;
  }
}

export { StormMethods };
