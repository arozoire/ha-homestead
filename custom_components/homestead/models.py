"""Data model for HA Homestead (no Home Assistant dependency)."""

from __future__ import annotations

from dataclasses import asdict, dataclass, field, fields
from datetime import date, timedelta
from enum import StrEnum
from typing import Any, Self
from uuid import uuid4

from .geo import polygon_area_m2
from .moon import moon_phase


def new_id() -> str:
    return uuid4().hex


class PlantingKind(StrEnum):
    SINGLE = "single"
    GROUP = "group"


class PlantingOrigin(StrEnum):
    EXISTING = "existing"  # already there: only an estimated age
    PLANTED = "planted"  # planted by the user, possibly already a few years old
    SOWN = "sown"  # sown by the user, possibly transplanted later


class PlantType(StrEnum):
    TREE = "tree"
    FRUIT_TREE = "fruit_tree"
    SHRUB = "shrub"
    VINE = "vine"
    VEGETABLE = "vegetable"
    HERB = "herb"
    FLOWER = "flower"
    HOUSEPLANT = "houseplant"
    OTHER = "other"


class PlantingStatus(StrEnum):
    ACTIVE = "active"
    DEAD = "dead"
    REMOVED = "removed"
    PLANNED = "planned"  # in the plan for a coming month: not in the ground yet


class PlannedStart(StrEnum):
    """How a planned planting starts."""

    BOUGHT = "bought"  # a bought seedling, planted out in its month
    NURSERY = "nursery"  # sown in a seed tray first, planted out later
    DIRECT = "direct"  # sown where it grows


class ZoneKind(StrEnum):
    VEGETABLE_GARDEN = "vegetable_garden"
    ORCHARD = "orchard"
    FLOWER_BED = "flower_bed"
    GREENHOUSE = "greenhouse"
    POTS = "pots"
    LAWN = "lawn"
    WOODLAND = "woodland"
    COMPOST = "compost"  # compost bin: only turning and harvesting events
    COOP = "coop"  # farmyard animals (hens, quails, geese, rabbits…): eggs and arrivals/departures by animal
    NURSERY = "nursery"  # seed trays, cold frame: seedlings until they are planted out
    INDOOR = "indoor"  # a room of the house: houseplants, no map, no weather
    APIARY = "apiary"  # bee yard: its hives are sub-zones
    HIVE = "hive"  # one beehive, inside an apiary (no drawing needed)
    MELLIFEROUS = "melliferous"  # flowers for the bees: species with their flowering months
    HYDROPONIC = "hydroponic"  # a water circuit: its beds and fish tanks are sub-zones
    FISH_TANK = "fish_tank"  # a tank of the circuit: fish lots moved by hand
    OTHER = "other"


class Animal(StrEnum):
    """Who an arrival, a departure or eggs are about (none = hens, as before 0.22)."""

    HENS = "hens"
    QUAILS = "quails"
    DUCKS = "ducks"
    GEESE = "geese"
    TURKEYS = "turkeys"
    RABBITS = "rabbits"
    FISH = "fish"
    OTHER = "other"


class ArrivalReason(StrEnum):
    """Why animals arrived (flock_in)."""

    BOUGHT = "bought"
    BORN = "born"  # a litter, a hatch, fry
    MOVED = "moved"  # from another tank or yard


class VarroaMethod(StrEnum):
    """How mites were counted (varroa_count): a natural drop is per day, the tests in %."""

    DROP = "drop"
    SUGAR = "sugar"
    ALCOHOL = "alcohol"


class InitialForm(StrEnum):
    SEED = "seed"
    CUTTING = "cutting"
    BULB = "bulb"
    BARE_ROOT = "bare_root"
    POTTED = "potted"
    ONE_YEAR = "one_year"
    TWO_YEARS = "two_years"
    OTHER = "other"


class ExpenseCategory(StrEnum):
    PLANTS = "plants"
    SEEDS = "seeds"
    TOOLS = "tools"
    FERTILIZERS = "fertilizers"
    TREATMENTS = "treatments"
    WATER = "water"
    SERVICES = "services"  # labour, pressing olives, a gardener…
    SALES = "sales"  # for incomes
    ANIMALS = "animals"  # feed, bedding, vet, new hens
    PROJECTS = "projects"  # material and work for a garden project
    OTHER = "other"


class ProjectStatus(StrEnum):
    IDEA = "idea"  # "one day…"
    ACTIVE = "active"
    PAUSED = "paused"
    DONE = "done"
    ABANDONED = "abandoned"


class SupplyKind(StrEnum):
    FEED = "feed"
    FERTILIZER = "fertilizer"
    TREATMENT = "treatment"
    BEE_FEED = "bee_feed"
    FISH_FEED = "fish_feed"
    BEDDING = "bedding"
    OTHER = "other"


SUPPLY_UNITS = ("kg", "g", "l", "ml", "pieces")
# Price of a supply → expense category
SUPPLY_EXPENSE = {
    "feed": "animals",
    "bee_feed": "animals",
    "fish_feed": "animals",
    "bedding": "animals",
    "fertilizer": "fertilizers",
    "treatment": "treatments",
}


class EventKind(StrEnum):
    PRUNING = "pruning"
    FERTILIZING = "fertilizing"
    WATERING = "watering"
    TREATMENT = "treatment"
    SOWING = "sowing"
    HARVEST = "harvest"
    GRAFTING = "grafting"
    PROBLEM = "problem"
    NOTE = "note"
    REMOVAL = "removal"  # end of the crop: the planting becomes "removed"
    REVIEW = "review"  # yearly review: rating, abundance, what to repeat / avoid
    TILLAGE = "tillage"  # hoeing, digging, rotary tilling: usually on a whole zone
    WEEDING = "weeding"
    MULCHING = "mulching"
    MOWING = "mowing"
    CLEARING = "clearing"  # woodland: undergrowth, fallen trees
    WOOD_CUTTING = "wood_cutting"  # firewood: quantity in q, stere or m³
    BRUSHWOOD = "brushwood"  # branches, faggots
    FORAGING = "foraging"  # mushrooms, chestnuts, wild berries…
    COMPOST_TURN = "compost_turn"
    COMPOST_HARVEST = "compost_harvest"  # quality in rating, no quantity
    EGGS = "eggs"  # eggs collected, any day (also afterwards): count in quantity
    FLOCK_IN = "flock_in"  # hens arrived: count in quantity, breed in product
    FLOCK_OUT = "flock_out"  # hens gone: count in quantity, why in reason
    ANIMAL_CARE = "animal_care"  # feed, vet, bedding: product and cost
    COOP_CLEANING = "coop_cleaning"
    REPOTTING = "repotting"
    WOOD_BURNED = "wood_burned"  # firewood burnt over a winter, logged once at its end
    PHOTO = "photo"  # a picture of a zone or a plant from the photo plan, to compare over the years
    HIVE_INSPECTION = "hive_inspection"  # strength 1–5 in rating, queen seen in queen
    VARROA_COUNT = "varroa_count"  # mites: per day (drop) or % (sugar, alcohol test), method in product
    BEE_FEEDING = "bee_feeding"
    SWARM = "swarm"
    HONEY_HARVEST = "honey_harvest"  # kg in quantity, kind of honey in product
    PREDATOR = "predator"  # a sighting (Asian hornet…): what in product, how many in quantity
    WATER_TEST = "water_test"  # readings: pH, EC, temperature, ammonia, nitrites, nitrates
    FISH_FEEDING = "fish_feeding"  # grams in quantity
    FISH_WEIGHING = "fish_weighing"  # average weight in grams in quantity
    STORM_DAMAGE = "storm_damage"  # written by the storm page: how bad in damage, the storm in storm_id


# Kinds a person can log or plan: storm damage comes from the answer to its storm.
MANUAL_KINDS = tuple(k.value for k in EventKind if k != EventKind.STORM_DAMAGE)


class Hail(StrEnum):
    """Did it hail? The answer to a storm."""

    NONE = "none"
    LIGHT = "light"
    HEAVY = "heavy"


class Damage(StrEnum):
    """How bad the damage of a storm is (no damage = no entry)."""

    LIGHT = "light"
    HEAVY = "heavy"


class StormSource(StrEnum):
    HAIL_WATCH = "hail_watch"  # the Hail Watch integration saw hail over the house on the radar
    SENSOR = "sensor"  # a gust of the garden's own weather station
    OPEN_METEO = "open_meteo"  # hail in the weather model of the day: a guess
    MANUAL = "manual"


# Things of the house to check after a storm, each switched on by the user.
STORM_CHECKS = ("house", "car", "solar")
DEFAULT_GUST_KMH = 70


class Severity(StrEnum):
    """How bad a pest or a disease is (the "problem" event)."""

    FEW = "few"
    SPREAD = "spread"
    HEAVY = "heavy"


class Worked(StrEnum):
    """Did a treatment work? Asked about ten days after it."""

    YES = "yes"
    PARTLY = "partly"
    NO = "no"


class EndReason(StrEnum):
    """Why a planting's life ended (the "removal" event)."""

    FINISHED = "finished"  # season over, harvest done
    DIED = "died"
    REMOVED = "removed"  # pulled out for another reason: moved, given away, not needed


class DeathCause(StrEnum):
    FROST = "frost"
    DROUGHT = "drought"
    DISEASE = "disease"
    PESTS = "pests"
    ANIMALS = "animals"
    UNKNOWN = "unknown"


class LeaveReason(StrEnum):
    PREDATOR = "predator"
    ILLNESS = "illness"
    AGE = "age"
    SOLD = "sold"
    SLAUGHTERED = "slaughtered"
    MOVED = "moved"  # to another tank or yard
    OTHER = "other"


# Animal and compost entries: no weather snapshot (eggs are logged every day).
NO_WEATHER_KINDS = frozenset(
    {
        "compost_turn",
        "compost_harvest",
        "eggs",
        "flock_in",
        "flock_out",
        "animal_care",
        "coop_cleaning",
        "varroa_count",
        "water_test",
        "fish_feeding",
        "fish_weighing",
        "storm_damage",
    }
)
WATER_READINGS = ("ph", "ec", "temperature", "ammonia", "nitrite", "nitrate")
DEFAULT_VARROA_THRESHOLD = 10.0  # mites a day in the natural drop
COMPOST_TURN_DAYS = 28


class Abundance(StrEnum):
    POOR = "poor"
    NORMAL = "normal"
    ABUNDANT = "abundant"


# Expense category used when an event records a cost.
EVENT_COST_CATEGORY = {
    EventKind.PRUNING: ExpenseCategory.SERVICES,
    EventKind.FERTILIZING: ExpenseCategory.FERTILIZERS,
    EventKind.WATERING: ExpenseCategory.WATER,
    EventKind.TREATMENT: ExpenseCategory.TREATMENTS,
    EventKind.SOWING: ExpenseCategory.SEEDS,
    EventKind.HARVEST: ExpenseCategory.SERVICES,
    EventKind.GRAFTING: ExpenseCategory.SERVICES,
    EventKind.TILLAGE: ExpenseCategory.SERVICES,
    EventKind.WEEDING: ExpenseCategory.SERVICES,
    EventKind.MOWING: ExpenseCategory.SERVICES,
    EventKind.CLEARING: ExpenseCategory.SERVICES,
    EventKind.WOOD_CUTTING: ExpenseCategory.SERVICES,
    EventKind.BRUSHWOOD: ExpenseCategory.SERVICES,
    EventKind.FLOCK_IN: ExpenseCategory.ANIMALS,
    EventKind.ANIMAL_CARE: ExpenseCategory.ANIMALS,
    EventKind.COOP_CLEANING: ExpenseCategory.ANIMALS,
    EventKind.COMPOST_TURN: ExpenseCategory.SERVICES,
    EventKind.BEE_FEEDING: ExpenseCategory.ANIMALS,
    EventKind.FISH_FEEDING: ExpenseCategory.ANIMALS,
}


class HarvestUnit(StrEnum):
    KG = "kg"
    PIECES = "pieces"
    LITRES = "l"
    QUINTAL = "q"  # 100 kg (Italy)
    STERE = "stere"  # 1 m³ of stacked logs (France)
    CUBIC_METRE = "m3"
    POUND = "lb"
    OUNCE = "oz"
    GALLON = "gal"
    GRAM = "g"  # products used by a treatment or a fertilising
    MILLILITRE = "ml"


class Shelter(StrEnum):
    """Where the plants of a zone live: outdoors (default), under an unheated cover (no rain), or indoors
    with heat (a heated seed tray in a garage: no outdoor frost, heat or rain; its own temperature)."""

    OUTDOOR = "outdoor"
    UNHEATED = "unheated"
    HEATED = "heated"


SHELTER_COLD_C = 5.0  # °C of air in a heated shelter (garage) that calls for an alert


class WateringMode(StrEnum):
    NONE = "none"  # rain only: old trees, meadow
    CAN = "can"
    HOSE = "hose"
    DRIP = "drip"
    OVERHEAD = "overhead"  # sprinklers: wet leaves


class ToolStatus(StrEnum):
    OK = "ok"
    NEEDS_SERVICE = "needs_service"
    BROKEN = "broken"


class ToolPower(StrEnum):
    MANUAL = "manual"
    BATTERY = "battery"
    PETROL = "petrol"
    ELECTRIC = "electric"


class _Record:
    @classmethod
    def from_dict(cls, raw: dict[str, Any]) -> Self:
        known = {f.name for f in fields(cls)}  # type: ignore[arg-type]
        return cls(**{k: v for k, v in raw.items() if k in known})

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)  # type: ignore[call-overload]


@dataclass(kw_only=True)
class Zone(_Record):
    name: str
    id: str = field(default_factory=new_id)
    parent_id: str | None = None
    kind: str | None = None
    area_id: str | None = None
    geometry: dict[str, Any] | None = None
    area_m2: float | None = None
    # Main species of a woodland (or any zone): [{"name": "Quercus cerris", "taxon_id": "…"}]
    species: list[dict[str, Any]] = field(default_factory=list)
    notes: str | None = None

    # Soil sensors of this zone (a WH52 in the bed): they win over the general ones in the options.
    # Lists: several probes in the same bed are averaged (a single id from before 0.19.1 is read too).
    soil_moisture_entity: list[str] = field(default_factory=list)
    soil_temperature_entity: list[str] = field(default_factory=list)
    soil_ec_entity: list[str] = field(default_factory=list)
    watering: str | None = None  # WateringMode; None = as the parent zone
    # The valve that turns the water on, whatever the watering mode (drip, hose, sprinklers);
    # every run is logged as a watering of the zone.
    # Zones on the same valve with a hose moved by hand: only the one(s) with hose_here are watered.
    valve_entity: str | None = None
    hose_here: bool = True
    # The valve's flow meter (a flow rate or a volume total): how much water each run gave.
    flow_entity: str | None = None
    # Water the valve gives here, L/min; None = learned from the runs with a flow meter.
    flow_rate: float | None = None
    # Share of the computed water this zone really needs, % (drip wets part of the surface, sandy soil wants
    # more); None = as the parent zone, else 100.
    water_percent: float | None = None
    # Apiary (its hives follow it): mites a day that call for a treatment, and by month if it changes
    # through the year ({"3": 3, "8": 10}); none = DEFAULT_VARROA_THRESHOLD.
    varroa_threshold: float | None = None
    varroa_months: dict[str, float] = field(default_factory=dict)
    traps: int | None = None  # hornet traps set around the apiary
    # Water circuit: pH probes (EC and temperature use the soil_ec / soil_temperature fields).
    ph_entity: list[str] = field(default_factory=list)
    # Fish tank: the water it should have, {"ph": [6.8, 7.4], "nitrite": [None, 0.5]}; none = from its fish.
    water_targets: dict[str, list[float | None]] = field(default_factory=dict)
    # Viewpoints for its photos ("from the south", "from the gate"): the same angle year after year.
    photo_views: list[dict[str, str]] = field(default_factory=list)
    # Microclimate (Shelter; None = as the parent zone, else outdoors). A heated zone keeps its soil at
    # heated_c (a heat mat thermostat) unless a soil temperature sensor of the zone says otherwise;
    # air_entity (optional): the air around it (a garage), for an alert when it gets cold.
    shelter: str | None = None
    heated_c: float | None = None
    air_entity: list[str] = field(default_factory=list)
    grow_light: bool = False
    # The lamp over it (light or switch) and the hours a day it should give; a heat mat switch; a power or
    # energy sensor for each (for kWh and cost). Only watched: schedules stay with the user's automations.
    light_entity: str | None = None
    light_hours: float | None = None
    light_power_entity: str | None = None
    mat_entity: str | None = None
    mat_power_entity: str | None = None

    def __post_init__(self) -> None:
        self.photo_views = clean_views(self.photo_views)
        self.air_entity = entity_list(self.air_entity)
        if self.watering == "valve":  # mode of 0.19 replaced by valve_entity (any mode can be on a valve)
            self.watering = None
        self.area_m2 = polygon_area_m2(self.geometry)
        self.species = clean_species(self.species)
        for attr in SOIL_SENSOR_FIELDS.values():
            setattr(self, attr, entity_list(getattr(self, attr)))
        self.ph_entity = entity_list(self.ph_entity)
        self.varroa_months = clean_months(self.varroa_months)
        self.water_targets = clean_targets(self.water_targets)


PHOTO_VIEWS_MAX = 12


def clean_views(value: Any) -> list[dict[str, str]]:
    """Viewpoints of a zone or plant for its photos: [{"id", "name"}], named, ids unique."""
    out: list[dict[str, str]] = []
    seen: set[str] = set()
    for item in value if isinstance(value, list) else []:
        if not isinstance(item, dict):
            continue
        name = str(item.get("name") or "").strip()[:60]
        view_id = str(item.get("id") or "").strip() or new_id()
        if name and view_id not in seen:
            seen.add(view_id)
            out.append({"id": view_id, "name": name})
    return out[:PHOTO_VIEWS_MAX]


def clean_targets(value: Any) -> dict[str, list[float | None]]:
    """Water ranges {reading: [low, high]}: known readings, numbers or None (no limit), low <= high."""
    out: dict[str, list[float | None]] = {}
    if not isinstance(value, dict):
        return out
    for key, pair in value.items():
        if key not in WATER_READINGS or not isinstance(pair, list | tuple) or len(pair) != 2:
            continue
        low, high = (
            float(v) if isinstance(v, int | float) and not isinstance(v, bool) else None for v in pair
        )
        if low is None and high is None:
            continue
        if low is not None and high is not None and low > high:
            low, high = high, low
        out[key] = [low, high]
    return out


def entity_list(value: Any) -> list[str]:
    """Entity ids as a list without blanks or duplicates: a single id (older data) or a list."""
    items = [value] if isinstance(value, str) else value if isinstance(value, list | tuple) else []
    out: list[str] = []
    for item in items:
        if isinstance(item, str) and item.strip() and item.strip() not in out:
            out.append(item.strip())
    return out


def mean_reading(entities: list[str], readings: dict[str, float] | None) -> float | None:
    """Average of the sensors that answer, or None."""
    values = [readings[e] for e in entities if readings and readings.get(e) is not None]
    return round(sum(values) / len(values), 1) if values else None


def clean_species(value: Any) -> list[dict[str, Any]]:
    """Names (or {"name", "taxon_id"}) without blanks or duplicates."""
    out: list[dict[str, Any]] = []
    for item in value if isinstance(value, list) else []:
        entry = {"name": item, "taxon_id": None} if isinstance(item, str) else item
        if not isinstance(entry, dict) or not isinstance(entry.get("name"), str) or not entry["name"].strip():
            continue
        name = entry["name"].strip()
        if all(e["name"].lower() != name.lower() for e in out):
            clean = {"name": name, "taxon_id": entry.get("taxon_id") or None}
            # Flowers for the bees: the months of nectar and of pollen, when the user set them.
            for key in ("nectar", "pollen"):
                months = sorted(
                    {int(m) for m in entry.get(key) or [] if str(m).isdigit() and 1 <= int(m) <= 12}
                )
                if months:
                    clean[key] = months
            out.append(clean)
    return out


def clean_months(value: Any) -> dict[str, float]:
    """{"<month 1–12>": number} without anything else."""
    out: dict[str, float] = {}
    for key, number in (value or {}).items() if isinstance(value, dict) else []:
        if str(key).isdigit() and 1 <= int(key) <= 12 and isinstance(number, int | float) and number >= 0:
            out[str(int(key))] = float(number)
    return out


@dataclass(kw_only=True)
class Taxon(_Record):
    """A species (or genus, variety…) imported from open data sources."""

    scientific_name: str
    id: str = field(default_factory=new_id)
    common_names: dict[str, str] = field(default_factory=dict)
    family: str | None = None
    genus: str | None = None
    rank: str | None = None
    gbif_key: int | None = None
    wikidata_id: str | None = None
    image: str | None = None  # Wikimedia Commons file name (from Wikidata)
    imported_on: str | None = None


@dataclass(kw_only=True)
class Planting(_Record):
    name: str
    species: str
    id: str = field(default_factory=new_id)
    taxon_id: str | None = None
    variety: str | None = None
    plant_type: str | None = None
    kind: str = PlantingKind.SINGLE
    quantity: int = 1
    origin: str | None = None
    sown_on: str | None = None
    planted_on: str | None = None
    birth_year: int | None = None
    initial_form: str | None = None
    initial_height_cm: float | None = None
    rootstock: str | None = None
    supplier: str | None = None
    zone_id: str | None = None
    latitude: float | None = None
    longitude: float | None = None
    # A row of plants (a group): the other end, [longitude, latitude]; the position is where it starts.
    row_to: list[float] | None = None
    # A group placed plant by plant on the plan: one [longitude, latitude] per plant. The group stays one
    # planting for the diary (harvests, treatments, waterings), only its plants have their own place.
    positions: list[list[float]] = field(default_factory=list)
    watering: str | None = None  # WateringMode; None = as its zone
    status: str = PlantingStatus.ACTIVE
    moon_phase: str | None = None
    sown_moon_phase: str | None = None
    seed_lot_id: str | None = None
    # Seedlings: how many seeds or cells were sown, when and how many came up.
    sown_count: int | None = None
    germinated_on: str | None = None
    germinated_count: int | None = None
    from_planting_id: str | None = None  # the nursery batch this one was planted out from
    # Houseplants: water every N days (longer in winter), feed every N weeks in the growing season,
    # or water when a soil moisture sensor reads below the threshold.
    water_days: int | None = None
    fertilize_weeks: int | None = None
    moisture_entity: list[str] = field(default_factory=list)  # soil moisture sensors (averaged)
    moisture_min: float | None = None
    care: str | None = None  # the user's own care notes (pruning, feeding, quirks…)
    notes: str | None = None
    # Growth stage 1-10 (10 = full size). It starts at growth_start on the planting
    # (or sowing) date and reaches 10 after growth_days; a stage set by hand (growth_set on
    # growth_set_on) moves it and it keeps growing from there at the same pace.
    growth_start: int | None = None
    growth_days: int | None = None
    growth_set: float | None = None
    growth_set_on: str | None = None
    photo_views: list[dict[str, str]] = field(default_factory=list)  # viewpoints for its photos
    # The plan (status "planned"): in the ground in that month (first day), started how,
    # and for a seed tray the month of sowing.
    planned_on: str | None = None
    planned_start: str | None = None
    planned_sow_on: str | None = None
    # Sown in a seed tray from the plan: the place in the garden it goes back to when planted out.
    target_zone_id: str | None = None
    target_latitude: float | None = None
    target_longitude: float | None = None
    target_positions: list[list[float]] = field(default_factory=list)

    def __post_init__(self) -> None:
        self.photo_views = clean_views(self.photo_views)
        self.moisture_entity = entity_list(self.moisture_entity)
        self.positions = clean_positions(self.positions)
        self.target_positions = clean_positions(self.target_positions)
        for key in ("planned_on", "planned_sow_on"):
            value = getattr(self, key)
            if value:
                setattr(self, key, f"{value[:7]}-01")
        if self.watering == "valve":
            self.watering = None
        if self.planted_on and not self.moon_phase:
            self.moon_phase = moon_phase(date.fromisoformat(self.planted_on))
        if self.sown_on and not self.sown_moon_phase:
            self.sown_moon_phase = moon_phase(date.fromisoformat(self.sown_on))

    def age_years(self, today: date) -> int | None:
        """Estimated age, from the birth year or else the sowing date."""
        year = self.birth_year or (int(self.sown_on[:4]) if self.sown_on else None)
        return max(today.year - year, 0) if year else None


@dataclass(kw_only=True)
class Expense(_Record):
    spent_on: str
    amount: float
    category: str
    id: str = field(default_factory=new_id)
    supplier: str | None = None
    planting_id: str | None = None
    tool_id: str | None = None
    event_id: str | None = None
    supply_id: str | None = None  # the bag or box it paid for
    project_id: str | None = None
    upkeep: bool = False  # care of a finished project: next to it, not in its cost
    income: bool = False
    notes: str | None = None


@dataclass(kw_only=True)
class Event(_Record):
    """A diary entry on a planting or on a zone (then valid for all its plantings)."""

    kind: str
    done_on: str
    id: str = field(default_factory=new_id)
    planting_id: str | None = None
    zone_id: str | None = None
    product: str | None = None
    dose: str | None = None
    quantity: float | None = None
    unit: str | None = None
    rating: int | None = None
    abundance: str | None = None
    keep: str | None = None
    avoid: str | None = None
    reason: str | None = None  # flock_out: why the hens left; removal: finished, died, removed
    cause: str | None = None  # removal of a dead planting: frost, drought…
    severity: str | None = None  # problem: few, spread, heavy (the pest or disease is in product)
    worked: str | None = None  # treatment: did it work (yes, partly, no)
    moon_phase: str | None = None
    weather: dict[str, Any] | None = None
    notes: str | None = None
    valve_minutes: float | None = None  # watering logged from a valve run: its length (minutes)
    measure: str | None = None  # valve run with a flow meter: measured, estimated, incomplete
    animal: str | None = None  # eggs, flock_in, flock_out: hens, quails, rabbits, fish… (none = hens)
    queen: bool | None = None  # hive_inspection: queen (or fresh eggs) seen
    readings: dict[str, float] = field(default_factory=dict)  # water_test: WATER_READINGS
    lot_id: str | None = None  # flock_in, flock_out, fish_weighing: the fish lot (kept through moves)
    card_id: str | None = None  # an animal with a name: its arrival, departure, care and photos
    project_id: str | None = None  # a photo of a garden project (its caption in notes)
    product_id: str | None = None  # fertilizing, treatment: the product from the catalogue
    season_done: bool | None = None  # harvest: the last one of the season (no more harvest until next season)
    # removal of part of a group: the positions taken away with the plants (quantity = how many),
    # given back if the event is deleted; None = the whole planting ended
    removed_positions: list[list[float]] | None = None
    view_id: str | None = None  # photo: the viewpoint of the zone or plant (None = the main one)
    storm_id: str | None = None  # storm_damage: the storm that did it
    damage: str | None = None  # storm_damage: light, heavy

    def __post_init__(self) -> None:
        if not self.moon_phase:
            self.moon_phase = moon_phase(date.fromisoformat(self.done_on))
        readings = self.readings if isinstance(self.readings, dict) else {}
        self.readings = {
            k: float(v) for k, v in readings.items() if k in WATER_READINGS and isinstance(v, int | float)
        }
        if self.removed_positions is not None:
            self.removed_positions = clean_positions(self.removed_positions)


def _next_year_day(day: str | None) -> str | None:
    """The same day one year later (29 February becomes 28)."""
    if not day:
        return None
    d = date.fromisoformat(day)
    try:
        return d.replace(year=d.year + 1).isoformat()
    except ValueError:
        return d.replace(year=d.year + 1, day=28).isoformat()


@dataclass(kw_only=True)
class Task(_Record):
    """A planned activity: shown in the HA to-do list and calendar; done → a diary event."""

    kind: str
    due_on: str
    id: str = field(default_factory=new_id)
    title: str | None = None
    planting_id: str | None = None
    zone_id: str | None = None
    yearly: bool = False
    notes: str | None = None
    done_on: str | None = None
    event_id: str | None = None
    # A list task ("prune these 5 plants on Saturday"): plants and seed lots, ticked one by one.
    planting_ids: list[str] = field(default_factory=list)
    seed_ids: list[str] = field(default_factory=list)
    zone_ids: list[str] = field(default_factory=list)
    done_ids: list[str] = field(default_factory=list)
    # The ones of done_ids left out on purpose ("not this year"): no diary entry, back next year.
    skipped_ids: list[str] = field(default_factory=list)
    # A period instead of a day (the photos of "early November"), and the plan that made it.
    due_until: str | None = None
    plan_id: str | None = None
    window_on: str | None = None  # first day of the plan period that made it (never moved)
    # Succession sowing: done → the same task again N weeks later, until that day.
    repeat_weeks: int | None = None
    repeat_until: str | None = None
    # The product planned (a treatment, a feed): copied into each diary entry when it is done.
    product: str | None = None
    product_id: str | None = None
    dose: str | None = None

    def __post_init__(self) -> None:
        if self.due_until and self.due_until <= self.due_on:
            self.due_until = None  # a period ending on its first day is a day

    @property
    def items(self) -> list[str]:
        return [*self.zone_ids, *self.planting_ids, *self.seed_ids]

    @property
    def remaining(self) -> list[str]:
        return [i for i in self.items if i not in self.done_ids]

    def next_year(self) -> Task:
        """The same task one year later (29 February becomes 28), a succession up to the same day."""
        return Task(
            kind=self.kind,
            due_on=_next_year_day(self.due_on),
            title=self.title,
            planting_id=self.planting_id,
            zone_id=self.zone_id,
            yearly=True,
            notes=self.notes,
            planting_ids=list(self.planting_ids),
            seed_ids=list(self.seed_ids),
            zone_ids=list(self.zone_ids),
            repeat_weeks=self.repeat_weeks,
            repeat_until=_next_year_day(self.repeat_until),
            due_until=None if self.plan_id else _next_year_day(self.due_until),
            **self.product_fields,
        )

    def same_as(self, other: Task) -> bool:
        """The same planned work on the same day (a follow-up already made)."""
        return (
            self.kind == other.kind
            and self.due_on == other.due_on
            and self.title == other.title
            and self.planting_id == other.planting_id
            and self.zone_id == other.zone_id
            and self.planting_ids == other.planting_ids
            and self.seed_ids == other.seed_ids
            and self.zone_ids == other.zone_ids
        )

    def next_repeat(self, done_on: str) -> Task | None:
        """Succession sowing: the next one N weeks after this one was done, if still before the end."""
        if not self.repeat_weeks:
            return None
        due = date.fromisoformat(done_on) + timedelta(weeks=self.repeat_weeks)
        if self.repeat_until and due.isoformat() > self.repeat_until:
            return None
        return Task(
            kind=self.kind,
            due_on=due.isoformat(),
            title=self.title,
            planting_id=self.planting_id,
            zone_id=self.zone_id,
            notes=self.notes,
            planting_ids=list(self.planting_ids),
            seed_ids=list(self.seed_ids),
            zone_ids=list(self.zone_ids),
            repeat_weeks=self.repeat_weeks,
            repeat_until=self.repeat_until,
            due_until=(due + self.period).isoformat() if self.period else None,
            **self.product_fields,
        )

    @property
    def product_fields(self) -> dict[str, str | None]:
        return {"product": self.product, "product_id": self.product_id, "dose": self.dose}

    @property
    def period(self) -> timedelta | None:
        """How long its period lasts after the first day (None: one day)."""
        if not self.due_until:
            return None
        return date.fromisoformat(self.due_until) - date.fromisoformat(self.due_on)


@dataclass(kw_only=True)
class Tool(_Record):
    name: str
    id: str = field(default_factory=new_id)
    category: str | None = None
    brand: str | None = None
    model: str | None = None
    purchased_on: str | None = None
    power: str = ToolPower.MANUAL
    status: str = ToolStatus.OK
    next_service_on: str | None = None
    service_months: int | None = None  # rough plan: next service this many months after the last one
    notes: str | None = None


@dataclass(kw_only=True)
class SeedLot(_Record):
    """A packet or jar of seeds: germination drops with age (the panel warns per botanical family)."""

    species: str
    id: str = field(default_factory=new_id)
    taxon_id: str | None = None
    variety: str | None = None
    year: int | None = None  # packed or harvested
    supplier: str | None = None
    quantity: str | None = None  # free text: "1 packet", "20 g"
    viability_years: int | None = None  # overrides the family default
    finished: bool = False
    from_planting_id: str | None = None  # own seeds: the mother plant
    notes: str | None = None


@dataclass(kw_only=True)
class SupplyLot(_Record):
    """A bag, box or bottle: bought, opened, finished. Consumption is computed from those dates."""

    name: str
    id: str = field(default_factory=new_id)
    kind: str = SupplyKind.OTHER
    quantity: float | None = None
    unit: str = "kg"
    bought_on: str | None = None
    price: float | None = None
    supplier: str | None = None
    opened_on: str | None = None
    finished_on: str | None = None
    expires_on: str | None = None
    zone_id: str | None = None  # who uses it: a coop, an apiary, a tank, a vegetable zone
    animal: str | None = None  # in a mixed yard, the animals that eat it (Animal); none = all of them
    shopping_on: str | None = None  # when it was put on the shopping list (once)
    product_id: str | None = None
    notes: str | None = None


@dataclass(kw_only=True)
class Product(_Record):
    """What a product is, shared by its bags: NPK, organic, dose, copper, pre-harvest interval."""

    name: str
    id: str = field(default_factory=new_id)
    brand: str | None = None
    kind: str = SupplyKind.OTHER
    npk: list[float] = field(default_factory=list)  # [N, P, K] in %
    organic: bool = False  # allowed in organic gardening
    dose: str | None = None  # as on the label: "50 g/m²", "30 g/10 L"
    active_ingredient: str | None = None
    copper_percent: float | None = None  # copper content in % (treatments)
    pre_harvest_days: int | None = None  # days from treatment to harvest (label)
    notes: str | None = None

    def __post_init__(self) -> None:
        values = [float(v) for v in self.npk or [] if isinstance(v, int | float) and not isinstance(v, bool)]
        self.npk = values[:3] if len(values) >= 3 else []


@dataclass(kw_only=True)
class FishSpecies(_Record):
    """A fish species as the user keeps it: the water it needs and how to feed it (filled in by hand)."""

    name: str
    id: str = field(default_factory=new_id)
    scientific_name: str | None = None
    targets: dict[str, list[float | None]] = field(default_factory=dict)  # as Zone.water_targets
    feeding: str | None = None
    notes: str | None = None

    def __post_init__(self) -> None:
        self.targets = clean_targets(self.targets)


@dataclass(kw_only=True)
class AnimalCard(_Record):
    """An animal with its own name and photos, on top of the yard's counts (optional: a big flock has none).

    Its arrival and departure are ordinary flock_in / flock_out events with ``card_id``, so the yard's
    counts stay right; ``arrival`` "here" names an animal already counted (no arrival recorded).
    """

    name: str
    zone_id: str
    id: str = field(default_factory=new_id)
    animal: str = Animal.HENS
    breed: str | None = None
    arrived_on: str | None = None
    arrival: str | None = None  # ArrivalReason, or "here" (already in the count)
    left_on: str | None = None
    leave_reason: str | None = None  # LeaveReason
    notes: str | None = None
    photo_views: list[dict[str, str]] = field(default_factory=list)

    def __post_init__(self) -> None:
        self.photo_views = clean_views(self.photo_views)


@dataclass(kw_only=True)
class FishLot(_Record):
    """A group of fish followed together, with its parents (spawned here) like a line of own seeds.

    How many and where come from the arrivals, departures and moves with its ``lot_id``.
    """

    name: str
    id: str = field(default_factory=new_id)
    species_id: str | None = None
    parent_ids: list[str] = field(default_factory=list)
    started_on: str | None = None  # hatched or arrived
    finished: bool = False
    notes: str | None = None

    def __post_init__(self) -> None:
        self.parent_ids = list(dict.fromkeys(i for i in self.parent_ids or [] if i and i != self.id))


@dataclass(kw_only=True)
class CropProfile(_Record):
    """The user's correction of a species' crop data (built-in defaults in crops.json)."""

    species: str
    id: str = field(default_factory=new_id)
    exposure: list[str] = field(default_factory=list)  # sun, partial, shade
    hardiness_c: float | None = None  # lowest temperature tolerated
    sow_indoor: list[int] = field(default_factory=list)  # months 1-12
    sow_outdoor: list[int] = field(default_factory=list)
    plant_out: list[int] = field(default_factory=list)
    flowering: list[int] = field(default_factory=list)
    harvest: list[int] = field(default_factory=list)
    spacing_cm: int | None = None
    heat_max_c: float | None = None  # cool-season crops suffer above it
    pruning: list[int] = field(default_factory=list)
    fertilizing: list[int] = field(default_factory=list)
    end: list[int] = field(default_factory=list)  # end of the crop (annuals)
    notes: str | None = None


def photo_target(data: HomesteadData, event: Event) -> Zone | Planting | AnimalCard | Project | None:
    """The zone, plant, named animal or project a photo event is about."""
    return (
        data.projects.get(event.project_id or "")
        or data.animal_cards.get(event.card_id or "")
        or data.zones.get(event.zone_id or "")
        or data.plantings.get(event.planting_id or "")
    )


def view_ids(record: Zone | Planting | AnimalCard | Project | None) -> set[str]:
    return {v["id"] for v in record.photo_views} if record else set()


@dataclass(kw_only=True)
class Photo(_Record):
    """A picture stored under the HA media folder; ``file`` is relative to the homestead folder."""

    file: str
    id: str = field(default_factory=new_id)
    planting_id: str | None = None
    event_id: str | None = None
    taken_on: str | None = None
    caption: str | None = None
    # Originals of the photo plan: the HA media folder they live in (None = "local") and a small copy.
    root: str | None = None
    thumb: str | None = None
    # The phone's id of the upload: a try that timed out but reached the server is not saved twice.
    client_id: str | None = None
    # Sent first as a light copy over a slow network: the original is still on the phone.
    original_pending: bool = False
    # Damage to the house, the car… (not a diary entry): the storm, and what in caption.
    storm_id: str | None = None
    # The receipt of an expense (not a diary entry).
    expense_id: str | None = None


@dataclass(kw_only=True)
class Project(_Record):
    """Something to build or redo in the garden: an easy archive (budget, photos, notes), no planning.

    Its expenses carry ``project_id``, its photos are events of kind "photo" with ``project_id``."""

    name: str
    id: str = field(default_factory=new_id)
    status: str = ProjectStatus.IDEA
    budget: float | None = None
    created_on: str | None = None
    started_on: str | None = None
    finished_on: str | None = None
    status_on: str | None = None  # since when it is paused, abandoned…
    reason: str | None = None  # why it is paused or abandoned
    zone_ids: list[str] = field(default_factory=list)
    notes: str | None = None
    photo_views: list[dict[str, str]] = field(default_factory=list)

    def __post_init__(self) -> None:
        self.photo_views = clean_views(self.photo_views)
        self.zone_ids = list(dict.fromkeys(self.zone_ids or []))
        if self.status not in list(ProjectStatus):
            self.status = ProjectStatus.IDEA


@dataclass(kw_only=True)
class Storm(_Record):
    """Hail or strong wind on the garden, and the answer about its damage."""

    day: str
    id: str = field(default_factory=new_id)
    kind: str = "hail"  # hail, wind
    source: str = StormSource.MANUAL
    started_at: str | None = None  # with its time zone; None = only the day is known
    ended_at: str | None = None
    probability: int | None = None  # % of hail over the house, from the radar
    gust_kmh: float | None = None
    notified_at: str | None = None
    answered_at: str | None = None
    hail: str | None = None  # the answer: none, light, heavy
    other: dict[str, str] = field(default_factory=dict)  # {house, car, solar: light or heavy}
    notes: str | None = None
    hidden: bool = False  # deleted by the user: kept so that its source does not bring it back

    def __post_init__(self) -> None:
        other = self.other if isinstance(self.other, dict) else {}
        self.other = {k: v for k, v in other.items() if k in STORM_CHECKS and v in list(Damage)}


PHOTO_PARTS = {"start": 1, "mid": 11, "end": 21}  # first day of "early / mid / late" in a month
PHOTO_WINDOW_DAYS = 14


@dataclass(kw_only=True)
class PhotoPlan(_Record):
    """Pictures of the same zones and plants, period after period: "early May", or every N weeks."""

    id: str = field(default_factory=new_id)
    zone_ids: list[str] = field(default_factory=list)
    planting_ids: list[str] = field(default_factory=list)
    periods: list[dict[str, Any]] = field(default_factory=list)  # [{"month": 5, "part": "start"}]
    every_weeks: int | None = None
    start_on: str | None = None  # first day of the first window, with every_weeks
    # The order of the round: "manual" (``order``: the ids as the user arranged them) or "zone"
    # (each zone followed by the plants inside it).
    sort: str = "manual"
    order: list[str] = field(default_factory=list)
    # First day of the last period that opened a task: a done task deleted (HA to-do "clear completed")
    # does not come back.
    last_window: str | None = None

    def windows(self, year: int) -> list[tuple[date, date]]:
        """The periods of a year (and those of the year before that end in it), sorted."""
        out = []
        if self.every_weeks:
            step = timedelta(weeks=self.every_weeks)
            length = timedelta(days=min(PHOTO_WINDOW_DAYS, max(3, self.every_weeks * 7 // 2)) - 1)
            day = date.fromisoformat(self.start_on) if self.start_on else date(year, 1, 1)
            while day.year <= year:
                if (day + length).year >= year:
                    out.append((day, day + length))
                day += step
            return out
        for y in (year - 1, year):
            for period in self.periods:
                start = date(y, int(period["month"]), PHOTO_PARTS.get(period.get("part"), 1))
                end = start + timedelta(days=PHOTO_WINDOW_DAYS - 1)
                if year in (start.year, end.year):
                    out.append((start, end))
        return sorted(set(out))

    def window_at(self, today: date) -> tuple[date, date] | None:
        return next((w for w in self.windows(today.year) if w[0] <= today <= w[1]), None)

    def next_window(self, today: date) -> tuple[date, date] | None:
        later = [w for y in (today.year, today.year + 1) for w in self.windows(y) if w[0] > today]
        return min(later) if later else None


MAP_LAYER_TYPES = ("xyz", "wms")
# Built-in backgrounds; the user's own are "layer:<id>" (from the internet) or "image:<id>" (aerial photo).
BASE_BACKGROUNDS = ("satellite", "streets", "none")
MAX_MAP_LAYERS = 12


def clean_map_layers(raw: Any) -> list[dict[str, Any]]:
    """Map backgrounds from the internet: an XYZ/WMTS template or a WMS service, with its native zoom."""
    out: list[dict[str, Any]] = []
    for item in raw if isinstance(raw, list) else []:
        if not isinstance(item, dict):
            continue
        url, kind = str(item.get("url") or "").strip(), item.get("type")
        if kind not in MAP_LAYER_TYPES or not url.startswith(("https://", "http://")):
            continue
        try:
            zoom = int(item.get("max_zoom") or 19)
        except (TypeError, ValueError):
            zoom = 19
        layer = {
            "id": str(item.get("id") or new_id()),
            "name": str(item.get("name") or url)[:60],
            "type": kind,
            "url": url[:500],
            "max_zoom": min(max(zoom, 1), 23),
        }
        if kind == "wms":
            layer["layers"] = str(item.get("layers") or "")[:200]
        if item.get("attribution"):
            layer["attribution"] = str(item["attribution"])[:200]
        out.append(layer)
    return out[:MAX_MAP_LAYERS]


def clean_corners(raw: Any) -> list[list[float]]:
    """Where an aerial photo lies: [lon, lat] of its top-left, top-right and bottom-left corners."""
    try:
        corners = [[float(p[0]), float(p[1])] for p in raw]
    except (TypeError, ValueError, IndexError, KeyError):
        return []
    if len(corners) != 3 or any(not (-180 <= lon <= 180 and -90 <= lat <= 90) for lon, lat in corners):
        return []
    return corners


@dataclass(kw_only=True)
class MapImage(_Record):
    """An aerial photo under the map (a downloaded orthophoto or a drone photo), in the media folder."""

    name: str
    file: str
    id: str = field(default_factory=new_id)
    corners: list[list[float]] = field(default_factory=list)  # top-left, top-right, bottom-left [lon, lat]
    taken_on: str | None = None
    source: str | None = None  # where it came from ("AGEA 2024", "drone")
    opacity: float = 1.0
    width: int | None = None
    height: int | None = None

    def __post_init__(self) -> None:
        self.corners = clean_corners(self.corners)
        self.opacity = min(max(float(self.opacity or 1.0), 0.2), 1.0)


_COLLECTIONS: dict[str, type[_Record]] = {
    "zones": Zone,
    "taxa": Taxon,
    "plantings": Planting,
    "expenses": Expense,
    "tools": Tool,
    "photos": Photo,
    "events": Event,
    "tasks": Task,
    "seeds": SeedLot,
    "crops": CropProfile,
    "photo_plans": PhotoPlan,
    "fish_species": FishSpecies,
    "fish_lots": FishLot,
    "supplies": SupplyLot,
    "products": Product,
    "map_images": MapImage,
    "animal_cards": AnimalCard,
    "storms": Storm,
    "projects": Project,
}


@dataclass
class HomesteadData:
    zones: dict[str, Zone] = field(default_factory=dict)
    taxa: dict[str, Taxon] = field(default_factory=dict)
    plantings: dict[str, Planting] = field(default_factory=dict)
    expenses: dict[str, Expense] = field(default_factory=dict)
    tools: dict[str, Tool] = field(default_factory=dict)
    photos: dict[str, Photo] = field(default_factory=dict)
    events: dict[str, Event] = field(default_factory=dict)
    tasks: dict[str, Task] = field(default_factory=dict)
    seeds: dict[str, SeedLot] = field(default_factory=dict)
    crops: dict[str, CropProfile] = field(default_factory=dict)
    photo_plans: dict[str, PhotoPlan] = field(default_factory=dict)
    fish_species: dict[str, FishSpecies] = field(default_factory=dict)
    fish_lots: dict[str, FishLot] = field(default_factory=dict)
    supplies: dict[str, SupplyLot] = field(default_factory=dict)
    products: dict[str, Product] = field(default_factory=dict)
    map_images: dict[str, MapImage] = field(default_factory=dict)
    animal_cards: dict[str, AnimalCard] = field(default_factory=dict)
    storms: dict[str, Storm] = field(default_factory=dict)
    projects: dict[str, Project] = field(default_factory=dict)
    # Choices for the whole house: {"modules": [...]} (absent = every module on)
    settings: dict[str, Any] = field(default_factory=dict)

    @classmethod
    def from_dict(cls, raw: dict[str, Any]) -> HomesteadData:
        data = cls()
        for name, record_cls in _COLLECTIONS.items():
            target = getattr(data, name)
            for item in raw.get(name, []):
                record = record_cls.from_dict(item)
                target[record.id] = record  # type: ignore[attr-defined]
        data.settings = clean_settings(raw.get("settings"))
        return data

    def to_dict(self) -> dict[str, Any]:
        out: dict[str, Any] = {
            name: [r.to_dict() for r in getattr(self, name).values()] for name in _COLLECTIONS
        }
        out["settings"] = dict(self.settings)
        return out

    def zone_descendants(self, zone_id: str) -> set[str]:
        children = {z.id for z in self.zones.values() if z.parent_id == zone_id}
        for child in list(children):
            children |= self.zone_descendants(child)
        return children

    def find_taxon(
        self, gbif_key: int | None, wikidata_id: str | None, scientific_name: str | None
    ) -> Taxon | None:
        for taxon in self.taxa.values():
            if (gbif_key and taxon.gbif_key == gbif_key) or (
                wikidata_id and taxon.wikidata_id == wikidata_id
            ):
                return taxon
        name = (scientific_name or "").lower()
        return next((t for t in self.taxa.values() if name and t.scientific_name.lower() == name), None)

    def active_plantings(self) -> list[Planting]:
        return [p for p in self.plantings.values() if p.status == PlantingStatus.ACTIVE]

    def growing_plantings(self, today: date) -> list[Planting]:
        """Active plantings already in the ground: not the ones planned for later."""
        return [p for p in self.active_plantings() if not is_planned(p, today)]

    def expenses_total(self, year: int) -> float:
        return round(
            sum(
                e.amount
                for e in self.expenses.values()
                if not e.income and e.spent_on.startswith(f"{year:04d}-")
            ),
            2,
        )

    def tools_needing_service(self, today: date) -> list[Tool]:
        return [
            t
            for t in self.tools.values()
            if t.status != ToolStatus.OK
            or (t.next_service_on is not None and date.fromisoformat(t.next_service_on) <= today)
        ]


# Parts of the garden a household may not have: switched off, they leave the zone and event menus.
MODULES = ("coop", "bees", "water", "woodland", "indoor", "compost")
# Which months the crops use (crops.CHOICES): absent = "auto", not chosen yet.
CROP_CALENDARS = ("auto", "reference", "computed")


def clean_settings(raw: Any) -> dict[str, Any]:
    """Only known settings: the modules switched on (a list; absent = all of them) and the crop calendar
    chosen by the user (absent = automatic, and the panel asks once)."""
    out: dict[str, Any] = {}
    if isinstance(raw, dict) and isinstance(raw.get("modules"), list):
        out["modules"] = [m for m in MODULES if m in raw["modules"]]
    if isinstance(raw, dict) and raw.get("crop_calendar") in CROP_CALENDARS:
        out["crop_calendar"] = raw["crop_calendar"]
    # Garden projects: an extra page, off until switched on.
    if isinstance(raw, dict) and isinstance(raw.get("projects"), bool):
        out["projects"] = raw["projects"]
    # The Sunday summary: absent = not asked yet (the Diary offers it once), then yes or no.
    if isinstance(raw, dict) and isinstance(raw.get("weekly_summary"), bool):
        out["weekly_summary"] = raw["weekly_summary"]
    if isinstance(raw, dict) and raw.get("map_layers"):
        out["map_layers"] = clean_map_layers(raw["map_layers"])
    background = raw.get("map_background") if isinstance(raw, dict) else None
    if isinstance(background, str) and (
        background in BASE_BACKGROUNDS or background.startswith(("layer:", "image:"))
    ):
        out["map_background"] = background[:80]
    # After a storm: what else to check (absent = nothing), the notification, the gust that asks about damage.
    if isinstance(raw, dict) and isinstance(raw.get("storm_checks"), list):
        out["storm_checks"] = [c for c in STORM_CHECKS if c in raw["storm_checks"]]
    if isinstance(raw, dict) and isinstance(raw.get("storm_notify"), bool):
        out["storm_notify"] = raw["storm_notify"]  # absent = on
    gust = raw.get("storm_gust_kmh") if isinstance(raw, dict) else None
    if isinstance(gust, int | float) and not isinstance(gust, bool) and 30 <= gust <= 200:
        out["storm_gust_kmh"] = gust
    return out


def animals(data: HomesteadData, zone_id: str, until: str | None = None) -> dict[str, int]:
    """Animals in a yard or a fish tank, by kind: arrivals minus departures (up to a date, included)."""
    counts: dict[str, int] = {}
    for e in data.events.values():
        if e.zone_id != zone_id or (until and e.done_on > until) or not e.quantity:
            continue
        if e.kind in (EventKind.FLOCK_IN, EventKind.FLOCK_OUT):
            kind = e.animal or Animal.HENS
            counts[kind] = counts.get(kind, 0) + int(e.quantity) * (1 if e.kind == EventKind.FLOCK_IN else -1)
    return {kind: n for kind, n in counts.items() if n > 0}


def hens(data: HomesteadData, zone_id: str, until: str | None = None) -> int:
    """Hens in a yard (entries from before 0.22, without an animal, are hens)."""
    return animals(data, zone_id, until).get(Animal.HENS, 0)


def lot_counts(data: HomesteadData, zone_id: str | None = None, until: str | None = None) -> dict[str, int]:
    """Fish per lot (in one tank, or everywhere): arrivals minus departures with that ``lot_id``."""
    counts: dict[str, int] = {}
    for e in data.events.values():
        if (
            not e.lot_id
            or not e.quantity
            or (zone_id and e.zone_id != zone_id)
            or (until and e.done_on > until)
        ):
            continue
        if e.kind in (EventKind.FLOCK_IN, EventKind.FLOCK_OUT):
            sign = 1 if e.kind == EventKind.FLOCK_IN else -1
            counts[e.lot_id] = counts.get(e.lot_id, 0) + sign * int(e.quantity)
    return {lot: n for lot, n in counts.items() if n > 0}


def tank_species(data: HomesteadData, tank_id: str) -> list[FishSpecies]:
    """The species of the lots living in a tank now."""
    out: dict[str, FishSpecies] = {}
    for lot_id in lot_counts(data, tank_id):
        lot = data.fish_lots.get(lot_id)
        species = lot and data.fish_species.get(lot.species_id or "")
        if species:
            out[species.id] = species
    return list(out.values())


def _overlap(ranges: list[list[float | None]]) -> list[float | None] | None:
    """The common part of several ranges (None = no limit on that side); None when they do not meet."""
    lows = [r[0] for r in ranges if r[0] is not None]
    highs = [r[1] for r in ranges if r[1] is not None]
    low, high = (max(lows) if lows else None), (min(highs) if highs else None)
    if low is not None and high is not None and low > high:
        return None
    return [low, high]


def tank_targets(data: HomesteadData, tank_id: str) -> dict[str, list[float | None]]:
    """What the tank's water should be: its own ranges, else the part all its species accept."""
    zone = data.zones.get(tank_id)
    out = dict(zone.water_targets) if zone else {}
    species = tank_species(data, tank_id)
    for key in WATER_READINGS:
        ranges = [s.targets[key] for s in species if key in s.targets]
        if key not in out and ranges and (common := _overlap(ranges)):
            out[key] = common
    return out


def tank_conflicts(data: HomesteadData, tank_id: str) -> list[str]:
    """Readings for which the species sharing a tank want ranges that do not meet."""
    species = tank_species(data, tank_id)
    return [
        key
        for key in WATER_READINGS
        if len(ranges := [s.targets[key] for s in species if key in s.targets]) > 1
        and _overlap(ranges) is None
    ]


def varroa_threshold(data: HomesteadData, zone_id: str | None, month: int) -> float:
    """Mites a day that call for a treatment: set on the hive or its apiary (by month if set), else 10."""
    seen: set[str] = set()
    while zone_id and zone_id not in seen and (zone := data.zones.get(zone_id)):
        if (value := zone.varroa_months.get(str(month))) is not None:
            return value
        if zone.varroa_threshold is not None:
            return zone.varroa_threshold
        seen.add(zone_id)
        zone_id = zone.parent_id
    return DEFAULT_VARROA_THRESHOLD


def compost_due(data: HomesteadData, today: date) -> list[tuple[Zone, int]]:
    """Compost bins not turned for at least COMPOST_TURN_DAYS days (since the last turn or harvest)."""
    out = []
    for zone in data.zones.values():
        if zone.kind != ZoneKind.COMPOST:
            continue
        last = max(
            (
                e.done_on
                for e in data.events.values()
                if e.zone_id == zone.id and e.kind in (EventKind.COMPOST_TURN, EventKind.COMPOST_HARVEST)
            ),
            default=None,
        )
        if last and (days := (today - date.fromisoformat(last)).days) >= COMPOST_TURN_DAYS:
            out.append((zone, days))
    return out


WINTER_MONTHS = (11, 12, 1, 2)
WINTER_FACTOR = 1.5
DEFAULT_MOISTURE_MIN = 20.0


def zone_kind(data: HomesteadData, zone_id: str | None) -> str | None:
    """Kind of a zone or, if it has none, of the closest parent that has one."""
    seen: set[str] = set()
    while zone_id and zone_id not in seen and (zone := data.zones.get(zone_id)):
        if zone.kind:
            return zone.kind
        seen.add(zone_id)
        zone_id = zone.parent_id
    return None


SOIL_SENSOR_FIELDS = {
    "moisture": "soil_moisture_entity",
    "temperature": "soil_temperature_entity",
    "ec": "soil_ec_entity",
}


def zone_soil_sensors(data: HomesteadData, zone_id: str | None) -> dict[str, list[str]]:
    """Soil sensors of a zone, each kind from the closest zone (itself, then its parents) that has it."""
    found: dict[str, list[str]] = {}
    seen: set[str] = set()
    while zone_id and zone_id not in seen and (zone := data.zones.get(zone_id)):
        for name, attr in SOIL_SENSOR_FIELDS.items():
            if name not in found and getattr(zone, attr):
                found[name] = getattr(zone, attr)
        seen.add(zone_id)
        zone_id = zone.parent_id
    return found


def shelter_zone(data: HomesteadData, zone_id: str | None) -> Zone | None:
    """The zone that sets the microclimate: the zone itself or the closest parent with a shelter set."""
    seen: set[str] = set()
    while zone_id and zone_id not in seen and (zone := data.zones.get(zone_id)):
        if zone.shelter:
            return zone
        seen.add(zone_id)
        zone_id = zone.parent_id
    return None


def zone_shelter(data: HomesteadData, zone_id: str | None) -> str:
    zone = shelter_zone(data, zone_id)
    return zone.shelter if zone and zone.shelter else Shelter.OUTDOOR


def is_heated(data: HomesteadData, planting: Planting | None) -> bool:
    """A plant in a heated shelter: outdoor frost, heat and rain do not reach it."""
    return planting is not None and zone_shelter(data, planting.zone_id) == Shelter.HEATED


def is_covered(data: HomesteadData, zone_id: str | None) -> bool:
    """Under a cover (greenhouse, garage): rain does not water it."""
    return zone_shelter(data, zone_id) in (Shelter.UNHEATED, Shelter.HEATED)


def is_indoor(data: HomesteadData, planting: Planting | None) -> bool:
    return planting is not None and zone_kind(data, planting.zone_id) == ZoneKind.INDOOR


def watering_interval(planting: Planting, today: date) -> int | None:
    """Days between waterings: the plant's own, half as much again in winter."""
    if not planting.water_days:
        return None
    factor = WINTER_FACTOR if today.month in WINTER_MONTHS else 1
    return max(round(planting.water_days * factor), 1)


def watering_due(
    data: HomesteadData, today: date, moisture: dict[str, float] | None = None
) -> list[Planting]:
    """Houseplants to water today: dry soil by their sensor, else their interval since the last watering."""
    last: dict[str, str] = {}
    for e in data.events.values():
        if e.kind == EventKind.WATERING and e.planting_id and e.done_on > last.get(e.planting_id, ""):
            last[e.planting_id] = e.done_on
    due = []
    for p in data.active_plantings():
        if not is_indoor(data, p):
            continue
        reading = mean_reading(p.moisture_entity, moisture)
        if reading is not None:
            if reading < (p.moisture_min or DEFAULT_MOISTURE_MIN):
                due.append(p)
            continue
        if (interval := watering_interval(p, today)) is None:
            continue
        since = last.get(p.id) or p.planted_on
        if not since or (today - date.fromisoformat(since)).days >= interval:
            due.append(p)
    return sorted(due, key=lambda p: p.name)


# ---------------------------------------------------------------- growth stages

# Days from planting to full size when the planting does not say, by plant type.
DEFAULT_GROWTH_DAYS: dict[str, int] = {
    PlantType.VEGETABLE: 75,
    PlantType.HERB: 60,
    PlantType.FLOWER: 60,
    PlantType.HOUSEPLANT: 365,
    PlantType.VINE: 730,
    PlantType.SHRUB: 730,
    PlantType.FRUIT_TREE: 1460,
    PlantType.TREE: 3650,
}
FALLBACK_GROWTH_DAYS = 90


def is_planned(planting: Planting, today: date) -> bool:
    """Not in the ground yet: in the plan, to be sown or planted with no date, or with a date still
    to come. Plantings with no origin (older data) and existing ones count as there."""
    if planting.status == PlantingStatus.PLANNED:
        return True
    started = [d for d in (planting.sown_on, planting.planted_on) if d]
    if started:
        return min(started) > today.isoformat()
    return planting.origin in (PlantingOrigin.PLANTED, PlantingOrigin.SOWN)


def growth_start_stage(planting: Planting) -> int:
    """The stage a planting starts at: as set, else 1 from seed, 2 for a transplant, 10 if already there."""
    if planting.growth_start:
        return max(1, min(10, planting.growth_start))
    if planting.origin == PlantingOrigin.EXISTING:
        return 10
    if planting.origin == PlantingOrigin.SOWN and not planting.planted_on:
        return 1
    # planted, or sown and then transplanted
    return 2 if planting.planted_on or planting.origin == PlantingOrigin.PLANTED else 1


def growth_days(planting: Planting) -> int:
    return planting.growth_days or DEFAULT_GROWTH_DAYS.get(planting.plant_type or "", FALLBACK_GROWTH_DAYS)


def growth_stage(planting: Planting, today: date) -> float:
    """Growth stage 1-10 today (10 = full size), rounded to tenths."""
    start = growth_start_stage(planting)
    # stages per day; a planting that was already full grown and set back by hand grows like a seedling
    rate = (10 - start if start < 10 else 9) / max(1, growth_days(planting))
    if planting.growth_set is not None and planting.growth_set_on:
        stage, since = float(planting.growth_set), planting.growth_set_on
    else:
        stage, since = float(start), planting.planted_on or planting.sown_on
    if since:
        stage += rate * max(0, (today - date.fromisoformat(since[:10])).days)
    return round(max(1.0, min(10.0, stage)), 1)


# ---------------------------------------------------------------- plants of a group


def remove_plants(planting: Planting, count: int) -> list[list[float]] | None:
    """Take `count` plants out of a group that keeps going; their positions (the last ones) are returned.

    None when it is not a partial removal (a single plant, or the whole group): the planting ends."""
    if planting.kind != PlantingKind.GROUP or not 0 < count < planting.quantity:
        return None
    planting.quantity -= count
    extra = min(count, len(planting.positions) - planting.quantity)
    taken = planting.positions[-extra:] if extra > 0 else []
    if taken:
        planting.positions = planting.positions[:-extra]
    return [list(p) for p in taken]


def give_back_plants(planting: Planting, event: Event) -> None:
    """A partial removal deleted or changed: the plants and their positions come back."""
    if event.removed_positions is None:
        return
    planting.quantity += int(event.quantity or 0)
    planting.positions = clean_positions([*planting.positions, *event.removed_positions])


def clean_positions(value: Any) -> list[list[float]]:
    """[longitude, latitude] pairs only, rounded like the panel (1e-7)."""
    out = []
    for item in value if isinstance(value, list | tuple) else []:
        if (
            isinstance(item, list | tuple)
            and len(item) == 2
            and all(isinstance(v, int | float) and not isinstance(v, bool) for v in item)
            and -180 <= item[0] <= 180
            and -90 <= item[1] <= 90
        ):
            out.append([round(float(item[0]), 7), round(float(item[1]), 7)])
    return out


def _spots(planting: Planting) -> list[list[float]]:
    if planting.positions:
        return [list(p) for p in planting.positions]
    if planting.latitude is not None and planting.longitude is not None:
        return [[planting.longitude, planting.latitude]]
    return []


def merge_plantings(data: HomesteadData, target_id: str, other_ids: list[str]) -> Planting:
    """Plants split by mistake go back into one group: quantities add up, every plant keeps its place
    (positions), and the diary, photos, expenses, tasks and seeds of the others now point to the group."""
    target = data.plantings[target_id]
    others = [data.plantings[i] for i in dict.fromkeys(other_ids) if i != target_id and i in data.plantings]
    if not others:
        return target
    positions = _spots(target)
    quantity = target.quantity if target.kind == PlantingKind.GROUP else 1
    for other in others:
        positions += _spots(other)
        quantity += other.quantity if other.kind == PlantingKind.GROUP else 1
    gone = {o.id for o in others}
    for name in _COLLECTIONS:
        for record in getattr(data, name).values():
            for attr in ("planting_id", "from_planting_id"):
                if getattr(record, attr, None) in gone:
                    setattr(record, attr, target_id)
            for attr in ("planting_ids", "done_ids", "skipped_ids"):
                values = getattr(record, attr, None)
                if isinstance(values, list) and gone & set(values):
                    setattr(record, attr, list(dict.fromkeys(target_id if v in gone else v for v in values)))
    for other in others:
        del data.plantings[other.id]
    target.kind = PlantingKind.GROUP
    target.quantity = quantity
    target.positions = clean_positions(positions)
    target.row_to = None
    return target
