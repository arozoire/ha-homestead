// Shared by every part of the panel: texts, units, dates, small helpers and the photo store of the phone.
// A module of the panel imports it with the same ?v= as itself (see homestead-panel.js), so all share one copy.

const BASE = new URL(".", import.meta.url).href;

const ZONE_KINDS = ["vegetable_garden", "orchard", "flower_bed", "greenhouse", "pots", "lawn", "woodland", "compost", "coop", "nursery", "indoor", "apiary", "hive", "melliferous", "hydroponic", "fish_tank", "other"];

const TEXT = {};
// Metric or imperial: set from the integration options (auto = as Home Assistant). Data stays metric.
const UNITS = { imperial: false, comma: false };
// Panel texts, one file per language in i18n/ (English as fallback), loaded before the first render.
const VERSION = new URL(import.meta.url).search;
async function loadTexts(lang) {
  const load = async (code) => {
    if (TEXT[code]) return;
    try {
      const response = await fetch(`${BASE}i18n/${code}.json${VERSION}`);
      if (response.ok) TEXT[code] = await response.json();
    } catch {
      // missing language: English is used
    }
  };
  await Promise.all([load("en"), lang === "en" ? null : load(lang)]);
  TEXT.en ||= {};
}

const EXPENSE_CATEGORIES = ["plants", "seeds", "tools", "fertilizers", "treatments", "water", "services", "sales", "animals", "projects", "other"];
const SOIL_SENSOR_FIELDS = [
  ["moisture", "soil_moisture_entity"],
  ["temperature", "soil_temperature_entity"],
  ["ec", "soil_ec_entity"],
];
const EVENT_ICONS = {
  pruning: "✂️",
  fertilizing: "🌿",
  watering: "💧",
  treatment: "🧪",
  sowing: "🌱",
  harvest: "🍎",
  grafting: "🔀",
  problem: "🐛",
  note: "📝",
  removal: "🏁",
  review: "⭐",
  tillage: "⛏️",
  weeding: "🧤",
  mulching: "🍂",
  mowing: "🌾",
  clearing: "🧹",
  wood_cutting: "🪓",
  brushwood: "🪵",
  foraging: "🍄",
  compost_turn: "♻️",
  compost_harvest: "🪱",
  eggs: "🥚",
  flock_in: "🐔",
  flock_out: "🦊",
  animal_care: "🥣",
  coop_cleaning: "🧹",
  repotting: "🪴",
  wood_burned: "🔥",
  photo: "📸",
  hive_inspection: "🐝",
  varroa_count: "🔬",
  bee_feeding: "🍯",
  swarm: "🌪️",
  honey_harvest: "🍯",
  predator: "🦟",
  water_test: "🧫",
  fish_feeding: "🐟",
  fish_weighing: "⚖️",
  storm_damage: "🌩️",
};
const WOOD_KINDS = ["clearing", "wood_cutting", "brushwood", "foraging", "wood_burned"];
// Kinds that make sense for a houseplant.
const INDOOR_KINDS = ["watering", "fertilizing", "repotting", "treatment", "pruning", "problem", "note", "removal"];
// Months firewood needs to dry before burning.
const WOOD_SEASON_MONTHS = 18;
// Jobs the calendar can list for a period: the crop data month key, or seed lots for sowing.
const WORK_KINDS = ["pruning", "fertilizing", "harvest", "sowing"];
// Photo plan: "early / mid / late" month, first day of each (same as models.PHOTO_PARTS), a period lasts 14 days.
const PHOTO_PARTS = { start: 1, mid: 11, end: 21 };
const PHOTO_WINDOW_DAYS = 14;
const THUMB_PX = 480;
const GUIDE_PX = 1280; // the see-through copy kept on the phone: sharp enough on a phone screen, ~200 KB
// Garden kinds that still make sense in a woodland.
const WOODLAND_ALSO = ["pruning", "treatment", "problem", "note", "storm_damage"];
const COMPOST_KINDS = ["compost_turn", "compost_harvest"];
const COOP_KINDS = ["eggs", "flock_in", "flock_out", "animal_care", "coop_cleaning"];
// Kinds that make sense in a compost bin or a hen house besides their own.
const YARD_ALSO = ["note", "problem"];
const COMPOST_TURN_DAYS = 28;
// Diary entries drawn at once (more on request).
const DIARY_PAGE = 60;
const LEAVE_REASONS = ["predator", "illness", "age", "sold", "slaughtered", "moved", "other"];
const END_REASONS = { finished: "✅", died: "💀", removed: "🗑️" };
const DEATH_CAUSES = { frost: "❄️", drought: "🏜️", disease: "🦠", pests: "🐛", animals: "🐾", unknown: "❔" };
// Seedlings are usually planted out a few weeks after they come up.
const READY_DAYS = 21;
const LEAVE_ICONS = { predator: "🦊", illness: "🤒", age: "⌛", sold: "🤝", slaughtered: "🔪", moved: "↔️", other: "❔" };
// Quantity label when it is not a harvest.
const QUANTITY_LABEL = { eggs: "eggCount", flock_in: "henCount", flock_out: "henCount", fertilizing: "quantityUsed", treatment: "quantityUsed" };
const QUANTITY_UNITS = {
  harvest: ["kg", "pieces", "l"],
  foraging: ["kg", "pieces", "l"],
  wood_cutting: ["q", "stere", "m3"],
  wood_burned: ["q", "stere", "m3"],
  brushwood: ["q", "stere", "m3", "pieces"],
  eggs: ["pieces"],
  flock_in: ["pieces"],
  flock_out: ["pieces"],
  honey_harvest: ["kg"],
  fertilizing: ["g", "kg", "ml", "l"],
  treatment: ["g", "ml", "kg", "l"],
};
// The same in imperial units first; the metric ones stay for older entries.
const IMPERIAL_UNITS = { harvest: ["lb", "oz", "pieces", "gal", "kg", "l"], foraging: ["lb", "oz", "pieces", "gal", "kg", "l"] };
// Kinds with a "product" field, and its label.
const PRODUCT_LABEL = {
  problem: "pestWhat",
  fertilizing: "product",
  treatment: "product",
  foraging: "what",
  wood_cutting: "essence",
  flock_in: "breed",
  animal_care: "feedOrCare",
  bee_feeding: "feedOrCare",
  honey_harvest: "honeyKind",
  predator: "predatorWhat",
  fish_feeding: "feedOrCare",
};
// Rotation: the next family after the last one grown in a bed (leaves after fruits, roots after leaves…).
const ROTATION_ORDER = ["Solanaceae", "Fabaceae", "Brassicaceae", "Cucurbitaceae", "Apiaceae", "Amaryllidaceae", "Asteraceae", "Amaranthaceae"];
// Icon of a crop at a glance: "genus species" first, then the genus (keys as _cropKey writes them).
const CROP_ICONS = {
  "solanum lycopersicum": "🍅", "solanum tuberosum": "🥔", "solanum melongena": "🍆", "capsicum annuum": "🫑", capsicum: "🌶️",
  "cucumis sativus": "🥒", "cucumis melo": "🍈", citrullus: "🍉", cucurbita: "🎃", daucus: "🥕",
  "allium sativum": "🧄", allium: "🧅", lactuca: "🥬", cichorium: "🥬", spinacia: "🥬", beta: "🥬", valerianella: "🥬", eruca: "🥬",
  "brassica oleracea": "🥦", brassica: "🥬", phaseolus: "🫘", vigna: "🫘", pisum: "🫛", vicia: "🫛", zea: "🌽", fragaria: "🍓",
  ocimum: "🌿", petroselinum: "🌿", foeniculum: "🌿", anethum: "🌿", coriandrum: "🌿", apium: "🥬", pastinaca: "🥕", cynara: "🌿", asparagus: "🌱", salvia: "🌿", rosmarinus: "🌿", mentha: "🌿", thymus: "🌿", origanum: "🌿", lavandula: "🪻",
  helianthus: "🌻", tulipa: "🌷", rosa: "🌹", hibiscus: "🌺",
  festuca: "🌾", miscanthus: "🌾", stipa: "🌾", pennisetum: "🌾", cenchrus: "🌾", carex: "🌾", calamagrostis: "🌾", panicum: "🌾", briza: "🌾",
  lolium: "🌾", poa: "🌾", deschampsia: "🌾", molinia: "🌾", hakonechloa: "🌾", imperata: "🌾", cortaderia: "🌾",
  narcissus: "🌼", hyacinthus: "💐", muscari: "💐", crocus: "💐", galanthus: "💐", iris: "💐", lilium: "💐", gladiolus: "💐", dahlia: "💐",
  fritillaria: "💐", anemone: "💐", ranunculus: "💐", freesia: "💐", hippeastrum: "💐", scilla: "💐", leucojum: "💐",
  "allium giganteum": "💐", "allium aflatunense": "💐", "allium cristophii": "💐", "allium sphaerocephalon": "💐", "allium moly": "💐", "allium karataviense": "💐", "allium schubertii": "💐",
  malus: "🍎", pyrus: "🍐", "prunus persica": "🍑", "prunus armeniaca": "🍑", "prunus avium": "🍒", "prunus cerasus": "🍒", "prunus dulcis": "🌰",
  "citrus limon": "🍋", citrus: "🍊", vitis: "🍇", olea: "🫒", actinidia: "🥝", vaccinium: "🫐", ribes: "🫐", rubus: "🫐",
  corylus: "🌰", juglans: "🌰", castanea: "🌰", mangifera: "🥭", musa: "🍌", persea: "🥑", ananas: "🍍",
};
// Days from planting to full size when the planting does not say (same as models.DEFAULT_GROWTH_DAYS).
const GROWTH_DAYS = { vegetable: 75, herb: 60, flower: 60, houseplant: 365, vine: 730, shrub: 730, fruit_tree: 1460, tree: 3650 };
// Rings of the plan: one colour per group (species + variety + date), far apart from each other.
const GROUP_COLORS = ["#d1495b", "#2e86de", "#f0a202", "#3a7d44", "#8e44ad", "#e67e22", "#16a085", "#c0392b", "#34495e", "#d35400", "#7f8c8d", "#b8860b"];
const FAMILY_ICON = { Solanaceae: "🍅", Fabaceae: "🫛", Brassicaceae: "🥦", Cucurbitaceae: "🎃", Apiaceae: "🥕", Amaryllidaceae: "🧅", Asteraceae: "🥬", Amaranthaceae: "🌿" };
const FAMILY_COLOR = { Solanaceae: "#f6d4cf", Fabaceae: "#d8ebcf", Brassicaceae: "#d6e4f3", Cucurbitaceae: "#f8e6c4", Apiaceae: "#f3dccb", Amaryllidaceae: "#e8dcf0", Asteraceae: "#dff0e6", Amaranthaceae: "#eee6cf" };
const WATERING_MODES = ["none", "can", "hose", "drip", "overhead"];
const WATERING_ICONS = { none: "🚫", can: "🪣", hose: "🧵", drip: "💧", overhead: "🌦️" };
const POLLINATION_RANGE_M = 50;
const MALE_WORDS = ["male", "maschio", "mâle", "männlich", "macho", "mannelijk", "tomuri", "matua", "chieftain"];
// Fruit trees that set little fruit with their own pollen: another variety nearby is needed, except the self-fertile ones listed.
const POLLINATION = {
  "prunus avium": { partners: ["prunus avium"], self: ["lapins", "stella", "sunburst", "sweetheart", "skeena", "celeste", "santina", "sunset", "black star"] },
  "malus domestica": { partners: ["malus"], self: [] },
  "pyrus communis": { partners: ["pyrus"], self: ["conference"] },
  "prunus dulcis": { partners: ["prunus dulcis"], self: ["tuono", "lauranne", "guara", "soleta", "belona", "independence", "avijor"] },
  "corylus avellana": { partners: ["corylus"], self: [] },
  "actinidia deliciosa": { partners: ["actinidia"], dioecious: true, self: [] },
  "actinidia chinensis": { partners: ["actinidia"], dioecious: true, self: [] },
  "actinidia arguta": { partners: ["actinidia"], dioecious: true, self: ["issai"] },
};
const PLANT_ICONS = { tree: "🌳", fruit_tree: "🍎", shrub: "🍃", vine: "🍇", vegetable: "🥕", herb: "🌿", flower: "🌸", houseplant: "🪴", other: "🌱" };
// Years seeds usually keep germinating well, by botanical family (default 3).
const SEED_VIABILITY = {
  Solanaceae: 4,
  Brassicaceae: 4,
  Cucurbitaceae: 5,
  Fabaceae: 3,
  Apiaceae: 2,
  Amaryllidaceae: 2,
  Asteraceae: 4,
  Amaranthaceae: 4,
  Lamiaceae: 4,
  Poaceae: 2,
  Malvaceae: 3,
};
const ROTATION_YEARS = 3;
// Supplies (bags, boxes): kinds, units, what a zone usually uses; a period this much above the usual is pointed out.
const SUPPLY_KINDS = ["feed", "fertilizer", "treatment", "bee_feed", "fish_feed", "bedding", "other"];
const SUPPLY_ICONS = { feed: "🌾", fertilizer: "🧪", treatment: "💊", bee_feed: "🍯", fish_feed: "🐟", bedding: "🛏️", other: "📦" };
const SUPPLY_UNITS = ["kg", "g", "l", "ml", "pieces"];
const ZONE_SUPPLY = { coop: "feed", apiary: "bee_feed", hive: "bee_feed", fish_tank: "fish_feed", hydroponic: "fish_feed", vegetable_garden: "fertilizer", orchard: "fertilizer", greenhouse: "fertilizer" };
const SUPPLY_UNUSUAL = 1.3;
const ZONE_ICONS = { vegetable_garden: "🥕", orchard: "🍎", flower_bed: "🌸", greenhouse: "🏠", pots: "🪴", lawn: "🌾", woodland: "🌲", compost: "♻️", coop: "🐔", nursery: "🌱", indoor: "🛋️", apiary: "🐝", hive: "🍯", melliferous: "🌼", hydroponic: "💧", fish_tank: "🐟", other: "📍" };
// Farmyard animals (and fish): who an arrival, a departure or eggs are about; none = hens (before 0.22).
const ANIMALS = { hens: "🐔", quails: "🐦", ducks: "🦆", geese: "🪿", turkeys: "🦃", rabbits: "🐇", fish: "🐟", other: "🐾" };
const LAYERS = ["hens", "quails", "ducks", "geese", "turkeys"];
const ARRIVAL_REASONS = { bought: "🛒", born: "🐣", moved: "↔️" };
// Bees: their own kinds; varroa counted as a natural drop (a day) or a test (% of the bees).
const BEE_KINDS = ["hive_inspection", "varroa_count", "treatment", "bee_feeding", "swarm", "honey_harvest", "predator"];
const VARROA_METHODS = ["drop", "sugar", "alcohol"];
const VARROA_PCT_THRESHOLD = 3;
// Water circuit: tests, fish lots moved by hand.
const WATER_KINDS = ["water_test", "fish_feeding", "fish_weighing", "flock_in", "flock_out"];
// Shortcut to the projects: they have no zones of their own, so they are not in MODULES.
const PROJECTS_KEY = "m:projects";
// Modules switched on for the whole house (settings.modules, none set = all on): their zone kinds and own event kinds.
const MODULES = {
  coop: { icon: "🐔", zones: ["coop"], events: COOP_KINDS },
  bees: { icon: "🐝", zones: ["apiary", "hive", "melliferous"], events: BEE_KINDS.filter((k) => k !== "treatment") },
  water: { icon: "🐟", zones: ["hydroponic", "fish_tank"], events: ["water_test", "fish_feeding", "fish_weighing"] },
  woodland: { icon: "🌲", zones: ["woodland"], events: WOOD_KINDS },
  indoor: { icon: "🪴", zones: ["indoor"], events: ["repotting"] },
  compost: { icon: "♻️", zones: ["compost"], events: COMPOST_KINDS },
};
const WATER_READINGS = ["ph", "ec", "temperature", "ammonia", "nitrite", "nitrate"];
// Quantity without a unit, and its label.
const QUANTITY_ONLY = { varroa_count: "varroaValue", predator: "predatorCount", fish_feeding: "fishFeedG", fish_weighing: "fishWeightG" };
// Flowers for the bees, by genus: [months with nectar (and pollen), months with pollen only]. Temperate Europe, indicative.
const MELLIFEROUS = {
  corylus: [[], [1, 2]], salix: [[3, 4], [2]], prunus: [[3, 4], []], malus: [[4, 5], []], pyrus: [[4], []], taraxacum: [[3, 4, 5], []],
  rosmarinus: [[2, 3, 4, 5], []], erica: [[2, 3], []], crocus: [[], [2, 3]], acer: [[4], []], robinia: [[5], []], castanea: [[6], []],
  tilia: [[6], []], rubus: [[6, 7], []], trifolium: [[5, 6, 7, 8], []], medicago: [[6, 7, 8, 9], []], onobrychis: [[5, 6], []],
  phacelia: [[5, 6, 7, 8, 9], []], fagopyrum: [[7, 8, 9], []], lavandula: [[6, 7, 8], []], thymus: [[5, 6, 7], []], salvia: [[5, 6, 7], []],
  borago: [[5, 6, 7, 8, 9], []], echium: [[5, 6, 7, 8], []], origanum: [[7, 8], []], helianthus: [[7, 8], []], brassica: [[3, 4], []],
  sinapis: [[4, 5, 9], []], citrus: [[4, 5], []], hedera: [[9, 10, 11], []], arbutus: [[10, 11, 12], []],
  calluna: [[8, 9], []], ailanthus: [[6], []], sophora: [[7, 8], []], styphnolobium: [[7, 8], []], cucurbita: [[6, 7, 8], []],
  zea: [[], [7, 8]], papaver: [[], [5, 6]], vicia: [[5, 6], []], olea: [[], [5, 6]], vitis: [[], [5]],
};
// Typical work of a whole zone, shown on the calendar when the zone itself has no plantings.
const ZONE_SEASONS = { woodland: [["wood", [11, 12, 1, 2, 3]], ["foraging", [9, 10, 11]]] };
const CAL_COLOR = { wood: "#6d4c41", foraging: "#8e7cc3" };
const CROP_MONTHS = ["sow_indoor", "sow_outdoor", "plant_out", "flowering", "harvest", "pruning", "fertilizing", "end"];
const CROP_COLOR = {
  sow_indoor: "#8d6e63",
  sow_outdoor: "#7cb342",
  plant_out: "#26a69a",
  flowering: "#ec407a",
  harvest: "#ffa000",
  pruning: "#5c6bc0",
  fertilizing: "#9e9d24",
  end: "#757575",
};
// Plant type proposed for a new planting from the kind of its zone.
const ZONE_PLANT_TYPE = { orchard: "fruit_tree", vegetable_garden: "vegetable", greenhouse: "vegetable", flower_bed: "flower", indoor: "houseplant" };
// Start of a planting, shown in the diary from its own dates (not stored as events).
const START_ICONS = { sowing: "🌱", germinated: "🌿", planted: "🪴", since: "🌳" };
const MOON_ICONS = {
  new_moon: "🌑",
  waxing_crescent: "🌒",
  first_quarter: "🌓",
  waxing_gibbous: "🌔",
  full_moon: "🌕",
  waning_gibbous: "🌖",
  last_quarter: "🌗",
  waning_crescent: "🌘",
};
const TOOL_POWER = ["manual", "battery", "petrol", "electric"];
const TOOL_STATUS_COLOR = { ok: "#43a047", needs_service: "#ffa600", broken: "#e53935" };
const PHOTO_MAX_PX = 1600;
const STATUS_COLOR = { active: "#43a047", dead: "#e53935", removed: "#9e9e9e", planned: "#e0a458" };
const ZONE_COLOR = "#ffca28";

// Emoji newer than Unicode 12 are drawn as empty boxes on older phones (issue #90): each one is tried once on a
// canvas and, when the device has no picture for it, an older emoji takes its place everywhere.
const EMOJI_FALLBACK = { "🪴": "🌿", "🫐": "🍇", "🫑": "🌶️", "🫒": "🌳", "🪵": "🌲", "🪣": "🚿", "🪱": "🟫", "🫘": "🌱", "🫛": "🌱", "🪻": "🌸", "🪿": "🦢" };

function emojiDrawn(emoji) {
  if (typeof globalThis.homesteadEmojiTest === "function") return globalThis.homesteadEmojiTest(emoji);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 32;
    const g = canvas.getContext("2d", { willReadFrequently: true });
    const pixels = (text) => {
      g.clearRect(0, 0, 32, 32);
      g.font = "24px sans-serif";
      g.textBaseline = "top";
      g.fillText(text, 2, 2);
      return g.getImageData(0, 0, 32, 32).data;
    };
    const box = pixels("\u{10FFFD}"); // a character no font has: what a missing emoji looks like
    const drawn = pixels(emoji);
    let colour = false;
    let same = true;
    for (let i = 0; i < drawn.length; i += 4) {
      if (drawn[i + 3] > 0 && Math.max(drawn[i], drawn[i + 1], drawn[i + 2]) - Math.min(drawn[i], drawn[i + 1], drawn[i + 2]) > 40) colour = true;
      if (drawn[i + 3] !== box[i + 3]) same = false;
    }
    return colour || !same;
  } catch {
    return true; // no canvas: leave them as they are
  }
}

const EMOJI_SWAP = Object.entries(EMOJI_FALLBACK).filter(([emoji]) => !emojiDrawn(emoji));

/** The text with the emoji this device cannot draw replaced by older ones. */
function fixEmoji(text) {
  if (!EMOJI_SWAP.length || typeof text !== "string") return text;
  let out = text;
  for (const [emoji, old] of EMOJI_SWAP) if (out.includes(emoji)) out = out.split(emoji).join(old);
  return out;
}

// The icon tables are fixed once here, so map markers (HTML strings) get the right emoji too.
for (const table of [EVENT_ICONS, CROP_ICONS, FAMILY_ICON, WATERING_ICONS, PLANT_ICONS, ZONE_ICONS, ANIMALS, START_ICONS])
  for (const key of Object.keys(table)) table[key] = fixEmoji(table[key]);
for (const module of Object.values(MODULES)) module.icon = fixEmoji(module.icon);

const h = (tag, attrs = {}, ...children) => {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith("on")) el.addEventListener(key.slice(2), value);
    else if (key in el && key !== "list") el[key] = value;
    else el.setAttribute(key, value === true ? "" : value);
  }
  el.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false).map((c) => (typeof c === "string" ? fixEmoji(c) : c)));
  return el;
};





function capitalize(text) {
  return text ? text[0].toUpperCase() + text.slice(1) : "";
}

function addDays(iso, days) {
  // Calendar arithmetic in UTC: no daylight saving shift, no time zone far from UTC moving the date.
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** Day of the week of a date, 0 = Sunday (in UTC: no time zone shift). */
function weekday(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

function addMonths(iso, months) {
  const [y, m, d] = iso.split("-").map(Number);
  const total = m - 1 + months;
  const year = y + Math.floor(total / 12);
  const month = (((total % 12) + 12) % 12) + 1;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${year}-${String(month).padStart(2, "0")}-${String(Math.min(d, last)).padStart(2, "0")}`;
}

function daysBetween(from, to) {
  return Math.round((Date.parse(`${to}T12:00:00`) - Date.parse(`${from}T12:00:00`)) / 86400000);
}

/** The data with the changed records replaced (new ones at the end) and the removed ones gone. */
function mergeChanges(current, message) {
  const next = { ...current, growth: message.growth || current.growth, settings: message.settings || current.settings };
  const names = new Set([...Object.keys(message.changed || {}), ...Object.keys(message.removed || {})]);
  for (const name of names) {
    const changed = new Map((message.changed?.[name] || []).map((r) => [r.id, r]));
    const removed = new Set(message.removed?.[name] || []);
    const list = (current[name] || []).filter((r) => !removed.has(r.id)).map((r) => {
      const fresh = changed.get(r.id);
      if (fresh) changed.delete(r.id);
      return fresh || r;
    });
    next[name] = [...list, ...changed.values()];
  }
  return next;
}

/** The common part of [low, high] ranges (null = no limit); null when they do not meet. As models._overlap. */
function overlapRanges(ranges) {
  if (!ranges.length) return null;
  const lows = ranges.map((r) => r[0]).filter((v) => v != null);
  const highs = ranges.map((r) => r[1]).filter((v) => v != null);
  const lo = lows.length ? Math.max(...lows) : null;
  const hi = highs.length ? Math.min(...highs) : null;
  return lo != null && hi != null && lo > hi ? null : [lo, hi];
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Same computation as moon.py, to show the phase while typing the date. */
function moonPhase(iso) {
  const synodic = 29.530588853;
  const days = Math.round((Date.UTC(...iso.split("-").map((v, i) => Number(v) - (i === 1 ? 1 : 0))) - Date.UTC(2000, 0, 6)) / 86400000);
  const age = ((days % synodic) + synodic) % synodic;
  return Object.keys(MOON_ICONS)[Math.floor((age / synodic) * 8 + 0.5) % 8];
}

/** Rows of a CSV text: ";", "," or tab separated (guessed from the header), quotes, BOM. */
function parseCsv(text) {
  const clean = text.replace(/^﻿/, "");
  const first = clean.split(/\r?\n/, 1)[0];
  const separator = [";", "\t", ","].map((s) => [s, first.split(s).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < clean.length; i++) {
    const c = clean[i];
    if (quoted) {
      if (c === '"' && clean[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === separator) {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && clean[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (cell || row.length) rows.push([...row, cell]);
  return rows;
}

/** Sensor ids as a list: one id (older data) or several. */
function sensorIds(value) {
  return (Array.isArray(value) ? value : value ? [value] : []).filter(Boolean);
}

function csvCell(value) {
  const text = String(value ?? "");
  return /[;"\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** dd/mm/yyyy, dd-mm-yyyy, dd.mm.yyyy (day first, as in Europe) or yyyy-mm-dd → ISO date, else null. */
function parseDate(text) {
  const value = text.trim();
  let m = value.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  let y, mo, d;
  if (m) [, y, mo, d] = m;
  else {
    m = value.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/);
    if (!m) return null;
    [, d, mo, y] = m;
    if (y.length === 2) y = `20${y}`;
  }
  const date = new Date(Number(y), Number(mo) - 1, Number(d));
  if (date.getMonth() !== Number(mo) - 1 || date.getDate() !== Number(d)) return null;
  return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** Thumbnail of a Wikimedia Commons file (the species picture from Wikidata). */
function commonsThumb(file, width) {
  return `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(file.replace(/ /g, "_"))}?width=${width}`;
}

function weatherText(w) {
  const parts = [];
  if (w.t_mean != null) parts.push(`🌡️ ${deg(w.t_mean)}°${w.t_min != null ? ` (${deg(w.t_min)}–${deg(w.t_max)})` : ""}`);
  if (w.rh_mean != null) parts.push(`💧 ${Math.round(w.rh_mean)}%`);
  if (w.rain_mm != null) parts.push(`🌧️ ${rainText(w.rain_mm)}`);
  const soil = [
    w.soil_mean != null ? `${Math.round(w.soil_mean)}%` : null,
    w.soil_t_mean != null ? `${deg(w.soil_t_mean)}°` : null,
    w.ec_mean != null ? `EC ${Math.round(w.ec_mean)}` : null,
  ].filter(Boolean);
  if (soil.length) parts.push(`🌱 ${soil.join(" ")}`);
  return parts.join(" · ");
}

function today() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

/** Phone photos are several MB: send a JPEG of at most `maxPx` per side, as base64. */
/** A small JPEG copy of a picture, for the lists and the history grid. */
// Photos of the round kept on the phone until the server has them (an upload cut off by the network or sleep).
// "guides": per zone or plant, a screen-sized copy of its latest photo, for the see-through overlay of the next shot.
function photoStore(name, mode, use) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("homestead-photos", 2);
    open.onupgradeneeded = () => {
      for (const [store, keyPath] of [["pending", "id"], ["guides", "item"]])
        if (!open.result.objectStoreNames.contains(store)) open.result.createObjectStore(store, { keyPath });
    };
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction(name, mode);
      const request = use(tx.objectStore(name));
      tx.oncomplete = () => {
        open.result.close();
        resolve(request.result);
      };
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error); // no space left: without this the photo would wait forever
    };
  });
}
const pendingAll = () => photoStore("pending", "readonly", (store) => store.getAll());
const pendingPut = (item) => photoStore("pending", "readwrite", (store) => store.put(item));
const pendingDelete = (id) => photoStore("pending", "readwrite", (store) => store.delete(id));
const guideGet = (item) => photoStore("guides", "readonly", (store) => store.get(item));
const guidePut = (guide) => photoStore("guides", "readwrite", (store) => store.put(guide));

async function thumbnail(blob, maxPx) {
  const bitmap = await createImageBitmap(blob, { imageOrientation: "from-image" });
  const scale = Math.min(1, maxPx / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
}

async function shrinkImage(file, maxPx) {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, maxPx / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

/** Disabled inputs (other origins) are not in the form data, so absent dates become null. */
function datesFromForm(values) {
  const year = new Date().getFullYear();
  const number = (value) => (value === undefined || value === "" ? null : Number(value));
  if (values.origin === "existing") {
    const age = number(values.age_now);
    return { origin: "existing", sown_on: null, planted_on: null, birth_year: age == null ? null : year - age };
  }
  if (values.origin === "sown") {
    return {
      origin: "sown",
      sown_on: values.sown_on || null,
      planted_on: values.transplanted_on || null,
      birth_year: values.sown_on ? Number(values.sown_on.slice(0, 4)) : null,
    };
  }
  const plantedOn = values.planted_on || null;
  const age = number(values.age_at_planting);
  return {
    origin: "planted",
    sown_on: null,
    planted_on: plantedOn,
    birth_year: plantedOn && age != null ? Number(plantedOn.slice(0, 4)) - age : null,
  };
}

function ageOf(planting) {
  const year = planting.birth_year || (planting.sown_on ? Number(planting.sown_on.slice(0, 4)) : null);
  return year ? Math.max(new Date().getFullYear() - year, 0) : null;
}

function hasPosition(item) {
  return item.latitude != null && item.longitude != null;
}

function round(value) {
  return Math.round(value * 1e7) / 1e7;
}

function toLatLngs(geometry) {
  return geometry.coordinates.map((ring) => ring.map(([lng, lat]) => [lat, lng]));
}

function ringContains(ring, x, y) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function containsPoint(geometry, lng, lat) {
  const [outer, ...holes] = geometry.coordinates;
  return ringContains(outer, lng, lat) && !holes.some((hole) => ringContains(hole, lng, lat));
}

// Same spherical formula as geo.py, used only for previews before saving.
function polygonArea(geometry) {
  if (!geometry) return null;
  const ringArea = (ring) => {
    let total = 0;
    for (let i = 0; i < ring.length; i++) {
      const [p1, p2, p3] = [ring[i], ring[(i + 1) % ring.length], ring[(i + 2) % ring.length]];
      total += (rad(p3[0]) - rad(p1[0])) * Math.sin(rad(p2[1]));
    }
    return Math.abs((total * 6378137 ** 2) / 2);
  };
  const [outer, ...holes] = geometry.coordinates;
  return Math.max(ringArea(outer) - holes.reduce((sum, hole) => sum + ringArea(hole), 0), 0);
}

function rad(deg) {
  return (deg * Math.PI) / 180;
}

/** Metres between two plants of the plan; a row counts from its nearest point. */
function itemDistance(a, b) {
  const toSegment = ([px, py], s) => {
    if (!s.end) return Math.hypot(px - s.x, py - s.y);
    const [dx, dy] = [s.end[0] - s.x, s.end[1] - s.y];
    const t = Math.max(0, Math.min(1, ((px - s.x) * dx + (py - s.y) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(px - (s.x + t * dx), py - (s.y + t * dy));
  };
  if (!a.end && !b.end) return Math.hypot(a.x - b.x, a.y - b.y);
  const points = (s) => (s.end ? [[s.x, s.y], s.end] : [[s.x, s.y]]);
  return Math.min(...points(a).map((p) => toSegment(p, b)), ...points(b).map((p) => toSegment(p, a)));
}

/** How many plants fit in a polygon (metres) at a spacing, in staggered rows. */
function quincunxCount(ring, spacing) {
  const xs = ring.map((p) => p[0]);
  const ys = ring.map((p) => p[1]);
  const dy = (spacing * Math.sqrt(3)) / 2;
  let count = 0;
  let row = 0;
  for (let y = Math.min(...ys) + spacing / 2; y <= Math.max(...ys) - spacing / 2 + 1e-9; y += dy, row++) {
    for (let x = Math.min(...xs) + spacing / 2 + (row % 2 ? spacing / 2 : 0); x <= Math.max(...xs) - spacing / 2 + 1e-9; x += spacing) {
      if (pointInRing([x, y], ring)) count++;
    }
  }
  return count;
}

function pointInRing([x, y], ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function formatArea(m2) {
  if (m2 == null) return "";
  if (UNITS.imperial) {
    const acres = m2 / 4046.856;
    return acres >= 0.25 ? `${acres.toFixed(2)} ac` : `${Math.round(m2 * 10.7639)} ft²`;
  }
  return m2 >= 10000 ? `${(m2 / 10000).toFixed(2)} ha` : `${Math.round(m2)} m²`;
}

/** Temperature in the user's units (data is in °C): a rounded number, the text says °C or °F. */
function deg(celsius) {
  return celsius == null ? null : Math.round(UNITS.imperial ? (celsius * 9) / 5 + 32 : celsius);
}

/** A temperature typed by the user, back to °C (to the half degree). */
function toCelsius(value) {
  return UNITS.imperial ? Math.round(((value - 32) * 5) / 9 * 2) / 2 : value;
}

/** Degree days from 1 January to a day, from the yearly series of the climate history. */
function gddOn(series, iso) {
  const values = series?.[iso.slice(0, 4)];
  if (!values) return null;
  const [y, m, d] = iso.split("-").map(Number);
  const doy = Math.round((Date.UTC(y, m - 1, d) - Date.UTC(y, 0, 0)) / 86400000);
  return values.length >= doy ? values[doy - 1] : null;
}

/** Hours of daylight at a latitude on a day (sunrise to sunset, with refraction). */
function dayLength(lat, iso) {
  const [y, m, d] = iso.split("-").map(Number);
  const doy = Math.round((Date.UTC(y, m - 1, d) - Date.UTC(y, 0, 0)) / 86400000);
  const rad = Math.PI / 180;
  const decl = 23.44 * Math.sin(((2 * Math.PI) / 365) * (doy - 81));
  const cosH = (Math.sin(-0.833 * rad) - Math.sin(lat * rad) * Math.sin(decl * rad)) / (Math.cos(lat * rad) * Math.cos(decl * rad));
  return (2 * Math.acos(Math.max(-1, Math.min(1, cosH)))) / rad / 15;
}

function rainText(mm) {
  if (mm == null) return "";
  const text = (value) => (UNITS.comma ? String(value).replace(".", ",") : String(value));
  if (!UNITS.imperial) return `${text(Math.round(mm * 10) / 10)} mm`;
  const inches = mm / 25.4;
  return `${text(inches < 1 ? inches.toFixed(2) : inches.toFixed(1))} in`;
}

/** A temperature difference (°C) with its sign and one decimal: "−1,8°". */
function degDiff(celsius) {
  if (celsius == null) return "";
  const value = Math.round((UNITS.imperial ? celsius * 1.8 : celsius) * 10) / 10;
  const text = String(Math.abs(value)).replace(".", UNITS.comma ? "," : ".");
  return `${value > 0 ? "+" : value < 0 ? "−" : ""}${text}°`;
}

/** A pressure change in hPa (inHg in imperial), with its sign. */
function pressureText(hpa) {
  if (hpa == null) return "";
  const value = UNITS.imperial ? Math.round((hpa / 33.864) * 100) / 100 : Math.round(hpa * 10) / 10;
  const text = String(Math.abs(value)).replace(".", UNITS.comma ? "," : ".");
  return `${value > 0 ? "+" : value < 0 ? "−" : ""}${text} ${UNITS.imperial ? "inHg" : "hPa"}`;
}

function lengthText(cm) {
  return UNITS.imperial ? `${Math.round(cm / 2.54)} in` : `${cm} cm`;
}

/** Add the methods of a class (a part of the panel kept in its own file) to the panel. */
function mixin(target, ...parts) {
  for (const part of parts)
    for (const [key, desc] of Object.entries(Object.getOwnPropertyDescriptors(part.prototype)))
      if (key !== "constructor") Object.defineProperty(target.prototype, key, desc);
}

export {
  BASE,
  EMOJI_FALLBACK,
  EMOJI_SWAP,
  emojiDrawn,
  fixEmoji,
  ZONE_KINDS,
  TEXT,
  UNITS,
  VERSION,
  loadTexts,
  EXPENSE_CATEGORIES,
  SOIL_SENSOR_FIELDS,
  EVENT_ICONS,
  WOOD_KINDS,
  INDOOR_KINDS,
  WOOD_SEASON_MONTHS,
  WORK_KINDS,
  PHOTO_PARTS,
  PHOTO_WINDOW_DAYS,
  THUMB_PX,
  GUIDE_PX,
  WOODLAND_ALSO,
  COMPOST_KINDS,
  COOP_KINDS,
  YARD_ALSO,
  COMPOST_TURN_DAYS,
  DIARY_PAGE,
  LEAVE_REASONS,
  END_REASONS,
  DEATH_CAUSES,
  READY_DAYS,
  LEAVE_ICONS,
  QUANTITY_LABEL,
  QUANTITY_UNITS,
  IMPERIAL_UNITS,
  PRODUCT_LABEL,
  ROTATION_ORDER,
  CROP_ICONS,
  GROWTH_DAYS,
  GROUP_COLORS,
  FAMILY_ICON,
  FAMILY_COLOR,
  WATERING_MODES,
  WATERING_ICONS,
  POLLINATION_RANGE_M,
  MALE_WORDS,
  POLLINATION,
  PLANT_ICONS,
  SEED_VIABILITY,
  ROTATION_YEARS,
  SUPPLY_KINDS,
  SUPPLY_ICONS,
  SUPPLY_UNITS,
  ZONE_SUPPLY,
  SUPPLY_UNUSUAL,
  ZONE_ICONS,
  ANIMALS,
  LAYERS,
  ARRIVAL_REASONS,
  BEE_KINDS,
  VARROA_METHODS,
  VARROA_PCT_THRESHOLD,
  WATER_KINDS,
  MODULES,
  PROJECTS_KEY,
  WATER_READINGS,
  QUANTITY_ONLY,
  MELLIFEROUS,
  ZONE_SEASONS,
  CAL_COLOR,
  CROP_MONTHS,
  CROP_COLOR,
  ZONE_PLANT_TYPE,
  START_ICONS,
  MOON_ICONS,
  TOOL_POWER,
  TOOL_STATUS_COLOR,
  PHOTO_MAX_PX,
  STATUS_COLOR,
  ZONE_COLOR,
  h,
  capitalize,
  addDays,
  weekday,
  addMonths,
  daysBetween,
  mergeChanges,
  overlapRanges,
  median,
  moonPhase,
  parseCsv,
  sensorIds,
  csvCell,
  parseDate,
  commonsThumb,
  weatherText,
  today,
  photoStore,
  pendingAll,
  pendingPut,
  pendingDelete,
  guideGet,
  guidePut,
  thumbnail,
  shrinkImage,
  datesFromForm,
  ageOf,
  hasPosition,
  round,
  toLatLngs,
  ringContains,
  containsPoint,
  polygonArea,
  rad,
  itemDistance,
  quincunxCount,
  pointInRing,
  formatArea,
  deg,
  toCelsius,
  gddOn,
  dayLength,
  rainText,
  degDiff,
  pressureText,
  lengthText,
  mixin,
};
