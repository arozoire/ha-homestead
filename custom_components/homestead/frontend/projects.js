// Garden projects: something to build or redo, with a budget, photos, receipts and notes (an easy archive, no planning).
// Methods of the panel (see mixin in core.js).

const V = new URL(import.meta.url).search;
const {
  h,
  today,
  daysBetween,
  pendingPut,
  PROJECTS_KEY,
} = await import(`./core.js${V}`);

const STATUSES = ["idea", "active", "paused", "done", "abandoned"];
const STATUS_ICONS = { idea: "💡", active: "🔨", paused: "⏸", done: "✔", abandoned: "✕" };
// Close-ups (a label, a sketch) have no angle to line up with: photos.js shows no picture over the camera.
const DETAILS = "detail";

class ProjectMethods {
  /** The page is off until switched on (Altro → Modules). */
  _projectsOn() {
    return this._data.settings?.projects === true;
  }

  _projectsModuleRow() {
    const count = (this._data.projects || []).length;
    return h(
      "label",
      { className: "module-row" },
      h("span", { style: "font-size:22px" }, "🔨"),
      h("span", { className: "main" }, h("strong", {}, this.t("tabProjects")), h("span", { className: "sub" }, [this.t("modSub_projects"), count || null].filter(Boolean).join(" · "))),
      h("input", {
        type: "checkbox",
        checked: this._projectsOn(),
        onchange: async (ev) => {
          const on = ev.target.checked;
          if (!(await this._call("set_modules", { projects: on }))) return void (ev.target.checked = !on);
          this._data.settings = { ...this._data.settings, projects: on };
          // Just switched on: at hand on this phone too (✕ in the list below takes it away).
          if (on && !this._shortcuts().includes(PROJECTS_KEY)) this._setShortcuts([...this._shortcuts(), PROJECTS_KEY]);
          this._showMessage(on || !count ? "" : `ℹ️ ${this.t("modOffKept")}`);
          this._render();
        },
      }),
    );
  }

  /** In the expense form: a plant bought for the hedge counts in the project too (once in the year's total). */
  _projectSelect(f) {
    const list = this._data.projects.filter((p) => p.status !== "abandoned" || p.id === f.project_id).sort((a, b) => a.name.localeCompare(b.name));
    return this._selectField(f, "project_id", [["", this.t("noZone")], ...list.map((p) => [p.id, p.name])]);
  }

  _projectOf(id) {
    return id ? (this._data.projects || []).find((p) => p.id === id) || null : null;
  }

  /** Whole amounts without cents (a budget is one figure). */
  _moneyShort(value) {
    if (value % 1) return this._money(value);
    try {
      return new Intl.NumberFormat(this._lang(), { style: "currency", currency: this._hass.config.currency || "EUR", maximumFractionDigits: 0, minimumFractionDigits: 0 }).format(value);
    } catch {
      return this._money(value);
    }
  }

  _projectExpenses(id, upkeep = false) {
    return this._data.expenses.filter((e) => e.project_id === id && !!e.upkeep === upkeep).sort((a, b) => b.spent_on.localeCompare(a.spent_on));
  }

  /** Spent so far (sales taken off); ``upkeep`` = after the end. */
  _projectCost(id, upkeep = false) {
    return Math.round(this._projectExpenses(id, upkeep).reduce((sum, e) => sum + (e.income ? -e.amount : e.amount), 0) * 100) / 100;
  }

  _projectsIn(status) {
    const day = (p) => p.finished_on || p.status_on || p.started_on || p.created_on || "";
    return (this._data.projects || []).filter((p) => p.status === status).sort((a, b) => day(b).localeCompare(day(a)) || a.name.localeCompare(b.name));
  }

  _projectsMenuSub() {
    return this.t("projectsMenu", { active: this._projectsIn("active").length, ideas: this._plural("projectIdea", this._projectsIn("idea").length) });
  }

  _projectDays(p) {
    return this._plural("projectDay", Math.max(1, daysBetween(p.started_on, p.finished_on)));
  }

  _monthYear(iso) {
    return iso ? new Intl.DateTimeFormat(this._lang(), { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${iso}T12:00:00Z`)) : "";
  }

  // ----- the list -----

  /** The latest photo (of the finished work: the last one before the end), or the icon of its status. */
  _projectCover(p, className, full = false) {
    const photos = this._planPhotos(p.id);
    const wide = photos.filter((x) => !this._isDetail(x.view_id));
    const pool = wide.length ? wide : photos;
    const photo = pool.filter((x) => !p.finished_on || x.taken_on <= p.finished_on).at(-1) || pool.at(-1);
    const box = h("span", { className }, photo ? null : STATUS_ICONS[p.status]);
    if (photo) {
      const img = h("img", { alt: "" });
      this._showProgressive(img, photo, { full });
      box.append(img);
    }
    return box;
  }

  _budgetBar(spent, budget) {
    if (!budget) return null;
    const share = Math.max(0, Math.min(100, (spent / budget) * 100));
    return h("div", { className: `project-bar${spent > budget ? " over" : ""}` }, h("span", { style: `width:${share}%` }));
  }

  _renderProjects() {
    const section = (title, side, ...content) => h("section", { className: "project-section" }, h("div", { className: "row header" }, h("h3", {}, title), h("span", { className: "sub", style: "flex:none" }, side)), ...content);
    const count = (n) => String(n);
    const spentOn = (list) => list.reduce((sum, p) => sum + this._projectCost(p.id), 0);
    const [ideas, active, paused, done, gone] = STATUSES.map((s) => this._projectsIn(s));
    const estimate = ideas.reduce((sum, p) => sum + (p.budget || 0), 0);
    const list = (rows) => h("div", { className: "home-card project-list" }, rows);
    const total = (items) => [count(items.length), spentOn(items) ? this._moneyShort(spentOn(items)) : null].filter(Boolean).join(" · ");
    const goneList = list(gone.map((p) => this._projectRow(p)));
    const all = this._data.projects || [];
    return [
      h("div", { className: "row header" }, h("h2", {}, `🔨 ${this.t("tabProjects")}`), h("button", { type: "button", className: "primary", style: "flex:none", onclick: () => this._projectSheet() }, `＋ ${this.t("projectNew")}`)),
      all.length ? null : h("p", { className: "hint", style: "white-space:normal" }, this.t("projectsEmpty")),
      active.length ? section(this.t("ps_active"), count(active.length), h("div", { className: "project-cards" }, active.map((p) => this._projectCard(p)))) : null,
      h(
        "div",
        { className: "project-columns" },
        h(
          "div",
          {},
          paused.length ? section(this.t("ps_paused"), count(paused.length), list(paused.map((p) => this._projectRow(p)))) : null,
          ideas.length ? section(this.t("ps_idea"), [this._plural("projectIdea", ideas.length), estimate ? `~${this._moneyShort(estimate)}` : null].filter(Boolean).join(" · "), list(ideas.map((p) => this._projectIdea(p)))) : null,
        ),
        h(
          "div",
          {},
          done.length ? section(this.t("projectsDone"), total(done), list(done.map((p) => this._projectRow(p)))) : null,
          !gone.length
            ? null
            : this._narrow
              ? this._projectFold("gone", h("span", {}, this.t("projectsAbandoned"), h("span", { className: "sub" }, ` · ${gone.length}`)), gone.map((p) => this._projectRow(p)))
              : section(this.t("projectsAbandoned"), total(gone), goneList),
        ),
      ),
    ].filter(Boolean);
  }

  /** A box that stays open or closed when the page is drawn again. */
  _projectFold(key, title, content, open = false) {
    const isOpen = this._projectOpen?.[key] ?? open;
    const box = h("details", { className: "home-card project-fold", open: isOpen }, h("summary", {}, title), content);
    box.addEventListener("toggle", () => (this._projectOpen = { ...this._projectOpen, [key]: box.open }));
    return box;
  }

  /** In progress: the latest photo, spent and budget, and the two things done most often without opening it. */
  _projectCard(p) {
    const spent = this._projectCost(p.id);
    const photos = this._planPhotos(p.id);
    return h(
      "article",
      { className: "home-card project-card" },
      h(
        "button",
        { type: "button", className: "project-main", onclick: () => this._openProject(p.id) },
        this._projectCover(p, "project-photo", true),
        h("span", { className: "project-title" }, h("strong", {}, p.name), h("span", {}, h("b", {}, this._moneyShort(spent)), p.budget ? h("span", { className: "sub" }, ` ${this.t("projectOf", { budget: this._moneyShort(p.budget) })}`) : null)),
        this._budgetBar(spent, p.budget),
        h("span", { className: "sub" }, [this.t("projectSince", { date: this._date(p.started_on) }), photos.length ? `${this._plural("photoCount", photos.length)}, ${this.t("projectLastPhoto", { date: this._date(photos.at(-1).taken_on, false) })}` : null].filter(Boolean).join(" · ")),
      ),
      this._projectButtons(p),
    );
  }

  _projectButtons(p, primary = false) {
    const className = primary ? "primary" : "";
    return h(
      "div",
      { className: "row project-buttons" },
      h("button", { type: "button", className, onclick: () => this._openShot(null, p.id) }, `📸 ${this.t("projectPhoto")}`),
      h("button", { type: "button", className, onclick: () => this._projectExpenseSheet(p) }, `＋ ${this.t("projectExpense")}`),
    );
  }

  _projectRow(p) {
    const spent = this._projectCost(p.id);
    const when =
      p.status === "done"
        ? `${this._monthYear(p.finished_on)} · ${this._projectDays(p)}`
        : p.status === "paused"
          ? this.t("projectStoppedOn", { date: this._date(p.status_on) })
          : this._monthYear(p.status_on);
    return h(
      "button",
      { type: "button", className: `project-row ${p.status}`, onclick: () => this._openProject(p.id) },
      this._projectCover(p, "project-thumb"),
      h("span", { className: "main" }, h("strong", {}, p.name), h("span", { className: "sub" }, when), p.reason ? h("span", { className: "sub" }, `«${p.reason}»`) : null),
      h("span", { className: `project-sum${p.budget && spent > p.budget ? " over" : ""}` }, h("b", {}, this._moneyShort(spent)), p.budget ? h("span", { className: "sub" }, this.t("projectOf", { budget: this._moneyShort(p.budget) })) : null),
    );
  }

  _projectIdea(p) {
    return h(
      "div",
      { className: "project-idea" },
      h(
        "button",
        { type: "button", className: "project-row", onclick: () => this._openProject(p.id) },
        h("span", { className: "main" }, h("strong", {}, p.name), h("span", { className: "sub" }, this.t("projectInList", { year: (p.created_on || today()).slice(0, 4) }))),
        p.budget ? h("b", {}, `~${this._moneyShort(p.budget)}`) : null,
      ),
      h("button", { type: "button", onclick: () => this._setProjectStatus(p, "active") }, this.t("projectStart")),
    );
  }

  // ----- the page of a project -----

  _openProject(id, fresh = false) {
    if (!this._projectOf(id) && !fresh) return;
    this._freshProject = fresh ? id : null;
    this._clearSelection();
    this._tab = "project";
    this._projectId = id;
    this._showMessage("");
    this._render();
  }

  _renderProject() {
    const p = this._projectOf(this._projectId);
    if (!p && this._freshProject === this._projectId) return [h("p", { className: "hint" }, "…")];
    const back = h("button", { type: "button", className: "back", onclick: () => this._setTab("projects") }, `‹ ${this.t("tabProjects")}`);
    if (!p) return [back, h("p", { className: "hint" }, this.t("projectsEmpty"))];
    const done = p.status === "done";
    const photos = this._planPhotos(p.id);
    const during = photos.filter((x) => !p.finished_on || x.taken_on <= p.finished_on);
    const later = p.finished_on ? photos.filter((x) => x.taken_on > p.finished_on) : [];
    const when =
      p.status === "idea"
        ? this.t("projectInList", { year: (p.created_on || today()).slice(0, 4) })
        : done
          ? `${this._date(p.started_on)} → ${this._date(p.finished_on)}`
          : p.status === "active"
            ? this.t("projectSince", { date: this._date(p.started_on) })
            : this.t(p.status === "paused" ? "projectStoppedOn" : "projectAbandonedOn", { date: this._date(p.status_on) });
    const expenses = this._projectExpenses(p.id);
    const spent = this._projectCost(p.id);
    const count = (label, side) => h("span", {}, label, h("span", { className: "sub" }, ` · ${side}`));
    return [
      back,
      h(
        "div",
        { className: "project-head" },
        h("div", { className: "row header" }, h("h2", {}, p.name), h("button", { type: "button", style: "flex:none", onclick: () => this._projectSheet(p) }, `✏️ ${this.t("edit")}`)),
        h(
          "div",
          { className: "project-state" },
          h("button", { type: "button", className: `project-pill ${p.status}`, onclick: () => this._projectStatusSheet(p) }, `${STATUS_ICONS[p.status]} ${this.t(`ps_${p.status}`)} ▾`),
          h("span", { className: "sub" }, when),
          ["paused", "abandoned", "idea"].includes(p.status) ? h("button", { type: "button", className: "primary", onclick: () => this._setProjectStatus(p, "active") }, `▶ ${this.t(p.status === "idea" ? "projectStart" : "projectResume")}`) : null,
        ),
        p.reason ? h("p", { className: "sub", style: "white-space:normal" }, `«${p.reason}»`) : null,
      ),
      this._pendingBox(p.id),
      h(
        "div",
        { className: "home-grid" },
        done ? this._projectResult(p, during, spent, photos.length) : this._projectBudget(p, spent),
        done || this._projectExpenses(p.id, true).length ? this._projectAfterBox(p, later) : null,
        this._projectFold(`photos:${done}`, count(this.t("photos"), during.length), this._projectPhotos(p, during), !done),
        this._projectFold(`expenses:${done}`, count(this.t("tabExpenses"), [expenses.length, this._moneyShort(spent)].join(" · ")), expenses.length ? expenses.map((e) => this._projectExpenseRow(p, e)) : h("p", { className: "hint" }, this.t("projectNoExpenses")), !done),
        this._projectNotes(p),
        this._projectZones(p),
      ),
    ].filter(Boolean);
  }

  _projectBudget(p, spent) {
    const left = (p.budget || 0) - spent;
    return h(
      "div",
      { className: "home-card span project-budget" },
      h(
        "div",
        { className: "project-title" },
        h("span", {}, h("strong", {}, this._moneyShort(spent)), h("span", { className: "sub" }, ` ${p.budget ? this.t("projectOf", { budget: this._moneyShort(p.budget) }) : this.t("projectSpent")}`)),
        p.budget ? h("b", { className: left < 0 ? "over" : "" }, this.t(left < 0 ? "projectOver" : "projectLeft", { amount: this._moneyShort(Math.abs(left)) })) : null,
      ),
      this._budgetBar(spent, p.budget),
      this._projectButtons(p, true),
    );
  }

  /** Finished: before and after (the same viewpoint), cost, duration, photos. */
  _projectResult(p, photos, spent, total) {
    const same = this._viewTabs(p.id)
      .filter((v) => !this._isDetail(v))
      .map((v) => photos.filter((x) => x.view_id === (v || null)))
      .sort((a, b) => b.length - a.length)[0] || [];
    const [first, last] = [same[0], same.at(-1)];
    const pair = first && last && first.id !== last.id;
    const shot = (photo, label) => {
      const img = h("img", { alt: label });
      this._showProgressive(img, photo);
      return h("button", { type: "button", className: "project-shot", onclick: () => this._showPlanPhoto(photo, same, p.id) }, img, h("span", {}, label));
    };
    const fact = (value, label) => h("div", {}, h("strong", {}, value), h("span", { className: "sub" }, label));
    return h(
      "div",
      { className: "home-card span project-result" },
      pair ? h("div", { className: "project-pair" }, shot(first, this.t("projectBefore")), shot(last, this.t("projectAfter"))) : null,
      h(
        "div",
        { className: "project-facts" },
        fact(this._moneyShort(spent), p.budget ? this.t("projectOf", { budget: this._moneyShort(p.budget) }) : this.t("projectSpent")),
        fact(this._projectDays(p), this.t("projectDuration")),
        fact(String(total), this.t("photos").toLowerCase()),
      ),
      pair
        ? h(
            "div",
            { className: "row project-buttons" },
            h("button", { type: "button", onclick: () => this._playTimelapse(same) }, `▶ ${this.t("photoTimelapse")}`),
            h("button", { type: "button", onclick: () => this._showCompare(first, last) }, `↔ ${this.t("photoCompare")}`),
          )
        : null,
    );
  }

  /** Years later: how it ages, what its care costs; next to the project, not in its cost. */
  _projectAfterBox(p, photos) {
    const expenses = this._projectExpenses(p.id, true);
    const sum = this._projectCost(p.id, true);
    return h(
      "div",
      { className: "home-card span" },
      h("div", { className: "row header" }, h("h3", {}, this.t("projectAfterEnd")), sum ? h("span", { className: "sub", style: "flex:none" }, `${this._moneyShort(sum)} · ${this.t("projectOutOfCost")}`) : null),
      photos.length ? this._projectStrip(p, photos) : null,
      expenses.map((e) => this._projectExpenseRow(p, e)),
      p.status === "done" ? this._projectButtons(p) : null,
    );
  }

  _isDetail(view) {
    return !!view && view.startsWith(DETAILS);
  }

  /** One strip per viewpoint, oldest first. */
  _projectPhotos(p, photos) {
    if (!photos.length) return h("p", { className: "hint", style: "white-space:normal" }, this.t("projectNoPhotos"));
    const groups = this._viewTabs(p.id)
      .map((v) => [v, photos.filter((x) => x.view_id === (v || null))])
      .filter(([, list]) => list.length);
    return [
      ...groups.map(([v, list]) => h("div", {}, h("div", { className: "project-view" }, h("strong", {}, this._viewName(p.id, v)), h("span", { className: "sub" }, String(list.length))), this._projectStrip(p, list))),
      h(
        "div",
        { className: "row project-buttons" },
        h("button", { type: "button", onclick: () => this._openViews(p.id) }, `🧩 ${this.t("viewsEdit")}`),
      ),
    ];
  }

  _projectStrip(p, photos) {
    const strip = h(
      "div",
      { className: "project-strip" },
      photos.map((photo) => {
        const caption = this._photoCaption(photo);
        const img = h("img", { alt: caption || this._date(photo.taken_on), loading: "lazy" });
        this._showProgressive(img, photo, { full: false });
        return h("button", { type: "button", onclick: () => this._showPlanPhoto(photo, photos, p.id) }, img, h("span", {}, caption || this._date(photo.taken_on)));
      }),
    );
    // The latest ones first in sight.
    setTimeout(() => (strip.scrollLeft = strip.scrollWidth), 0);
    return strip;
  }

  /** The caption of a project's photo: the notes of its photo event. */
  _photoCaption(photo) {
    return this._data.events.find((e) => e.id === photo.event_id)?.notes || "";
  }

  /** In the enlarged photo of a project: its caption and its day (an old photo from the gallery). */
  _projectPhotoEdit(photo, done) {
    const save = async (data) => {
      if (await this._call("update_event", { id: photo.event_id, ...data })) done();
    };
    return [
      h(
        "button",
        {
          type: "button",
          onclick: () => {
            const text = prompt(`${this.t("projectCaption")} (${this.t("projectCaptionPlaceholder")})`, this._photoCaption(photo));
            if (text !== null) save({ notes: text.trim() || null });
          },
        },
        `✏️ ${this.t("projectCaption")}`,
      ),
      h("input", { type: "date", value: photo.taken_on, max: today(), "aria-label": this.t("spent_on"), onchange: (ev) => ev.target.value && save({ done_on: ev.target.value }) }),
    ];
  }

  _projectNotes(p) {
    const area = h("textarea", { rows: Math.min(12, Math.max(3, (p.notes || "").split("\n").length + 1)), value: this._projectDraft?.id === p.id ? this._projectDraft.text : p.notes || "", placeholder: this.t("projectNotesEmpty"), "aria-label": this.t("notes") });
    // Drawn again while typing: the cursor stays where it was.
    area.dataset.project = p.id;
    const typing = this.shadowRoot.activeElement;
    if (typing?.dataset?.project === p.id) {
      const at = typing.selectionStart;
      setTimeout(() => (area.focus(), area.setSelectionRange(at, at)), 0);
    }
    const save = h("button", { type: "button", className: "primary", hidden: area.value === (p.notes || "") }, this.t("save"));
    area.addEventListener("input", () => {
      // Kept while the page is drawn again (data arriving from another device).
      this._projectDraft = { id: p.id, text: area.value };
      save.hidden = area.value === (p.notes || "");
    });
    save.addEventListener("click", async () => {
      if (!(await this._call("update_project", { id: p.id, notes: area.value.trim() || null }))) return;
      this._projectDraft = null;
      this._showMessage(`✓ ${this.t("saved", { name: p.name })}`);
      this._render();
    });
    return h("div", { className: "home-card" }, h("h3", {}, this.t("notes")), area, save);
  }

  _projectZones(p) {
    const zones = (p.zone_ids || []).map((id) => this._zone(id)).filter(Boolean);
    return h(
      "div",
      { className: "home-card" },
      h("h3", {}, `🗺️ ${this.t("projectZones")}`),
      zones.map((z) => h("button", { type: "button", className: "home-zone", onclick: () => this._openHome(`z:${z.id}`) }, h("span", { className: "main" }, h("strong", {}, z.name)), "›")),
      zones.length ? null : h("button", { type: "button", onclick: () => this._projectSheet(p, true) }, `＋ ${this.t("projectZones")} · ${this.t("projectZonesLater")}`),
    );
  }

  /** On the page of a zone: what was built or redone there. */
  _zoneProjects(zoneId) {
    if (!this._projectsOn()) return null;
    const inside = new Set([zoneId, ...this._zoneDescendants(zoneId)]);
    const list = (this._data.projects || []).filter((p) => p.status !== "idea" && (p.zone_ids || []).some((id) => inside.has(id)));
    if (!list.length) return null;
    return h("div", { className: "home-card" }, h("h3", {}, `🔨 ${this.t("tabProjects")}`), list.map((p) => this._projectRow(p)));
  }

  // ----- sheets -----

  /** Where is it at? The start stays through a pause or a stop, and the reason of a stop goes to the notes when it resumes. */
  _projectStatusSheet(p) {
    let status = p.status;
    const reason = h("input", { value: p.reason || "" });
    const why = h("label", {}, this.t("projectWhy"), reason);
    const show = () => (why.hidden = !["paused", "abandoned"].includes(status));
    const options = STATUSES.map((s) =>
      h(
        "label",
        { className: "project-option" },
        h("input", { type: "radio", name: "project-status", checked: s === status, onchange: () => ((status = s), show()) }),
        h("span", {}, h("strong", {}, this.t(`ps_${s}`)), h("span", { className: "sub" }, this.t(`psh_${s}`))),
      ),
    );
    show();
    const close = this._sheet(
      this.t("projectWhere"),
      options,
      why,
      h(
        "div",
        { className: "row" },
        h("button", { type: "button", className: "primary", onclick: async () => (await this._setProjectStatus(p, status, reason.value.trim() || null)) && close() }, this.t("save")),
        h("button", { type: "button", onclick: () => close() }, this.t("cancel")),
      ),
    );
  }

  async _setProjectStatus(p, status, reason = null) {
    const data = { id: p.id, status };
    if (["paused", "abandoned"].includes(status)) data.reason = reason;
    if (p.reason && status !== p.status) {
      const line = this.t("projectWas", { date: this._date(p.status_on), status: this.t(`ps_${p.status}`).toLowerCase(), reason: p.reason });
      data.notes = [p.notes, line].filter(Boolean).join("\n");
      // What is being typed in the notes keeps the line too.
      if (this._projectDraft?.id === p.id) this._projectDraft.text = [this._projectDraft.text, line].filter(Boolean).join("\n");
    }
    if (!(await this._call("update_project", data))) return false;
    this._showMessage(`✓ ${p.name}: ${this.t(`ps_${status}`).toLowerCase()}`);
    return true;
  }

  /** New project (an idea unless told otherwise: an old one can be archived finished) or its corrections. */
  _projectSheet(p = null, zonesOpen = false) {
    const f = p || { status: "idea", zone_ids: [] };
    const name = h("input", { value: f.name || "", placeholder: this.t("projectNamePlaceholder") });
    const budget = h("input", { type: "number", min: 0, step: "any", inputMode: "decimal", value: f.budget ?? "" });
    const status = p ? null : h("select", {}, STATUSES.map((s) => h("option", { value: s, selected: s === f.status }, this.t(`ps_${s}`))));
    const started = h("input", { type: "date", value: f.started_on || "", max: today() });
    const finished = h("input", { type: "date", value: f.finished_on || "", max: today() });
    const startedField = h("label", {}, this.t("projectStartedOn"), started);
    const finishedField = h("label", {}, this.t("projectFinishedOn"), finished);
    const show = () => {
      const s = status?.value || f.status;
      startedField.hidden = s === "idea";
      finishedField.hidden = s !== "done";
    };
    status?.addEventListener("change", show);
    show();
    const zones = this._data.zones.map((z) => [z.id, this._zonePath(z.id)]).sort((a, b) => a[1].localeCompare(b[1], undefined, { numeric: true }));
    const boxes = zones.map(([id, path]) => h("label", { className: "check" }, h("input", { type: "checkbox", value: id, checked: (f.zone_ids || []).includes(id) }), path));
    const error = h("p", { className: "error", hidden: true });
    const save = async () => {
      if (!name.value.trim()) return name.focus();
      if (!finishedField.hidden && started.value && finished.value && finished.value < started.value) {
        error.textContent = this.t("projectDatesWrong");
        error.hidden = false;
        return;
      }
      const data = {
        name: name.value.trim(),
        budget: budget.value === "" ? null : Number(budget.value),
        zone_ids: boxes.map((b) => b.querySelector("input")).filter((i) => i.checked).map((i) => i.value),
        ...(!startedField.hidden && started.value ? { started_on: started.value } : {}),
        ...(!finishedField.hidden && finished.value ? { finished_on: finished.value } : {}),
      };
      if (!p) {
        data.status = status.value;
        data.photo_views = [
          { id: "overview", name: this.t("projectViewOverview") },
          { id: DETAILS, name: this.t("projectViewDetails") },
        ];
      }
      const result = await this._call(p ? "update_project" : "add_project", p ? { id: p.id, ...data } : data);
      if (!result) return;
      close();
      if (!p && data.status !== "idea") this._openProject(result.id, true);
      this._showMessage(`✓ ${this.t("saved", { name: data.name })}`);
    };
    const remove = async () => {
      if (!confirm(this.t("projectDeleteConfirm", { name: p.name }))) return;
      if (!(await this._call("delete_project", { id: p.id }))) return;
      close();
      this._setTab("projects");
    };
    const close = this._sheet(
      `🔨 ${p ? p.name : this.t("projectNew")}`,
      h("label", {}, this.t("projectName"), name),
      h("label", {}, this.t("projectBudget"), budget),
      status ? h("label", {}, this.t("projectStatusLabel"), status) : null,
      h("div", { className: "row" }, startedField, finishedField),
      zones.length ? h("details", { open: zonesOpen }, h("summary", {}, `🗺️ ${this.t("projectZones")} · ${this.t("projectZonesLater")}`), h("div", { className: "project-zones" }, boxes)) : null,
      error,
      h(
        "div",
        { className: "row" },
        h("button", { type: "button", className: "primary", onclick: save }, this.t("save")),
        h("button", { type: "button", onclick: () => close() }, this.t("cancel")),
        p ? h("button", { type: "button", className: "danger", onclick: remove }, this.t("delete")) : null,
      ),
    );
  }

  _receipt(expenseId) {
    return this._data.photos.find((x) => x.expense_id === expenseId) || null;
  }

  _expenseWhat(e) {
    return e.notes || this._planting(e.planting_id)?.name || e.supplier || this.t(`cat_${e.category}`);
  }

  _projectExpenseRow(p, e) {
    const receipt = this._receipt(e.id);
    const waiting = (this._pendingList || []).some((x) => x.target?.expense_id === e.id);
    return h(
      "button",
      { type: "button", className: "project-expense", onclick: () => this._projectExpenseSheet(p, e) },
      h("span", { className: "project-receipt", title: receipt ? this.t("projectReceipt") : "" }, receipt ? "🧾" : waiting ? "⏳" : ""),
      h("span", { className: "main" }, h("span", {}, this._expenseWhat(e)), h("span", { className: "sub" }, [this._date(e.spent_on), e.notes ? e.supplier : null].filter(Boolean).join(" · "))),
      h("b", { className: e.income ? "income" : "" }, `${e.income ? "+" : ""}${this._moneyShort(e.amount)}`),
    );
  }

  /** A few seconds from the phone: amount, what, the receipt. */
  _projectExpenseSheet(p, e = null) {
    const amount = h("input", { type: "number", min: 0, step: "0.01", inputMode: "decimal", value: e?.amount ?? "" });
    const what = h("input", { value: e?.notes || "", placeholder: this.t("projectWhatPlaceholder") });
    const day = h("input", { type: "date", value: e?.spent_on || today() });
    const supplier = h("input", { value: e?.supplier || "" });
    // After the end by its day, unless told otherwise (a forgotten receipt of the work stays in the cost).
    const late = () => p.status === "done" && day.value > p.finished_on;
    let chosen = !!e;
    const upkeep = h("input", { type: "checkbox", checked: e ? !!e.upkeep : late(), onchange: () => (chosen = true) });
    day.addEventListener("change", () => !chosen && (upkeep.checked = late()));
    const old = e ? this._receipt(e.id) : null;
    let blob = null;
    const preview = h("span", { className: "project-receipt-photo" });
    if (old) {
      const img = h("img", { alt: this.t("projectReceipt") });
      this._showProgressive(img, old, { full: false });
      preview.append(h("button", { type: "button", onclick: () => this._showPhoto(old, img) }, img));
    }
    const pick = h("input", {
      type: "file",
      accept: "image/*",
      hidden: true,
      onchange: () => {
        const file = pick.files?.[0];
        pick.value = "";
        if (!file) return;
        if (/hei[cf]/i.test(file.type) || /\.hei[cf]$/i.test(file.name)) return this._showMessage(`⚠️ ${this.t("shotHeic")}`, true);
        blob = file;
        const url = URL.createObjectURL(file);
        preview.replaceChildren(h("img", { src: url, alt: this.t("projectReceipt"), onload: () => URL.revokeObjectURL(url) }));
      },
    });
    let saving = false;
    const save = async () => {
      if (amount.value === "") return amount.focus();
      if (saving) return;
      saving = true;
      const data = { amount: Number(amount.value), spent_on: day.value || today(), supplier: supplier.value.trim() || null, notes: what.value.trim() || null, upkeep: upkeep.checked };
      const result = await this._call(e ? "update_expense" : "add_expense", e ? { id: e.id, ...data } : { ...data, category: "projects", project_id: p.id });
      saving = false;
      if (!result) return;
      close();
      this._showMessage(`✓ ${this.t("saved", { name: this._money(data.amount) })}`);
      if (blob) await this._sendReceipt(p, e?.id || result.id, blob, data.spent_on, old);
    };
    const remove = async () => {
      if (!confirm(this.t("confirmDeleteExpense"))) return;
      if (await this._call("delete_expense", { id: e.id })) close();
    };
    const close = this._sheet(
      `💶 ${p.name}`,
      h("div", { className: "row" }, h("label", {}, this.t("amount"), amount), h("label", {}, this.t("spent_on"), day)),
      h("label", {}, this.t("projectWhat"), what),
      h("label", {}, this.t("supplier"), supplier),
      h("div", { className: "project-receipt-row" }, preview, h("button", { type: "button", onclick: () => pick.click() }, `🧾 ${this.t("projectReceiptAdd")}`), pick),
      p.status === "done" || e?.upkeep ? h("label", { className: "check" }, upkeep, this.t("projectUpkeep")) : null,
      h(
        "div",
        { className: "row" },
        h("button", { type: "button", className: "primary", onclick: save }, this.t("save")),
        h("button", { type: "button", onclick: () => close() }, this.t("cancel")),
        e ? h("button", { type: "button", className: "danger", onclick: remove }, this.t("delete")) : null,
      ),
    );
  }

  /** Through the phone's photo queue, like every picture: a shop without signal loses nothing. */
  async _sendReceipt(p, expenseId, blob, day, old) {
    const item = { id: `p${Date.now()}${Math.random().toString(36).slice(2, 6)}`, blob, name: blob.name || "receipt.jpg", saved_name: blob.name || null, item: p.id, target: { expense_id: expenseId }, done_on: day, replace_photo: old?.id || null };
    await pendingPut(item).catch(() => null);
    this._pendingList = [...(this._pendingList || []), item];
    this._pendingChanged();
    if (this._waitForWifi()) return this._showMessage(`⏳ ${this.t("shotWaitWifi")}`);
    this._sendQueued(item);
  }
}

export { ProjectMethods };
