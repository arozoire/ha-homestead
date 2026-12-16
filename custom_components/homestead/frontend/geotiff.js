// A GeoTIFF read in the browser, a piece at a time (File.slice): an orthophoto of 900 MB never leaves the
// user's computer whole. Only the area around the garden is decoded, then sent as a JPEG of a few MB.
// Kept small on purpose: the first image of the file, 8-bit gray/RGB/RGBA, strips or tiles, no compression,
// LZW, Deflate, PackBits or JPEG; coordinates in UTM (WGS84, ETRS89, RDN2008), Lambert-93, Web Mercator or
// longitude/latitude. Anything else is said clearly, and the photo can still be aligned by hand.

const TAGS = {
  256: "width",
  257: "height",
  258: "bits",
  259: "compression",
  262: "photometric",
  273: "stripOffsets",
  277: "samples",
  278: "rowsPerStrip",
  279: "stripCounts",
  284: "planar",
  317: "predictor",
  322: "tileWidth",
  323: "tileHeight",
  324: "tileOffsets",
  325: "tileCounts",
  347: "jpegTables",
  33550: "pixelScale",
  33922: "tiepoint",
  34264: "transform",
  34735: "geoKeys",
};
const LISTS = new Set(["bits", "stripOffsets", "stripCounts", "tileOffsets", "tileCounts", "pixelScale", "tiepoint", "transform", "geoKeys", "jpegTables"]);
const SIZES = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8, 16: 8, 17: 8, 18: 8 };
const COMPRESSIONS = { 1: "none", 5: "lzw", 7: "jpeg", 8: "deflate", 32946: "deflate", 32773: "packbits" };

class TiffError extends Error {
  constructor(code, detail = "") {
    super(code);
    this.code = code;
    this.detail = detail;
  }
}

async function view(file, start, length) {
  return new DataView(await file.slice(start, start + length).arrayBuffer());
}

function values(dv, at, type, count, le) {
  const out = [];
  for (let i = 0; i < count; i++) {
    const p = at + i * SIZES[type];
    if (type === 1 || type === 2 || type === 7) out.push(dv.getUint8(p));
    else if (type === 3) out.push(dv.getUint16(p, le));
    else if (type === 4) out.push(dv.getUint32(p, le));
    else if (type === 6) out.push(dv.getInt8(p));
    else if (type === 8) out.push(dv.getInt16(p, le));
    else if (type === 9) out.push(dv.getInt32(p, le));
    else if (type === 11) out.push(dv.getFloat32(p, le));
    else if (type === 12) out.push(dv.getFloat64(p, le));
    else if (type === 5) out.push(dv.getUint32(p, le) / dv.getUint32(p + 4, le));
    else if (type === 16 || type === 18) out.push(Number(dv.getBigUint64(p, le)));
    else if (type === 17) out.push(Number(dv.getBigInt64(p, le)));
  }
  return out;
}

/** The first image of a TIFF: its size, how it is stored and where it lies (null when it has no coordinates). */
async function openTiff(file) {
  const head = await view(file, 0, 16);
  const order = head.getUint16(0);
  if (order !== 0x4949 && order !== 0x4d4d) throw new TiffError("notTiff");
  const le = order === 0x4949;
  const magic = head.getUint16(2, le);
  const big = magic === 43;
  if (magic !== 42 && !big) throw new TiffError("notTiff");
  const first = big ? Number(head.getBigUint64(8, le)) : head.getUint32(4, le);
  const countSize = big ? 8 : 2;
  const entrySize = big ? 20 : 12;
  const inline = big ? 8 : 4;
  const countView = await view(file, first, countSize);
  const n = big ? Number(countView.getBigUint64(0, le)) : countView.getUint16(0, le);
  const dir = await view(file, first + countSize, n * entrySize);
  const tags = {};
  for (let i = 0; i < n; i++) {
    const p = i * entrySize;
    const tag = dir.getUint16(p, le);
    const name = TAGS[tag];
    const type = dir.getUint16(p + 2, le);
    if (!name || !SIZES[type]) continue;
    const count = big ? Number(dir.getBigUint64(p + 4, le)) : dir.getUint32(p + 4, le);
    const size = SIZES[type] * count;
    let list;
    if (size <= inline) list = values(dir, p + (big ? 12 : 8), type, count, le);
    else {
      const at = big ? Number(dir.getBigUint64(p + 12, le)) : dir.getUint32(p + 8, le);
      list = values(await view(file, at, size), 0, type, count, le);
    }
    tags[name] = LISTS.has(name) ? list : list[0];
  }
  const info = {
    le,
    width: tags.width,
    height: tags.height,
    samples: tags.samples || 1,
    bits: (tags.bits || [8])[0],
    compression: COMPRESSIONS[tags.compression || 1] || `#${tags.compression}`,
    photometric: tags.photometric ?? 2,
    planar: tags.planar || 1,
    predictor: tags.predictor || 1,
    tiled: !!tags.tileOffsets,
    tileWidth: tags.tileWidth || tags.width,
    tileHeight: tags.tileHeight || tags.rowsPerStrip || tags.height,
    offsets: tags.tileOffsets || tags.stripOffsets || [],
    counts: tags.tileCounts || tags.stripCounts || [],
    jpegTables: tags.jpegTables ? new Uint8Array(tags.jpegTables) : null,
    geo: geoOf(tags),
  };
  if (!info.tiled) info.tileWidth = info.width;
  return info;
}

/** Where the image lies: pixel (0, 0) in map units, the size of a pixel, and the coordinate system. */
function geoOf(tags) {
  let origin = null;
  let scale = null;
  if (tags.transform?.length >= 16) {
    const m = tags.transform;
    if (Math.abs(m[1]) > 1e-12 || Math.abs(m[4]) > 1e-12) return { rotated: true };
    origin = [m[3], m[7]];
    scale = [m[0], -m[5]];
  } else if (tags.tiepoint?.length >= 6 && tags.pixelScale?.length >= 2) {
    const [i, j, , x, y] = tags.tiepoint;
    scale = [tags.pixelScale[0], tags.pixelScale[1]];
    origin = [x - i * scale[0], y + j * scale[1]];
  }
  if (!origin) return null;
  const keys = {};
  const g = tags.geoKeys || [];
  for (let k = 4; k + 3 < g.length; k += 4) if (g[k + 1] === 0) keys[g[k]] = g[k + 3];
  const geographic = keys[1024] === 2;
  const epsg = geographic ? keys[2048] || 4326 : keys[3072] || null;
  return { origin, scale, epsg, geographic };
}

// ----- decoding -----

function lzw(input, expected) {
  // Each code is a previous code plus one byte: kept as (prefix, last byte, length), written out backwards.
  const out = new Uint8Array(expected);
  const prefix = new Int32Array(4096);
  const suffix = new Uint8Array(4096);
  const length = new Int32Array(4096);
  const first = new Uint8Array(4096);
  for (let i = 0; i < 256; i++) {
    prefix[i] = -1;
    suffix[i] = i;
    length[i] = 1;
    first[i] = i;
  }
  let next = 258;
  let width = 9;
  let prev = -1;
  let pos = 0;
  let bit = 0;
  const bits = input.length * 8;
  const write = (code) => {
    const n = length[code];
    let at = pos + n - 1;
    for (let c = code; c >= 0 && at >= pos; c = prefix[c], at--) if (at < expected) out[at] = suffix[c];
    pos += n;
  };
  while (bit + width <= bits && pos < expected) {
    let code = 0;
    for (let i = 0; i < width; i++, bit++) code = (code << 1) | ((input[bit >> 3] >> (7 - (bit & 7))) & 1);
    if (code === 257) break;
    if (code === 256) {
      next = 258;
      width = 9;
      prev = -1;
      continue;
    }
    if (prev < 0) {
      if (code > 255) break;
      write(code);
      prev = code;
      continue;
    }
    const known = code < next;
    if (!known && code !== next) break;
    if (next < 4096) {
      prefix[next] = prev;
      suffix[next] = known ? first[code] : first[prev];
      length[next] = length[prev] + 1;
      first[next] = first[prev];
      next++;
    }
    write(code);
    prev = code;
    // "Early change": the code grows one entry before the table is full.
    if (next + 1 >= 1 << width && width < 12) width++;
  }
  return out;
}

function packbits(input, expected) {
  const out = new Uint8Array(expected);
  let i = 0;
  let pos = 0;
  while (i < input.length && pos < expected) {
    const n = (input[i++] << 24) >> 24;
    if (n >= 0) for (let k = 0; k <= n; k++) out[pos++] = input[i++];
    else if (n !== -128) {
      const b = input[i++];
      for (let k = 0; k < 1 - n; k++) out[pos++] = b;
    }
  }
  return out;
}

async function inflate(input) {
  const stream = new Blob([input]).stream().pipeThrough(new DecompressionStream("deflate"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** One strip or tile as RGBA pixels (cols × rows). */
async function decodeChunk(info, raw, cols, rows) {
  if (info.compression === "jpeg") {
    let bytes = raw;
    if (info.jpegTables?.length > 4) {
      bytes = new Uint8Array(info.jpegTables.length - 2 + raw.length - 2);
      bytes.set(info.jpegTables.subarray(0, info.jpegTables.length - 2));
      bytes.set(raw.subarray(2), info.jpegTables.length - 2);
    }
    const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/jpeg" }));
    const canvas = new OffscreenCanvas(cols, rows);
    const g = canvas.getContext("2d");
    g.drawImage(bitmap, 0, 0);
    bitmap.close?.();
    return g.getImageData(0, 0, cols, rows).data;
  }
  const s = info.samples;
  const expected = cols * rows * s;
  let data;
  if (info.compression === "none") data = raw;
  else if (info.compression === "lzw") data = lzw(raw, expected);
  else if (info.compression === "deflate") data = await inflate(raw);
  else if (info.compression === "packbits") data = packbits(raw, expected);
  else throw new TiffError("compression", info.compression);
  if (info.predictor === 2)
    for (let r = 0; r < rows; r++)
      for (let c = 1; c < cols; c++)
        for (let k = 0; k < s; k++) {
          const at = (r * cols + c) * s + k;
          data[at] = (data[at] + data[at - s]) & 255;
        }
  const rgba = new Uint8ClampedArray(cols * rows * 4);
  for (let p = 0; p < cols * rows; p++) {
    const v = data[p * s];
    const gray = info.photometric === 0 ? 255 - v : v;
    rgba[p * 4] = s >= 3 ? v : gray;
    rgba[p * 4 + 1] = s >= 3 ? data[p * s + 1] : gray;
    rgba[p * 4 + 2] = s >= 3 ? data[p * s + 2] : gray;
    rgba[p * 4 + 3] = 255;
  }
  return rgba;
}

/** What makes a file unreadable here, or null. */
function unsupported(info) {
  if (info.bits !== 8) return ["bits", String(info.bits)];
  if (info.planar !== 1) return ["planar", ""];
  if (!["none", "lzw", "deflate", "packbits", "jpeg"].includes(info.compression)) return ["compression", info.compression];
  if (![1, 3, 4].includes(info.samples) && info.compression !== "jpeg") return ["samples", String(info.samples)];
  return null;
}

/**
 * The window [x0, y0, width, height] of the image (pixels), taken one pixel every ``step``: a canvas.
 * Only the strips or tiles it touches are read from the file.
 */
async function readWindow(file, info, [x0, y0, w, tall], step = 1) {
  const out = new OffscreenCanvas(Math.ceil(w / step), Math.ceil(tall / step));
  const g = out.getContext("2d");
  const image = g.createImageData(out.width, out.height);
  const tw = info.tileWidth;
  const th = info.tileHeight;
  // Not compressed, in strips: each row of the window is read on its own, so a single strip of 900 MB
  // (as many orthophotos come) never has to be loaded.
  if (info.compression === "none" && !info.tiled) {
    const s = info.samples;
    for (let oy = 0; oy < out.height; oy++) {
      const y = y0 + oy * step;
      const strip = Math.floor(y / th);
      if (strip >= info.offsets.length) break;
      const start = info.offsets[strip] + ((y - strip * th) * info.width + x0) * s;
      const row = new Uint8Array(await file.slice(start, start + w * s).arrayBuffer());
      for (let ox = 0; ox < out.width; ox++) {
        const from = ox * step * s;
        const to = (oy * out.width + ox) * 4;
        const v = row[from];
        const gray = info.photometric === 0 ? 255 - v : v;
        image.data[to] = s >= 3 ? v : gray;
        image.data[to + 1] = s >= 3 ? row[from + 1] : gray;
        image.data[to + 2] = s >= 3 ? row[from + 2] : gray;
        image.data[to + 3] = 255;
      }
    }
    g.putImageData(image, 0, 0);
    return out;
  }
  const across = Math.ceil(info.width / tw);
  for (let ty = Math.floor(y0 / th); ty * th < y0 + tall; ty++)
    for (let tx = Math.floor(x0 / tw); tx * tw < x0 + w; tx++) {
      const index = ty * across + tx;
      if (index >= info.offsets.length) continue;
      const rows = info.tiled ? th : Math.min(th, info.height - ty * th);
      const raw = new Uint8Array(await file.slice(info.offsets[index], info.offsets[index] + info.counts[index]).arrayBuffer());
      const pixels = await decodeChunk(info, raw, tw, rows);
      for (let oy = 0; oy < out.height; oy++) {
        const y = y0 + oy * step - ty * th;
        if (y < 0 || y >= rows) continue;
        for (let ox = 0; ox < out.width; ox++) {
          const x = x0 + ox * step - tx * tw;
          if (x < 0 || x >= tw) continue;
          const from = (y * tw + x) * 4;
          const to = (oy * out.width + ox) * 4;
          image.data[to] = pixels[from];
          image.data[to + 1] = pixels[from + 1];
          image.data[to + 2] = pixels[from + 2];
          image.data[to + 3] = 255;
        }
      }
    }
  g.putImageData(image, 0, 0);
  return out;
}

// ----- coordinates -----

const A = 6378137;
const F = 1 / 298.257222101; // GRS80 (ETRS89, RDN2008); WGS84 differs by less than a millimetre here
const E2 = F * (2 - F);
const DEG = Math.PI / 180;

function utmZone(epsg) {
  if (epsg >= 32601 && epsg <= 32660) return [epsg - 32600, false];
  if (epsg >= 32701 && epsg <= 32760) return [epsg - 32700, true];
  if (epsg >= 25828 && epsg <= 25838) return [epsg - 25800, false]; // ETRS89 / UTM
  if (epsg >= 7791 && epsg <= 7793) return [epsg - 7759, false]; // RDN2008 / UTM 32–34
  if (epsg >= 6707 && epsg <= 6709) return [epsg - 6675, false]; // RDN2008 / UTM 32–34 (N-E)
  return null;
}

function tmForward(lon, lat, lon0, k0, fe, fn) {
  const ep2 = E2 / (1 - E2);
  const phi = lat * DEG;
  const n = A / Math.sqrt(1 - E2 * Math.sin(phi) ** 2);
  const t = Math.tan(phi) ** 2;
  const c = ep2 * Math.cos(phi) ** 2;
  const a = Math.cos(phi) * (lon - lon0) * DEG;
  const m = meridian(phi);
  const x = k0 * n * (a + ((1 - t + c) * a ** 3) / 6 + ((5 - 18 * t + t * t + 72 * c - 58 * ep2) * a ** 5) / 120);
  const y = k0 * (m + n * Math.tan(phi) * (a * a / 2 + ((5 - t + 9 * c + 4 * c * c) * a ** 4) / 24 + ((61 - 58 * t + t * t + 600 * c - 330 * ep2) * a ** 6) / 720));
  return [x + fe, y + fn];
}

function meridian(phi) {
  const e4 = E2 * E2;
  const e6 = e4 * E2;
  return A * ((1 - E2 / 4 - (3 * e4) / 64 - (5 * e6) / 256) * phi - ((3 * E2) / 8 + (3 * e4) / 32 + (45 * e6) / 1024) * Math.sin(2 * phi) + ((15 * e4) / 256 + (45 * e6) / 1024) * Math.sin(4 * phi) - ((35 * e6) / 3072) * Math.sin(6 * phi));
}

function tmInverse(x, y, lon0, k0, fe, fn) {
  const ep2 = E2 / (1 - E2);
  const m = (y - fn) / k0;
  const mu = m / (A * (1 - E2 / 4 - (3 * E2 * E2) / 64 - (5 * E2 ** 3) / 256));
  const e1 = (1 - Math.sqrt(1 - E2)) / (1 + Math.sqrt(1 - E2));
  const phi1 = mu + ((3 * e1) / 2 - (27 * e1 ** 3) / 32) * Math.sin(2 * mu) + ((21 * e1 * e1) / 16 - (55 * e1 ** 4) / 32) * Math.sin(4 * mu) + ((151 * e1 ** 3) / 96) * Math.sin(6 * mu) + ((1097 * e1 ** 4) / 512) * Math.sin(8 * mu);
  const n1 = A / Math.sqrt(1 - E2 * Math.sin(phi1) ** 2);
  const t1 = Math.tan(phi1) ** 2;
  const c1 = ep2 * Math.cos(phi1) ** 2;
  const r1 = (A * (1 - E2)) / (1 - E2 * Math.sin(phi1) ** 2) ** 1.5;
  const d = (x - fe) / (n1 * k0);
  const lat = phi1 - ((n1 * Math.tan(phi1)) / r1) * (d * d / 2 - ((5 + 3 * t1 + 10 * c1 - 4 * c1 * c1 - 9 * ep2) * d ** 4) / 24 + ((61 + 90 * t1 + 298 * c1 + 45 * t1 * t1 - 252 * ep2 - 3 * c1 * c1) * d ** 6) / 720);
  const lon = (d - ((1 + 2 * t1 + c1) * d ** 3) / 6 + ((5 - 2 * c1 + 28 * t1 - 3 * c1 * c1 + 8 * ep2 + 24 * t1 * t1) * d ** 5) / 120) / Math.cos(phi1);
  return [lon0 + lon / DEG, lat / DEG];
}

// Lambert-93 (EPSG:2154), France: conic conformal on two parallels.
const L93 = { lat1: 49, lat2: 44, lat0: 46.5, lon0: 3, fe: 700000, fn: 6600000 };
function lccParts() {
  const e = Math.sqrt(E2);
  const mOf = (phi) => Math.cos(phi) / Math.sqrt(1 - E2 * Math.sin(phi) ** 2);
  const tOf = (phi) => Math.tan(Math.PI / 4 - phi / 2) / ((1 - e * Math.sin(phi)) / (1 + e * Math.sin(phi))) ** (e / 2);
  const [p1, p2, p0] = [L93.lat1 * DEG, L93.lat2 * DEG, L93.lat0 * DEG];
  const n = (Math.log(mOf(p1)) - Math.log(mOf(p2))) / (Math.log(tOf(p1)) - Math.log(tOf(p2)));
  const f = mOf(p1) / (n * tOf(p1) ** n);
  return { e, tOf, n, f, r0: A * f * tOf(p0) ** n };
}
function lccForward(lon, lat) {
  const { tOf, n, f, r0 } = lccParts();
  const r = A * f * tOf(lat * DEG) ** n;
  const theta = n * (lon - L93.lon0) * DEG;
  return [L93.fe + r * Math.sin(theta), L93.fn + r0 - r * Math.cos(theta)];
}
function lccInverse(x, y) {
  const { e, n, f, r0 } = lccParts();
  const dx = x - L93.fe;
  const dy = r0 - (y - L93.fn);
  const r = Math.sign(n) * Math.hypot(dx, dy);
  const t = (r / (A * f)) ** (1 / n);
  const theta = Math.atan2(dx, dy);
  let phi = Math.PI / 2 - 2 * Math.atan(t);
  for (let i = 0; i < 8; i++) phi = Math.PI / 2 - 2 * Math.atan(t * ((1 - e * Math.sin(phi)) / (1 + e * Math.sin(phi))) ** (e / 2));
  return [theta / n / DEG + L93.lon0, phi / DEG];
}

const GEOGRAPHIC = new Set([4326, 4258, 6706, 4269, 4171, 4937, 4979]);

/** [toLonLat(x, y), fromLonLat(lon, lat)] for a coordinate system, or null when it is not known here. */
function projection(geo) {
  if (!geo?.epsg) return null;
  const epsg = geo.epsg;
  if (geo.geographic || GEOGRAPHIC.has(epsg)) return [(x, y) => [x, y], (lon, lat) => [lon, lat]];
  if (epsg === 3857 || epsg === 900913)
    return [
      (x, y) => [(x / A) / DEG, (2 * Math.atan(Math.exp(y / A)) - Math.PI / 2) / DEG],
      (lon, lat) => [A * lon * DEG, A * Math.log(Math.tan(Math.PI / 4 + (lat * DEG) / 2))],
    ];
  if (epsg === 2154) return [lccInverse, lccForward];
  const zone = utmZone(epsg);
  if (zone) {
    const [z, south] = zone;
    const lon0 = (z - 1) * 6 - 180 + 3;
    const fn = south ? 10000000 : 0;
    return [(x, y) => tmInverse(x, y, lon0, 0.9996, 500000, fn), (lon, lat) => tmForward(lon, lat, lon0, 0.9996, 500000, fn)];
  }
  return null;
}

/**
 * The part of a GeoTIFF around [west, south, east, north] (degrees), as a JPEG ready to send, with where it lies:
 * {blob, corners: [[lon, lat] top-left, top-right, bottom-left], width, height}. ``maxSide`` caps its size.
 */
async function cropGeoTiff(file, bbox, { maxSide = 4096, quality = 0.88 } = {}) {
  const info = await openTiff(file);
  const problem = unsupported(info);
  if (problem) throw new TiffError(problem[0], problem[1]);
  if (!info.geo) throw new TiffError("noGeo");
  if (info.geo.rotated) throw new TiffError("rotated");
  const proj = projection(info.geo);
  if (!proj) throw new TiffError("crs", String(info.geo.epsg || "?"));
  const [toLonLat, fromLonLat] = proj;
  const { origin, scale } = info.geo;
  const corners = [
    [bbox[0], bbox[1]],
    [bbox[2], bbox[1]],
    [bbox[2], bbox[3]],
    [bbox[0], bbox[3]],
  ].map(([lon, lat]) => fromLonLat(lon, lat));
  const px = corners.map(([x]) => (x - origin[0]) / scale[0]);
  const py = corners.map(([, y]) => (origin[1] - y) / scale[1]);
  const x0 = Math.max(0, Math.floor(Math.min(...px)));
  const y0 = Math.max(0, Math.floor(Math.min(...py)));
  const x1 = Math.min(info.width, Math.ceil(Math.max(...px)));
  const y1 = Math.min(info.height, Math.ceil(Math.max(...py)));
  if (x1 - x0 < 8 || y1 - y0 < 8) throw new TiffError("outside");
  const w = x1 - x0;
  const tall = y1 - y0;
  const step = Math.max(1, Math.ceil(Math.max(w, tall) / maxSide));
  const canvas = await readWindow(file, info, [x0, y0, w, tall], step);
  const at = (i, j) => toLonLat(origin[0] + i * scale[0], origin[1] - j * scale[1]);
  return {
    blob: await canvas.convertToBlob({ type: "image/jpeg", quality }),
    corners: [at(x0, y0), at(x0 + canvas.width * step, y0), at(x0, y0 + canvas.height * step)],
    width: canvas.width,
    height: canvas.height,
    epsg: info.geo.epsg,
    pixel: scale[0] * step,
    compression: info.compression,
  };
}

/** A few lines about a TIFF, read from its first kilobytes: to tell what it is before importing it. */
async function describeTiff(file) {
  const info = await openTiff(file);
  const problem = unsupported(info);
  return {
    width: info.width,
    height: info.height,
    compression: info.compression,
    bands: info.samples,
    bits: info.bits,
    tiled: info.tiled,
    epsg: info.geo?.epsg || null,
    pixel: info.geo?.scale?.[0] || null,
    readable: !problem && !!info.geo && !info.geo.rotated && !!projection(info.geo),
    problem: problem ? problem[0] : !info.geo ? "noGeo" : info.geo.rotated ? "rotated" : !projection(info.geo) ? "crs" : null,
  };
}

export { TiffError, openTiff, readWindow, cropGeoTiff, describeTiff, projection, lzw, packbits };
