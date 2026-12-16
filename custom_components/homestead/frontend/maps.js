// Map backgrounds: the built-in ones (Esri satellite, OpenStreetMap, none), the user's own from the internet
// (XYZ/WMTS template or WMS) and aerial photos under the map (an orthophoto cropped in the browser, or a drone
// photo aligned with two points). Chosen once for the house, and each device can keep its own.
// Methods of the panel (see mixin in core.js).

import * as L from "./vendor/leaflet.js";

const V = new URL(import.meta.url).search;
const {
  h,
  today,
} = await import(`./core.js${V}`);
const { cropGeoTiff, TiffError } = await import(`./geotiff.js${V}`);

const BG_KEY = "homestead-map-bg";
const ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";
const OSM = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const ESRI_CREDIT = "Tiles © Esri — Esri, Maxar, Earthstar Geographics, GIS User Community";
// Around the garden when it is cropped from a big orthophoto (metres), and when there is no zone yet.
const CROP_MARGIN_M = 40;
const NO_ZONE_M = 200;
const MAX_PHOTO_PX = 4096;
const GUIDE = "https://github.com/arozoire/ha-homestead/blob/main/docs/aerial-photos.md";

/** An image placed by three corners (top-left, top-right, bottom-left): scaled and turned with a CSS matrix. */
const CornerImage = L.Layer.extend({
  initialize(url, corners, options) {
    this._url = url;
    this._corners = corners;
    L.setOptions(this, options);
  },
  onAdd(map) {
    const pane = map.getPane("aerial") || map.createPane("aerial");
    pane.style.zIndex = 250;
    pane.style.pointerEvents = "none";
    this._img = L.DomUtil.create("img", "leaflet-zoom-hide homestead-aerial", pane);
    Object.assign(this._img.style, { position: "absolute", left: "0", top: "0", transformOrigin: "0 0", maxWidth: "none", width: "auto", height: "auto", opacity: String(this.options.opacity ?? 1) });
    this._img.alt = "";
    this._img.onload = () => this._reset();
    this._img.src = this._url;
    map.on("zoomend viewreset", this._reset, this);
    this._reset();
  },
  onRemove(map) {
    this._img?.remove();
    map.off("zoomend viewreset", this._reset, this);
  },
  setOpacity(value) {
    this.options.opacity = value;
    if (this._img) this._img.style.opacity = String(value);
  },
  setCorners(corners) {
    this._corners = corners;
    this._reset();
  },
  getBounds() {
    const [a, b, c] = this._corners;
    const d = [b[0] + c[0] - a[0], b[1] + c[1] - a[1]];
    return L.latLngBounds([a, b, c, d].map(([lon, lat]) => [lat, lon]));
  },
  _reset() {
    if (!this._map || !this._img?.naturalWidth || this._corners?.length !== 3) return;
    const [p0, p1, p2] = this._corners.map(([lon, lat]) => this._map.latLngToLayerPoint([lat, lon]));
    const w = this._img.naturalWidth;
    const ht = this._img.naturalHeight;
    this._img.style.transform = `matrix(${(p1.x - p0.x) / w},${(p1.y - p0.y) / w},${(p2.x - p0.x) / ht},${(p2.y - p0.y) / ht},${p0.x},${p0.y})`;
  },
});

/** Metres east and north of a point, and back: a flat frame is enough over a garden. */
function frameAt(lat0, lon0) {
  const k = 111320;
  const kx = k * Math.cos((lat0 * Math.PI) / 180);
  return {
    toXY: ([lon, lat]) => [(lon - lon0) * kx, (lat - lat0) * k],
    toLonLat: ([x, y]) => [lon0 + x / kx, lat0 + y / k],
  };
}

/** Where a photo lies from two points seen on it (pixels, y down) and the same two on the map ([lon, lat]). */
function cornersFromPoints(photoPts, mapPts, width, height) {
  const frame = frameAt(mapPts[0][1], mapPts[0][0]);
  const m = mapPts.map(frame.toXY);
  const p = photoPts.map(([u, v]) => [u, -v]);
  // Complex numbers: map = a · photo + b (scale and turn, no skew)
  const dp = [p[1][0] - p[0][0], p[1][1] - p[0][1]];
  const dm = [m[1][0] - m[0][0], m[1][1] - m[0][1]];
  const den = dp[0] ** 2 + dp[1] ** 2;
  if (!den) return null;
  const a = [(dm[0] * dp[0] + dm[1] * dp[1]) / den, (dm[1] * dp[0] - dm[0] * dp[1]) / den];
  const apply = ([u, v]) => {
    const q = [u - p[0][0], -v - p[0][1]];
    return frame.toLonLat([m[0][0] + a[0] * q[0] - a[1] * q[1], m[0][1] + a[0] * q[1] + a[1] * q[0]]);
  };
  return [apply([0, 0]), apply([width, 0]), apply([0, height])];
}

class MapMethods {
  // ----- which backgrounds there are -----

  /** Every background: key, label and how to make its layer (a fresh one for each map). */
  _backgrounds() {
    const tiles = (url, options = {}) => L.tileLayer(url, { maxZoom: 23, maxNativeZoom: 19, ...options });
    const esri = () => tiles(ESRI, { attribution: ESRI_CREDIT });
    const out = [
      { key: "satellite", label: this.t("satellite"), make: esri },
      // OSM tile servers answer 403 without a Referer, and HA strips it from cross-site requests.
      { key: "streets", label: this.t("map"), make: () => tiles(OSM, { referrerPolicy: "origin", attribution: "© OpenStreetMap contributors" }) },
      { key: "none", label: this.t("noMap"), make: () => L.layerGroup() },
    ];
    for (const layer of this._data.settings?.map_layers || []) {
      const options = { maxNativeZoom: layer.max_zoom || 19, attribution: layer.attribution || "" };
      out.push({
        key: `layer:${layer.id}`,
        label: `🌐 ${layer.name}`,
        make: () => (layer.type === "wms" ? L.tileLayer.wms(layer.url, { layers: layer.layers || "", format: "image/jpeg", transparent: false, maxZoom: 23, ...options }) : tiles(layer.url, options)),
      });
    }
    for (const image of this._data.map_images || []) {
      if (image.corners?.length !== 3) continue;
      out.push({
        key: `image:${image.id}`,
        label: `📷 ${image.name}`,
        image,
        make: () => {
          const group = L.layerGroup([esri()]);
          this._mapImageUrl(image.id).then((url) => url && group.addLayer(new CornerImage(url, image.corners, { opacity: image.opacity ?? 1, attribution: image.source || "" })));
          return group;
        },
      });
    }
    return out;
  }

  /** A signed address for an aerial photo (an <img> cannot send the login), kept for the session. */
  _mapImageUrl(id) {
    this._mapUrls ||= new Map();
    // Signed for a day: a wall tablet that never reloads gets fresh addresses (see _syncBackgrounds).
    this._mapUrlsAt ||= Date.now();
    if (!this._mapUrls.has(id))
      this._mapUrls.set(
        id,
        this._hass
          .callWS({ type: "auth/sign_path", path: `/api/homestead/map_image/${id}`, expires: 86400 })
          .then((r) => r.path)
          .catch(() => (this._mapUrls.delete(id), null)),
      );
    return this._mapUrls.get(id);
  }

  _localBackground() {
    try {
      return localStorage.getItem(BG_KEY);
    } catch {
      return null;
    }
  }

  _setLocalBackground(key) {
    try {
      if (key) localStorage.setItem(BG_KEY, key);
      else localStorage.removeItem(BG_KEY);
    } catch {
      /* private window: only this visit */
    }
  }

  /** The background shown: this device's choice, else the house's, else the satellite. */
  _backgroundKey(list = this._backgrounds()) {
    const keys = new Set(list.map((b) => b.key));
    for (const key of [this._localBackground(), this._data.settings?.map_background]) if (key && keys.has(key)) return key;
    return "satellite";
  }

  /** Put the backgrounds on a map (with the layers control); returns {key: layer}. */
  _applyBackgrounds(map, previous, chosen) {
    const list = this._backgrounds();
    if (previous?.control) previous.control.remove();
    for (const layer of Object.values(previous?.layers || {})) map.removeLayer(layer);
    const layers = {};
    const named = {};
    for (const bg of list) {
      layers[bg.key] = bg.make();
      named[bg.label] = layers[bg.key];
    }
    const key = chosen && layers[chosen] ? chosen : this._backgroundKey(list);
    layers[key].addTo(map);
    const control = L.control.layers(named, null).addTo(map);
    return { layers, control, key, list };
  }

  /** Main map: rebuilt when the list of backgrounds changes; a choice made in its control stays on this device. */
  _syncBackgrounds() {
    if (!this._map) return;
    if (!this._bgTimer)
      this._bgTimer = setInterval(() => {
        if (!this._mapUrlsAt || Date.now() - this._mapUrlsAt < 20 * 3600e3) return;
        this._mapUrls?.clear();
        this._mapUrlsAt = null;
        this._bgSignature = null;
        this._syncBackgrounds();
      }, 3600e3);
    const signature = JSON.stringify([this._data.settings?.map_layers || [], (this._data.map_images || []).map((i) => [i.id, i.name, i.corners, i.opacity]), this._data.settings?.map_background || "", this._localBackground() || ""]);
    if (signature === this._bgSignature) return;
    this._bgSignature = signature;
    this._bg = this._applyBackgrounds(this._map, this._bg);
    if (!this._bgListener) {
      this._bgListener = (ev) => {
        const key = Object.entries(this._bg?.layers || {}).find(([, layer]) => layer === ev.layer)?.[0];
        if (!key || key === this._bg.key) return;
        this._bg.key = key;
        this._setLocalBackground(key === this._data.settings?.map_background ? null : key);
      };
      this._map.on("baselayerchange", this._bgListener);
    }
  }

  /** One line for Altro: the background in use and how many of the user's own. */
  _backgroundSummary() {
    const list = this._backgrounds();
    const current = list.find((b) => b.key === this._backgroundKey(list));
    const own = (this._data.settings?.map_layers || []).length + (this._data.map_images || []).length;
    return own ? `${current.label} · ${this.t("bgOwn", { count: own })}` : current.label;
  }

  // ----- asked once: the background for the house -----

  /** "The map of your garden": standard satellite, or something better (asked once for the house). */
  _backgroundCard() {
    if (!this._loaded || this._data.settings?.map_background || this._bgAsked) return null;
    return h(
      "div",
      { className: "home-card bg-card" },
      h("h3", {}, `🗺️ ${this.t("bgAskTitle")}`),
      h("p", { className: "sub", style: "white-space:normal" }, this.t("bgAskText")),
      h(
        "div",
        { className: "row" },
        h("button", { type: "button", className: "primary", onclick: () => this._chooseBackground("satellite") }, `✓ ${this.t("bgAskKeep")}`),
        h("button", { type: "button", onclick: () => ((this._bgAsked = true), this._setTab("backgrounds")) }, `📷 ${this.t("bgAskBetter")}`),
      ),
    );
  }

  async _chooseBackground(key) {
    this._bgAsked = true;
    if (await this._call("set_map_backgrounds", { background: key })) {
      this._setLocalBackground(null);
      this._render();
    }
  }

  // ----- Altro → Sfondi della mappa -----

  _renderBackgrounds() {
    const list = this._backgrounds();
    const house = this._data.settings?.map_background || "satellite";
    const local = this._localBackground();
    const row = (bg) =>
      h(
        "label",
        { className: "bg-row" },
        h("input", { type: "radio", name: "bg-house", checked: bg.key === house, onchange: () => this._chooseBackground(bg.key) }),
        h("span", { className: "main" }, h("strong", {}, bg.label), bg.image ? h("span", { className: "sub" }, [bg.image.source, bg.image.taken_on && this._date(bg.image.taken_on, false)].filter(Boolean).join(" · ")) : null),
      );
    const layers = this._data.settings?.map_layers || [];
    const images = this._data.map_images || [];
    const file = h("input", { type: "file", accept: ".tif,.tiff,.jpg,.jpeg,.png,.webp,image/*", hidden: true, onchange: () => file.files[0] && this._importAerial(file.files[0]) });
    return [
      h("h2", {}, `🗺️ ${this.t("bgTitle")}`),
      h(
        "div",
        { className: "home-card bg-section" },
        h("h3", {}, this.t("bgHouse")),
        h("p", { className: "hint" }, this.t("bgHouseHint")),
        ...list.map(row),
        local && local !== house && list.some((b) => b.key === local)
          ? h("p", { className: "sub" }, this.t("bgThisDevice", { name: list.find((b) => b.key === local).label }), " ", h("button", { type: "button", className: "link", onclick: () => (this._setLocalBackground(null), this._syncBackgrounds(), this._render()) }, this.t("bgUseHouse")))
          : null,
      ),
      h(
        "div",
        { className: "home-card bg-section" },
        h("h3", {}, `📷 ${this.t("bgPhotos")}`),
        ...images.map((image) =>
          h(
            "div",
            { className: "bg-item" },
            h("span", { className: "main" }, h("strong", {}, image.name), h("span", { className: "sub" }, [image.source, image.taken_on && this._date(image.taken_on, false), image.corners?.length === 3 ? null : this.t("bgNotPlaced")].filter(Boolean).join(" · "))),
            h("button", { type: "button", onclick: () => this._openAlign({ image }) }, `✥ ${this.t("bgAdjust")}`),
            h("button", { type: "button", "aria-label": this.t("delete"), onclick: () => this._deleteAerial(image) }, "🗑"),
          ),
        ),
        h("button", { type: "button", className: "primary", onclick: () => file.click() }, `+ ${this.t("bgUpload")}`),
        file,
        h("p", { className: "hint" }, this.t("bgPhotosHint"), " ", h("a", { href: GUIDE, target: "_blank", rel: "noopener" }, this.t("bgGuide"))),
      ),
      h(
        "div",
        { className: "home-card bg-section" },
        h("h3", {}, `🌐 ${this.t("bgLayers")}`),
        ...layers.map((layer) =>
          h(
            "div",
            { className: "bg-item" },
            h("span", { className: "main" }, h("strong", {}, layer.name), h("span", { className: "sub" }, `${layer.type.toUpperCase()} · ${new URL(layer.url).host} · ${this.t("bgZoomUpTo", { zoom: layer.max_zoom })}`)),
            h("button", { type: "button", onclick: () => this._layerSheet(layer) }, `✏️ ${this.t("edit")}`),
          ),
        ),
        h("button", { type: "button", onclick: () => this._layerSheet(null) }, `+ ${this.t("bgLayerAdd")}`),
        h("p", { className: "hint" }, this.t("bgLayersHint")),
      ),
    ];
  }

  /** The garden's box [west, south, east, north] in degrees, with a margin: from the zones, else home. */
  _gardenBox(margin = CROP_MARGIN_M) {
    const points = this._data.zones.flatMap((z) => (z.geometry?.coordinates?.[0] || []).map(([lon, lat]) => [lon, lat]));
    const { latitude, longitude } = this._hass.config;
    if (!points.length) points.push([longitude, latitude]);
    const lons = points.map((p) => p[0]);
    const lats = points.map((p) => p[1]);
    const frame = frameAt(lats[0], lons[0]);
    const extra = points.length === 1 ? NO_ZONE_M : margin;
    const [w, s] = frame.toLonLat(frame.toXY([Math.min(...lons), Math.min(...lats)]).map((v) => v - extra));
    const [e, n] = frame.toLonLat(frame.toXY([Math.max(...lons), Math.max(...lats)]).map((v) => v + extra));
    return [w, s, e, n];
  }

  /** A GeoTIFF: the garden cut out of it in the browser and sent; any other image: aligned with two points. */
  async _importAerial(file) {
    const name = file.name.replace(/\.[^.]+$/, "");
    const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
    const tiff = (head[0] === 0x49 && head[1] === 0x49) || (head[0] === 0x4d && head[1] === 0x4d);
    if (!tiff) {
      if (file.size > 60 * 2 ** 20) return this._showMessage(this.t("bgTooBig"), true);
      try {
        const bitmap = await createImageBitmap(file);
        const scale = Math.min(1, MAX_PHOTO_PX / Math.max(bitmap.width, bitmap.height));
        const canvas = new OffscreenCanvas(Math.round(bitmap.width * scale), Math.round(bitmap.height * scale));
        canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        bitmap.close?.();
        const blob = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.88 });
        this._openAlign({ draft: { blob, url: URL.createObjectURL(blob), width: canvas.width, height: canvas.height, name, source: null } });
      } catch {
        this._showMessage(this.t("bgNotImage"), true);
      }
      return;
    }
    this._showMessage(`⏳ ${this.t("bgReading", { mb: Math.round(file.size / 2 ** 20) })}`);
    let crop;
    try {
      crop = await cropGeoTiff(file, this._gardenBox(), { maxSide: MAX_PHOTO_PX });
    } catch (err) {
      const code = err instanceof TiffError ? err.code : "read";
      return this._showMessage(this.t(`bgTiff_${code}`, { detail: err.detail || err.message || "" }), true);
    }
    const id = await this._uploadAerial(crop.blob, { name, corners: crop.corners, width: crop.width, height: crop.height, source: `EPSG:${crop.epsg} · ${Math.round(crop.pixel * 100)} cm` });
    if (!id) return;
    if (!this._data.settings?.map_background || this._data.settings.map_background === "satellite") await this._call("set_map_backgrounds", { background: `image:${id}` });
    this._setLocalBackground(null);
    this._showMessage(`✓ ${this.t("bgImported", { size: `${crop.width} × ${crop.height}` })}`);
  }

  async _uploadAerial(blob, fields) {
    const form = new FormData();
    for (const [key, value] of Object.entries(fields)) if (value != null) form.append(key, key === "corners" ? JSON.stringify(value) : String(value));
    form.append("file", blob, "aerial.jpg");
    try {
      const response = await this._hass.fetchWithAuth("/api/homestead/map_image", { method: "POST", body: form });
      if (!response.ok) throw new Error(response.status === 413 ? this.t("bgTooBig") : `HTTP ${response.status}`);
      return (await response.json()).id;
    } catch (err) {
      this._showMessage(err.message || String(err), true);
      return null;
    }
  }

  async _deleteAerial(image) {
    if (!confirm(this.t("bgDeleteConfirm", { name: image.name }))) return;
    if (await this._call("delete_map_image", { id: image.id })) this._render();
  }

  // ----- a background from the internet -----

  _layerSheet(layer) {
    const f = { name: layer?.name || "", type: layer?.type || "xyz", url: layer?.url || "", layers: layer?.layers || "", attribution: layer?.attribution || "", max_zoom: layer?.max_zoom || 19 };
    const input = (name, attrs = {}) => h("input", { name, value: String(f[name] ?? ""), ...attrs });
    const fields = {
      name: input("name", { maxLength: 60 }),
      type: h("select", { name: "type" }, ["xyz", "wms"].map((t) => h("option", { value: t, selected: t === f.type }, t === "xyz" ? "XYZ / WMTS" : "WMS"))),
      url: input("url", { type: "url", placeholder: "https://…/{z}/{x}/{y}.png" }),
      layers: input("layers"),
      attribution: input("attribution"),
      max_zoom: input("max_zoom", { type: "number", min: 1, max: 23, inputMode: "numeric" }),
    };
    const wmsOnly = h("label", {}, this.t("bgLayerName"), fields.layers);
    const showWms = () => (wmsOnly.hidden = fields.type.value !== "wms");
    fields.type.addEventListener("change", showWms);
    showWms();
    const preview = h("img", { className: "bg-preview", alt: "", hidden: true });
    const verdict = h("p", { className: "sub" });
    const read = () => ({ name: fields.name.value.trim(), type: fields.type.value, url: fields.url.value.trim(), layers: fields.layers.value.trim(), attribution: fields.attribution.value.trim(), max_zoom: Number(fields.max_zoom.value) || 19 });
    const test = () => {
      const url = this._previewUrl(read());
      if (!url) return (verdict.textContent = this.t("bgLayerBadUrl"));
      verdict.textContent = "⏳";
      preview.hidden = false;
      preview.onload = () => (verdict.textContent = `✓ ${this.t("bgLayerOk")}`);
      preview.onerror = () => (verdict.textContent = `✗ ${this.t("bgLayerFail")}`);
      preview.src = url;
    };
    const save = async () => {
      const value = read();
      if (!value.name || !/^https?:\/\//.test(value.url)) return this._showMessage(this.t("bgLayerBadUrl"), true);
      const others = (this._data.settings?.map_layers || []).filter((l) => l.id !== layer?.id);
      const clean = Object.fromEntries(Object.entries({ ...value, id: layer?.id }).filter(([, v]) => v !== "" && v != null));
      if (await this._call("set_map_backgrounds", { layers: [...others, clean] })) close();
    };
    const remove = async () => {
      if (!confirm(this.t("bgDeleteConfirm", { name: layer.name }))) return;
      if (await this._call("set_map_backgrounds", { layers: (this._data.settings?.map_layers || []).filter((l) => l.id !== layer.id) })) close();
    };
    const close = this._sheet(
      `🌐 ${layer ? layer.name : this.t("bgLayerAdd")}`,
      h("label", {}, this.t("bgLayerTitle"), fields.name),
      h("label", {}, this.t("bgLayerType"), fields.type),
      h("label", {}, this.t("bgLayerUrl"), fields.url),
      wmsOnly,
      h("div", { className: "row" }, h("label", {}, this.t("bgLayerCredit"), fields.attribution), h("label", {}, this.t("bgLayerZoom"), fields.max_zoom)),
      h("p", { className: "hint" }, this.t("bgLayerHint", { z: "{z}", x: "{x}", y: "{y}" })),
      h("button", { type: "button", onclick: test }, `🔍 ${this.t("bgLayerTest")}`),
      preview,
      verdict,
      h("div", { className: "row" }, h("button", { type: "button", className: "primary", onclick: save }, this.t("save")), layer ? h("button", { type: "button", className: "danger", onclick: remove }, this.t("delete")) : null, h("button", { type: "button", onclick: () => close() }, this.t("cancel"))),
    );
  }

  /** One tile (XYZ) or one small picture (WMS) over the garden, to see that the address answers. */
  _previewUrl({ type, url, layers, max_zoom }) {
    if (!/^https?:\/\//.test(url)) return null;
    const [w, s, e, n] = this._gardenBox(20);
    const lat = (s + n) / 2;
    const lon = (w + e) / 2;
    if (type === "wms") {
      const merc = (la, lo) => [6378137 * ((lo * Math.PI) / 180), 6378137 * Math.log(Math.tan(Math.PI / 4 + (la * Math.PI) / 360))];
      const [x0, y0] = merc(s, w);
      const [x1, y1] = merc(n, e);
      const sep = url.includes("?") ? "&" : "?";
      // WMS parameter names are case-insensitive.
      const query = new URLSearchParams({ service: "WMS", version: "1.1.1", request: "GetMap", layers: layers || "", styles: "", srs: "EPSG:3857", bbox: `${x0},${y0},${x1},${y1}`, width: "320", height: "240", format: "image/jpeg" });
      return `${url}${sep}${query}`;
    }
    const z = Math.min(max_zoom || 19, 19);
    const x = Math.floor(((lon + 180) / 360) * 2 ** z);
    const y = Math.floor(((1 - Math.log(Math.tan((lat * Math.PI) / 180) + 1 / Math.cos((lat * Math.PI) / 180)) / Math.PI) / 2) * 2 ** z);
    return url.replace("{z}", z).replace("{x}", x).replace("{y}", y).replace("{s}", "a");
  }

  // ----- aligning a photo with two points -----

  /** {draft} = a new photo (blob) to place; {image} = a saved one to check or place again. */
  async _openAlign({ draft = null, image = null }) {
    const url = draft ? draft.url : await this._mapImageUrl(image.id);
    if (!url) return this._showMessage(this.t("bgNotImage"), true);
    const placed = image?.corners?.length === 3;
    this._align = { draft, image, url, width: draft?.width || image?.width, height: draft?.height || image?.height, photoPts: [], mapPts: [], corners: placed ? image.corners : null, opacity: image?.opacity ?? 0.7, step: placed ? "check" : "photo" };
    this._render();
  }

  _closeAlign() {
    if (this._align?.draft) URL.revokeObjectURL(this._align.draft.url);
    this._alignMap?.remove();
    this._alignMap = null;
    this._align = null;
    this._setTab("backgrounds");
  }

  _renderAlign() {
    const a = this._align;
    const step = (n, text) => h("div", { className: "align-step" }, h("span", { className: `step-dot${n === 2 ? " two" : ""}` }, String(n)), h("span", {}, text));
    const top = h("div", { className: "row header" }, h("h2", {}, `✥ ${this.t("bgAlignTitle")}`), h("button", { type: "button", "aria-label": this.t("cancel"), onclick: () => this._closeAlign() }, "✕"));
    if (a.step === "photo") {
      const img = h("img", { src: a.url, alt: "", className: "align-photo" });
      const marks = h("div", { className: "align-marks" });
      const box = h("div", { className: "align-box" }, img, marks);
      const draw = () =>
        marks.replaceChildren(
          ...a.photoPts.map(([u, v], i) => h("span", { className: `align-pin${i ? " two" : ""}`, style: `left:${(u / (a.width || img.naturalWidth)) * 100}%;top:${(v / (a.height || img.naturalHeight)) * 100}%` }, String(i + 1))),
        );
      img.addEventListener("load", () => {
        a.width ||= img.naturalWidth;
        a.height ||= img.naturalHeight;
        draw();
      });
      box.addEventListener("click", (ev) => {
        const r = img.getBoundingClientRect();
        a.photoPts.push([((ev.clientX - r.left) / r.width) * (a.width || img.naturalWidth), ((ev.clientY - r.top) / r.height) * (a.height || img.naturalHeight)]);
        draw();
        if (a.photoPts.length === 2) {
          a.step = "map";
          setTimeout(() => this._render(), 250);
        }
      });
      return [top, step(a.photoPts.length + 1, this.t(a.photoPts.length ? "bgAlignPhoto2" : "bgAlignPhoto1")), box, h("p", { className: "hint" }, this.t("bgAlignHint"))];
    }
    const mapEl = h("div", { className: "align-map" });
    const opacity = h("input", { type: "range", min: 20, max: 100, value: Math.round(a.opacity * 100) });
    const parts = [top];
    const mapStep = step(1, this.t("bgAlignMap1"));
    if (a.step === "map") parts.push(mapStep);
    parts.push(mapEl);
    if (a.step === "check")
      parts.push(
        h("label", {}, this.t("bgOpacity"), opacity),
        h(
          "div",
          { className: "row" },
          h("button", { type: "button", className: "primary", onclick: () => this._saveAlign() }, this.t("save")),
          h("button", { type: "button", onclick: () => Object.assign(a, { step: "photo", photoPts: [], mapPts: [] }) && this._render() }, `↺ ${this.t("bgAlignAgain")}`),
          h("button", { type: "button", onclick: () => this._closeAlign() }, this.t("cancel")),
        ),
      );
    // The map is made once the page is in the document (Leaflet measures its box).
    requestAnimationFrame(() => {
      this._alignMap?.remove();
      const map = (this._alignMap = L.map(mapEl, { maxZoom: 23, zoomControl: true }));
      this._applyBackgrounds(map, null, this._backgroundKey());
      const [w, s, e, n] = this._gardenBox(20);
      map.fitBounds([[s, w], [n, e]]);
      if (a.step === "map") {
        const pins = [];
        map.on("click", (ev) => {
          a.mapPts.push([ev.latlng.lng, ev.latlng.lat]);
          pins.push(L.marker(ev.latlng, { icon: L.divIcon({ className: `align-pin${a.mapPts.length === 2 ? " two" : ""}`, html: String(a.mapPts.length), iconSize: [28, 28] }) }).addTo(map));
          if (a.mapPts.length === 2) {
            a.corners = cornersFromPoints(a.photoPts, a.mapPts, a.width, a.height);
            a.step = a.corners ? "check" : "photo";
            a.photoPts = a.corners ? a.photoPts : [];
            a.mapPts = a.corners ? a.mapPts : [];
            setTimeout(() => this._render(), 250);
          } else mapStep.replaceWith(step(2, this.t("bgAlignMap2")));
        });
      } else if (a.corners) {
        const layer = new CornerImage(a.url, a.corners, { opacity: a.opacity }).addTo(map);
        map.fitBounds(layer.getBounds(), { padding: [10, 10] });
        opacity.addEventListener("input", () => {
          a.opacity = Number(opacity.value) / 100;
          layer.setOpacity(a.opacity);
        });
      }
    });
    return parts;
  }

  async _saveAlign() {
    const a = this._align;
    if (a.draft) {
      const id = await this._uploadAerial(a.draft.blob, { name: a.draft.name, corners: a.corners, width: a.width, height: a.height, source: a.draft.source || this.t("bgSourceHand"), taken_on: today() });
      if (!id) return;
      if (a.opacity !== 1) await this._call("update_map_image", { id, opacity: Math.max(0.2, a.opacity) });
      if (!this._data.settings?.map_background || this._data.settings.map_background === "satellite") await this._call("set_map_backgrounds", { background: `image:${id}` });
    } else if (!(await this._call("update_map_image", { id: a.image.id, corners: a.corners, opacity: Math.max(0.2, a.opacity) }))) return;
    this._showMessage(`✓ ${this.t("bgSaved")}`);
    this._closeAlign();
  }
}

export { MapMethods, CornerImage, cornersFromPoints, frameAt };
