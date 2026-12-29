// Photos: the camera with the last picture over it, the queue on the phone, the guides, the photo round,
// the history of a zone or plant. Methods of the panel (see mixin in core.js).

const V = new URL(import.meta.url).search;
const {
  PHOTO_PARTS,
  PHOTO_WINDOW_DAYS,
  THUMB_PX,
  GUIDE_PX,
  PHOTO_MAX_PX,
  h,
  addDays,
  today,
  pendingAll,
  pendingPut,
  pendingDelete,
  guideGet,
  guidePut,
  thumbnail,
  shrinkImage,
  round,
} = await import(`./core.js${V}`);

// Uploads running now (shared by every copy of the panel), and the panel that runs the queue.
const SENDING = new Set();
// A picture of storm damage: of its diary entry, or of the storm itself (house, car…); without a target yet, it
// waits for the damage page to be saved.
const isDamage = (p) => !!(p.storm || p.target?.event_id || p.target?.storm_id);
// The receipt of an expense goes through the same queue, without a viewpoint.
const isReceipt = (p) => !!p.target?.expense_id;
const QUEUE = { started: false, panel: null };
// Picture fingerprints for sorting old photos into viewpoints; close enough = same viewpoint.
const PRINTS = new Map();
const LIKE = 0.3;
// Over this size a queued picture goes first as a light copy of LIGHT_PX (it reaches the server on a weak network).
const LIGHT_MIN_BYTES = 1.5 * 2 ** 20;
const LIGHT_PX = 2048;
// An original over this size goes in pieces that resume where they stopped (the app sent to the background,
// a weak network): each piece one request, the server says how much has arrived.
const CHUNK_BYTES = 1024 * 1024;
// Bytes of each original that reached the server, for the line of the queue (this visit only).
const PROGRESS = new Map();
const SURE = 0.22;

/** An object URL for a picture waiting on the phone (one per picture, freed once it is sent or discarded). */
const BLOB_URLS = new Map();
function blobUrl(p) {
  if (!BLOB_URLS.has(p.id)) BLOB_URLS.set(p.id, URL.createObjectURL(p.blob));
  return BLOB_URLS.get(p.id);
}
function forgetBlobUrl(id) {
  if (BLOB_URLS.has(id)) URL.revokeObjectURL(BLOB_URLS.get(id));
  BLOB_URLS.delete(id);
}

/** Viewpoints skipped in a photo round ("task|zone|view"), remembered on this phone. */
function skippedViews() {
  try {
    return new Set(JSON.parse(localStorage.getItem("homestead-photo-skipped") || "[]"));
  } catch {
    return (QUEUE.skipped ||= new Set());
  }
}
function saveSkipped(set) {
  QUEUE.skipped = set;
  try {
    localStorage.setItem("homestead-photo-skipped", JSON.stringify([...set].slice(-200)));
  } catch {
    /* private mode: for this visit only */
  }
}


export class PhotoMethods {
  /** Photo options of this phone: "copy" (a copy in Download), "wifi" (send on Wi-Fi only). */
  _photoOption(key) {
    try {
      return localStorage.getItem(`homestead-photo-${key}`) === "1";
    } catch {
      return !!this._photoOptions?.[key];
    }
  }

  _setPhotoOption(key, on) {
    this._photoOptions = { ...this._photoOptions, [key]: on };
    try {
      localStorage.setItem(`homestead-photo-${key}`, on ? "1" : "");
    } catch {
      // private mode: for this visit only
    }
    if (key === "wifi" && !on) this._retryPending();
  }

  /** On mobile data with "Wi-Fi only": wait. Browsers that do not tell the network (iPhone) always send. */
  _waitForWifi() {
    const type = navigator.connection?.type;
    return this._photoOption("wifi") && !!type && !["wifi", "ethernet", "wimax"].includes(type);
  }

  /** "Copy on the phone": the original as a download (Android puts it in Download). */
  _copyToPhone(blob, item, id = "") {
    try {
      const url = URL.createObjectURL(blob);
      const name = `homestead-${(this._itemName(item) || "foto").replace(/[^\p{L}\p{N}_-]+/gu, "-")}-${today()}${id ? `-${id.slice(-4)}` : ""}.${(blob.type.split("/")[1] || "jpg").replace("jpeg", "jpg")}`;
      const link = h("a", { href: url, download: name, style: "display:none" });
      this.shadowRoot.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      return name;
    } catch {
      // no download on this browser: the picture is on the server anyway
      return null;
    }
  }

  /**
   * Away from Wi-Fi a picture may stay on the phone for hours, and the app at home uses another address (another
   * browser storage, where this queue cannot be seen): a copy in the gallery can always be picked from there.
   */
  _awayFromWifi() {
    const type = navigator.connection?.type;
    return navigator.onLine === false || (!!type && !["wifi", "ethernet", "wimax"].includes(type));
  }

  /** The photo round in the order chosen: by hand (the plan's order) or zone by zone, plants after their zone. */
  _photoSorted(ids) {
    const plan = this._photoPlan();
    if (!plan) return ids;
    if (plan.sort === "zone") {
      const key = (id) => {
        const zone = this._zone(id);
        if (zone) return `${this._zonePath(id)}\u0000`;
        const p = this._planting(id);
        return `${p?.zone_id ? this._zonePath(p.zone_id) : "\uffff"}\u0001${p?.name || id}`;
      };
      return [...ids].sort((a, b) => key(a).localeCompare(key(b), undefined, { numeric: true }));
    }
    const at = new Map((plan.order || []).map((id, i) => [id, i]));
    return ids.map((id, i) => [id, at.has(id) ? at.get(id) : 1e6 + i]).sort((a, b) => a[1] - b[1]).map(([id]) => id);
  }

  /** Order bar of a photo list: zone by zone, or by hand with ↑ ↓ on each line. */
  _photoOrderBar(t) {
    const plan = this._photoPlan();
    if (!plan) return null;
    const editing = this._photoReorder === t.id;
    const set = async (data) => this._call("set_photo_order", data);
    return h(
      "div",
      { className: "row photo-order" },
      h("span", { className: "sub" }, this.t("photoOrder")),
      h("button", { type: "button", className: plan.sort === "zone" ? "on" : "", onclick: () => set({ sort: "zone" }) }, `🗺️ ${this.t("photoOrderZone")}`),
      h(
        "button",
        {
          type: "button",
          className: plan.sort !== "zone" ? "on" : "",
          onclick: () => {
            this._photoReorder = editing ? null : t.id;
            if (plan.sort === "zone") set({ sort: "manual", order: this._listItems(t) });
            else this._render();
          },
        },
        `✋ ${this.t(editing ? "photoOrderDone" : "photoOrderHand")}`,
      ),
    );
  }

  _photoMove(t, id, step) {
    const items = this._listItems(t);
    const plan = this._photoPlan();
    const rest = (plan?.order || []).filter((x) => !items.includes(x));
    const i = items.indexOf(id);
    const j = i + step;
    if (i < 0 || j < 0 || j >= items.length) return;
    [items[i], items[j]] = [items[j], items[i]];
    this._call("set_photo_order", { sort: "manual", order: [...items, ...rest] });
  }

  /** A zone or plant of a photo list: last picture, then 📸 (the camera) or ✓; one line per viewpoint when it has several. */
  _shotRow(t, id, done) {
    const views = this._shotViews(id);
    const editing = this._photoReorder === t.id;
    const order = editing
      ? h(
          "span",
          { className: "order-buttons" },
          h("button", { type: "button", "aria-label": "↑", onclick: () => this._photoMove(t, id, -1) }, "↑"),
          h("button", { type: "button", "aria-label": "↓", onclick: () => this._photoMove(t, id, 1) }, "↓"),
        )
      : null;
    if (views.length === 1) return this._shotLine(t, id, views[0], done, { order, title: this._itemName(id) });
    const left = this._viewsLeft(t, id).length;
    return h(
      "div",
      { className: "shot-group" },
      h(
        "div",
        { className: `list-item${done ? " done" : ""}` },
        order,
        h(
          "span",
          { style: "display:grid;flex:1" },
          h("span", {}, this._itemName(id)),
          h("span", { className: "sub" }, done ? `✓ ${this.t("shotViewsDone", { count: views.length })}` : this.t("shotViewsProgress", { done: views.length - left, total: views.length })),
        ),
      ),
      editing ? null : views.map((view) => this._shotLine(t, id, view, done, { sub: true, title: this._viewName(id, view) })),
    );
  }

  /** One viewpoint of a zone or plant in the photo round: waiting on the phone, done (🔁), lost (retake) or to do. */
  _shotLine(t, id, view, itemDone, { order = null, title, sub = false }) {
    const cls = `list-item${sub ? " shot-view" : ""}`;
    const pending = this._pendingFor(id, view).at(-1);
    if (pending) {
      return h(
        "div",
        { className: cls },
        order || h("span", { className: "shot-thumb" }, h("img", { src: blobUrl(pending), alt: "" })),
        h("span", { style: "display:grid;flex:1" }, h("span", {}, title), h("span", { className: `sub ${pending.rejected ? "error" : "warn"}` }, this._pendingStatus(pending))),
        order ? null : h("button", { type: "button", onclick: () => this._retryPending({ manual: true }) }, `↻ ${this.t("shotSendNow")}`),
      );
    }
    const last = this._lastPlanPhoto(id, view);
    const thumb = h("span", { className: "shot-thumb" }, last ? null : "📸");
    if (last) this._photoUrl(last.id, true).then((url) => thumb.replaceChildren(h("img", { src: url, alt: "" })));
    const event = this._roundEvent(t, id, view);
    // A photo event whose file never arrived (network, format): say so and offer to take it again.
    const lost = event && !this._data.photos.some((ph) => ph.event_id === event.id);
    const done = !!event || (itemDone && !event && this._shotViews(id).length === 1);
    const state = lost
      ? `⚠️ ${this.t("shotLost", { date: this._date(event.done_on) })}`
      : event
        ? `✓ ${this._date(event.done_on)}`
        : done || itemDone || this._skipped(t, id, view)
          ? this.t("shotSkipped")
          : last
            ? this.t("shotLast", { date: this._date(last.taken_on) })
            : this.t("shotFirst");
    return h(
      "div",
      { className: `${cls}${(done || event) && !lost ? " done" : ""}` },
      order || thumb,
      h("span", { style: "display:grid;flex:1" }, h("span", {}, title), h("span", { className: lost ? "sub warn" : "sub" }, state)),
      order
        ? null
        : event && !lost
          ? this._shotRedoButton(t, id, event)
          : itemDone && !lost
            ? null
            : h("button", { type: "button", className: "primary", onclick: () => this._openShot(t, id, { view, emptyEvent: lost ? event.id : null }) }, `📸 ${this.t(lost ? "shotRetry" : "shotTake")}`),
    );
  }

  _photosSection(f) {
    this._photosEl = h("div", { className: "photos" });
    this._photoInput = h("input", {
      type: "file",
      accept: "image/*",
      hidden: true,
      onchange: (ev) => this._uploadPhoto(ev.target),
    });
    const section = h(
      "div",
      {},
      h("h3", {}, this.t("photos")),
      f.id
        ? [
            this._photosEl,
            h("button", { type: "button", onclick: () => this._photoInput.click() }, this.t("addPhoto")),
            this._photoInput,
          ]
        : h("p", { className: "hint" }, this.t("photosAfterSave")),
    );
    this._fillPhotos();
    return section;
  }

  async _photoUrl(id, thumb = false) {
    const path = `/api/homestead/photo/${id}${thumb ? "/thumb" : ""}`;
    if (!this._photoUrls.has(path)) {
      const signed = this._hass.callWS({ type: "auth/sign_path", path, expires: 86400 });
      this._photoUrls.set(path, signed.then((r) => r.path));
    }
    return this._photoUrls.get(path);
  }

  /**
   * A picture at once from its small copy, then sharp once the original has arrived: originals from a phone
   * weigh 5–15 MB, slow on mobile data. ``full: false`` = the small copy only (lists), when there is one.
   */
  _showProgressive(img, photo, { full = true } = {}) {
    const token = {};
    img._photoToken = token;
    delete img.dataset.sharp;
    if (photo.thumb) this._photoUrl(photo.id, true).then((url) => img._photoToken === token && !img.dataset.sharp && (img.src = url));
    if (!full && photo.thumb) return;
    this._photoUrl(photo.id).then((url) => {
      if (!photo.thumb) {
        img.src = url;
        return;
      }
      const original = new Image();
      original.onload = () => {
        if (img._photoToken !== token) return;
        img.dataset.sharp = "1";
        img.src = url;
      };
      original.src = url;
    });
  }

  _fillPhotos() {
    if (!this._photosEl || !this._form?.id) return;
    const photos = this._data.photos
      .filter((p) => p.planting_id === this._form.id)
      .sort((a, b) => (b.taken_on || "").localeCompare(a.taken_on || ""));
    this._photosEl.replaceChildren(
      ...photos.map((photo) => {
        const img = h("img", { alt: photo.caption || this._date(photo.taken_on), loading: "lazy" });
        this._showProgressive(img, photo, { full: false });
        return h(
          "button",
          { type: "button", className: "thumb", onclick: () => this._showPhoto(photo, img) },
          img,
          h("span", {}, this._date(photo.taken_on)),
        );
      }),
    );
  }

  _showPhoto(photo, img) {
    const big = h("img", { src: img.src, alt: img.alt });
    this._showProgressive(big, photo);
    const overlay = h(
      "div",
      { className: "lightbox", onclick: (ev) => ev.target === overlay && overlay.remove() },
      big,
      h(
        "div",
        { className: "row" },
        h("span", {}, this._date(photo.taken_on)),
        h(
          "button",
          {
            type: "button",
            className: "danger",
            onclick: async () => {
              if (!confirm(this.t("confirmDeletePhoto"))) return;
              if (await this._call("delete_photo", { id: photo.id })) overlay.remove();
            },
          },
          this.t("delete"),
        ),
        h("button", { type: "button", onclick: () => overlay.remove() }, this.t("close")),
      ),
    );
    this.shadowRoot.append(overlay);
  }

  async _uploadPhoto(input) {
    const file = input.files?.[0];
    input.value = "";
    if (!file || !this._form?.id) return;
    this._showMessage(this.t("uploading"));
    try {
      const content = await shrinkImage(file, PHOTO_MAX_PX);
      await this._hass.callWS({ type: "homestead/photo/upload", planting_id: this._form.id, content });
      this._showMessage("");
    } catch (err) {
      this._showMessage(err.message || String(err), true);
    }
  }

  // ---------- photo plan: the same zones and plants, period after period ----------

  _photoPlan() {
    return this._data.photo_plans?.[0] || null;
  }

  /** "early November", "every 4 weeks". */
  _periodLabel(period) {
    const month = new Intl.DateTimeFormat(this._lang(), { month: "long" }).format(new Date(2026, period.month - 1, 15));
    return this.t(`part_${period.part || "start"}`, { month });
  }

  _photoPlanSummary() {
    const plan = this._photoPlan();
    if (!plan) return this.t("photoPlanNone");
    const count = (plan.zone_ids?.length || 0) + (plan.planting_ids?.length || 0);
    const when = plan.every_weeks ? this.t("everyWeeks", { count: plan.every_weeks }) : plan.periods.map((p) => this._periodLabel(p)).join(", ");
    return `${this._plural("photoTargets", count)} · ${when}`;
  }

  /** Photos of a zone or plant (diary events of kind "photo"), oldest first; with a viewpoint (null = the main one), only its own. */
  _planPhotos(target, view) {
    const events = new Map(this._data.events.filter((e) => e.kind === "photo" && this._isPhotoOf(e, target)).map((e) => [e.id, e]));
    return this._data.photos
      .filter((p) => events.has(p.event_id))
      .map((p) => {
        const e = events.get(p.event_id);
        // An old photo added to a project: its day can be corrected, on the diary entry.
        return { ...p, taken_on: e.project_id ? e.done_on : p.taken_on || e.done_on, view_id: e.view_id || null };
      })
      .filter((p) => view === undefined || p.view_id === (view || null))
      .sort((a, b) => a.taken_on.localeCompare(b.taken_on));
  }

  _lastPlanPhoto(target, view) {
    return this._planPhotos(target, view).at(-1) || null;
  }


  _renderPhotoPlan() {
    const plan = this._photoPlan();
    const draft =
      this._planDraft ||
      (this._planDraft = {
        zone_ids: [...(plan?.zone_ids || [])],
        planting_ids: [...(plan?.planting_ids || [])],
        periods: (plan?.periods || []).map((p) => ({ ...p })),
        every_weeks: plan?.every_weeks || null,
        mode: plan?.every_weeks ? "weeks" : "periods",
      });
    const redraw = () => this._render();
    if (!this._photoStorage) {
      this._photoStorage = this._hass.callWS({ type: "homestead/photo/storage" }).catch(() => null);
      this._photoStorage.then(() => this._tab === "photos" && redraw());
    }
    const storage = h("p", { className: "hint", style: "white-space:normal" });
    this._photoStorage.then((info) => info && storage.replaceChildren(this.t("photoStorage", { media: info.media, path: info.path })));
    const toggle = (list, id) => {
      const i = draft[list].indexOf(id);
      if (i >= 0) draft[list].splice(i, 1);
      else draft[list].push(id);
      redraw();
    };
    const zones = this._data.zones.slice().sort((a, b) => a.name.localeCompare(b.name));
    const plants = draft.planting_ids.map((id) => this._planting(id)).filter(Boolean);
    const others = this._data.plantings.filter((p) => p.status === "active" && !draft.planting_ids.includes(p.id)).sort((a, b) => a.name.localeCompare(b.name));
    const plantPick = h("select", {}, h("option", { value: "" }, `＋ ${this.t("photoAddPlant")}`), others.map((p) => h("option", { value: p.id }, p.name)));
    plantPick.onchange = () => plantPick.value && toggle("planting_ids", plantPick.value);
    const mode = (name) =>
      h("button", { type: "button", className: draft.mode === name ? "active" : "", onclick: () => ((draft.mode = name), redraw()) }, this.t(name === "weeks" ? "photoEvery" : "photoPeriods"));
    const part = h("select", {}, Object.keys(PHOTO_PARTS).map((p) => h("option", { value: p }, this.t(`partOnly_${p}`))));
    const month = h(
      "select",
      {},
      Array.from({ length: 12 }, (_, i) => h("option", { value: i + 1, selected: i + 1 === new Date().getMonth() + 1 }, new Intl.DateTimeFormat(this._lang(), { month: "long" }).format(new Date(2026, i, 15)))),
    );
    const weeks = h("input", { type: "number", min: 1, max: 52, step: 1, value: draft.every_weeks || 4, inputMode: "numeric", style: "width:6em" });
    weeks.onchange = () => (draft.every_weeks = Number(weeks.value) || 4);
    const periods = draft.periods.slice().sort((a, b) => a.month - b.month || PHOTO_PARTS[a.part] - PHOTO_PARTS[b.part]);
    const save = async () => {
      const data = {
        zone_ids: draft.zone_ids,
        planting_ids: draft.planting_ids,
        periods: draft.mode === "periods" ? draft.periods : [],
        every_weeks: draft.mode === "weeks" ? Number(weeks.value) || 4 : null,
      };
      const result = await this._call("set_photo_plan", data);
      if (!result) return;
      this._planDraft = null;
      this._showMessage(result.next ? `✓ ${this.t("photoPlanSaved", { date: this._date(result.next) })}` : `✓ ${this.t("photoPlanOff")}`);
      redraw();
    };
    return [
      h("h2", {}, `📸 ${this.t("tabPhotos")}`),
      h("p", { className: "hint", style: "white-space:normal" }, this.t("photoPlanHint")),
      h(
        "div",
        { className: "work-box" },
        h("h3", {}, this.t("photoTargetsTitle")),
        zones.map((z) =>
          h(
            "label",
            { className: "list-item" },
            h("input", { type: "checkbox", checked: draft.zone_ids.includes(z.id), onchange: () => toggle("zone_ids", z.id) }),
            h("span", { style: "flex:1" }, `🗺️ ${z.name}`),
            h("span", { className: "sub" }, this._plural("photoCount", this._planPhotos(z.id).length)),
          ),
        ),
        plants.map((p) =>
          h(
            "label",
            { className: "list-item" },
            h("input", { type: "checkbox", checked: true, onchange: () => toggle("planting_ids", p.id) }),
            h("span", { style: "flex:1" }, this._itemName(p.id)),
            h("span", { className: "sub" }, this._plural("photoCount", this._planPhotos(p.id).length)),
          ),
        ),
        plantPick,
        h("p", { className: "hint" }, this.t("photoPlantHint")),
      ),
      h(
        "div",
        { className: "work-box" },
        h("h3", {}, this.t("photoWhen")),
        h("div", { className: "tabs" }, mode("periods"), mode("weeks")),
        draft.mode === "periods"
          ? [
              h(
                "div",
                { className: "work-chips" },
                periods.map((p) =>
                  h(
                    "button",
                    { type: "button", className: "active", title: this.t("delete"), onclick: () => ((draft.periods = draft.periods.filter((x) => x !== p)), redraw()) },
                    `${this._periodLabel(p)} ✕`,
                  ),
                ),
              ),
              h(
                "div",
                { className: "row" },
                part,
                month,
                h(
                  "button",
                  {
                    type: "button",
                    onclick: () => {
                      const period = { month: Number(month.value), part: part.value };
                      if (!draft.periods.some((p) => p.month === period.month && p.part === period.part)) draft.periods.push(period);
                      redraw();
                    },
                  },
                  `＋ ${this.t("photoAddPeriod")}`,
                ),
              ),
              h("p", { className: "hint" }, this.t("photoPeriodHint", { days: PHOTO_WINDOW_DAYS })),
            ]
          : h("label", { className: "row", style: "align-items:center;gap:8px" }, this.t("photoEveryLabel"), weeks),
      ),
      h("div", { className: "work-box" }, h("h3", {}, this.t("photoStorageTitle")), storage),
      h("button", { type: "button", className: "primary", onclick: save }, this.t("save")),
    ];
  }


  // ----- viewpoints: the same angle of a zone or plant, year after year -----

  _photoRecord(target) {
    return this._zone(target) || this._planting(target) || this._animalCard(target) || this._projectOf(target);
  }

  /** The field a photo event uses for its zone, plant or named animal. */
  _photoKey(target) {
    return this._zone(target) ? "zone_id" : this._animalCard(target) ? "card_id" : this._projectOf(target) ? "project_id" : "planting_id";
  }

  /** A photo event of this zone, plant or named animal (an animal's photos are not its yard's). */
  _isPhotoOf(e, target) {
    if (e.project_id) return e.project_id === target;
    return e.card_id ? e.card_id === target : e.zone_id === target || e.planting_id === target;
  }

  /** Back to the page of a zone, plant or named animal. */
  _backToTarget(target) {
    if (this._zone(target)) this._selectZone(target);
    else if (this._animalCard(target)) this._openCard(target);
    else if (this._projectOf(target)) this._openProject(target);
    else this._select(target);
  }

  /** The named viewpoints of a zone or plant ([{id, name}]). */
  _views(target) {
    return this._photoRecord(target)?.photo_views || [];
  }

  _viewName(target, view) {
    return (view && this._views(target).find((v) => v.id === view)?.name) || this.t("viewMain");
  }

  /** The viewpoints a round asks for: the named ones, else the main one (null). */
  _shotViews(target) {
    const views = this._views(target);
    return views.length ? views.map((v) => v.id) : [null];
  }

  /** What "Photo now" offers: the named viewpoints, and the main one while it is the only one or still has photos. */
  _viewChoices(target) {
    const named = this._views(target).map((v) => v.id);
    return !named.length || this._planPhotos(target, null).length ? [...named, null] : named;
  }

  /** The viewpoints of a zone or plant with photos, for the history: named ones first, then the photos without one. */
  _viewTabs(target) {
    const named = this._views(target).map((v) => v.id);
    return this._planPhotos(target, null).length || !named.length ? [...named, null] : named;
  }

  _newViewId() {
    return `v${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  }

  /** Save the viewpoints of a zone or plant, and move photos between them ({event id: viewpoint}). */
  _saveViews(target, views, assign = null) {
    const key = this._photoKey(target);
    return this._call("set_photo_views", { [key]: target, views: views.map((v) => ({ id: v.id, name: v.name })), ...(assign ? { assign } : {}) });
  }

  /** "＋ New viewpoint": the first one while older photos have none goes through sorting them. */
  async _addView(target, after = null) {
    if (!this._views(target).length && this._planPhotos(target, null).length) {
      this._stopCamera();
      this._shot = null;
      this._openViews(target);
      this._showMessage(this.t("viewSortFirst"));
      return null;
    }
    const name = prompt(this.t("viewNamePrompt"))?.trim();
    if (!name) return null;
    const id = this._newViewId();
    if (!(await this._saveViews(target, [...this._views(target), { id, name }]))) return null;
    after?.(id);
    return id;
  }

  // ----- the photo round, view by view -----

  _skipKey(t, target, view) {
    return `${t?.id}|${target}|${view || ""}`;
  }

  _skipped(t, target, view) {
    return !!t && skippedViews().has(this._skipKey(t, target, view));
  }

  /** The photo event of the round for this viewpoint (taken since the round started). */
  _roundEvent(t, target, view) {
    return (
      this._data.events.find((e) => e.kind === "photo" && this._isPhotoOf(e, target) && (e.view_id || null) === (view || null) && e.done_on >= t.due_on) || null
    );
  }

  /** The viewpoints of a round still to take: no photo since it started, none waiting on the phone, not skipped. */
  _viewsLeft(t, target, { pending = true, also = [] } = {}) {
    return this._shotViews(target).filter(
      (view) => !also.includes(view) && !this._roundEvent(t, target, view) && !this._skipped(t, target, view) && !(pending && this._pendingFor(target, view).some((p) => p.done_on >= t.due_on)),
    );
  }

  /** The open photo-round task that still waits for this zone or plant, if any. */
  _openPhotoTask(item) {
    return this._data.tasks.find((t) => t.plan_id && !t.done_on && t.due_on <= today() && this._listItems(t).includes(item) && !(t.done_ids || []).includes(item)) || null;
  }

  /** After a shot (or a skip): the next viewpoint of this zone, then the next zone or plant still to do, else the diary. */
  _nextShot(task, item) {
    const message = this._message;
    const view = task ? this._viewsLeft(task, item)[0] : undefined;
    if (task && view !== undefined) this._openShot(task, item, { view });
    else {
      const done = new Set([...(task?.done_ids || []), item]);
      const next = task ? this._listItems(task).find((id) => !done.has(id) && this._viewsLeft(task, id).length) : null;
      if (next) this._openShot(task, next);
      else this._setTab("diary");
    }
    this._showMessage(message.text, message.error);
  }

  // ----- the shot: live camera with the last photo of the same viewpoint over it -----

  /**
   * The camera for a zone or plant: from the photo round (task), or on its own (an extra photo, a redo).
   * Without a viewpoint: the next one of the round, or a choice when the zone has several.
   */
  _openShot(task, item, { emptyEvent = null, replace = null, view } = {}) {
    this._clearSelection();
    this._showMessage("");
    if (view === undefined) {
      if (replace) view = replace.view_id || null;
      else if (task) view = this._viewsLeft(task, item)[0] ?? this._shotViews(item)[0];
      else {
        const choices = this._viewChoices(item);
        // A project goes straight to the camera: the others are one tap away, on top of it.
        if (choices.length > 1 && !this._projectOf(item)) {
          this._shot = { chooser: true, task_id: null, item };
          this._render();
          return;
        }
        view = choices[0] ?? null;
      }
    }
    this._shot = { task_id: task?.id || null, item, view: view || null, emptyEvent, replace };
    this._render();
  }

  /** 🔁 on a viewpoint of the round already photographed: take it again, the new picture replaces that one. */
  _shotRedoButton(t, id, event) {
    const photo = event && this._planPhotos(id).find((p) => p.event_id === event.id);
    if (!photo) return null;
    return h("button", { type: "button", title: this.t("shotRedo"), "aria-label": this.t("shotRedo"), onclick: () => this._openShot(t, id, { replace: photo }) }, "🔁");
  }

  /** The picture to line up with: the last one of the viewpoint, or for a redo the last one before the picture replaced. */
  _shotGhost(shot) {
    if (this._projectOf(shot.item) && this._isDetail(shot.view)) return null;
    if (!shot.replace) return this._lastPlanPhoto(shot.item, shot.view);
    const others = this._planPhotos(shot.item, shot.view).filter((p) => p.id !== shot.replace.id);
    return others.filter((p) => p.taken_on <= shot.replace.taken_on).at(-1) || others.at(-1) || null;
  }

  /** The guide of a viewpoint on the phone (the main one keeps the key of the zone, as before 0.28). */
  _guideKey(item, view) {
    return view ? `${item}|${view}` : item;
  }

  /** The previous photo under the camera: the copy kept on the phone at once; otherwise the thumbnail first, then the original (kept for next time). */
  async _loadGhost(img, item, view, photo) {
    const key = this._guideKey(item, view);
    const guide = await guideGet(key).catch(() => null);
    if (guide?.photo_id === photo.id) {
      img.src = URL.createObjectURL(guide.blob);
      return;
    }
    if (photo.thumb) this._photoUrl(photo.id, true).then((url) => !img.dataset.full && (img.src = url));
    const blob = await this._guideFrom(key, photo);
    if (blob && img.isConnected !== false) {
      img.dataset.full = "1";
      img.src = URL.createObjectURL(blob);
    }
  }

  /** Download a photo once, shrink it and keep it on the phone as the guide of its viewpoint. */
  async _guideFrom(key, photo) {
    try {
      const response = await fetch(await this._photoUrl(photo.id));
      if (!response.ok) return null;
      const blob = await thumbnail(await response.blob(), GUIDE_PX);
      if (blob) await guidePut({ item: key, photo_id: photo.id, blob }).catch(() => null);
      return blob;
    } catch {
      return null;
    }
  }

  /** Open photo rounds (due within 3 days): get the guides of their viewpoints ready in the background. */
  async _prefetchGuides() {
    if (this._prefetching || this._waitForWifi() || typeof indexedDB === "undefined") return;
    this._prefetching = true;
    try {
      const soon = addDays(today(), 3);
      for (const t of this._data.tasks.filter((x) => x.kind === "photo" && !x.done_on && x.due_on <= soon)) {
        for (const item of this._listItems(t).filter((id) => !(t.done_ids || []).includes(id))) {
          for (const view of this._viewsLeft(t, item)) {
            const photo = this._lastPlanPhoto(item, view);
            if (!photo) continue;
            const key = this._guideKey(item, view);
            const guide = await guideGet(key).catch(() => null);
            if (guide?.photo_id !== photo.id) await this._guideFrom(key, photo);
          }
        }
      }
    } finally {
      this._prefetching = false;
    }
  }

  /** Out of the camera: the round goes on, a photo taken on its own goes back to its card. */
  _leaveShot(shot, task) {
    const message = this._message;
    this._stopCamera();
    if (shot.task_id) this._nextShot(task, shot.item);
    else this._backToTarget(shot.item);
    this._showMessage(message.text, message.error);
  }

  _stopCamera() {
    this._shotStream?.getTracks().forEach((track) => track.stop());
    this._shotStream = null;
  }

  /** "Photo now" on a zone with several viewpoints: which one? */
  _renderShotChooser(shot) {
    const choice = (view) => {
      const photos = this._planPhotos(shot.item, view);
      const last = photos.at(-1);
      const thumb = h("span", { className: "shot-thumb" }, last ? null : "📸");
      if (last) this._photoUrl(last.id, true).then((url) => thumb.replaceChildren(h("img", { src: url, alt: "" })));
      return h(
        "button",
        { type: "button", className: "list-item view-choice", onclick: () => this._openShot(null, shot.item, { view }) },
        thumb,
        h("span", { style: "display:grid;flex:1;text-align:start" }, h("strong", {}, this._viewName(shot.item, view)), h("span", { className: "sub" }, last ? `${this.t("shotLast", { date: this._date(last.taken_on) })} · ${this._plural("photoCount", photos.length)}` : this.t("shotFirst"))),
      );
    };
    return [
      h("button", { type: "button", className: "back", onclick: () => this._leaveShot({ ...shot, task_id: null }, null) }, `‹ ${this._itemName(shot.item)}`),
      h("h2", {}, `📸 ${this._itemName(shot.item)}`),
      h("p", { className: "sub" }, this.t("viewWhich")),
      ...this._viewChoices(shot.item).map(choice),
      h("button", { type: "button", className: "view-new", onclick: () => this._addView(shot.item, (view) => this._openShot(null, shot.item, { view })) }, `＋ ${this.t("viewNew")}`),
      h("button", { type: "button", onclick: () => ((this._shot = null), this._openViews(shot.item)) }, `🧩 ${this.t("viewsEdit")}`),
    ];
  }

  _renderShot() {
    const shot = this._shot;
    if (shot.chooser) return this._renderShotChooser(shot);
    // Drawn once per shot: a redraw would restart the camera.
    if (this._shotView?.shot === shot) return this._shotView.els;
    const task = this._data.tasks.find((t) => t.id === shot.task_id);
    const last = this._shotGhost(shot);
    let ghost = 0.45;
    try {
      ghost = Number(localStorage.getItem("homestead-ghost") ?? 0.45);
    } catch {
      /* private mode */
    }
    const video = h("video", { autoplay: true, muted: true, playsInline: true, className: "shot-video" });
    const overlay = h("img", { className: "shot-ghost", alt: "", style: `opacity:${ghost}` });
    // A picture of this viewpoint still waiting on the phone is the newest one: line up with it.
    const detail = this._projectOf(shot.item) && this._isDetail(shot.view);
    const waiting = shot.replace || detail ? null : this._pendingFor(shot.item, shot.view).at(-1);
    if (waiting) overlay.src = blobUrl(waiting);
    else if (last) this._loadGhost(overlay, shot.item, shot.view, last);
    const status = h("p", { className: "hint", style: "white-space:normal" });
    const stage = h("div", { className: "shot-stage" }, video, last || waiting ? overlay : null);
    const slider = h("input", {
      type: "range",
      min: 0,
      max: 100,
      value: Math.round(ghost * 100),
      oninput: (ev) => {
        overlay.style.opacity = ev.target.value / 100;
        try {
          localStorage.setItem("homestead-ghost", String(ev.target.value / 100));
        } catch {
          /* private mode */
        }
      },
    });
    const pick = (capture) =>
      h("input", {
        type: "file",
        accept: "image/*",
        hidden: true,
        ...(capture ? { capture: "environment" } : {}),
        // An old project is archived with its photos: several at once, each on the day of its file.
        multiple: !capture && !!this._projectOf(shot.item) && !shot.replace,
        onchange: async (ev) => {
          const files = [...(ev.target.files || [])];
          ev.target.value = "";
          for (const file of files) {
            this._shot = shot;
            const day = !capture && this._projectOf(shot.item) && file.lastModified ? new Date(file.lastModified) : null;
            await this._savePlanPhoto(file, file.name, capture, day ? `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}` : today());
          }
        },
      });
    const gallery = pick(false);
    const phoneCamera = pick(true);
    this._stopCamera();
    if (navigator.mediaDevices?.getUserMedia) {
      navigator.mediaDevices
        .getUserMedia({ video: { facingMode: "environment", width: { ideal: 4096 }, height: { ideal: 3072 } }, audio: false })
        .then((stream) => {
          if (this._shot !== shot) return stream.getTracks().forEach((t) => t.stop());
          this._shotStream = stream;
          video.srcObject = stream;
        })
        .catch(() => status.replaceChildren(this.t("shotNoCamera")));
    } else status.replaceChildren(this.t("shotNoCamera"));
    const capture = async () => {
      const track = this._shotStream?.getVideoTracks()[0];
      if (!track) return phoneCamera.click();
      let blob;
      try {
        // Full sensor resolution where the browser offers it (Chrome on Android), else the video frame.
        if (window.ImageCapture) blob = await new ImageCapture(track).takePhoto();
      } catch {
        blob = null;
      }
      if (!blob) {
        const canvas = document.createElement("canvas");
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        canvas.getContext("2d").drawImage(video, 0, 0);
        blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.95));
      }
      if (!blob?.size) {
        this._showMessage(`⚠️ ${this.t("shotEmpty")}`, true);
        return;
      }
      this._savePlanPhoto(blob, `${today()}.jpg`, true);
    };
    // Skip this viewpoint; the zone is done (on the server) when none is left.
    const skip = async () => {
      const store = skippedViews();
      store.add(this._skipKey(task, shot.item, shot.view));
      saveSkipped(store);
      if (!this._viewsLeft(task, shot.item, { pending: false }).length && !this._pendingFor(shot.item).length) {
        if (!(await this._call("complete_task", { id: shot.task_id, items: [shot.item] }))) return;
      }
      this._leaveShot(shot, task);
    };
    const views = shot.task_id ? this._shotViews(shot.item) : this._viewChoices(shot.item);
    const viewChips =
      views.length > 1 && !shot.replace
        ? h(
            "div",
            { className: "work-chips view-chips" },
            views.map((view) => {
              const done = task && (this._roundEvent(task, shot.item, view) || this._pendingFor(shot.item, view).some((p) => p.done_on >= task.due_on));
              return h(
                "button",
                { type: "button", className: view === shot.view ? "active" : "", onclick: () => view !== shot.view && this._openShot(task, shot.item, { view }) },
                `${this._viewName(shot.item, view)}${done ? " ✓" : ""}`,
              );
            }),
          )
        : null;
    const back = shot.task_id
      ? h("button", { type: "button", className: "back", onclick: () => (this._stopCamera(), this._setTab("diary")) }, `‹ ${this.t("tabDiary")}`)
      : h("button", { type: "button", className: "back", onclick: () => this._leaveShot({ ...shot, task_id: null }, null) }, `‹ ${this._itemName(shot.item)}`);
    const named = this._views(shot.item).length > 0;
    const els = [
      back,
      h("h2", {}, `📸 ${this._itemName(shot.item)}${named ? ` · ${this._viewName(shot.item, shot.view)}` : ""}`),
      viewChips,
      h(
        "p",
        { className: "sub" },
        [
          task ? this._taskWhen(task) : null,
          shot.replace ? this.t("shotReplaces", { date: this._date(shot.replace.taken_on) }) : null,
          waiting ? this.t("shotComparePending") : last ? this.t("shotCompare", { date: this._date(last.taken_on) }) : detail ? null : this.t("shotFirst"),
        ]
          .filter(Boolean)
          .join(" · "),
      ),
      stage,
      status,
      last || waiting ? h("label", { className: "row", style: "align-items:center;gap:8px" }, this.t("shotGhost"), slider) : null,
      h(
        "div",
        { className: "shot-buttons" },
        h("button", { type: "button", onclick: () => gallery.click() }, `🖼️ ${this.t("shotGallery")}`),
        h("button", { type: "button", className: "shutter", "aria-label": this.t("shotTake"), onclick: capture }),
        shot.task_id && !shot.replace ? h("button", { type: "button", onclick: skip }, this.t("shotSkip")) : h("span"),
      ),
      h(
        "div",
        { className: "row" },
        h("button", { type: "button", onclick: () => phoneCamera.click() }, `📷 ${this.t("shotPhoneCamera")}`),
        shot.replace ? null : h("button", { type: "button", onclick: () => this._addView(shot.item, (view) => this._openShot(task || null, shot.item, { view })) }, `＋ ${this.t("viewOther")}`),
      ),
      h("p", { className: "hint", style: "white-space:normal" }, this.t("shotHint")),
      gallery,
      phoneCamera,
    ];
    this._shotView = { shot, els };
    return els;
  }

  // ----- the queue on the phone: every picture goes there first, and leaves it only once the server has it -----

  /**
   * The picture as it is (no compression), kept on the phone (IndexedDB) until the server has it: the server
   * writes the file and only then creates the photo event, so a phone that loses the network, goes to sleep
   * or waits too long loses nothing. The same path for the round, "Photo now" and a redo.
   */
  async _savePlanPhoto(blob, name, camera = false, day = today()) {
    const shot = this._shot;
    if (!shot) return;
    const task = this._data.tasks.find((t) => t.id === shot.task_id);
    // HEIC/HEIF (some phones' "high efficiency" setting) cannot be shown in a browser: refuse it before anything.
    if (/hei[cf]/i.test(blob.type || "") || /\.hei[cf]$/i.test(name || "")) {
      this._showMessage(`⚠️ ${this.t("shotHeic")}`, true);
      return;
    }
    const item = {
      id: `p${Date.now()}${Math.random().toString(36).slice(2, 6)}`,
      blob,
      name,
      item: shot.item,
      view_id: shot.view || null,
      target: { [this._photoKey(shot.item)]: shot.item },
      done_on: day > today() ? today() : day,
      task_id: task?.id || null,
      replace_event: shot.replace?.event_id || null,
      empty_event: shot.emptyEvent || null,
    };
    // A copy in the gallery: always with "Copy on the phone", and by itself away from Wi-Fi (to find it again at
    // home). A picture taken from the gallery is there already, under its own name.
    if (!camera) item.saved_name = name || null;
    else if (this._photoOption("copy") || this._awayFromWifi()) item.saved_name = this._copyToPhone(blob, shot.item, item.id);
    let kept = false;
    try {
      await pendingPut(item);
      kept = true;
    } catch {
      // No storage on this browser (private mode): straight to the server, as before.
    }
    this._pendingList = [...(this._pendingList || []).filter((p) => p.id !== item.id), item];
    if (kept) {
      // The camera moves on at once; the picture goes in the background.
      this._showMessage(this._waitForWifi() ? `⏳ ${this.t("shotWaitWifi")}` : `✓ ${this.t("shotTakenSending", { name: this._itemName(shot.item) })}`);
      this._leaveShot(shot, task);
      if (!this._waitForWifi()) this._sendQueued(item);
      return;
    }
    this._showMessage(this.t("uploading"));
    const error = await this._sendPending(item);
    if (error) {
      this._pendingList = this._pendingList.filter((p) => p.id !== item.id);
      this._showMessage(`⚠️ ${this.t("shotFailed", { error })}`, true);
      return;
    }
    this._showMessage(`✓ ${this.t("shotSaved", { name: this._itemName(shot.item) })}`);
    this._leaveShot(shot, task);
  }

  /** Send one picture in the background and say how it went. */
  async _sendQueued(item) {
    const error = await this._sendPending(item);
    if (!error) this._showMessage(`✓ ${this.t("shotSaved", { name: this._pendingName(item) })}`);
    else this._showMessage(`⏳ ${this.t(item.rejected ? "shotRejected" : "shotKept", { error })}`, true);
  }

  /** Long enough for a big picture on a slow mobile network (~200 kbit/s), never forever. */
  _sendTimeout(blob) {
    return Math.min(15 * 60000, 45000 + (blob?.size || 0) / 25);
  }

  /** One upload of a queued picture (the light copy or the original); throws with ``rejected`` on a refusal. */
  async _postPhoto(item, blob, name, full, { chunked = false } = {}) {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), this._sendTimeout(chunked ? null : blob));
    try {
      const form = new FormData();
      for (const [key, value] of Object.entries(item.target)) form.append(key, value);
      form.append("done_on", item.done_on);
      form.append("client_id", item.id);
      form.append("full", full ? "1" : "0");
      if (item.view_id) form.append("view_id", item.view_id);
      if (chunked) form.append("chunked", "1");
      else form.append("file", blob, name);
      if (!item.sent) {
        const thumb = await thumbnail(item.blob, THUMB_PX).catch(() => null);
        if (thumb) form.append("thumb", thumb, "thumb.jpg");
      }
      const response = await this._hass.fetchWithAuth("/api/homestead/photo/upload", { method: "POST", body: form, signal: abort.signal });
      if (!response.ok) {
        // A refusal (too large, unknown zone, not a picture) will not get better by itself: kept, but not sent again.
        const text = await response.text().catch(() => "");
        const error = new Error(response.status === 413 ? this.t("shotTooBig") : `${response.status} ${text.slice(0, 120)}`.trim());
        error.rejected = [400, 413].includes(response.status);
        throw error;
      }
      return await response.json().catch(() => null);
    } catch (err) {
      if (abort.signal.aborted) throw new Error(this.t("shotTimeout"));
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  /** One piece of an original (no ``piece`` = only ask): how many bytes the server has. */
  async _postChunk(item, offset, piece) {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), this._sendTimeout(piece));
    try {
      const form = new FormData();
      form.append("client_id", item.id);
      form.append("offset", String(offset));
      form.append("total", String(item.blob.size));
      if (piece) form.append("data", piece, "piece");
      const response = await this._hass.fetchWithAuth("/api/homestead/photo/chunk", { method: "POST", body: form, signal: abort.signal });
      if (!response.ok) {
        const error = new Error(`${response.status} ${(await response.text().catch(() => "")).slice(0, 120)}`.trim());
        error.rejected = [400, 413].includes(response.status);
        throw error;
      }
      return Number((await response.json()).received) || 0;
    } catch (err) {
      if (abort.signal.aborted) throw new Error(this.t("shotTimeout"));
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  /** The original: in one go when small, else piece by piece from what the server already has. */
  async _postOriginal(item) {
    if (item.blob.size <= CHUNK_BYTES) return this._postPhoto(item, item.blob, item.name, true);
    const total = item.blob.size;
    let received = await this._postChunk(item, 0, null);
    while (received < total) {
      const piece = item.blob.slice(received, Math.min(total, received + CHUNK_BYTES));
      const now = await this._postChunk(item, received, piece);
      // The server keeps the truth: less than expected (pieces lost) = go on from there; no progress = stop.
      if (now === received) throw new Error(this.t("shotTimeout"));
      received = now;
      PROGRESS.set(item.id, received);
      this._renderTop?.();
      if (this._loaded && !this._shot && !this._anyForm()) this._render();
    }
    return this._postPhoto(item, null, item.name, true, { chunked: true });
  }

  /**
   * Send a picture kept on the phone: null when the server has the original, else the error (kept on the item).
   * A big original over a slow network goes in two steps: first a light copy (LIGHT_PX, a few hundred KB) that
   * puts the photo on its zone or plant at once, then the original in its place when the network allows.
   */
  async _sendPending(item, { lightOnly = false } = {}) {
    if (SENDING.has(item.id)) return this.t("shotSending");
    SENDING.add(item.id);
    this._renderTop?.();
    let error = null;
    let rejected = false;
    try {
      if (!item.sent && (item.blob?.size || 0) > LIGHT_MIN_BYTES) {
        const light = await thumbnail(item.blob, LIGHT_PX).catch(() => null);
        if (light && light.size < item.blob.size) {
          const reply = await this._postPhoto(item, light, "light.jpg", false);
          Object.assign(item, { sent: true, error: null });
          await pendingPut(item).catch(() => null);
          await this._photoArrived(item, reply);
        }
      }
      if (!lightOnly) {
        const reply = await this._postOriginal(item);
        if (!item.sent) await this._photoArrived(item, reply);
      }
    } catch (err) {
      error = err.message || String(err);
      rejected = !!err.rejected;
    } finally {
      SENDING.delete(item.id);
    }
    if (error) {
      Object.assign(item, { error, rejected, tries: (item.tries || 0) + 1, last_try: Date.now() });
      await pendingPut(item).catch(() => null);
      if ((this._pendingList || []).some((p) => p.id === item.id)) this._pendingList = this._pendingList.map((p) => (p.id === item.id ? item : p));
      this._pendingChanged();
      return error;
    }
    if (lightOnly) {
      this._pendingChanged();
      return null;
    }
    await pendingDelete(item.id).catch(() => null);
    this._pendingList = (this._pendingList || []).filter((p) => p.id !== item.id);
    forgetBlobUrl(item.id);
    PROGRESS.delete(item.id);
    this._pendingChanged();
    return null;
  }

  /** The photo is on the server (light copy or original): guide, earlier tries, the round. Once per picture. */
  async _photoArrived(item, reply) {
    // Damage is no viewpoint of the zone: no guide, and it does not tick a photo round.
    if (isDamage(item)) return;
    // The new picture of a receipt takes the place of the old one.
    if (isReceipt(item)) {
      if (item.replace_photo && this._data.photos.some((p) => p.id === item.replace_photo)) await this._call("delete_photo", { id: item.replace_photo });
      return;
    }
    // The picture just taken is the next one's guide: keep a screen-sized copy, nothing to download later.
    if (reply?.id) {
      const guide = await thumbnail(item.blob, GUIDE_PX).catch(() => null);
      if (guide) await guidePut({ item: this._guideKey(item.item, item.view_id), photo_id: reply.id, blob: guide }).catch(() => null);
    }
    // A photo event of an earlier try that has no file, and the picture a redo replaces, go.
    if (item.empty_event && this._data.events.some((e) => e.id === item.empty_event)) await this._call("delete_event", { id: item.empty_event });
    if (item.replace_event && this._data.events.some((e) => e.id === item.replace_event)) await this._call("delete_event", { id: item.replace_event });
    // The round is ticked only now, once every viewpoint of the zone has its picture on the server (or was skipped);
    // a photo on its own counts when an open round waits for that zone.
    const task = this._data.tasks.find((t) => t.id === item.task_id && !t.done_on) || this._openPhotoTask(item.item);
    if (task && !(task.done_ids || []).includes(item.item) && !this._viewsLeft(task, item.item, { pending: false, also: [item.view_id || null] }).length)
      await this._call("complete_task", { id: task.id, items: [item.item] });
  }

  /** Pictures still on the phone: send them, oldest first (not the ones the server refused). */
  async _retryPending({ manual = false } = {}) {
    let items = [];
    try {
      items = await pendingAll();
    } catch {
      return;
    }
    // The ones this browser could not store are only in memory.
    items = [...items, ...(this._pendingList || []).filter((p) => p.unkept && !items.some((x) => x.id === p.id))];
    this._pendingList = items;
    // Tell the server at once (other addresses show it), not only after a long round of tries on a weak network;
    // with an empty queue too: the answer brings the photos waiting on the other addresses. And before sending:
    // the answer says which ones are on the server already.
    await this._syncQueue();
    items = this._pendingList;
    const todo = items.filter((p) => !p.rejected && p.target).sort((a, b) => a.id.localeCompare(b.id));
    if (!todo.length || this._retrying || (!manual && this._waitForWifi())) {
      if (items.length) this._pendingChanged();
      return;
    }
    this._retrying = true;
    let sent = 0;
    try {
      // First every light copy (a few hundred KB each: all the photos show up), then the originals.
      // A network failure ends the round (the next chance comes soon): no waiting for every photo to time out.
      // A refusal concerns that photo only: the others go on. "Already sending" is not a failure.
      const down = (item, error) => error && !item.rejected && error !== this.t("shotSending");
      let stop = false;
      for (const item of todo) {
        if (item.sent || (item.blob?.size || 0) <= LIGHT_MIN_BYTES) continue;
        if (down(item, await this._sendPending(item, { lightOnly: true }))) {
          stop = true;
          break;
        }
      }
      // Then the originals, smallest first: they finish quickly, a big one on a weak network does not hold them up.
      const bySize = [...todo].sort((a, b) => (a.blob?.size || 0) - (b.blob?.size || 0));
      for (const item of stop ? [] : bySize) {
        const error = await this._sendPending(item);
        if (!error) sent++;
        else if (down(item, error)) break;
      }
    } finally {
      this._retrying = false;
    }
    if (sent) this._showMessage(`✓ ${this.t("shotPendingSent", { count: sent })}`);
    else if (manual) this._showMessage(`⏳ ${this.t("shotStillPending")}`, true);
    this._pendingChanged();
  }

  /** Once, when the data first arrives: send what is waiting, and again whenever there is a chance it goes. */
  _startPhotoQueue() {
    QUEUE.panel = this;
    this._retryPending();
    setTimeout(() => this._prefetchGuides(), 5000);
    if (QUEUE.started) return;
    QUEUE.started = true;
    const again = () => {
      const panel = QUEUE.panel;
      if (!panel?.isConnected) return;
      if ((panel._pendingList || []).some((p) => !p.rejected)) panel._retryPending();
      else panel._reportQueue();
    };
    navigator.connection?.addEventListener?.("change", again);
    window.addEventListener("online", again);
    document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && again());
    setInterval(again, 5 * 60000);
  }

  /**
   * Each address of Home Assistant (at home, outside) has its own queue in the browser: tell the server this one's
   * list (no pictures) and learn the others', so a photo queued outside is not forgotten once at home.
   */
  _reportQueue() {
    clearTimeout(QUEUE.reportTimer);
    QUEUE.reportTimer = setTimeout(() => this._syncQueue(), 300);
  }

  /**
   * This queue to the server, the other addresses' queues back. With the last error of each picture (the server
   * writes it in the Home Assistant log), and the ones this phone can forget: already on the server in full
   * (picked from the gallery on another address) or given up there. Without that, a phone back on 4G would
   * send again originals of many MB that nobody needs.
   */
  async _syncQueue() {
    clearTimeout(QUEUE.reportTimer);
    const items = (this._pendingList || []).filter((p) => p.target).map((p) => ({
      id: p.id,
      item: p.item,
      view_id: p.view_id || null,
      done_on: p.done_on || null,
      sent: !!p.sent,
      ...(isDamage(p) || isReceipt(p) ? { target: p.target } : {}),
      error: p.error ? String(p.error).slice(0, 200) : null,
      tries: p.tries || 0,
      size: p.blob?.size || 0,
      name: p.saved_name || null,
      task_id: p.task_id || null,
    }));
    let reply;
    try {
      reply = await this._hass.callWS({ type: "homestead/photo/queue", origin: window.location.origin, items });
    } catch {
      return;
    }
    const drop = new Set((reply?.drop || []).filter((id) => !SENDING.has(id)));
    if (drop.size) {
      for (const id of drop) {
        await pendingDelete(id).catch(() => null);
        forgetBlobUrl(id);
        PROGRESS.delete(id);
      }
      this._pendingList = (this._pendingList || []).filter((p) => !drop.has(p.id));
    }
    const others = reply?.others || [];
    if (!drop.size && JSON.stringify(others) === JSON.stringify(this._otherQueues || [])) return;
    this._otherQueues = others;
    this._renderTop?.();
    if (this._loaded && !this._shot && !this._anyForm()) this._render();
  }

  /** "Not on the phone any more": the photo will never come; a light copy already sent stays as the photo. */
  async _forgetMissing(p) {
    if (!confirm(this.t(p.sent ? "shotForgetSentConfirm" : "shotForgetConfirm", { name: this._pendingName(p) }))) return;
    try {
      await this._hass.callWS({ type: "homestead/photo/forget", ids: [p.id] });
    } catch (err) {
      this._showMessage(`⚠️ ${err.message || err}`, true);
      return;
    }
    this._otherQueues = (this._otherQueues || []).map((q) => ({ ...q, items: q.items.filter((x) => x.id !== p.id) })).filter((q) => q.items.length);
    this._pendingChanged();
  }

  /** The queue changed: the bell, and the boxes that show it (not while the camera or a form is open). */
  _pendingChanged() {
    this._reportQueue();
    this._renderTop?.();
    if (this._loaded && !this._shot && !this._anyForm()) this._render();
  }

  /** What a waiting picture shows: the zone or plant with its viewpoint, or what a storm damaged. */
  _pendingName(p) {
    if (isDamage(p)) return `${this._stormThing(p.item) || this._itemName(p.item)} · ${this.t("stormTitle")}`;
    if (isReceipt(p)) return `🧾 ${this.t("projectReceipt")} · ${this._itemName(p.item)}`;
    return [this._itemName(p.item), this._views(p.item).length ? this._viewName(p.item, p.view_id) : null].filter(Boolean).join(" · ");
  }

  _pendingFor(id, view) {
    return (this._pendingList || []).filter((p) => p.item === id && !isDamage(p) && !isReceipt(p) && (view === undefined || (p.view_id || null) === (view || null)));
  }

  _pendingStatus(p) {
    if (!p.target) return `⏳ ${this.t("stormPhotoWaits")}`;
    if (p.sent) return `✓ ${this.t("shotLightSent")}${p.error ? ` · ${p.rejected ? "⛔" : "⏳"} ${p.error}` : ""}`;
    if (p.rejected) return `⛔ ${this.t("shotRejected", { error: p.error })}`;
    if (SENDING.has(p.id) && PROGRESS.has(p.id)) {
      const mb = (n) => (n / 2 ** 20).toLocaleString(this._lang(), { maximumFractionDigits: 1 });
      return `⏫ ${this.t("shotSendingProgress", { done: mb(PROGRESS.get(p.id)), total: mb(p.blob?.size || 0) })}`;
    }
    if (SENDING.has(p.id)) return `⏫ ${this.t("shotSending")}`;
    if (this._waitForWifi()) return `⏳ ${this.t("shotWaitWifi")}`;
    if (p.error) return `⏳ ${this.t("shotRetrying", { error: p.error })}`;
    return `⏳ ${this.t("shotPending")}`;
  }

  /** "⏳ 2 photos still on the phone": in the diary (all) and on a zone or plant (its own), with send, save and discard. */
  _pendingBox(target = null) {
    const items = (this._pendingList || []).filter((p) => !target || p.item === target).sort((a, b) => a.id.localeCompare(b.id));
    const others = (this._otherQueues || []).map((q) => ({ ...q, items: q.items.filter((p) => !target || p.item === target) })).filter((q) => q.items.length);
    if (!items.length && !others.length) return null;
    const discard = async (p) => {
      if (!confirm(this.t(p.sent ? "shotDiscardSentConfirm" : "shotDiscardConfirm"))) return;
      await pendingDelete(p.id).catch(() => null);
      forgetBlobUrl(p.id);
      this._pendingList = (this._pendingList || []).filter((x) => x.id !== p.id);
      this._pendingChanged();
    };
    // Once only: a picture saved in the gallery says so instead of offering it again.
    const save = async (p) => {
      p.saved_name = this._copyToPhone(p.blob, p.item, p.id);
      await pendingPut(p).catch(() => null);
      this._pendingChanged();
    };
    const row = (p) =>
      h(
        "div",
        { className: "pending-row" },
        h("span", { className: "shot-thumb" }, h("img", { src: blobUrl(p), alt: "" })),
        h(
          "span",
          { className: "main" },
          h("strong", {}, this._pendingName(p)),
          h("span", { className: `sub ${p.rejected ? "error" : ""}` }, `${this._date(p.done_on, false)} · ${this._pendingStatus(p)}`),
        ),
        h(
          "span",
          { className: "actions" },
          p.target ? null : h("button", { type: "button", onclick: () => this._openStormPhoto(p) }, `🌩️ ${this.t("stormAnswer")}`),
          p.saved_name
            ? h("span", { className: "sub saved-copy" }, `✓ ${this.t("shotInPhone")} · ${p.saved_name}`)
            : h("button", { type: "button", onclick: () => save(p) }, `💾 ${this.t("shotSaveCopy")}`),
          h("button", { type: "button", title: this.t("shotDiscard"), "aria-label": this.t("shotDiscard"), onclick: () => discard(p) }, "🗑"),
        ),
      );
    const sendable = items.some((p) => !p.rejected && p.target);
    // Taken on another address of Home Assistant (the app away from home): that browser storage cannot be read from
    // here, but the copies in the gallery can be picked, and the panel keeps only the ones still missing.
    const elsewhere = (q) => q.items.map((p) => this._missingRow(p));
    return h(
      "div",
      { className: "pending-box" },
      items.length ? h("strong", {}, `⏳ ${this._plural("shotQueue", items.length)}`) : null,
      items.map(row),
      others.length ? h("strong", {}, `📸 ${this._plural("shotMissing", others.reduce((n, q) => n + q.items.length, 0))}`) : null,
      others.flatMap(elsewhere),
      others.length ? this._galleryButton() : null,
      others.length ? h("p", { className: "hint", style: "white-space:normal" }, this.t("shotOtherHint")) : null,
      sendable ? h("button", { type: "button", className: "primary", disabled: this._retrying, onclick: () => this._retryPending({ manual: true }) }, `↻ ${this.t("shotSendNow")}`) : null,
      items.some((p) => p.rejected) ? h("p", { className: "hint", style: "white-space:normal" }, this.t("shotRejectedHint")) : null,
    );
  }

  /**
   * One photo missing from another address: what it is (the light copy if it reached the server, the zone or
   * plant, the day, the name of its copy in the gallery, its size) and "Not on the phone any more".
   */
  _missingRow(p) {
    const light = p.sent ? this._data.photos.find((x) => x.client_id === p.id) : null;
    const thumb = light ? h("img", { alt: "" }) : null;
    if (thumb) this._showProgressive(thumb, light, { full: false });
    const mb = p.size ? `${(p.size / 2 ** 20).toLocaleString(this._lang(), { maximumFractionDigits: 1 })} MB` : null;
    return h(
      "div",
      { className: "pending-row pending-other" },
      h("span", { className: "shot-thumb" }, thumb || "📷"),
      h(
        "span",
        { className: "main" },
        h("strong", {}, this._pendingName(p)),
        h("span", { className: "sub" }, [p.done_on ? this._date(p.done_on, false) : null, p.name || this.t("shotNoCopyName"), mb].filter(Boolean).join(" · ")),
        p.sent ? h("span", { className: "sub" }, this.t("shotMissingLight")) : null,
      ),
      h("span", { className: "actions" }, h("button", { type: "button", onclick: () => this._forgetMissing(p) }, `✕ ${this.t("shotForget")}`)),
    );
  }

  /** Photos taken on another address of the app and not on the server yet (the server drops those that arrived). */
  _missingElsewhere() {
    return (this._otherQueues || []).flatMap((q) => q.items).filter((p) => isDamage(p) || this._photoRecord(p.item));
  }

  /** In the photo options: the photos still missing from the other address of the app, and the gallery button. */
  _galleryRow() {
    const count = this._missingElsewhere().length;
    return h(
      "div",
      { className: "module-row gallery-row" },
      h(
        "span",
        { className: "main" },
        h("strong", {}, `${this.t("photoGallery")} · ${count ? this.t("photoGalleryCount", { count }) : this.t("photoGalleryNone")}`),
        h("span", { className: "sub", style: "white-space:normal" }, this.t("photoGallerySub")),
        this._galleryButton(),
      ),
    );
  }

  /** "📂 Choose from the gallery": several pictures at once, even the whole day; only the missing ones are kept. */
  _galleryButton(label = "shotGalleryPick") {
    const input = h("input", { type: "file", accept: "image/*", multiple: true, hidden: true, onchange: (ev) => this._fromGallery([...ev.target.files]) });
    return h(
      "div",
      { className: "row" },
      h("button", { type: "button", className: "primary", disabled: !!this._galleryBusy, onclick: () => input.click() }, `📂 ${this.t(label)}`),
      input,
    );
  }

  /**
   * Pictures picked in the gallery: each one is matched to a missing photo by its exact size in bytes (a file is
   * the same bytes on every address), the saved name breaking a tie; the others (photos of the phone, copies
   * saved twice, photos already sent) are left out. Matched ones go through the usual queue, with the same id as
   * on the other address: the server keeps one photo, and the other address forgets it when it opens.
   */
  async _fromGallery(files) {
    const missing = this._missingElsewhere();
    const base = (name) => (name || "").replace(/\.[^.]+$/, "").replace(/ ?\(\d+\)$/, "").toLowerCase();
    const taken = new Set();
    const found = [];
    for (const file of files) {
      const same = missing.filter((p) => !taken.has(p.id) && p.size && p.size === file.size);
      const match = same.find((p) => p.name && base(p.name) === base(file.name)) || same[0];
      if (!match) continue;
      taken.add(match.id);
      found.push([match, file]);
    }
    if (!found.length) {
      this._showMessage(`⚠️ ${this.t("shotGalleryNone", { count: files.length })}`, true);
      return;
    }
    this._galleryBusy = true;
    for (const [p, file] of found) {
      const item = {
        id: p.id,
        blob: file,
        name: file.name,
        item: p.item,
        view_id: p.view_id || null,
        target: p.target || { [this._photoKey(p.item)]: p.item },
        ...(p.target && !isReceipt(p) ? { storm: this._stormRef(p.target) } : {}),
        done_on: p.done_on || today(),
        task_id: p.task_id || null,
        // The light copy is on the server already: only the original goes.
        sent: !!p.sent,
        saved_name: file.name,
      };
      await pendingPut(item).catch(() => null);
      this._pendingList = [...(this._pendingList || []).filter((x) => x.id !== item.id), item];
    }
    this._pendingChanged();
    this._showMessage(`✓ ${this.t("shotGalleryFound", { found: found.length, ignored: files.length - found.length })}`);
    try {
      await this._retryPending({ manual: true });
    } finally {
      this._galleryBusy = false;
      this._reportQueue();
      this._pendingChanged();
    }
  }

  /** The bell: photos that did not reach the server. */
  _pendingNotice() {
    const items = this._pendingList || [];
    const missing = this._missingElsewhere().length;
    if (!items.length && !missing) return null;
    if (!items.length) return { icon: "📸", text: this._plural("shotMissing", missing), sub: this.t("shotGalleryPick"), level: "warn", open: () => this._setTab("diary") };
    const rejected = items.filter((p) => p.rejected).length;
    return {
      icon: "⏳",
      text: this._plural("shotQueue", items.length),
      sub: rejected ? this.t("shotQueueRejected", { count: rejected }) : items.some((p) => p.error) ? this.t("shotQueueRetry") : this.t("shotPending"),
      level: rejected ? "late" : "warn",
      open: () => this._setTab("diary"),
    };
  }

  // ----- the history of a zone or plant -----

  /** Columns: the plan periods (or the months), rows: the years; one viewpoint at a time; tap a picture, compare two, play them all. */
  _photoHistoryBox(target) {
    const all = this._planPhotos(target);
    const plan = this._photoPlan();
    const inPlan = plan && [...(plan.zone_ids || []), ...(plan.planting_ids || [])].includes(target);
    const pending = this._pendingBox(target);
    const takeNow = h("button", { type: "button", onclick: () => this._openShot(null, target) }, `📸 ${this.t("shotNow")}`);
    if (!all.length && !inPlan && !this._views(target).length) return pending ? h("div", {}, pending, h("div", { className: "row" }, takeNow)) : h("div", { className: "row" }, takeNow);
    const tabs = this._viewTabs(target);
    const chosen = this._historyView?.[target];
    const view = tabs.includes(chosen) && chosen !== undefined ? chosen : chosen === "all" ? "all" : tabs.find((v) => this._planPhotos(target, v).length) ?? tabs[0];
    const photos = view === "all" ? all : this._planPhotos(target, view);
    const pickView = (v) => {
      this._historyView = { ...this._historyView, [target]: v };
      this._comparePick = null;
      this._render();
    };
    const viewChips =
      tabs.length > 1
        ? h(
            "div",
            { className: "work-chips view-chips" },
            tabs.map((v) => h("button", { type: "button", className: v === view ? "active" : "", onclick: () => pickView(v) }, `${this._viewName(target, v)} · ${this._planPhotos(target, v).length}`)),
            h("button", { type: "button", className: view === "all" ? "active" : "", onclick: () => pickView("all") }, this.t("viewAll")),
          )
        : null;
    // Columns: the plan periods; a photo far from all of them (an older plan) gets a column for its month.
    const monthName = (m) => new Intl.DateTimeFormat(this._lang(), { month: "short" }).format(new Date(2026, Number(m) - 1, 15));
    const periods = plan && !plan.every_weeks ? plan.periods : [];
    const columns = periods.map((p) => ({
      label: this._periodLabel(p),
      start: `${String(p.month).padStart(2, "0")}-${String(PHOTO_PARTS[p.part] || 1).padStart(2, "0")}`,
    }));
    const inPeriod = (photo) =>
      // Up to 45 days after the start: rescheduled photos still belong to their period.
      columns.findIndex((c) => {
        const start = `${photo.taken_on.slice(0, 4)}-${c.start}`;
        return start <= photo.taken_on && photo.taken_on <= addDays(start, 45);
      });
    for (const photo of photos)
      if (inPeriod(photo) < 0 && !columns.some((c) => c.month === photo.taken_on.slice(5, 7)))
        columns.push({ label: monthName(photo.taken_on.slice(5, 7)), start: `${photo.taken_on.slice(5, 7)}-01`, month: photo.taken_on.slice(5, 7) });
    columns.sort((a, b) => a.start.localeCompare(b.start));
    const cellOf = (photo) => {
      const i = inPeriod(photo);
      return i >= 0 ? i : columns.findIndex((c) => c.month === photo.taken_on.slice(5, 7));
    };
    const years = [...new Set(photos.map((p) => p.taken_on.slice(0, 4)))].sort().reverse();
    // A cell can hold several pictures (an extra photo, a redo kept by hand): the round's one first.
    const roundDays = this._data.tasks
      .filter((t) => t.plan_id && [...(t.zone_ids || []), ...(t.planting_ids || [])].includes(target))
      .map((t) => [t.due_on, t.done_on && t.done_on > (t.due_until || t.due_on) ? t.done_on : t.due_until || t.due_on]);
    const fromRound = (photo) => roundDays.some(([a, b]) => a <= photo.taken_on && photo.taken_on <= b);
    const grid = new Map();
    for (const photo of photos) {
      const key = `${photo.taken_on.slice(0, 4)}:${cellOf(photo)}`;
      grid.set(key, [...(grid.get(key) || []), photo]);
    }
    for (const cell of grid.values()) cell.sort((a, b) => fromRound(b) - fromRound(a) || a.taken_on.localeCompare(b.taken_on));
    const compare = this._comparePick?.target === target ? this._comparePick : null;
    const thumb = (cell) => {
      const photo = cell[0];
      const img = h("img", { alt: this._date(photo.taken_on), loading: "lazy" });
      this._photoUrl(photo.id, true).then((url) => (img.src = url));
      return h(
        "button",
        {
          type: "button",
          className: `history-cell${compare?.ids.includes(photo.id) ? " picked" : ""}`,
          title: this._date(photo.taken_on),
          onclick: () => {
            if (!compare) return this._showPlanPhoto(photo, cell, target);
            compare.ids = compare.ids.includes(photo.id) ? compare.ids.filter((x) => x !== photo.id) : [...compare.ids, photo.id].slice(-2);
            if (compare.ids.length === 2) {
              const [a, b] = compare.ids.map((id) => photos.find((p) => p.id === id)).sort((x, y) => x.taken_on.localeCompare(y.taken_on));
              this._comparePick = null;
              this._showCompare(a, b);
            }
            this._render();
          },
        },
        img,
        h("span", {}, this._date(photo.taken_on, false)),
        cell.length > 1 ? h("b", { className: "history-more" }, `+${cell.length - 1}`) : null,
      );
    };
    // Several angles mixed in the main viewpoint: suggest sorting them once.
    const unsorted = !this._views(target).length && all.length >= 3;
    return h(
      "div",
      { className: "seasons photo-history" },
      h("div", { className: "row header" }, h("h3", {}, `📸 ${this.t("photoHistory")}`), h("span", { className: "sub", style: "flex:none" }, this._plural("photoCount", all.length))),
      pending,
      viewChips,
      photos.length
        ? h(
            "div",
            { className: "history-grid", style: `grid-template-columns: 3.2em repeat(${columns.length}, minmax(0, 1fr))` },
            h("span"),
            columns.map((c) => h("span", { className: "sub" }, c.label)),
            years.flatMap((year) => [
              h("b", {}, year),
              ...columns.map((_, i) => (grid.get(`${year}:${i}`) ? thumb(grid.get(`${year}:${i}`)) : h("span", { className: "history-empty" }))),
            ]),
          )
        : h("p", { className: "hint" }, this.t("photoHistoryEmpty")),
      unsorted ? h("p", { className: "hint", style: "white-space:normal" }, this.t("viewsSuggest")) : null,
      h(
        "div",
        { className: "row" },
        takeNow,
        photos.length > 1
          ? [
              h(
                "button",
                {
                  type: "button",
                  className: compare ? "active" : "",
                  onclick: () => {
                    this._comparePick = compare ? null : { target, ids: [] };
                    this._render();
                  },
                },
                compare ? this.t("photoComparePick") : `↔ ${this.t("photoCompare")}`,
              ),
              h("button", { type: "button", onclick: () => this._playTimelapse(photos) }, `▶ ${this.t("photoTimelapse")}`),
            ]
          : null,
        all.length > 1 || this._views(target).length ? h("button", { type: "button", onclick: () => this._openViews(target) }, `🧩 ${this.t("viewsEdit")}`) : null,
      ),
    );
  }

  /** One picture of the history, with the others of its cell (‹ ›), redo, move to another viewpoint and delete. */
  _showPlanPhoto(photo, cell = [photo], target = null) {
    let i = Math.max(0, cell.findIndex((p) => p.id === photo.id));
    const img = h("img", { alt: "" });
    const label = h("span", {});
    const link = h("a", { target: "_blank" }, `⬇ ${this.t("photoOriginal")}`);
    const views = target ? this._views(target) : [];
    const move = views.length
      ? h(
          "select",
          {
            "aria-label": this.t("viewMove"),
            onchange: async (ev) => {
              const view = ev.target.value || null;
              if (await this._saveViews(target, views, { [cell[i].event_id]: view })) {
                this._showMessage(`✓ ${this.t("viewMoved", { name: this._viewName(target, view) })}`);
                close();
              }
            },
          },
          h("option", { value: "__", disabled: true }, `${this.t("viewMove")}…`),
          [...views, { id: "", name: this.t("viewMain") }].map((v) => h("option", { value: v.id }, v.name)),
        )
      : null;
    const project = target && this._projectOf(target);
    const edit = h("span", { className: "row" });
    const show = () => {
      const current = cell[i];
      if (project) edit.replaceChildren(...this._projectPhotoEdit(current, () => close()));
      img.alt = this._date(current.taken_on);
      label.textContent = [cell.length > 1 ? `${this._date(current.taken_on)} (${i + 1}/${cell.length})` : this._date(current.taken_on), views.length ? this._viewName(target, current.view_id) : null, project ? this._photoCaption(current) : null].filter(Boolean).join(" · ");
      link.download = `${current.taken_on}.jpg`;
      if (move) move.value = "__";
      this._showProgressive(img, current);
      this._photoUrl(current.id).then((url) => (link.href = url));
    };
    const step = (d) => {
      i = (i + d + cell.length) % cell.length;
      show();
    };
    const close = () => overlay.remove();
    const redo = () => {
      close();
      this._openShot(null, target, { replace: cell[i] });
    };
    const remove = async () => {
      if (!confirm(this.t("confirmDeletePhoto"))) return;
      // The photo event exists only for its picture: it goes with it.
      if (await this._call("delete_event", { id: cell[i].event_id })) close();
    };
    const overlay = h(
      "div",
      { className: "lightbox", onclick: (ev) => ev.target === overlay && close() },
      img,
      h(
        "div",
        { className: "row" },
        cell.length > 1 ? h("button", { type: "button", "aria-label": "‹", onclick: () => step(-1) }, "‹") : null,
        label,
        cell.length > 1 ? h("button", { type: "button", "aria-label": "›", onclick: () => step(1) }, "›") : null,
        link,
        project ? edit : null,
        move,
        target ? h("button", { type: "button", onclick: redo }, `🔁 ${this.t("shotRedo")}`) : null,
        target ? h("button", { type: "button", className: "danger", onclick: remove }, this.t("delete")) : null,
        h("button", { type: "button", onclick: close }, this.t("close")),
      ),
    );
    show();
    this.shadowRoot.append(overlay);
  }

  // ----- viewpoints of a zone: name them, and sort the photos taken so far (grouped by likeness) -----

  _openViews(target) {
    this._clearSelection();
    this._viewsPage = { target, groups: null, picked: new Set(), loading: true };
    this._render();
    this._proposeGroups(target).then((groups) => {
      if (this._viewsPage?.target !== target) return;
      Object.assign(this._viewsPage, { groups, loading: false });
      this._render();
    });
  }

  /**
   * The viewpoints as groups of photos: the named ones with theirs, then the photos without a viewpoint sorted by
   * likeness (a small picture fingerprint, worked out on this device): close to a group = in it, else a new group.
   */
  async _proposeGroups(target) {
    const groups = this._views(target).map((v) => ({ id: v.id, name: v.name, photos: this._planPhotos(target, v.id).map((p) => ({ ...p })) }));
    const loose = this._planPhotos(target, null);
    const prints = new Map();
    await Promise.all([...groups.flatMap((g) => g.photos), ...loose].map(async (p) => prints.set(p.id, await this._photoPrint(p))));
    const distance = (a, b) => {
      if (!a || !b) return 1;
      let d = 0;
      for (let i = 0; i < a.length; i++) d += a[i] !== b[i];
      return d / a.length;
    };
    const near = (group, print) => Math.min(1, ...group.photos.slice(-4).map((p) => distance(prints.get(p.id), print)));
    for (const photo of loose) {
      const print = prints.get(photo.id);
      const scores = groups.map((g) => [g, near(g, print)]).sort((a, b) => a[1] - b[1]);
      const [best, second] = scores;
      if (print && best && best[1] <= LIKE) {
        best[0].photos.push({ ...photo, doubt: best[1] > SURE || (second && second[1] - best[1] < 0.04) });
      } else {
        groups.push({ id: null, name: this._views(target).length || loose.length > 1 ? "" : this.t("viewMain"), photos: [{ ...photo, doubt: !print }] });
      }
    }
    return groups;
  }

  /** A fingerprint of a picture: each pixel brighter or darker than its right and lower neighbours, on a 17 × 17 grey copy. */
  async _photoPrint(photo) {
    if (PRINTS.has(photo.id)) return PRINTS.get(photo.id);
    let print = null;
    try {
      const response = await fetch(await this._photoUrl(photo.id, !!photo.thumb));
      const bitmap = await createImageBitmap(await response.blob());
      const canvas = document.createElement("canvas");
      canvas.width = 17;
      canvas.height = 17;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      ctx.drawImage(bitmap, 0, 0, 17, 17);
      const { data } = ctx.getImageData(0, 0, 17, 17);
      const grey = (x, y) => {
        const i = (y * 17 + x) * 4;
        return data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11;
      };
      print = new Uint8Array(512);
      for (let y = 0; y < 16; y++)
        for (let x = 0; x < 16; x++) {
          print[y * 16 + x] = grey(x, y) > grey(x + 1, y) ? 1 : 0;
          print[256 + y * 16 + x] = grey(x, y) > grey(x, y + 1) ? 1 : 0;
        }
    } catch {
      print = null;
    }
    PRINTS.set(photo.id, print);
    return print;
  }

  _renderViews() {
    const page = this._viewsPage;
    const target = page.target;
    const close = () => {
      this._viewsPage = null;
      this._backToTarget(target);
    };
    const head = [
      h("button", { type: "button", className: "back", onclick: close }, `‹ ${this._itemName(target)}`),
      h("h2", {}, `🧩 ${this.t("viewsTitle")}`),
      h("p", { className: "hint", style: "white-space:normal" }, this.t("viewsHint")),
    ];
    if (page.loading) return [...head, h("p", { className: "hint" }, `⏳ ${this.t("viewsLoading")}`)];
    const groups = page.groups;
    const picked = page.picked;
    const redraw = () => this._render();
    const moveHere = (group) => {
      for (const g of groups) {
        const moving = g.photos.filter((p) => picked.has(p.id));
        if (g !== group) g.photos = g.photos.filter((p) => !picked.has(p.id));
        if (g !== group) group.photos.push(...moving.map((p) => ({ ...p, doubt: false })));
      }
      group.photos.sort((a, b) => a.taken_on.localeCompare(b.taken_on));
      picked.clear();
      redraw();
    };
    const tile = (p) => {
      const img = h("img", { alt: this._date(p.taken_on), loading: "lazy" });
      this._photoUrl(p.id, !!p.thumb).then((url) => (img.src = url));
      return h(
        "button",
        {
          type: "button",
          className: `view-tile${picked.has(p.id) ? " picked" : ""}${p.doubt ? " doubt" : ""}`,
          title: this._date(p.taken_on),
          "aria-pressed": picked.has(p.id) ? "true" : "false",
          onclick: () => {
            if (picked.has(p.id)) picked.delete(p.id);
            else picked.add(p.id);
            redraw();
          },
        },
        img,
        h("span", {}, this._date(p.taken_on, false)),
      );
    };
    const groupBox = (g, i) => {
      const name = h("input", { type: "text", value: g.name, placeholder: this.t("viewNamePlaceholder", { n: i + 1 }), maxLength: 60, oninput: (ev) => (g.name = ev.target.value) });
      return h(
        "div",
        { className: "view-group" },
        h(
          "div",
          { className: "row" },
          h("label", { style: "display:grid;flex:1;gap:2px" }, h("span", { className: "sub" }, this.t("viewName")), name),
          h("span", { className: "sub", style: "flex:none" }, this._plural("photoCount", g.photos.length)),
          picked.size ? h("button", { type: "button", className: "primary", onclick: () => moveHere(g) }, `⤵ ${this.t("viewMoveHere")}`) : null,
          !g.photos.length ? h("button", { type: "button", "aria-label": this.t("delete"), onclick: () => (groups.splice(groups.indexOf(g), 1), redraw()) }, "✕") : null,
        ),
        h("div", { className: "view-tiles" }, g.photos.map(tile)),
      );
    };
    const save = async () => {
      const kept = groups.filter((g) => g.photos.length || g.id || g.name.trim());
      for (const g of kept) g.id ||= this._newViewId();
      const views = kept.map((g, i) => ({ id: g.id, name: g.name.trim() || this.t("viewNamePlaceholder", { n: i + 1 }) }));
      const assign = {};
      for (const g of kept) for (const p of g.photos) if ((p.view_id || null) !== g.id) assign[p.event_id] = g.id;
      if (!(await this._saveViews(target, views, assign))) return;
      this._showMessage(`✓ ${this.t("viewsSaved", { count: views.length })}`);
      close();
    };
    return [
      ...head,
      groups.some((g) => g.photos.some((p) => p.doubt)) ? h("p", { className: "hint warn", style: "white-space:normal" }, this.t("viewsDoubt")) : null,
      picked.size ? h("p", { className: "sub" }, this.t("viewsPicked", { count: picked.size })) : null,
      ...groups.map(groupBox),
      h("button", { type: "button", onclick: () => (groups.push({ id: null, name: "", photos: [] }), redraw()) }, `＋ ${this.t("viewNewGroup")}`),
      h("div", { className: "row" }, h("button", { type: "button", className: "primary", onclick: save }, `✔ ${this.t("viewsSave")}`), h("button", { type: "button", onclick: close }, this.t("cancel"))),
    ];
  }

  /** Two pictures one over the other: drag to wipe from one to the other. */
  _showCompare(a, b) {
    const before = h("img", { alt: this._date(a.taken_on) });
    const after = h("img", { alt: this._date(b.taken_on), className: "compare-top", style: "clip-path: inset(0 0 0 50%)" });
    this._showProgressive(before, a);
    this._showProgressive(after, b);
    const wipe = h("input", { type: "range", min: 0, max: 100, value: 50, oninput: (ev) => (after.style.clipPath = `inset(0 0 0 ${ev.target.value}%)`) });
    const overlay = h(
      "div",
      { className: "lightbox" },
      h("div", { className: "compare-stage" }, before, after),
      wipe,
      h("div", { className: "row" }, h("span", {}, `${this._date(a.taken_on)} ↔ ${this._date(b.taken_on)}`), h("button", { type: "button", onclick: () => overlay.remove() }, this.t("close"))),
    );
    this.shadowRoot.append(overlay);
  }

  _playTimelapse(photos) {
    const img = h("img", { alt: "" });
    const label = h("span", {});
    let i = 0;
    const show = () => {
      const photo = photos[i % photos.length];
      this._showProgressive(img, photo);
      label.textContent = this._date(photo.taken_on);
      i += 1;
    };
    show();
    const timer = setInterval(show, 1200);
    const overlay = h(
      "div",
      { className: "lightbox" },
      img,
      h(
        "div",
        { className: "row" },
        label,
        h(
          "button",
          {
            type: "button",
            onclick: () => {
              clearInterval(timer);
              overlay.remove();
            },
          },
          this.t("close"),
        ),
      ),
    );
    this.shadowRoot.append(overlay);
  }
}
