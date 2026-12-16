// CSV import of plants and seed lots: columns, review row by row, then one service call a row.
// Methods of the panel (see mixin in core.js).

const V = new URL(import.meta.url).search;
const {
  PLANT_ICONS,
  ZONE_PLANT_TYPE,
  h,
  parseCsv,
  csvCell,
  parseDate,
} = await import(`./core.js${V}`);

class CsvMethods {

  /** Columns of the CSV files: key, Italian header, English header. */
  _csvColumns(kind) {
    return kind === "seeds"
      ? [
          ["species", "specie", "species"],
          ["variety", "varieta", "variety"],
          ["year", "anno", "year"],
          ["supplier", "fornitore", "supplier"],
          ["quantity", "quantita", "quantity"],
          ["viability_years", "durata_anni", "viability_years"],
          ["finished", "finiti", "finished"],
          ["price", "prezzo", "price"],
          ["notes", "note", "notes"],
        ]
      : [
          ["name", "nome", "name"],
          ["species", "specie", "species"],
          ["variety", "varieta", "variety"],
          ["plant_type", "tipo_pianta", "plant_type"],
          ["quantity", "quantita", "quantity"],
          ["origin", "origine", "origin"],
          ["sown_on", "data_semina", "sown_on"],
          ["planted_on", "data_impianto", "planted_on"],
          ["age", "eta_anni", "age_years"],
          ["zone", "zona", "zone"],
          ["latitude", "latitudine", "latitude"],
          ["longitude", "longitudine", "longitude"],
          ["price", "prezzo", "price"],
          ["supplier", "fornitore", "supplier"],
          ["notes", "note", "notes"],
        ];
  }

  /** A file with the headers and one example row; ";" and BOM so Excel opens it as columns. */
  _csvTemplate(kind) {
    const it = this._lang() === "it";
    const columns = this._csvColumns(kind);
    const example =
      kind === "seeds"
        ? {
            species: "Solanum lycopersicum",
            variety: "Cuore di bue",
            year: "2025",
            supplier: it ? "Negozio" : "Shop",
            quantity: it ? "1 bustina" : "1 packet",
            finished: "no",
            price: it ? "2,90" : "2.90",
          }
        : {
            name: it ? "Melo vicino al pozzo" : "Apple tree by the well",
            species: "Malus domestica",
            variety: "Renetta",
            plant_type: this.t("pt_fruit_tree"),
            quantity: "1",
            origin: this.t("planted"),
            planted_on: "15/11/2024",
            age: "2",
            zone: this._data.zones[0]?.name || (it ? "Frutteto" : "Orchard"),
            price: it ? "25,00" : "25.00",
            supplier: it ? "Vivaio" : "Nursery",
          };
    const header = columns.map(([, itName, enName]) => (it ? itName : enName));
    const text = [header, columns.map(([key]) => example[key] ?? "")].map((row) => row.map(csvCell).join(";")).join("\r\n");
    const url = URL.createObjectURL(new Blob(["﻿" + text + "\r\n"], { type: "text/csv" }));
    const name = kind === "seeds" ? (it ? "semi" : "seeds") : it ? "piante" : "plantings";
    const link = h("a", { href: url, download: `homestead-${name}.csv` });
    this.shadowRoot.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  _csvPick(kind) {
    const input = h("input", { type: "file", accept: ".csv,text/csv,text/plain", hidden: true });
    input.addEventListener("change", async () => {
      const file = input.files?.[0];
      input.remove();
      if (file) this._csvLoad(kind, await file.text());
    });
    this.shadowRoot.append(input);
    input.click();
  }

  _csvLoad(kind, text) {
    const table = parseCsv(text);
    const plain = (v) => v.normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase().replace(/[\s-]+/g, "_");
    const headers = (table.shift() || []).map(plain);
    const columns = this._csvColumns(kind);
    const index = Object.fromEntries(
      columns.map(([key, itName, enName]) => [key, headers.findIndex((name) => [key, itName, enName].includes(name))]),
    );
    const rows = table
      .filter((cells) => cells.some((c) => c.trim()))
      .map((cells) => {
        const raw = Object.fromEntries(columns.map(([key]) => [key, index[key] >= 0 ? (cells[index[key]] || "").trim() : ""]));
        const row = { include: true, raw, values: {}, issues: {} };
        this._csvCheck(kind, row);
        return row;
      });
    this._clearSelection();
    this._tab = kind === "seeds" ? "seeds" : "plantings";
    if (!rows.length) {
      this._render();
      return this._showMessage(this.t("csvEmpty"), true);
    }
    this._showMessage("");
    this._import = { kind, rows };
    this._syncMap();
    this._render();
  }

  /** Text cells → service values; what is not clear becomes an issue to fix in the review. */
  _csvCheck(kind, row) {
    const raw = row.raw;
    const v = {};
    const issues = {};
    const text = (key) => raw[key] || null;
    const number = (key) => {
      if (!raw[key]) return null;
      const value = Number(raw[key].replace(/\s/g, "").replace(",", "."));
      if (Number.isNaN(value)) issues[key] = this.t("csvBadNumber", { value: raw[key] });
      return Number.isNaN(value) ? null : value;
    };
    const date = (key) => {
      if (!raw[key]) return null;
      const value = parseDate(raw[key]);
      if (!value) issues[key] = this.t("csvBadDate", { value: raw[key] });
      return value;
    };
    const bare = (value) => value.toLowerCase().replace(/^[^\p{L}\p{N}]+/u, "").trim();
    const choice = (key, options) => {
      if (!raw[key]) return null;
      const wanted = bare(raw[key]);
      const found = options.find(([value, label]) => value === wanted || bare(label) === wanted);
      if (!found) issues[key] = this.t("csvBadChoice", { value: raw[key] });
      return found?.[0] ?? null;
    };
    v.species = text("species");
    if (!v.species) issues.species = this.t("csvMissing");
    const named = (t) => [t.scientific_name, ...Object.values(t.common_names || {})].some((n) => n.toLowerCase() === v.species.toLowerCase());
    const taxon = v.species && this._data.taxa.find(named);
    if (taxon) {
      v.taxon_id = taxon.id;
      v.species = taxon.scientific_name;
    }
    v.variety = text("variety");
    v.supplier = text("supplier");
    v.notes = text("notes");
    v.price = number("price");
    if (kind === "seeds") {
      v.year = number("year");
      v.quantity = text("quantity");
      v.viability_years = number("viability_years");
      v.finished = ["si", "sì", "yes", "y", "x", "1", "true", "vero"].includes((raw.finished || "").toLowerCase());
      const same = (s) => s.species.toLowerCase() === (v.species || "").toLowerCase() && (s.variety || "") === (v.variety || "") && s.year === v.year;
      if (this._data.seeds.some(same)) issues.duplicate = this.t("csvDuplicate");
    } else {
      v.name = text("name") || raw.species || null;
      if (!v.name) issues.name = this.t("csvMissing");
      v.plant_type = choice("plant_type", Object.keys(PLANT_ICONS).map((k) => [k, this.t(`pt_${k}`)]));
      const quantity = number("quantity");
      v.kind = quantity > 1 ? "group" : "single";
      v.quantity = quantity > 1 ? Math.round(quantity) : 1;
      v.sown_on = date("sown_on");
      v.planted_on = date("planted_on");
      const age = number("age");
      const origins = ["existing", "planted", "sown"].map((o) => [o, this.t(o)]);
      v.origin = choice("origin", origins) || (v.sown_on ? "sown" : v.planted_on ? "planted" : "existing");
      v.birth_year = age != null ? new Date().getFullYear() - Math.round(age) : v.sown_on ? Number(v.sown_on.slice(0, 4)) : null;
      v.zone_id = null;
      if (raw.zone) {
        const wanted = raw.zone.toLowerCase();
        const zone = this._data.zones.find((z) => z.name.toLowerCase() === wanted || this._zonePath(z.id).toLowerCase() === wanted);
        v.zone_id = zone?.id || null;
        if (!zone) issues.zone = this.t("csvUnknownZone", { value: raw.zone });
      }
      v.latitude = number("latitude");
      v.longitude = number("longitude");
      if ((v.latitude == null) !== (v.longitude == null)) issues[v.latitude == null ? "latitude" : "longitude"] = this.t("csvMissing");
      if (!v.plant_type && !issues.plant_type) v.plant_type = this._plantTypeFor(v.species) || ZONE_PLANT_TYPE[this._zone(v.zone_id)?.kind] || null;
      if (this._data.plantings.some((p) => p.name.toLowerCase() === (v.name || "").toLowerCase())) issues.duplicate = this.t("csvDuplicate");
    }
    row.values = v;
    row.issues = issues;
    // Rows already in the list start unticked: importing twice is the usual mistake.
    if (issues.duplicate && !row.touched) row.include = false;
  }

  _csvBlocking(row) {
    return Object.keys(row.issues).some((key) => key !== "duplicate");
  }

  _renderImport() {
    const { kind, rows } = this._import;
    this._csvButton = h("button", { className: "primary", onclick: (ev) => ((ev.target.disabled = true), this._csvRun()) });
    this._csvRefreshButton();
    return [
      h("h2", {}, this.t(kind === "seeds" ? "csvTitleSeeds" : "csvTitlePlantings")),
      h("p", { className: "hint" }, this.t("csvSummary", { count: rows.length, issues: rows.filter((r) => Object.keys(r.issues).length).length })),
      h("div", { className: "row" }, this._csvButton, h("button", { onclick: () => this._close() }, this.t("cancel"))),
      h("div", { className: "csv-list" }, rows.map((row) => this._csvCard(row))),
    ];
  }

  _csvRefreshButton() {
    const ready = this._import.rows.filter((r) => r.include && !this._csvBlocking(r)).length;
    this._csvButton.textContent = this.t("csvDo", { count: ready });
    this._csvButton.disabled = !ready;
  }

  /** After a fix only the row and the button change: a full redraw would swallow a click in progress. */
  _csvUpdate(row) {
    this._csvCheck(this._import.kind, row);
    setTimeout(() => {
      if (!this._import || !row.el?.isConnected) return;
      row.el.replaceWith(this._csvCard(row));
      this._csvRefreshButton();
    }, 0);
  }

  _csvCard(row) {
    const { kind } = this._import;
    const fixers = {
      zone: () => this._csvSelect(row, "zone", this._zoneOptions(), (id) => this._zonePath(id)),
      plant_type: () =>
        this._csvSelect(row, "plant_type", Object.keys(PLANT_ICONS).map((k) => [k, `${PLANT_ICONS[k]} ${this.t(`pt_${k}`)}`]), (k) => k),
      origin: () => this._csvSelect(row, "origin", ["existing", "planted", "sown"].map((o) => [o, this.t(o)]), (o) => o),
      sown_on: () => this._csvInput(row, "sown_on", "date"),
      planted_on: () => this._csvInput(row, "planted_on", "date"),
      species: () => this._csvInput(row, "species", "text"),
      name: () => this._csvInput(row, "name", "text"),
      price: () => this._csvInput(row, "price", "number"),
      quantity: () => this._csvInput(row, "quantity", "number"),
      year: () => this._csvInput(row, "year", "number"),
      age: () => this._csvInput(row, "age", "number"),
      viability_years: () => this._csvInput(row, "viability_years", "number"),
      latitude: () => this._csvInput(row, "latitude", "number"),
      longitude: () => this._csvInput(row, "longitude", "number"),
    };
    const label = (key) => this.t({ zone: "zone_id", age: "age_now" }[key] || key);
    const v = row.values;
    const year = new Date().getFullYear();
    const title =
      kind === "seeds" ? [v.species, v.variety, v.year].filter(Boolean).join(" · ") : [v.name, v.species !== v.name ? v.species : null].filter(Boolean).join(" — ");
    const details =
      kind === "seeds"
        ? [v.supplier, v.quantity, v.finished ? this.t("finished") : null, v.price != null ? this._money(v.price) : null]
        : [
            PLANT_ICONS[v.plant_type] ? `${PLANT_ICONS[v.plant_type]} ${this.t(`pt_${v.plant_type}`)}` : null,
            this.t(v.origin),
            v.zone_id ? this._zonePath(v.zone_id) : null,
            v.sown_on ? `🌱 ${this._date(v.sown_on)}` : null,
            v.planted_on ? `🪴 ${this._date(v.planted_on)}` : null,
            v.birth_year && v.birth_year < year ? this.t("ageYears", { years: year - v.birth_year }) : null,
            v.quantity > 1 ? `×${v.quantity}` : null,
            v.price != null ? this._money(v.price) : null,
            v.latitude != null ? "📍" : null,
          ];
    row.el = h(
      "div",
      { className: `csv-row${Object.keys(row.issues).length ? " issue" : ""}${row.include ? "" : " off"}` },
      h(
        "label",
        { className: "check" },
        h("input", {
          type: "checkbox",
          checked: row.include,
          onchange: (ev) => {
            row.include = ev.target.checked;
            row.touched = true;
            this._csvUpdate(row);
          },
        }),
        h("strong", {}, title || "?"),
      ),
      h("div", { className: "sub", style: "white-space:normal" }, details.filter(Boolean).join(" · ")),
      Object.entries(row.issues).map(([key, message]) =>
        h(
          "div",
          { className: "row" },
          h("span", { className: "err" }, key === "duplicate" ? `⚠️ ${message}` : `⚠️ ${label(key)}: ${message}`),
          fixers[key]?.() || null,
        ),
      ),
    );
    return row.el;
  }

  /** A select that rewrites the raw cell and checks the row again. */
  _csvSelect(row, key, options, toRaw) {
    return h(
      "select",
      {
        onchange: (ev) => {
          row.raw[key] = ev.target.value ? toRaw(ev.target.value) : "";
          this._csvUpdate(row);
        },
      },
      h("option", { value: "" }, "—"),
      options.filter(([value]) => value).map(([value, text]) => h("option", { value }, text)),
    );
  }

  _csvInput(row, key, type) {
    return h("input", {
      type,
      value: type === "date" ? "" : row.raw[key],
      onchange: (ev) => {
        row.raw[key] = ev.target.value;
        this._csvUpdate(row);
      },
    });
  }

  async _csvRun() {
    const { kind, rows } = this._import;
    const todo = rows.filter((r) => r.include && !this._csvBlocking(r));
    let ok = 0;
    let failed = 0;
    for (const row of todo) {
      const data = Object.fromEntries(Object.entries(row.values).filter(([, value]) => value !== null && value !== undefined && value !== ""));
      const result = await this._call(kind === "seeds" ? "add_seed_lot" : "add_planting", data);
      if (result) ok++;
      else failed++;
    }
    this._close();
    this._showMessage(`${failed ? "" : "✓ "}${this.t("csvDone", { ok, failed })}`, !!failed);
  }
}

export { CsvMethods };
