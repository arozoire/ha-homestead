// The zone in plan: a drawing in metres, beds, rows of plants, neighbours, pollination.
// Methods of the panel (see mixin in core.js).

const V = new URL(import.meta.url).search;
const {
  UNITS,
  GROUP_COLORS,
  POLLINATION_RANGE_M,
  MALE_WORDS,
  POLLINATION,
  ZONE_ICONS,
  h,
  capitalize,
  hasPosition,
  round,
  polygonArea,
  itemDistance,
  quincunxCount,
  formatArea,
  deg,
} = await import(`./core.js${V}`);

class PlanMethods {

  /** A flat frame in metres around the zone: x to the east, y to the south (as SVG), turned by the
   *  angle chosen for this zone (0 = north up). */
  _planFrame(zone, angle = this._planAngle(zone.id)) {
    const ring = zone.geometry.coordinates[0];
    const lons = ring.map((c) => c[0]);
    const lats = ring.map((c) => c[1]);
    const lon0 = (Math.min(...lons) + Math.max(...lons)) / 2;
    const lat0 = (Math.min(...lats) + Math.max(...lats)) / 2;
    const kx = 111320 * Math.cos((lat0 * Math.PI) / 180);
    const ky = 110540;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    return {
      angle,
      xy: (lon, lat) => {
        const e = (lon - lon0) * kx;
        const n = (lat0 - lat) * ky;
        return [e * cos + n * sin, -e * sin + n * cos];
      },
      lonlat: (x, y) => {
        const e = x * cos - y * sin;
        const n = x * sin + y * cos;
        return [round(lon0 + e / kx), round(lat0 - n / ky)];
      },
    };
  }

  /** Rotation of the plan of a zone (radians), remembered on this device. */
  _planAngle(zoneId) {
    try {
      return Number(JSON.parse(localStorage.getItem("homestead-plan-angle") || "{}")[zoneId]) || 0;
    } catch {
      return this._planAngles?.[zoneId] || 0;
    }
  }

  _setPlanAngle(zoneId, angle) {
    const turn = 2 * Math.PI;
    const value = Math.abs(angle) < 1e-9 ? 0 : (((angle % turn) + turn + Math.PI) % turn) - Math.PI;
    try {
      const all = JSON.parse(localStorage.getItem("homestead-plan-angle") || "{}");
      if (value) all[zoneId] = Math.round(value * 1e6) / 1e6;
      else delete all[zoneId];
      localStorage.setItem("homestead-plan-angle", JSON.stringify(all));
    } catch {
      // private window: the angle lasts until the page is closed
    }
    this._planAngles = { ...(this._planAngles || {}), [zoneId]: value };
    this._plan.view = null;
    this._render();
  }

  /** The angle that lays the longest side of the zone flat (never upside down). */
  _planAlignAngle(zone) {
    const frame = this._planFrame(zone, 0);
    const pts = zone.geometry.coordinates[0].slice(0, -1).map(([lon, lat]) => frame.xy(lon, lat));
    let best = 0;
    let angle = 0;
    pts.forEach((p, i) => {
      const q = pts[(i + 1) % pts.length];
      const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (len > best) {
        best = len;
        angle = Math.atan2(q[1] - p[1], q[0] - p[0]);
      }
    });
    if (angle > Math.PI / 2) angle -= Math.PI;
    if (angle <= -Math.PI / 2) angle += Math.PI;
    return angle;
  }

  _openPlan(zoneId) {
    const zone = this._zone(zoneId);
    if (!zone?.geometry) {
      this._showMessage(this.t("planNoShape"), true);
      return;
    }
    this._clearSelection();
    this._showMessage("");
    this._plan = { zoneId, view: null, mode: null, kind: "one", pick: "", spacing: null, rowStart: null, selected: null, bed: null };
    this._syncMap();
    this._render();
  }

  /** Plants of the zone and of the zones inside it, with a position, in metres. */
  _planPlants(zoneId, frame) {
    const inside = new Set([zoneId, ...this._zoneDescendants(zoneId)]);
    return this._data.plantings
      .filter((p) => p.status === "active" && hasPosition(p) && inside.has(p.zone_id))
      .flatMap((p) => {
        const spacing = this._crop(p)?.spacing_cm;
        const r = spacing ? spacing / 200 : null;
        // A group placed plant by plant: one dot per plant, still one planting.
        if (p.kind === "group" && p.positions?.length) {
          return p.positions.slice(0, p.quantity || p.positions.length).map(([lon, lat], pos) => {
            const [x, y] = frame.xy(lon, lat);
            return { p, x, y, end: null, r, pos };
          });
        }
        const [x, y] = frame.xy(p.longitude, p.latitude);
        const end = p.row_to ? frame.xy(p.row_to[0], p.row_to[1]) : null;
        return [{ p, x, y, end, r }];
      });
  }

  /** Pairs closer than 1 m whose crops harm each other (CropGraph "bad" companions). */
  _badPairs(items) {
    const out = [];
    for (let i = 0; i < items.length; i++) {
      for (let j = i + 1; j < items.length; j++) {
        const a = items[i];
        const b = items[j];
        const d = itemDistance(a, b);
        if (d > 1) continue;
        const ka = this._cropKey(a.p.species);
        const kb = this._cropKey(b.p.species);
        if (!ka || !kb || ka === kb) continue;
        if (this._crop(a.p)?.bad?.includes(kb) || this._crop(b.p)?.bad?.includes(ka)) out.push({ a, b, d });
      }
    }
    return out;
  }

  _metres(m, digits = 2) {
    return UNITS.imperial ? `${(m * 3.28084).toFixed(1)} ft` : `${m.toFixed(digits).replace(".", this._decimalComma() ? "," : ".")} m`;
  }

  _decimalComma() {
    return (0.5).toLocaleString(this._lang()).includes(",");
  }

  /** A length typed by the user (m or ft) back to metres. */
  _toMetres(value) {
    const n = Number(String(value).replace(",", "."));
    return Number.isFinite(n) ? (UNITS.imperial ? n / 3.28084 : n) : NaN;
  }

  _fromMetres(m) {
    return Math.round((UNITS.imperial ? m * 3.28084 : m) * 100) / 100;
  }

  /** The zone with a drawing that holds a planting or zone: itself, or the first parent with one. */
  _planZoneOf(zoneId) {
    for (let z = this._zone(zoneId), guard = 0; z && guard < 20; z = this._zone(z.parent_id), guard++) if (z.geometry) return z;
    return null;
  }

  /** Small, read-only plan of a zone for the left column of a page; a tap opens the full plan. */
  _planMiniCard(zone, highlight = null) {
    if (!zone?.geometry) return null;
    const frame = this._planFrame(zone);
    const outline = zone.geometry.coordinates[0].slice(0, -1).map(([lon, lat]) => frame.xy(lon, lat));
    const xs = outline.map((p) => p[0]);
    const ys = outline.map((p) => p[1]);
    const w = Math.max(...xs) - Math.min(...xs);
    const hgt = Math.max(...ys) - Math.min(...ys);
    const keep = this._plan;
    let svg;
    try {
      this._plan = { zoneId: zone.id, mini: true, selected: highlight, view: { x: Math.min(...xs) - 1, y: Math.min(...ys) - 1, w: w + 2, h: hgt + 2 } };
      const items = this._planPlants(zone.id, frame);
      const beds = [...this._zoneDescendants(zone.id)].map((id) => this._zone(id)).filter((z) => z?.geometry);
      svg = this._planSvg(zone, frame, outline, items, beds, []);
    } finally {
      this._plan = keep;
    }
    svg.addEventListener("click", () => this._openPlan(zone.id));
    return [
      h(
        "div",
        { className: "plan-mini-head" },
        h("strong", {}, `📐 ${this.t("planOpen")}`),
        h("span", { className: "sub" }, `${this._metres(w, 1)} × ${this._metres(hgt, 1)}`),
        h("button", { type: "button", className: "link", onclick: () => this._openPlan(zone.id) }, `${this.t("planFull")} ›`),
      ),
      svg,
    ];
  }

  _renderPlan() {
    const plan = this._plan;
    const zone = this._zone(plan.zoneId);
    if (!zone?.geometry) {
      this._plan = null;
      return this._renderZoneList();
    }
    const frame = this._planFrame(zone);
    const outline = zone.geometry.coordinates[0].slice(0, -1).map(([lon, lat]) => frame.xy(lon, lat));
    const xs = outline.map((p) => p[0]);
    const ys = outline.map((p) => p[1]);
    const bounds = { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
    plan.view ??= { x: bounds.x - 1, y: bounds.y - 1, w: bounds.w + 2, h: bounds.h + 2 };
    const items = this._planPlants(zone.id, frame);
    const beds = [...this._zoneDescendants(zone.id)].map((id) => this._zone(id)).filter((z) => z?.geometry);
    const bad = this._badPairs(items);
    const svg = this._planSvg(zone, frame, outline, items, beds, bad);
    const area = formatArea(zone.area_m2 ?? polygonArea(zone.geometry));
    return [
      h(
        "div",
        { className: "plan-head" },
        h("button", { type: "button", className: "back", onclick: () => ((this._plan = null), this._selectZone(zone.id)) }, `‹ ${zone.name}`),
        h("span", { className: "sub" }, [`${this._metres(bounds.w, 1)} × ${this._metres(bounds.h, 1)}`, area, this.t("planCount", { count: items.length })].filter(Boolean).join(" · ")),
      ),
      h("div", { className: "plan-wrap" }, svg, h("span", { className: "plan-north", title: this.t("planNorth"), style: `transform: rotate(${(-frame.angle * 180) / Math.PI}deg)` }, "⬆N")),
      h(
        "div",
        { className: "plan-zoom" },
        h("button", { type: "button", title: this.t("planTurnLeft"), "aria-label": this.t("planTurnLeft"), onclick: () => this._setPlanAngle(zone.id, frame.angle + Math.PI / 12) }, "↺"),
        h("button", { type: "button", title: this.t("planTurnRight"), "aria-label": this.t("planTurnRight"), onclick: () => this._setPlanAngle(zone.id, frame.angle - Math.PI / 12) }, "↻"),
        h("button", { type: "button", title: this.t("planAlign"), onclick: () => this._setPlanAngle(zone.id, this._planAlignAngle(zone)) }, `▭ ${this.t("planAlign")}`),
        frame.angle ? h("button", { type: "button", title: this.t("planNorth"), onclick: () => this._setPlanAngle(zone.id, 0) }, "N") : null,
        items.length ? h("button", { type: "button", className: plan.legend ? "on" : "", onclick: () => ((plan.legend = !plan.legend), plan.legend || (plan.highlight = null), this._render()) }, `🏷️ ${this.t("planLegend")}`) : null,
        h("button", { type: "button", "aria-label": this.t("planZoomIn"), onclick: () => this._planZoom(0.6) }, "＋"),
        h("button", { type: "button", "aria-label": this.t("planZoomOut"), onclick: () => this._planZoom(1 / 0.6) }, "－"),
        h("button", { type: "button", onclick: () => ((plan.view = null), this._render()) }, this.t("planFit")),
        h("span", { className: "sub" }, this.t("planGrid", { step: this._metres(this._planStep(), this._planStep() < 1 ? 1 : 0) })),
      ),
      plan.legend && items.length ? this._planLegend(items) : null,
      this._planBar(zone, frame, outline, items, beds, bad),
    ];
  }

  /** Groups of the plan (same crop, variety and date), each with its colour, in a stable order. */
  _planGroups(items) {
    const groups = new Map();
    const keys = [...new Set(items.map((it) => this._plantGroupKey(it.p)))].sort();
    keys.forEach((key, i) => groups.set(key, { key, color: GROUP_COLORS[i % GROUP_COLORS.length], plants: [] }));
    for (const it of items) groups.get(this._plantGroupKey(it.p)).plants.push(it.p);
    return groups;
  }

  /** "🍅 Pomodoro · Cuore di bue · 15/05 ×4": tap a line to light up those plants. */
  _planLegend(items) {
    const plan = this._plan;
    const rows = [...this._planGroups(items).values()].map((g) => {
      const p = g.plants[0];
      const name = (this._taxon(p.taxon_id)?.common_names?.[this._lang()] || p.name).replace(/\s+\d+$/, "");
      const date = p.planted_on || p.sown_on;
      const count = g.plants.reduce((n, x) => n + (x.kind === "group" ? x.quantity || 1 : 1), 0);
      return h(
        "button",
        {
          type: "button",
          className: `plan-legend-row${plan.highlight === g.key ? " on" : ""}`,
          onclick: () => ((plan.highlight = plan.highlight === g.key ? null : g.key), this._render()),
        },
        h("span", { className: "plan-swatch", style: `border-color:${g.color}` }, this._plantIcon(p)),
        h("span", { className: "main" }, [name, p.variety].filter(Boolean).join(" · ")),
        h("span", { className: "sub" }, [date ? this._date(date, false) : null, `×${count}`].filter(Boolean).join(" · ")),
      );
    });
    return h("div", { className: "plan-legend" }, rows);
  }

  _planStep() {
    const w = this._plan.view.w;
    return w > 40 ? 5 : w > 8 ? 1 : 0.1;
  }

  _planZoom(factor) {
    const v = this._plan.view;
    const cx = v.x + v.w / 2;
    const cy = v.y + v.h / 2;
    const w = Math.min(Math.max(v.w * factor, 0.6), 400);
    const k = w / v.w;
    this._plan.view = { x: cx - (v.w * k) / 2, y: cy - (v.h * k) / 2, w: v.w * k, h: v.h * k };
    this._render();
  }

  _planSvg(zone, frame, outline, items, beds, bad) {
    const NS = "http://www.w3.org/2000/svg";
    const s = (tag, attrs = {}, ...children) => {
      const el = document.createElementNS(NS, tag);
      for (const [k, v] of Object.entries(attrs)) if (v !== null && v !== undefined) el.setAttribute(k, v);
      el.append(...children.flat().filter(Boolean));
      return el;
    };
    const plan = this._plan;
    const v = plan.view;
    const unit = v.w / 60; // about one "pixel" of the drawing, for text and dots
    const step = this._planStep();
    const grid = [];
    const lines = (from, to, every) => {
      const out = [];
      for (let t = Math.ceil(from / every) * every; t <= to; t += every) out.push(t);
      return out;
    };
    let minor = "";
    let major = "";
    // The drawing keeps its proportions in a box of another shape: the grid covers well beyond the view.
    const g = { x: v.x - v.w * 2, y: v.y - v.h * 2, w: v.w * 5, h: v.h * 5 };
    for (const x of lines(g.x, g.x + g.w, step)) (Math.abs(x - Math.round(x)) < 1e-6 && step < 1 ? (major += `M${x} ${g.y}V${g.y + g.h}`) : (minor += `M${x} ${g.y}V${g.y + g.h}`));
    for (const y of lines(g.y, g.y + g.h, step)) (Math.abs(y - Math.round(y)) < 1e-6 && step < 1 ? (major += `M${g.x} ${y}H${g.x + g.w}`) : (minor += `M${g.x} ${y}H${g.x + g.w}`));
    grid.push(s("path", { d: minor, class: "plan-grid" }), s("path", { d: major, class: "plan-grid major" }));
    const pts = (list) => list.map((p) => p.join(",")).join(" ");
    const sides = outline.map((p, i) => {
      const q = outline[(i + 1) % outline.length];
      const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      return s("text", { x: (p[0] + q[0]) / 2, y: (p[1] + q[1]) / 2, class: "plan-side", "font-size": unit * 2.2, "text-anchor": "middle" }, this._metres(len));
    });
    const bedEls = beds.map((b) => {
      const ring = b.geometry.coordinates[0].slice(0, -1).map(([lon, lat]) => frame.xy(lon, lat));
      const cx = ring.reduce((a, p) => a + p[0], 0) / ring.length;
      const top = Math.min(...ring.map((p) => p[1]));
      return s("g", {}, s("polygon", { points: pts(ring), class: "plan-bed" }), s("text", { x: cx, y: top + unit * 2.6, class: "plan-label", "font-size": unit * 2, "text-anchor": "middle" }, b.name));
    });
    const badEls = bad.map(({ a, b, d }) =>
      s("g", {}, s("line", { x1: a.x, y1: a.y, x2: b.x, y2: b.y, class: "plan-bad" }), s("text", { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 - unit, class: "plan-bad-text", "font-size": unit * 2, "text-anchor": "middle" }, `${Math.round(d * 100)} cm`)),
    );
    const groups = this._planGroups(items);
    const plantEls = items.map((it) => {
      const selected = plan.selected === it.p.id;
      const icon = this._plantIcon(it.p);
      const key = this._plantGroupKey(it.p);
      const faded = plan.highlight && plan.highlight !== key;
      return s(
        "g",
        { "data-id": it.p.id, "data-pos": it.pos ?? null, class: `plan-plant${selected ? " selected" : ""}${faded ? " faded" : ""}`, transform: `translate(${it.x} ${it.y})` },
        it.end ? s("line", { x1: 0, y1: 0, x2: it.end[0] - it.x, y2: it.end[1] - it.y, class: "plan-row", style: `stroke:${groups.get(key)?.color}` }) : null,
        it.r ? s("circle", { r: it.r, class: "plan-reach" }) : null,
        s("circle", { r: unit * 1.6, class: "plan-dot", style: `stroke:${groups.get(key)?.color}` }),
        s("text", { y: unit * 0.8, "font-size": unit * 2.2, "text-anchor": "middle" }, icon),
        it.p.kind === "group" && it.p.quantity > 1 && it.pos == null ? s("text", { x: unit * 2, y: -unit * 1.4, "font-size": unit * 1.8, class: "plan-label" }, `×${it.p.quantity}`) : null,
      );
    });
    const preview = s("g", { class: "plan-preview" });
    const nf = this._form?.fromPlan && !this._form.id && hasPosition(this._form) ? this._form : null;
    const newPlant = nf
      ? (() => {
          const [nx, ny] = frame.xy(nf.longitude, nf.latitude);
          const end = nf.row_to ? frame.xy(nf.row_to[0], nf.row_to[1]) : null;
          return s(
            "g",
            { class: "plan-plant selected", transform: `translate(${nx} ${ny})` },
            end ? s("line", { x1: 0, y1: 0, x2: end[0] - nx, y2: end[1] - ny, class: "plan-row" }) : null,
            s("circle", { r: unit * 1.6, class: "plan-dot new" }),
            s("text", { y: unit * 0.8, "font-size": unit * 2.2, "text-anchor": "middle" }, this._plantIcon(nf)),
          );
        })()
      : null;
    const drawPts = plan.mode === "bed" && plan.bed?.draw ? plan.bed.points : [];
    const drawing = drawPts.length
      ? s(
          "g",
          {},
          s(drawPts.length > 2 ? "polygon" : "polyline", { points: pts(drawPts), class: "plan-bed new" }),
          drawPts.slice(1).map((p, i) => s("text", { x: (p[0] + drawPts[i][0]) / 2, y: (p[1] + drawPts[i][1]) / 2 - unit, class: "plan-label", "font-size": unit * 2, "text-anchor": "middle" }, this._metres(Math.hypot(p[0] - drawPts[i][0], p[1] - drawPts[i][1])))),
          drawPts.map((p) => s("circle", { cx: p[0], cy: p[1], r: unit * 0.8, class: "plan-draw-pt" })),
        )
      : null;
    const svg = s(
      "svg",
      { viewBox: `${v.x} ${v.y} ${v.w} ${v.h}`, class: `plan${plan.mode ? " placing" : ""}`, role: "img", "aria-label": this.t("planAria", { name: zone.name }) },
      grid,
      s("polygon", { points: pts(outline), class: "plan-zone" }),
      bedEls,
      sides,
      badEls,
      plantEls,
      newPlant,
      drawing,
      preview,
    );
    if (!plan.mini) this._planPointer(svg, frame, items, preview, unit);
    return svg;
  }

  /** Drag the background to pan, a plant to move it (snapped to the grid); tap to place or to pick. */
  _planPointer(svg, frame, items, preview, unit) {
    const plan = this._plan;
    const toLocal = (ev) => {
      const pt = svg.createSVGPoint();
      pt.x = ev.clientX;
      pt.y = ev.clientY;
      const p = pt.matrixTransform(svg.getScreenCTM().inverse());
      return [p.x, p.y];
    };
    const snap = (value) => {
      const step = this._planStep() < 1 ? 0.1 : 0.5;
      return Math.round(value / step) * step;
    };
    let drag = null;
    svg.addEventListener("pointerdown", (ev) => {
      const target = ev.target.closest?.("[data-id]");
      const [x, y] = toLocal(ev);
      const pos = target?.dataset.pos;
      drag = { id: target?.dataset.id || null, pos: pos === undefined || pos === "" ? null : Number(pos), el: target, x0: x, y0: y, cx: ev.clientX, cy: ev.clientY, moved: false, view: { ...plan.view } };
      svg.setPointerCapture(ev.pointerId);
    });
    svg.addEventListener("pointermove", (ev) => {
      if (!drag) return;
      if (Math.hypot(ev.clientX - drag.cx, ev.clientY - drag.cy) > 4) drag.moved = true;
      if (!drag.moved) return;
      if (drag.id && !plan.mode) {
        const [x, y] = toLocal(ev);
        const it = items.find((i) => i.p.id === drag.id && (i.pos ?? null) === drag.pos);
        drag.to = [snap(it.x + x - drag.x0), snap(it.y + y - drag.y0)];
        drag.el.setAttribute("transform", `translate(${drag.to[0]} ${drag.to[1]})`);
        this._planNearest(preview, drag.to, it, items, unit);
      } else {
        const rect = svg.getBoundingClientRect();
        const k = drag.view.w / rect.width;
        plan.view = { ...drag.view, x: drag.view.x - (ev.clientX - drag.cx) * k, y: drag.view.y - (ev.clientY - drag.cy) * k };
        svg.setAttribute("viewBox", `${plan.view.x} ${plan.view.y} ${plan.view.w} ${plan.view.h}`);
      }
    });
    const end = async (ev) => {
      const d = drag;
      drag = null;
      if (!d) return;
      if (d.moved && d.id && d.to && !plan.mode) {
        const [lon, lat] = frame.lonlat(d.to[0], d.to[1]);
        const it = items.find((i) => i.p.id === d.id && (i.pos ?? null) === d.pos);
        if (d.pos != null) {
          // One plant of a group: only its own spot moves; the group's point follows the first plant.
          const positions = it.p.positions.map((xy) => [...xy]);
          positions[d.pos] = [lon, lat];
          plan.selected = d.id;
          await this._call("update_planting", { id: d.id, positions, longitude: positions[0][0], latitude: positions[0][1] });
          return;
        }
        const data = { id: d.id, latitude: lat, longitude: lon };
        if (it.end) {
          const [elon, elat] = frame.lonlat(it.end[0] + d.to[0] - it.x, it.end[1] + d.to[1] - it.y);
          data.row_to = [elon, elat];
        }
        plan.selected = d.id;
        await this._call("update_planting", data);
        return;
      }
      if (d.moved) {
        this._render();
        return;
      }
      if (plan.mode) await this._planTap(frame, [snap(d.x0), snap(d.y0)]);
      else {
        plan.selected = d.id;
        this._render();
      }
    };
    svg.addEventListener("pointerup", end);
    svg.addEventListener("pointercancel", () => (drag = null));
    svg.addEventListener(
      "wheel",
      (ev) => {
        ev.preventDefault();
        this._planZoom(ev.deltaY > 0 ? 1.2 : 1 / 1.2);
      },
      { passive: false },
    );
  }

  /** While dragging: a line to the nearest plant, red when closer than both want. */
  _planNearest(preview, [x, y], it, items, unit) {
    const NS = "http://www.w3.org/2000/svg";
    preview.replaceChildren();
    const others = items.filter((o) => o !== it).map((o) => ({ o, d: Math.hypot(o.x - x, o.y - y) }));
    if (!others.length) return;
    const { o, d } = others.sort((a, b) => a.d - b.d)[0];
    const need = it.r && o.r ? it.r + o.r : 0;
    const line = document.createElementNS(NS, "line");
    Object.entries({ x1: x, y1: y, x2: o.x, y2: o.y, class: need && d < need ? "plan-bad" : "plan-measure" }).forEach(([k, v]) => line.setAttribute(k, v));
    const text = document.createElementNS(NS, "text");
    Object.entries({ x: (x + o.x) / 2, y: (y + o.y) / 2 - unit, "font-size": unit * 2.2, "text-anchor": "middle", class: need && d < need ? "plan-bad-text" : "plan-label" }).forEach(([k, v]) => text.setAttribute(k, v));
    text.textContent = `${Math.round(d * 100)} cm`;
    preview.append(line, text);
  }

  /** The zone (or a zone inside it) under a point of the plan: the deepest one. */
  _planZoneAt(frame, x, y) {
    const [lon, lat] = frame.lonlat(x, y);
    return this._zoneAt(lat, lon) || this._plan.zoneId;
  }

  async _planTap(frame, [x, y]) {
    const plan = this._plan;
    if (this._form?.fromPlan && !this._form.id) {
      // The form of the new plant is open below: a tap moves it (a row keeps its length and direction).
      const [lon, lat] = frame.lonlat(x, y);
      const f = this._form;
      if (f.row_to) {
        const [x0, y0] = frame.xy(f.longitude, f.latitude);
        const [x1, y1] = frame.xy(f.row_to[0], f.row_to[1]);
        f.row_to = frame.lonlat(x + x1 - x0, y + y1 - y0);
      }
      Object.assign(f, { latitude: lat, longitude: lon });
      // Only the drawing is redrawn: what was typed in the form stays.
      const wrap = this._renderPlan().find((el) => el?.classList?.contains("plan-wrap"));
      const old = this.shadowRoot.querySelector(".plan-wrap");
      if (wrap && old) old.replaceWith(wrap);
      const zoneSelect = this.shadowRoot.querySelector("form select[name=zone_id]");
      if (zoneSelect) zoneSelect.value = this._planZoneAt(frame, x, y) || "";
      this._positionEl && (this._positionEl.textContent = this._positionText());
      return;
    }
    if (plan.mode === "bed" && plan.bed?.draw) {
      // A corner close to one of the zone or of another bed takes its exact place.
      const zone = this._zone(plan.zoneId);
      const corners = [zone, ...[...this._zoneDescendants(zone.id)].map((id) => this._zone(id))]
        .filter((z) => z?.geometry)
        .flatMap((z) => z.geometry.coordinates[0].slice(0, -1).map(([lon, lat]) => frame.xy(lon, lat)));
      const reach = plan.view.w / 30;
      const near = corners.map((c) => ({ c, d: Math.hypot(c[0] - x, c[1] - y) })).sort((a, b) => a.d - b.d)[0];
      plan.bed.points.push(near && near.d < reach ? near.c : [x, y]);
      this._render();
      return;
    }
    const [lon, lat] = frame.lonlat(x, y);
    const zoneId = this._planZoneAt(frame, x, y);
    const spacing = (plan.spacing || 30) / 100;
    if (plan.kind === "one") {
      if (plan.pick) {
        plan.selected = plan.pick;
        plan.mode = null;
        await this._call("update_planting", { id: plan.pick, latitude: lat, longitude: lon });
        return;
      }
      this._newPlantingAt({ lat, lng: lon }, zoneId, { fromPlan: true });
      return;
    }
    if (plan.kind === "row") {
      if (!plan.rowStart) {
        plan.rowStart = [x, y];
        this._render();
        return;
      }
      const [x0, y0] = plan.rowStart;
      plan.rowStart = null;
      const length = Math.hypot(x - x0, y - y0);
      const [lon0, lat0] = frame.lonlat(x0, y0);
      const quantity = Math.max(1, Math.floor(length / spacing) + 1);
      this._newPlantingAt({ lat: lat0, lng: lon0 }, this._planZoneAt(frame, x0, y0), { kind: "group", quantity, row_to: [lon, lat], fromPlan: true });
      return;
    }
    // Fill: as many as fit in the bed, staggered rows (quincunx).
    const bed = this._zone(zoneId);
    const ring = bed.geometry.coordinates[0].slice(0, -1).map(([lo, la]) => frame.xy(lo, la));
    const count = quincunxCount(ring, spacing);
    const cx = ring.reduce((a, p) => a + p[0], 0) / ring.length;
    const cy = ring.reduce((a, p) => a + p[1], 0) / ring.length;
    const [clon, clat] = frame.lonlat(cx, cy);
    this._newPlantingAt({ lat: clat, lng: clon }, zoneId, { kind: "group", quantity: Math.max(count, 1), fromPlan: true });
    this._showMessage(this.t("planFits", { count, spacing: `${Math.round(spacing * 100)} cm`, name: bed.name }));
  }

  _planBar(zone, frame, outline, items, beds, bad) {
    const plan = this._plan;
    const set = (patch) => {
      Object.assign(plan, patch);
      this._render();
    };
    if (plan.mode === "plant") {
      const inside = new Set([zone.id, ...this._zoneDescendants(zone.id)]);
      const unplaced = this._data.plantings.filter((p) => p.status === "active" && inside.has(p.zone_id) && !hasPosition(p));
      const kinds = [
        ["one", this.t("planOne")],
        ["row", this.t("planRow")],
        ["fill", this.t("planFill")],
      ];
      const hint = plan.kind === "one" ? this.t("planTapOne") : plan.kind === "row" ? (plan.rowStart ? this.t("planTapRowEnd") : this.t("planTapRowStart")) : this.t("planTapFill");
      return h(
        "div",
        { className: "plan-bar" },
        h("div", { className: "seg" }, kinds.map(([k, label]) => h("button", { type: "button", className: plan.kind === k ? "on" : "", onclick: () => set({ kind: k, rowStart: null }) }, label))),
        plan.kind === "one" && unplaced.length
          ? h(
              "label",
              {},
              this.t("planPick"),
              h(
                "select",
                { onchange: (ev) => (plan.pick = ev.target.value) },
                h("option", { value: "" }, this.t("planNew")),
                unplaced.map((p) => h("option", { value: p.id, selected: plan.pick === p.id }, p.name)),
              ),
            )
          : null,
        plan.kind !== "one"
          ? h("label", {}, this.t("planSpacing"), h("input", { type: "number", min: 5, max: 500, step: 5, value: plan.spacing || 30, inputMode: "numeric", onchange: (ev) => (plan.spacing = Number(ev.target.value) || 30) }), h("span", { className: "hint" }, "cm"))
          : null,
        h("p", { className: "hint" }, `👆 ${hint}`),
        h("button", { type: "button", onclick: () => set({ mode: null, rowStart: null }) }, this.t("cancel")),
      );
    }
    if (plan.mode === "sides") return this._planSides(zone, frame, outline);
    if (plan.mode === "bed") return this._planBed(zone, frame, outline);
    const sel = items.find((i) => i.p.id === plan.selected);
    const info = sel ? this._planInfo(sel, items, bad, frame) : null;
    return h(
      "div",
      { className: "plan-bar" },
      info,
      h(
        "div",
        { className: "plan-tools" },
        h("button", { type: "button", onclick: () => set({ mode: "sides", selected: null }) }, `📏 ${this.t("planSides")}`),
        h("button", { type: "button", onclick: () => set({ mode: "bed", selected: null, bed: { name: "", w: "", l: "", a: "", b: "" } }) }, `▦ ${this.t("planBed")}`),
        h("button", { type: "button", className: "primary", onclick: () => set({ mode: "plant", selected: null }) }, `🌱 ${this.t("planPlant")}`),
      ),
      bad.length
        ? h("div", { className: "alert-line" }, `🤝 ${this.t("badNeighbours")}: ${bad.map(({ a, b, d }) => this.t("badPair", { a: a.p.name, b: b.p.name, dist: `${Math.round(d * 100)} cm` })).join(" · ")}`)
        : items.length > 1
          ? h("p", { className: "hint" }, this.t("noBadNeighbours"))
          : null,
      h("p", { className: "hint" }, this.t("planHint")),
    );
  }

  _planInfo(sel, items, bad, frame) {
    const near = items
      .filter((o) => o !== sel)
      .map((o) => ({ o, d: Math.hypot(o.x - sel.x, o.y - sel.y) }))
      .sort((a, b) => a.d - b.d)[0];
    const need = near && sel.r && near.o.r ? sel.r + near.o.r : 0;
    const mine = bad.filter(({ a, b }) => a === sel || b === sel);
    return h(
      "div",
      { className: "plan-info" },
      h("strong", {}, sel.p.name),
      sel.r ? h("span", { className: "sub" }, this.t("planReach", { value: `${Math.round(sel.r * 200)} cm` })) : null,
      near
        ? h("span", { className: need && near.d < need ? "sub warn" : "sub" }, this.t(need && near.d < need ? "planTooClose" : "planNearest", { dist: `${Math.round(near.d * 100)} cm`, name: near.o.p.name, need: `${Math.round(need * 100)} cm` }))
        : null,
      mine.length ? h("span", { className: "sub warn" }, `🤝 ${mine.map(({ a, b }) => (a === sel ? b : a).p.name).join(", ")}`) : null,
      sel.p.kind === "group" && sel.p.quantity > 1 ? this._planPlaceRow(sel, frame, items) : null,
      this._planMergeRow(sel),
      h("div", { className: "row" }, h("button", { type: "button", onclick: () => this._select(sel.p.id) }, this.t("planOpenCard")), h("button", { type: "button", onclick: () => ((this._plan.selected = null), this._render()) }, "✕")),
    );
  }

  /** A group stays one planting (one harvest, one treatment for all), but its plants can each get a spot. */
  _planPlaceRow(sel, frame, items) {
    const p = sel.p;
    const placed = p.positions?.length || 0;
    const missing = Math.max(0, p.quantity - placed);
    const buttons = [];
    if (!placed) buttons.push(h("button", { type: "button", onclick: () => this._planPlace(sel, frame, items) }, `✂️ ${this.t("planPlaceEach")}`));
    if (placed && missing) buttons.push(h("button", { type: "button", onclick: () => this._planPlace(sel, frame, items) }, `＋ ${this.t("planPlaceMissing", { count: missing })}`));
    if (placed)
      buttons.push(
        h(
          "button",
          { type: "button", onclick: async () => (await this._call("update_planting", { id: p.id, positions: [] })) && this._showMessage(`✓ ${this.t("planPlaceCleared", { name: p.name })}`) },
          `⤺ ${this.t("planPlaceClear")}`,
        ),
      );
    return h("div", { className: "row plan-split" }, h("span", { className: "sub" }, placed ? this.t("planPlaced", { placed, count: p.quantity }) : this.t("planGroupOne", { count: p.quantity })), ...buttons);
  }

  /** Spots for the plants of a group: along its row, else in a line from its point (spacing or 30 cm). */
  async _planPlace(sel, frame, items) {
    const p = sel.p;
    const q = p.quantity;
    const gap = sel.r ? sel.r * 2 : 0.3;
    const current = (p.positions || []).map((xy) => [...xy]);
    let spots;
    if (!current.length) {
      const slot = (k) => (sel.end ? [sel.x + ((sel.end[0] - sel.x) * k) / (q - 1), sel.y + ((sel.end[1] - sel.y) * k) / (q - 1)] : [sel.x + gap * k, sel.y]);
      spots = Array.from({ length: q }, (_, k) => frame.lonlat(...slot(k)));
    } else {
      const mine = items.filter((i) => i.p.id === p.id);
      const last = mine[mine.length - 1] || sel;
      spots = [...current, ...Array.from({ length: q - current.length }, (_, k) => frame.lonlat(last.x + gap * (k + 1), last.y))];
    }
    const data = { id: p.id, positions: spots, longitude: spots[0][0], latitude: spots[0][1] };
    if (!current.length) data.row_to = null;
    this._plan.selected = p.id;
    if (await this._call("update_planting", data)) this._showMessage(`✓ ${this.t("planPlaceDone", { count: q, name: p.name })}`);
  }

  /** Plants of one group split by mistake (same crop, variety and date in this zone): one tap merges them back. */
  _planMergeRow(sel) {
    const key = this._plantGroupKey(sel.p);
    const top = this._topZone(sel.p.zone_id);
    const same = this._data.plantings.filter((o) => o.status === "active" && this._plantGroupKey(o) === key && this._topZone(o.zone_id) === top);
    if (same.length < 2) return null;
    const plain = (o) => !/\s\d+$/.test(o.name);
    const byName = [...same].sort((x, y) => x.name.localeCompare(y.name, undefined, { numeric: true }));
    const target = byName.find((o) => o.kind === "group" && plain(o)) || byName.find(plain) || byName.find((o) => o.kind === "group") || byName[0];
    const others = same.filter((o) => o.id !== target.id).map((o) => o.id);
    const total = same.reduce((n, o) => n + (o.kind === "group" ? o.quantity || 1 : 1), 0);
    return h(
      "div",
      { className: "row plan-split" },
      h("span", { className: "sub" }, this.t("planMergeHint", { count: same.length, name: target.name })),
      h(
        "button",
        {
          type: "button",
          onclick: async () => {
            this._plan.selected = target.id;
            if (await this._call("merge_plantings", { id: target.id, ids: others })) this._showMessage(`✓ ${this.t("planMergeDone", { name: target.name, count: total })}`);
          },
        },
        `🔗 ${this.t("planMerge")}`,
      ),
    );
  }

  /** A bed of any shape: tap its corners on the plan (snapped to the grid and to existing corners). */
  _planBedDraw(zone, frame, toggle) {
    const b = this._plan.bed;
    const pts = b.points;
    const save = async () => {
      if (pts.length < 3 || !b.name.trim()) {
        this._showMessage(this.t(pts.length < 3 ? "planBedCorners" : "planBedMissing"), true);
        return;
      }
      const ring = pts.map(([x, y]) => frame.lonlat(x, y));
      ring.push(ring[0]);
      this._plan.mode = null;
      await this._call("add_zone", { name: b.name.trim(), parent_id: zone.id, kind: zone.kind || null, geometry: { type: "Polygon", coordinates: [ring] } });
    };
    return h(
      "div",
      { className: "plan-bar" },
      h("strong", {}, `▦ ${this.t("planBed")}`),
      toggle,
      h("p", { className: "hint" }, `👆 ${this.t("planBedDrawHint", { count: pts.length })}`),
      h("label", {}, this.t("name"), h("input", { type: "text", value: b.name, oninput: (ev) => (b.name = ev.target.value) })),
      h(
        "div",
        { className: "row" },
        h("button", { type: "button", className: "primary", disabled: pts.length < 3, onclick: save }, this.t("save")),
        h("button", { type: "button", disabled: !pts.length, onclick: () => (pts.pop(), this._render()) }, this.t("undoPoint")),
        h("button", { type: "button", onclick: () => ((this._plan.mode = null), this._render()) }, this.t("cancel")),
      ),
    );
  }

  /** The real lengths of the sides: the end point of a side moves along it. */
  _planSides(zone, frame, outline) {
    const pts = outline.map((p) => [...p]);
    const inputs = pts.map((p, i) => {
      const q = pts[(i + 1) % pts.length];
      return h("input", { type: "text", inputMode: "decimal", value: String(this._fromMetres(Math.hypot(q[0] - p[0], q[1] - p[1]))).replace(".", this._decimalComma() ? "," : ".") });
    });
    const save = async () => {
      inputs.forEach((input, i) => {
        const want = this._toMetres(input.value);
        const p = pts[i];
        const j = (i + 1) % pts.length;
        const q = pts[j];
        const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
        if (!(want > 0) || !len || Math.abs(want - len) < 0.005 || (i === pts.length - 1 && j === 0)) return;
        pts[j] = [p[0] + ((q[0] - p[0]) * want) / len, p[1] + ((q[1] - p[1]) * want) / len];
      });
      const ring = pts.map(([x, y]) => frame.lonlat(x, y));
      ring.push(ring[0]);
      this._plan.view = null;
      this._plan.mode = null;
      await this._call("update_zone", { id: zone.id, geometry: { type: "Polygon", coordinates: [ring] } });
    };
    return h(
      "div",
      { className: "plan-bar" },
      h("strong", {}, `📏 ${this.t("planSides")}`),
      h("p", { className: "hint" }, this.t("planSidesHint")),
      h("div", { className: "plan-sides" }, inputs.map((input, i) => h("label", {}, this.t("planSide", { n: i + 1 }), input, h("span", { className: "hint" }, UNITS.imperial ? "ft" : "m")))),
      h("div", { className: "row" }, h("button", { type: "button", className: "primary", onclick: save }, this.t("save")), h("button", { type: "button", onclick: () => ((this._plan.mode = null), this._render()) }, this.t("cancel"))),
    );
  }

  /** A rectangular bed inside the zone, measured from its corner along its longest side. */
  _planBed(zone, frame, outline) {
    const b0 = this._plan.bed;
    const toggle = h(
      "div",
      { className: "seg" },
      h("button", { type: "button", className: b0.draw ? "" : "on", onclick: () => ((b0.draw = false), this._render()) }, `▭ ${this.t("planBedRect")}`),
      h("button", { type: "button", className: b0.draw ? "on" : "", onclick: () => ((b0.draw = true), (b0.points ||= []), this._render()) }, `✏️ ${this.t("planBedDraw")}`),
    );
    if (b0.draw) return this._planBedDraw(zone, frame, toggle);
    let best = 0;
    let angle = 0;
    outline.forEach((p, i) => {
      const q = outline[(i + 1) % outline.length];
      const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (len > best) {
        best = len;
        angle = Math.atan2(q[1] - p[1], q[0] - p[0]);
      }
    });
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const uv = outline.map(([x, y]) => [x * cos + y * sin, -x * sin + y * cos]);
    const umin = Math.min(...uv.map((p) => p[0]));
    const vmin = Math.min(...uv.map((p) => p[1]));
    const back = ([u, v]) => [u * cos - v * sin, u * sin + v * cos];
    const b = this._plan.bed;
    const field = (key, label) => h("label", {}, label, h("input", { type: "text", inputMode: key === "name" ? "text" : "decimal", value: b[key], oninput: (ev) => ((b[key] = ev.target.value), preview()) }), key === "name" ? null : h("span", { className: "hint" }, UNITS.imperial ? "ft" : "m"));
    const corners = () => {
      const [w, l, da, db] = [b.w, b.l, b.a || "0", b.b || "0"].map((v) => this._toMetres(v));
      if (!(w > 0) || !(l > 0) || !Number.isFinite(da) || !Number.isFinite(db)) return null;
      const u0 = umin + da;
      const v0 = vmin + db;
      return [[u0, v0], [u0 + w, v0], [u0 + w, v0 + l], [u0, v0 + l]].map(back);
    };
    const preview = () => {
      const g = this.shadowRoot.querySelector(".plan-preview");
      if (!g) return;
      g.replaceChildren();
      const c = corners();
      if (!c) return;
      const poly = document.createElementNS("http://www.w3.org/2000/svg", "polygon");
      poly.setAttribute("points", c.map((p) => p.join(",")).join(" "));
      poly.setAttribute("class", "plan-bed new");
      g.append(poly);
    };
    setTimeout(preview, 0);
    const save = async () => {
      const c = corners();
      if (!c || !b.name.trim()) {
        this._showMessage(this.t("planBedMissing"), true);
        return;
      }
      const ring = c.map(([x, y]) => frame.lonlat(x, y));
      ring.push(ring[0]);
      this._plan.mode = null;
      await this._call("add_zone", { name: b.name.trim(), parent_id: zone.id, kind: zone.kind || null, geometry: { type: "Polygon", coordinates: [ring] } });
    };
    return h(
      "div",
      { className: "plan-bar" },
      h("strong", {}, `▦ ${this.t("planBed")}`),
      toggle,
      h("p", { className: "hint" }, this.t("planBedHint", { side: this._metres(best) })),
      field("name", this.t("name")),
      h("div", { className: "row" }, field("w", this.t("planBedW")), field("l", this.t("planBedL"))),
      h("div", { className: "row" }, field("a", this.t("planBedA")), field("b", this.t("planBedB"))),
      h("div", { className: "row" }, h("button", { type: "button", className: "primary", onclick: save }, this.t("save")), h("button", { type: "button", onclick: () => ((this._plan.mode = null), this._render()) }, this.t("cancel"))),
    );
  }

  /** Fruit trees that need another variety nearby: a warning only when the variety is known. */
  _pollination(planting) {
    const key = this._cropKey(planting.species);
    const rule = POLLINATION[key];
    if (!rule || !hasPosition(planting) || planting.status !== "active") return null;
    const variety = (planting.variety || "").toLowerCase();
    const near = (p) => {
      const dy = (p.latitude - planting.latitude) * 110540;
      const dx = (p.longitude - planting.longitude) * 111320 * Math.cos((planting.latitude * Math.PI) / 180);
      return Math.hypot(dx, dy);
    };
    const others = this._data.plantings
      .filter((p) => p.id !== planting.id && p.status === "active" && hasPosition(p) && rule.partners.some((k) => this._cropKey(p.species).startsWith(k)))
      .map((p) => ({ p, d: near(p) }))
      .filter(({ d }) => d <= POLLINATION_RANGE_M)
      .sort((a, b) => a.d - b.d);
    if (rule.dioecious) {
      if (!variety || MALE_WORDS.some((w) => variety.includes(w)) || rule.self.some((v) => variety.includes(v))) return null;
      const male = others.find(({ p }) => MALE_WORDS.some((w) => (p.variety || "").toLowerCase().includes(w)));
      return male ? this.t("pollOk", { name: male.p.name, dist: this._metres(male.d, 0) }) : `⚠️ ${this.t("pollMale")}`;
    }
    if (!variety) return null;
    if (rule.self.some((v) => variety.includes(v))) return this.t("pollSelf");
    const partner = others.find(({ p }) => (p.variety || "").toLowerCase() !== variety);
    if (partner) return this.t("pollOk", { name: partner.p.name, dist: this._metres(partner.d, 0) });
    return `⚠️ ${this.t("pollNeed", { range: this._metres(POLLINATION_RANGE_M, 0), self: rule.self.slice(0, 3).map(capitalize).join(", ") || "—" })}`;
  }

  _renderZoneTap() {
    const { id, latlng } = this._zoneTap;
    const zone = this._zone(id);
    if (!zone) return [];
    const inside = new Set([id, ...this._zoneDescendants(id)]);
    const count = this._data.plantings.filter((p) => p.status === "active" && inside.has(p.zone_id)).length;
    const nursery = zone.kind === "nursery";
    const ready = nursery ? [] : this._data.plantings.filter((p) => p.status === "active" && p.germinated_on && this._inNursery(p));
    const outList = this._zoneTapOut
      ? ready.map((p) =>
          h("button", { type: "button", className: "outline", onclick: () => this._openTransplant(p, { zone_id: id, latlng }) }, `${p.name} · ${p.quantity}`),
        )
      : [];
    return [
      h(
        "div",
        { className: "zone-tap" },
        h("div", { className: "batch-head" }, h("span", { style: "font-size:26px" }, ZONE_ICONS[zone.kind] || "📍"), h("div", { className: "main" }, h("strong", {}, zone.name), h("span", { className: "sub" }, this.t("zoneTapSub", { count })))),
        nursery
          ? h("button", { type: "button", className: "big", onclick: () => this._openSow({ zone_id: id }) }, this.t("zoneSowHere"))
          : h("button", { type: "button", className: "big", onclick: () => this._newPlantingAt(latlng, id) }, this.t("zoneHere")),
        ready.length
          ? h(
              "button",
              {
                type: "button",
                className: "outline",
                onclick: () => (ready.length === 1 ? this._openTransplant(ready[0], { zone_id: id, latlng }) : ((this._zoneTapOut = !this._zoneTapOut), this._render())),
              },
              this.t("zoneFromNursery", { count: ready.length }),
            )
          : null,
        outList,
        h(
          "div",
          { className: "row" },
          h("button", { type: "button", onclick: () => this._newEvent({ zone_id: id }, { zone_id: id }) }, `+ ${this.t("quickEvent")}`),
          h("button", { type: "button", onclick: () => this._selectZone(id) }, this.t("zoneCard")),
          zone.geometry ? h("button", { type: "button", onclick: () => this._openPlan(id) }, `📐 ${this.t("planOpen")}`) : null,
          h("button", { type: "button", onclick: () => this._close() }, "✕"),
        ),
      ),
    ];
  }
}

export { PlanMethods };
