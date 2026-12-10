"""Crop profiles: what each crop needs, and the weeks that follow from it here (no HA dependency).

Design: ``docs/design/crop-calendars.md``. ``data/crops.json`` stores needs, not calendars: the cold a
crop survives, the soil its seed sprouts in, the heat that stops it, days to harvest, chill hours and bloom
warmth for fruit trees, and practice rules that do not come from temperature (summer pruning of cherries,
garlic planted in autumn). The weeks to sow, plant out, harvest, prune and feed are worked out from the
garden's own weather history (52 weekly normals, ``climate.weekly_normals``), so the same file is right in
Phoenix and in Milan.

``data/crops_temperate.json`` is the hand-made table for northern/central Italy. The user chooses which
months a garden uses (``CHOICES``): the reference table, the computed months, or automatic, where the
table wins when the garden's climate is close to the one it was made for (``near_reference``). Species the
computation cannot place (no needs data) keep the table's months, then CropGraph's frost windows. When the
needs are known but no period fits, the entry says so (``no_window``) instead of falling back. The
user's corrections (``CropProfile`` records) always win.
"""

from __future__ import annotations

import json
import math
import re
from datetime import date, timedelta
from pathlib import Path
from typing import Any

DEFAULTS_FILE = Path(__file__).parent / "data" / "crops.json"
REFERENCE_FILE = Path(__file__).parent / "data" / "crops_temperate.json"
# Without enough history: typical dates for the plains of northern Italy.
FALLBACK_FROST = {"last_spring": "04-10", "first_fall": "10-31"}
# The climate the reference table was made for, and how far a garden may be from it.
REFERENCE_SUMMER_MAX = 30.0  # mean max of the 4 hottest weeks, °C
REFERENCE_COLDEST_C = -8.0  # 1-in-10 coldest night of the Po plain, °C
NEAR_FROST_DAYS = 21
# Which months a garden uses: "auto" (the thresholds decide), "reference" (the temperate table) or
# "computed" (from the garden's own weather). The user's choice always wins.
CHOICES = ("auto", "reference", "computed")
NEAR_SUMMER_C = 3.0
# Chill counted from 10 weeks before the coldest week (about 1 November in the north).
CHILL_FROM_WEEKS = 10
CHILL_LOW, CHILL_HIGH = 0.0, 7.2
COLD_NIGHTS = 0.15  # share of the week counted as a cold night (the 1-in-10 low), see Climate.chill
ANNUAL_CATEGORIES = {"vegetable", "herb", "legume", "root", "flower", "grain"}
WEEKS = 52
# Woody habit by genus: CropGraph only says "fruit, perennial" for an apple, a raspberry and a vine.
GENUS_TYPES: dict[str, str] = {
    **dict.fromkeys(
        "malus pyrus prunus cydonia citrus fortunella ficus olea juglans castanea diospyros eriobotrya "
        "mespilus morus punica persea mangifera carya pistacia ziziphus annona feijoa acca sorbus".split(),
        "fruit_tree",
    ),
    **dict.fromkeys(
        "corylus rubus ribes vaccinium sambucus aronia hippophae elaeagnus rosa buxus hydrangea viburnum "
        "forsythia syringa philadelphus spiraea weigela berberis cotoneaster pyracantha photinia ligustrum "
        "pittosporum camellia rhododendron azalea hibiscus nerium myrtus laurus".split(),
        "shrub",
    ),
    **dict.fromkeys(
        "vitis actinidia passiflora wisteria hedera clematis jasminum trachelospermum lonicera "
        "parthenocissus bougainvillea humulus".split(),
        "vine",
    ),
    **dict.fromkeys(
        "quercus fagus acer pinus abies picea larix betula fraxinus tilia ulmus populus salix carpinus "
        "platanus cedrus cupressus magnolia robinia alnus aesculus celtis paulownia catalpa liquidambar "
        "ginkgo sequoia ostrya cercis albizia lagerstroemia".split(),
        "tree",
    ),
    # Ornamentals CropGraph files under fiber, herb or medicinal.
    **dict.fromkeys("tagetes zinnia calendula cosmos dahlia tulipa narcissus".split(), "flower"),
    # Herbaceous crops grown in the vegetable garden although CropGraph files them under fruit.
    **dict.fromkeys("fragaria rheum asparagus cynara cucumis citrullus physalis".split(), "vegetable"),
}
CATEGORY_TYPES = {
    "vegetable": "vegetable",
    "root": "vegetable",
    "legume": "vegetable",
    "grain": "vegetable",
    "sprout": "vegetable",
    "herb": "herb",
    "medicinal": "herb",
    "flower": "flower",
}
TRAITS = (
    "exposure",
    "hardiness_c",
    "sow_indoor",
    "sow_outdoor",
    "plant_out",
    "flowering",
    "harvest",
    "spacing_cm",
    "heat_max_c",
    "pruning",
    "fertilizing",
    "end",
)
CALENDAR = ("sow_indoor", "sow_outdoor", "plant_out", "flowering", "harvest", "pruning", "fertilizing", "end")
RANKS = {"var.", "var", "subsp.", "subsp", "convar.", "convar", "group", "f."}
# What the panel reads or shows; everything else (frost windows, practice rules, categories, weekly detail)
# stays on the server. ``estimated`` names the shown values that are estimates ("~" on the crop card).
PANEL_KEYS = (
    *CALENDAR,
    "species",
    "name_en",
    "plant_type",
    "family",
    "good",
    "bad",
    "group_names",
    "exposure",
    "spacing_cm",
    "hardiness_c",
    "heat_max_c",
    "min_soil_c",
    "soil_c",
    "warm",
    "days_to_harvest",
    "indoor_weeks",
    "feed_weeks",
    "calendar",
    "chill_short",
    "no_window",
)
ESTIMATED_AS = {
    "survives_c": "hardiness_c",
    "stalls_above_c": "heat_max_c",
    "sprouts_soil_c": "soil_c",
    "sprouts_soil_c[1]": "soil_max",
}


def load_crops() -> dict[str, dict[str, Any]]:
    """Blocking: the built-in table (needs per crop) keyed by normalized name, each with the months of the
    temperate reference table under ``temperate`` when it has them. Reference species the needs table
    lacks are added with their months only."""
    crops = json.loads(DEFAULTS_FILE.read_text(encoding="utf-8"))["crops"]
    reference = json.loads(REFERENCE_FILE.read_text(encoding="utf-8"))["crops"]
    for name, row in reference.items():
        key = normalize(name)
        months = {k: list(v) for k, v in row.items() if k in CALENDAR and v}
        if key in crops:
            crops[key] = {**crops[key], "temperate": months}
            continue
        crops[key] = {
            "species": name.replace("× ", ""),
            "survives_c": row.get("hardiness_c"),
            "exposure": row.get("exposure"),
            "spacing_cm": row.get("spacing_cm"),
            "temperate": months,
            "source": "temperate",
        }
    # A genus row ('Tagetes') gives its months to that genus's species without their own, and a species
    # row ('Brassica oleracea') to its crop groups (broccoli, cauliflower...).
    for parent in sorted((k for k in crops if "temperate" in crops[k]), key=lambda k: -len(k.split())):
        for key, crop in crops.items():
            if key.startswith(parent + " ") and "temperate" not in crop:
                crops[key] = {**crop, "temperate": crops[parent]["temperate"]}
    return crops


def normalize(name: str | None) -> str:
    """'Citrus x limon' → 'citrus limon'; 'Brassica oleracea var. italica' → 'brassica oleracea italica'."""
    words = re.sub(r"\s[x×]\s|×", " ", (name or "").lower()).replace("'", "").split()
    key = words[:2]
    rest = [w for w in words[2:] if w not in RANKS]
    if len(key) == 2 and rest and len(words) > 2 and (words[2] in RANKS or words[-1] == "group"):
        key.append(rest[0])
    return " ".join(key)


def lookup(
    name: str | None, table: dict[str, dict[str, Any]], hint: str | None = None
) -> dict[str, Any] | None:
    """The crop group named in ``hint`` (a planting's name or variety, e.g. 'Broccoli'), else the species,
    else a genus-level entry (e.g. 'Rosa' for 'Rosa canina')."""
    key = normalize(name)
    if not key:
        return None
    if key in table and len(key.split()) == 3:
        return table[key]
    species = " ".join(key.split()[:2])
    words = (hint or "").lower()
    if words:
        for other, entry in table.items():
            if other.startswith(species + " ") and any(
                re.search(rf"\b{re.escape(n)}\b", words) for n in entry.get("group_names") or []
            ):
                return entry
    return table.get(species) or table.get(species.split()[0])


def crop_traits(
    name: str | None, table: dict[str, dict[str, Any]], profiles: list[Any], hint: str | None = None
) -> dict[str, Any] | None:
    """The user's values for the species, else the built-in ones worked out for this garden."""
    key = normalize(name)
    species = " ".join(key.split()[:2])
    mine = next((p for p in profiles if normalize(p.species) in (key, species)), None) if key else None
    if mine is not None:
        return {trait: getattr(mine, trait, None) for trait in TRAITS}
    return lookup(name, table, hint)


def crop_hint(planting: Any) -> str:
    """The words that can name a crop group on a planting: its name and variety ('Broccoli 1', 'Romaine')."""
    return f"{getattr(planting, 'name', '') or ''} {getattr(planting, 'variety', '') or ''}".strip()


def plant_type(name: str | None, category: str | None = None) -> str | None:
    """Tree, fruit tree, shrub, vine from the genus; vegetable, herb, flower from the CropGraph category."""
    genus = normalize(name).split(" ")[0] if name else ""
    return GENUS_TYPES.get(genus) or CATEGORY_TYPES.get(category or "")


# --- Weeks and months --------------------------------------------------------------------------


def week_month(week: int) -> int:
    """Month of the middle of a week (0-based week of a non-leap year)."""
    return (date(2025, 1, 1) + timedelta(days=(week % WEEKS) * 7 + 3)).month


def to_months(weeks: set[int]) -> list[int]:
    return sorted({week_month(w) for w in weeks})


def _span(start: int, end: int) -> list[int]:
    """Weeks from ``start`` to ``end`` inclusive, across the new year."""
    return [w % WEEKS for w in range(start, end + 1)] if end >= start else []


class Climate:
    """The 52 weekly normals: mean max, mean min, and the coldest night of the week in 9 years out of 10."""

    def __init__(self, weeks: list[dict[str, Any]]) -> None:
        self.t_max = [w["t_max"] for w in weeks]
        self.t_min = [w["t_min"] for w in weeks]
        self.low = [w["low"] for w in weeks]
        self.mean = [(a + b) / 2 for a, b in zip(self.t_max, self.t_min, strict=True)]
        self.coldest = min(range(WEEKS), key=lambda w: self.mean[w])

    def alive(self, week: int, survives: float) -> bool:
        return self.low[week % WEEKS] > survives

    def soil(self, week: int) -> float:
        # Top soil follows the mean air temperature, a little warmer in the sun.
        return self.mean[week % WEEKS] + 1

    def chill(self, week: int) -> float:
        """Hours between 0 and 7.2 °C in a normal week. Each day is a sine between its min and the mean max.
        Nights vary, so a share of the week (``COLD_NIGHTS``) uses the 1-in-10 low instead of the mean min:
        in a mild winter the mean night alone gives almost no chill. Calibrated on a central Phoenix garden
        (10 years of its own weather: about 350 h a winter, extension figures 200-400) and Milan
        (well over 1000 h)."""
        week %= WEEKS
        mean_night = self._chill(self.t_min[week], self.t_max[week])
        return COLD_NIGHTS * self._chill(self.low[week], self.t_max[week]) + (1 - COLD_NIGHTS) * mean_night

    @staticmethod
    def _chill(low: float, high: float) -> float:
        if high <= low:
            return 168.0 if CHILL_LOW <= low <= CHILL_HIGH else 0.0

        def below(x: float) -> float:
            # Share of the day colder than x.
            ratio = (2 * x - low - high) / (high - low)
            return 0.0 if ratio <= -1 else 1.0 if ratio >= 1 else 1 - math.acos(ratio) / math.pi

        return 168.0 * (below(CHILL_HIGH) - below(CHILL_LOW))

    def chill_met(self, need: float) -> int | None:
        """Week (offset from the start of the chill season) when ``need`` chill hours are reached, or None
        if this garden's winter never gives them."""
        total = 0.0
        for step in range(30):
            total += self.chill(self.coldest - CHILL_FROM_WEEKS + step)
            if total >= need:
                return step
        return None

    def bloom(self, gdd: float, base: float = 4.5, chill: float | None = None) -> int | None:
        """First week whose warmth (degree days above ``base``) reaches ``gdd``: counted from the week the
        chill need is met (trees that need cold) or from the coldest week; None without enough chill."""
        if chill:
            met = self.chill_met(chill)
            if met is None:
                return None
            start = max(self.coldest - CHILL_FROM_WEEKS + met, self.coldest - 4)
        else:
            start = self.coldest
        total = 0.0
        for step in range(1, 40):
            week = start + step
            total += max(0.0, self.mean[week % WEEKS] - base) * 7
            if total >= gdd:
                return week % WEEKS
        return None

    def summer_max(self) -> float:
        """Mean max of the 4 hottest weeks in a row."""
        return max(sum(self.t_max[(w + i) % WEEKS] for i in range(4)) / 4 for w in range(WEEKS))


def _days(crop: dict[str, Any]) -> tuple[float, float, str] | None:
    info = crop.get("days_to_harvest")
    if not info or not info.get("days"):
        return None
    low, high = info["days"]
    return low, high, info.get("from") or "sow"


def _annual(crop: dict[str, Any], cl: Climate) -> dict[str, set[int]] | None:
    days = _days(crop)
    survives, stall = crop.get("survives_c"), crop.get("stalls_above_c")
    if days is None or survives is None or stall is None:
        return None
    early, late, counted_from = days
    mid = (early + late) / 2
    start = set(crop.get("start") or [])
    cool = crop.get("season") == "cool"
    fruiting = crop.get("fruiting", crop.get("season") == "warm" and crop.get("type") == "vegetable")
    set_weeks = 3 if fruiting else max(2, round(mid / 14)) if cool else 2
    soil_min, soil_max = crop.get("sprouts_soil_c") or [None, None]
    out: dict[str, set[int]] = {k: set() for k in CALENDAR}

    def grows(first: int, days_to: float) -> int | None:
        """First harvest week (earliest varieties) for a crop that starts in the ground on ``first``,
        or None if it dies of cold first or its first fruit (or head) meets the heat."""
        ready = first + max(1, round(days_to / 7))
        if not all(cl.alive(w, survives) for w in range(first, ready + 1)):
            return None
        if any(cl.t_max[w % WEEKS] > stall for w in range(ready - set_weeks + 1, ready + 1)):
            return None
        return ready

    def harvest(ready: int) -> list[int]:
        weeks = []
        span = round((late - early) / 7) + max(1, crop.get("harvest_weeks") or 3)
        for w in range(ready, ready + span):
            # Cool crops bolt or turn bitter once the heat passes their limit.
            if not cl.alive(w, survives) or (cool and cl.t_max[w % WEEKS] > stall):
                break
            weeks.append(w % WEEKS)
        return weeks

    # A start is only worth it if the plant can be picked for a while before cold or heat ends it.
    min_picking = min(4, max(2, (crop.get("harvest_weeks") or 3) // 2))

    def add(kind: str, week: int, ready: int) -> bool:
        picked = harvest(ready)
        if len(picked) < min_picking:
            return False
        out[kind].add(week % WEEKS)
        out["harvest"].update(picked)
        if fruiting:
            out["flowering"].update(w % WEEKS for w in range(ready - set_weeks, ready))
        if crop.get("life") == "annual" or crop.get("grown_as") == "annual":
            out["end"].add((picked[-1] + 1) % WEEKS)
        return True

    lead = crop.get("indoor_weeks") or [4, 6]
    for week in range(WEEKS):
        if "direct" in start and soil_min is not None and soil_min <= cl.soil(week) <= (soil_max or 99):
            to = early if counted_from == "sow" else early + 21
            if (ready := grows(week, to)) is not None:
                add("sow_outdoor", week, ready)
        # Transplants go in when it is not too hot for them to settle.
        settle = min(stall + 8, 35) if cool else stall + 6
        if start & {"transplant", "indoor"} and cl.t_max[week] <= settle:
            to = early if counted_from == "plant_out" else max(14, early - 21)
            if (ready := grows(week, to)) is not None:
                if add("plant_out", week, ready) and "indoor" in start:
                    out["sow_indoor"].update(w % WEEKS for w in range(week - lead[1], week - lead[0] + 1))
    out["end"] -= out["harvest"]
    return out if out["plant_out"] or out["sow_outdoor"] else None


def _overwinter(crop: dict[str, Any], cl: Climate) -> dict[str, set[int]] | None:
    """Crops that spend the winter in the ground and ripen as it warms (garlic, onion): planted a set
    number of weeks before or after the coldest week, harvested when the mean temperature reaches
    ``ripe_mean_c``. Their calendar follows the seasons, not days to harvest (bulbs form with the warmth
    and the longer days of late spring), so it cannot run all year."""
    rule = crop["overwinter"]
    survives = crop.get("survives_c", -10)
    soil_min, soil_max = crop.get("sprouts_soil_c") or [None, None]
    cold = rule.get("cold_after_mean_c")
    ripe = next(
        (cl.coldest + s for s in range(1, 40) if cl.mean[(cl.coldest + s) % WEEKS] >= rule["ripe_mean_c"]),
        None,
    )
    if ripe is None:
        return None
    out: dict[str, set[int]] = {k: set() for k in CALENDAR}
    for kind in ("sow_outdoor", "plant_out"):
        for low, high in rule.get(kind) or []:
            # Set out at least 6 weeks before the warmth that ripens them (later, the bulbs stay small).
            for step in range(low, min(high, ripe - cl.coldest - 6) + 1):
                week = (cl.coldest + step) % WEEKS
                # It must survive every night until it ripens; roots need ground that is not frozen.
                if not all(cl.alive(w, survives) for w in range(cl.coldest + step, ripe + 1)):
                    continue
                if kind == "plant_out" and cl.mean[week] < 5:
                    continue
                if cold is not None and step > 0 and cl.mean[week] >= cold:
                    continue
                if (
                    kind == "sow_outdoor"
                    and soil_min is not None
                    and not soil_min <= cl.soil(week) <= (soil_max or 99)
                ):
                    continue
                out[kind].add(week)
    if not out["sow_outdoor"] and not out["plant_out"]:
        return None
    lead = crop.get("indoor_weeks")
    if lead and "indoor" in (crop.get("start") or []):
        # Raised indoors in winter for the end-of-winter planting; autumn plants come from outdoor sowings.
        for week in out["plant_out"]:
            if 0 < (week - cl.coldest) % WEEKS < 26:
                out["sow_indoor"].update(w % WEEKS for w in range(week - lead[1], week - lead[0] + 1))
    picked = _span(ripe, ripe + max(1, crop.get("harvest_weeks") or 4) - 1)
    out["harvest"].update(picked)
    out["end"].add((picked[-1] + 1) % WEEKS)
    return out


def _prune_rule(crop: dict[str, Any]) -> str | None:
    return ((crop.get("care") or {}).get("prune") or {}).get("when")


def _pruning(
    rule: str | None, cl: Climate, bloom: int | None = None, picked_end: int | None = None
) -> set[int]:
    """Pruning weeks by practice rule. ``dormant`` (default): the cold weeks before bud break;
    ``late_winter`` (peach): the end of the cold season, just before bloom; ``winter`` (grapevine): the
    coldest weeks; ``after_frost`` (olive): spring, once frosts are over; ``after_harvest`` (cherry,
    apricot: summer pruning against gummosis and silver leaf, and evergreen citrus)."""
    limit = (bloom - 1) if bloom is not None else cl.coldest + 12
    if limit < cl.coldest:
        limit += WEEKS
    if rule == "after_harvest" and picked_end is not None:
        return set(_span(picked_end + 1, picked_end + 7))
    if rule == "late_winter":
        weeks = {w for w in _span(cl.coldest + 3, min(cl.coldest + 10, limit)) if cl.mean[w] < 15}
        if weeks:
            return weeks
    if rule == "winter":
        weeks = {w for w in _span(cl.coldest, cl.coldest + 6) if cl.mean[w] < 15}
        if weeks:
            return weeks
    if rule == "after_frost":
        free = next((cl.coldest + s for s in range(20) if cl.low[(cl.coldest + s) % WEEKS] > -2), None)
        if free is not None:
            return set(_span(free, free + 5))
    weeks = {w for w in _span(cl.coldest - 6, limit - 1) if cl.mean[w] < 15}
    return weeks or set(_span(cl.coldest - 2, cl.coldest + 2))


def _blooming(crop: dict[str, Any], cl: Climate) -> dict[str, Any] | None:
    """Fruit trees and other perennials that flower after the cold: bloom, harvest, pruning, feeding.

    Trees that need winter cold (``chill_hours``: the lowest-chill varieties) count bloom warmth from the
    week their chill is met; a garden whose winter never gives it gets no bloom or harvest (it can still be
    planted and pruned, but will not fruit)."""
    chill = (crop.get("chill_hours") or [None])[0]
    bloom = cl.bloom(crop["bloom_gdd"], crop.get("bloom_base_c", 4.5), chill)
    out: dict[str, Any] = {k: set() for k in CALENDAR}
    survives = crop.get("survives_c", -10)
    rule = _prune_rule(crop)
    tree = crop.get("type") == "fruit_tree"
    if bloom is None:
        if not chill or cl.chill_met(chill) is not None:
            return None
        out["chill_short"] = True
        out["pruning"].update(_pruning(rule, cl))
        out["plant_out"].update(w for w in _span(cl.coldest - 4, cl.coldest + 4) if cl.alive(w, survives))
        return out
    out["flowering"].update(_span(bloom - 1, bloom + 1))
    low, high = crop.get("bloom_to_harvest") or [60, 90]
    first, last = bloom + round(low / 7), bloom + round(high / 7)
    stall = crop.get("stalls_above_c")
    picked = list(_span(first, max(last, first + (crop.get("harvest_weeks") or 3) - 1)))
    if stall is not None:
        picked = [w for w in picked if cl.t_max[w] <= stall + 3]
    out["harvest"].update(picked)
    end = max(first, last)
    evergreen = crop.get("evergreen")
    if tree and not evergreen:
        out["pruning"].update(_pruning(rule, cl, bloom, end))
        dormant = [w for w in _span(cl.coldest - 6, bloom - 2) if cl.mean[w] < 15]
        out["plant_out"].update(
            w for w in (dormant or _span(cl.coldest - 4, cl.coldest + 4)) if cl.alive(w, survives)
        )
        out["fertilizing"].update({(bloom - 1) % WEEKS, (end + 1) % WEEKS})
    elif tree:
        out["pruning"].update(_pruning(rule or "after_harvest", cl, bloom, end))
        out["fertilizing"].update({bloom % WEEKS, (bloom + 12) % WEEKS, (bloom + 28) % WEEKS})
        out["plant_out"].update(
            w for w in range(WEEKS) if cl.alive(w, survives + 2) and cl.t_max[w] <= 35 and cl.mean[w] >= 15
        )
    else:
        if crop.get("type") in ("vine", "shrub"):
            out["pruning"].update(_pruning(rule, cl, bloom, end))
        out["plant_out"].update(_mild(crop, cl))
        out["fertilizing"].add((bloom - 1) % WEEKS)
    damaged = crop.get("bloom_damaged_below_c")
    out["bloom_frost_risk"] = damaged is not None and any(cl.low[w] <= damaged for w in out["flowering"])
    return out


def _mild(crop: dict[str, Any], cl: Climate) -> set[int]:
    """Weeks to plant a perennial out: not frozen, not hot."""
    survives = crop.get("survives_c")
    return {
        w
        for w in range(WEEKS)
        if (survives is None or cl.alive(w, survives)) and cl.t_max[w] <= 32 and cl.mean[w] >= 7
    }


def _perennial(crop: dict[str, Any], cl: Climate) -> dict[str, Any] | None:
    kind = crop.get("type")
    out: dict[str, Any] = {k: set() for k in CALENDAR}
    if kind in ("tree", "shrub", "vine", "fruit_tree"):
        survives = crop.get("survives_c", -10)
        dormant = {
            w for w in _span(cl.coldest - 6, cl.coldest + 6) if cl.mean[w] < 15 and cl.alive(w, survives)
        }
        out["plant_out"].update(dormant)
        if kind in ("shrub", "vine", "fruit_tree"):
            rule = _prune_rule(crop)
            if rule in (None, "dormant"):
                out["pruning"].update(w for w in _span(cl.coldest - 3, cl.coldest + 3) if cl.mean[w] < 15)
            else:
                out["pruning"].update(_pruning(rule, cl))
    elif "estimated" not in crop or "survives_c" not in crop.get("estimated", []):
        out["plant_out"].update(_mild(crop, cl))
        if kind == "herb":
            out["harvest"].update(w for w in range(WEEKS) if cl.mean[w] >= 10 and cl.t_max[w] <= 38)
    return out if out["plant_out"] else None


def _computable(crop: dict[str, Any]) -> bool:
    """Does the crop carry enough needs for the computation to say "nothing fits"? Estimated limits
    (``estimated``) are good enough to place a crop, not to rule it out."""
    guessed = set(crop.get("estimated") or [])
    if crop.get("bloom_gdd") or crop.get("overwinter"):
        return True
    if crop.get("life") == "perennial" and crop.get("grown_as") != "annual":
        return False  # woody or perennial without bloom data: too little to say "nothing fits"
    if guessed & {"survives_c", "stalls_above_c"}:
        return False
    return _days(crop) is not None and None not in (crop.get("survives_c"), crop.get("stalls_above_c"))


def _why_none(crop: dict[str, Any], cl: Climate) -> list[str]:
    """Why no period fits: ``frost`` (winter nights kill it), ``heat`` (summer stops it), ``short`` (the
    mild season between them is too short), ``cool`` (never warm enough to bloom)."""
    reasons = []
    survives, stall = crop.get("survives_c"), crop.get("stalls_above_c")
    if survives is not None and min(cl.low) <= survives:
        reasons.append("frost")
    if stall is not None and max(cl.t_max) > stall:
        reasons.append("heat")
    if crop.get("bloom_gdd") and not reasons:
        reasons.append("cool")
    return reasons or ["short"]


def climate_traits(crop: dict[str, Any], weeks: list[dict[str, Any]] | None) -> dict[str, Any] | None:
    """Weeks and months for this garden from its weekly normals; None when crop or climate lacks data.

    When the crop's needs are known but no period fits this climate, ``{"no_window": [reasons]}``."""
    if not weeks or len(weeks) != WEEKS:
        return None
    cl = Climate(weeks)
    if crop.get("bloom_gdd"):
        found = _blooming(crop, cl)
    elif crop.get("overwinter"):
        found = _overwinter(crop, cl)
    elif crop.get("life") == "perennial" and crop.get("grown_as") != "annual":
        found = _perennial(crop, cl)
    else:
        found = _annual(crop, cl)
    if not found:
        return {"no_window": _why_none(crop, cl), "calendar": "none"} if _computable(crop) else None
    if crop.get("type") == "flower" and found.get("harvest"):
        # A flower's "harvest" is its flowering season.
        found["flowering"] = set(found["flowering"]) | set(found.pop("harvest"))
    short = found.pop("chill_short", None)
    risk = found.pop("bloom_frost_risk", None)
    out: dict[str, Any] = {k: to_months(v) for k, v in found.items() if v}
    out["weeks"] = {k: sorted(w + 1 for w in v) for k, v in found.items() if v}
    if risk:
        out["bloom_frost_risk"] = True
    if short:
        out["chill_short"] = True
    out["calendar"] = "climate"
    return out


# --- Fallback: CropGraph's frost-anchored windows ----------------------------------------------


def _months(start: date, end: date) -> set[int]:
    months, day = set(), start.replace(day=1)
    while day <= end and len(months) < 12:
        months.add(day.month)
        day = (day + timedelta(days=32)).replace(day=1)
    return months


def frost_traits(
    crop: dict[str, Any], frost: dict[str, str | None] | None, weeks: list | None = None
) -> dict[str, Any]:
    """Months from frost-anchored windows: sowing indoors/outdoors, planting out, harvest (annuals).

    With weekly normals, weeks hotter than 35 °C are left out of planting out (CropGraph knows no heat).
    """
    frost = {**FALLBACK_FROST, **{k: v for k, v in (frost or {}).items() if v}}
    year = 2025
    anchors = {
        "s": date.fromisoformat(f"{year}-{frost['last_spring']}"),
        "f": date.fromisoformat(f"{year}-{frost['first_fall']}"),
    }
    keys = {"i": "sow_indoor", "s": "sow_outdoor", "t": "plant_out"}
    months: dict[str, set[int]] = {key: set() for key in keys.values()}
    harvest: set[int] = set()
    annual = crop.get("life") != "perennial" and crop.get("season") in ("warm", "cool")
    info = crop.get("days_to_harvest") or {}
    days = info.get("days")
    for action, anchor, start, end in crop.get("frost_windows") or []:
        first = anchors[anchor] + timedelta(days=start)
        last = anchors[anchor] + timedelta(days=end)
        got = _months(first, last)
        if weeks and action == "t":
            hot = {week_month(i) for i, w in enumerate(weeks) if w["t_max"] > 35}
            got -= hot
        months[keys[action]] |= got
        if annual and days and action in ("s", "t"):
            ripe_from, ripe_to = first + timedelta(days=days[0]), last + timedelta(days=days[1])
            # Warm crops die at the first frost; cool ones last a few weeks longer.
            limit = anchors["f"] + timedelta(days=0 if crop.get("season") == "warm" else 30)
            if ripe_from <= limit:
                harvest |= _months(ripe_from, min(ripe_to, limit))
    out: dict[str, Any] = {key: sorted(value) for key, value in months.items() if value}
    if harvest:
        out["harvest"] = sorted(harvest)
    if out:
        out["calendar"] = "frost"
    return out


def climate_frost(weeks: list[dict[str, Any]] | None) -> dict[str, str | None] | None:
    """Last spring and first fall frost from the weekly normals (nights ≤ 0 °C one year in ten).

    A frost-free garden anchors both on its coldest week, which keeps CropGraph's windows in the cool season.
    """
    if not weeks or len(weeks) != WEEKS:
        return None
    cl = Climate(weeks)
    frosty = [w for w in range(WEEKS) if cl.low[w] <= 0]

    def day(week: int) -> str:
        return (date(2025, 1, 1) + timedelta(days=(week % WEEKS) * 7 + 3)).strftime("%m-%d")

    if not frosty:
        return {"last_spring": day(cl.coldest), "first_fall": day(cl.coldest)}
    spring = [w for w in frosty if w < 26]
    fall = [w for w in frosty if w >= 26]
    return {
        "last_spring": day(max(spring)) if spring else day(cl.coldest),
        "first_fall": day(min(fall)) if fall else day(cl.coldest),
    }


# --- The table the panel and the alerts read ---------------------------------------------------


def _end_month(months: list[int]) -> int | None:
    """End of a season that may cross the new year (e.g. 9-12 then 1-3 → 3)."""
    if not months:
        return None
    ordered = sorted(months)
    gaps = [b - a for a, b in zip(ordered, ordered[1:], strict=False)]
    if gaps and max(gaps) > 1:
        return ordered[gaps.index(max(gaps))]
    return ordered[-1]


def _day_of_year(mmdd: str) -> int:
    return date.fromisoformat(f"2025-{mmdd}").timetuple().tm_yday


def near_reference(weeks: list[dict[str, Any]] | None, frost: dict[str, str | None] | None) -> bool:
    """Is this garden close to the climate the temperate table was made for (northern/central Italy)?

    Last spring frost within ``NEAR_FROST_DAYS`` of 10 April and the summer mean max within
    ``NEAR_SUMMER_C`` of 30 °C. Without history only the frost date (if known) is checked: the table is
    then the best guess, as it was before the climate calendars."""
    frost = frost or climate_frost(weeks)
    spring = (frost or {}).get("last_spring")
    if spring:
        frost_free = weeks is not None and (frost or {}).get("first_fall") == spring
        if (
            frost_free
            or abs(_day_of_year(spring) - _day_of_year(FALLBACK_FROST["last_spring"])) > NEAR_FROST_DAYS
        ):
            return False
    if weeks and len(weeks) == WEEKS:
        return abs(Climate(weeks).summer_max() - REFERENCE_SUMMER_MAX) <= NEAR_SUMMER_C
    return True


def uses_table(
    choice: str | None, weeks: list[dict[str, Any]] | None, frost: dict[str, str | None] | None
) -> bool:
    """Does this garden take the reference table's months? The user's choice, else the thresholds."""
    if choice == "reference":
        return True
    if choice == "computed" and weeks and len(weeks) == WEEKS:
        return False
    return near_reference(weeks, frost)


def entry_for_garden(
    crop: dict[str, Any],
    weeks: list[dict[str, Any]] | None,
    frost: dict[str, str | None] | None,
    near: bool | None = None,
) -> dict[str, Any]:
    """One crop as the alerts read it: its needs, plus months (and weeks) for this garden.

    ``near`` (the reference table's months win): from ``uses_table`` when not given. Otherwise the months
    worked out from the weekly normals; when the needs are known but nothing fits, ``no_window`` with the
    reasons and no months. Only crops without needs data fall back to the table, then to CropGraph's
    frost windows."""
    if near is None:
        near = near_reference(weeks, frost)
    out = {k: v for k, v in crop.items() if k != "temperate"}
    out["name_en"] = crop.get("name")
    if crop.get("type"):
        out["plant_type"] = crop["type"]
    if crop.get("survives_c") is not None:
        out["hardiness_c"] = crop["survives_c"]
    if crop.get("season") == "cool" and crop.get("stalls_above_c") is not None:
        out["heat_max_c"] = crop["stalls_above_c"]
    if crop.get("season") == "warm":
        out["warm"] = True
    if crop.get("sprouts_soil_c"):
        out["min_soil_c"] = crop["sprouts_soil_c"][0]
    temperate = crop.get("temperate")
    found = None if near and temperate else climate_traits(crop, weeks)
    if found is None and temperate:
        found = {**temperate, "calendar": "temperate"}
    if found is None:
        found = frost_traits(crop, frost or climate_frost(weeks), weeks)
        if out.get("warm") and "end" not in found and (last := _end_month(found.get("harvest") or [])):
            found["end"] = [last % 12 + 1]
    out.update(found)
    return out


def full_table(
    crops: dict[str, dict[str, Any]],
    weeks: list[dict[str, Any]] | None,
    frost: dict | None = None,
    choice: str | None = "auto",
) -> dict[str, dict[str, Any]]:
    """Every crop worked out for this garden, keyed like ``normalize``."""
    near = uses_table(choice, weeks, frost)
    return {key: entry_for_garden(crop, weeks, frost, near) for key, crop in crops.items()}


def panel_entry(entry: dict[str, Any], key: str | None = None) -> dict[str, Any]:
    """Only what the panel reads or shows (``PANEL_KEYS``), with the needs worth showing on the crop card.

    ``species`` is left out when it is just the key written with a capital (the panel rebuilds it)."""
    care = (entry.get("care") or {}).get("fertilize") or {}
    extra = {
        "soil_c": entry.get("sprouts_soil_c"),
        "feed_weeks": care.get("every_weeks"),
        "days_to_harvest": entry.get("days_to_harvest")
        if (entry.get("days_to_harvest") or {}).get("days")
        else None,
    }
    out = {k: v for k, v in {**entry, **extra}.items() if k in PANEL_KEYS and v not in (None, [], {}, False)}
    if key and out.get("species", "").lower() == key:
        del out["species"]
    shown = {*out, "soil_max"} if "soil_c" in out else set(out)
    estimated = sorted(
        {ESTIMATED_AS[k] for k in entry.get("estimated") or [] if ESTIMATED_AS.get(k) in shown}
    )
    if estimated:
        out["estimated"] = estimated
    return out


def compare(
    weeks: list[dict[str, Any]] | None, frost: dict[str, str | None] | None, choice: str | None
) -> dict[str, Any]:
    """The garden's own figures next to the reference table's climate, and which way they point.

    ``garden``/``reference``: last spring frost (MM-DD, None = frost free), summer mean max (4 hottest
    weeks), coldest night 1 year in 10. ``suggested``: what "auto" picks; ``uses``: what the garden uses."""
    ready = bool(weeks) and len(weeks or []) == WEEKS
    garden: dict[str, Any] | None = None
    if ready:
        cl = Climate(weeks or [])
        frost = frost or climate_frost(weeks)
        frost_free = (frost or {}).get("first_fall") == (frost or {}).get("last_spring") and not any(
            low <= 0 for low in cl.low
        )
        garden = {
            "last_spring": None if frost_free else (frost or {}).get("last_spring"),
            "summer_max": round(cl.summer_max(), 1),
            "coldest": round(min(cl.low), 1),
        }
    suggested = "reference" if near_reference(weeks, frost) else "computed"
    return {
        "choice": choice if choice in CHOICES else "auto",
        "ready": ready,
        "garden": garden,
        "reference": {
            "last_spring": FALLBACK_FROST["last_spring"],
            "summer_max": REFERENCE_SUMMER_MAX,
            "coldest": REFERENCE_COLDEST_C,
        },
        "suggested": suggested,
        "uses": "reference" if uses_table(choice, weeks, frost) else "computed",
    }


def compute_for_panel(
    weeks: list[dict[str, Any]] | None, frost: dict[str, str | None] | None, choice: str | None
) -> dict[str, Any]:
    """Blocking (run it in the executor): the slim table for this garden and the comparison."""
    table = full_table(load_crops(), weeks, frost, choice)
    return {
        "crops": {key: panel_entry(entry, key) for key, entry in table.items()},
        "calendar": compare(weeks, frost, choice),
    }
