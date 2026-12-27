"""Water balance per zone and young trees to follow (pure: no Home Assistant).

Rain and reference evapotranspiration (ET₀, FAO) per day come from Open-Meteo: 1 mm = 1 l/m².
The deficit is what evaporated minus what fell and what was given (at most a week back). A watering whose
litres are known (a flow meter, or the valve's minutes at a known rate) takes off just that; one without a
figure counts as a full one, and the count starts again.
"""

from __future__ import annotations

from datetime import date, timedelta
from statistics import median
from typing import Any

from .models import (
    Event,
    HomesteadData,
    PlantType,
    WateringMode,
    Zone,
    ZoneKind,
    is_covered,
    mean_reading,
    zone_kind,
)

WINDOW_DAYS = 7
DEFICIT_WATER = 15.0  # mm: water today
DEFICIT_SOON = 8.0  # mm: soon
RAIN_COMING = 5.0  # mm in the next two days: wait for it
SOIL_DRY = 25.0  # % soil moisture: dry whatever the balance says
SOIL_WET = 35.0
RATE_RUNS = 5  # the last runs with a flow meter that tell the litres a minute
RATE_MINUTES = 2  # shorter runs say little
# Learning the percent from a soil moisture probe
LEARN_DAYS, LEARN_WINDOW = 14, 40  # length of the period compared
LEARN_FRESH = 7  # it ends in the last week
LEARN_SAME = 2.0  # % points: as wet at the end as at the start
LEARN_RUNS = 3  # waterings in it
LEARN_NEED = 30.0  # mm evaporated and not brought back by the rain
LEARN_STEP = 10  # a smaller difference is not worth a change
LITRES = {"l": 1.0, "ml": 0.001, "gal": 3.785411784}
YOUNG_DAYS = 730  # two years from planting out (or transplanting), not the age of the plant
YOUNG_DRY_DAYS = 10
YOUNG_RAIN = 10.0  # mm in a day that waters a young tree
YOUNG_MONTHS = range(4, 11)  # April to October
YOUNG_TYPES = {PlantType.FRUIT_TREE, PlantType.TREE, PlantType.SHRUB, PlantType.VINE}
SKIPPED_ZONES = {
    ZoneKind.INDOOR,
    ZoneKind.COMPOST,
    ZoneKind.COOP,
    ZoneKind.WOODLAND,
    ZoneKind.APIARY,
    ZoneKind.HIVE,
    ZoneKind.MELLIFEROUS,
    ZoneKind.HYDROPONIC,
    ZoneKind.FISH_TANK,
}


def parse_water_days(raw: dict[str, Any]) -> list[dict[str, Any]]:
    """Open-Meteo ``daily`` with ``precipitation_sum`` and ``et0_fao_evapotranspiration``."""
    daily = raw.get("daily") or {}
    columns = {
        "rain_mm": "precipitation_sum",
        "et0_mm": "et0_fao_evapotranspiration",
        "t_max": "temperature_2m_max",
        "t_min": "temperature_2m_min",
        "code": "weather_code",
    }
    days = []
    for i, day in enumerate(daily.get("time") or []):
        row: dict[str, Any] = {"date": day}
        for key, column in columns.items():
            values = daily.get(column) or []
            if column in daily or key in ("rain_mm", "et0_mm"):
                row[key] = _num(values[i]) if i < len(values) else None
        days.append(row)
    return days


def _num(value: Any) -> float | None:
    return round(float(value), 1) if isinstance(value, int | float) and not isinstance(value, bool) else None


def zone_mode(data: HomesteadData, zone_id: str | None) -> str | None:
    """How a zone is watered: its own setting, else the closest parent's."""
    seen: set[str] = set()
    while zone_id and zone_id not in seen and (zone := data.zones.get(zone_id)):
        if zone.watering:
            return zone.watering
        seen.add(zone_id)
        zone_id = zone.parent_id
    return None


def zones_up(data: HomesteadData, zone_id: str | None) -> list[str]:
    """The zone and its parents."""
    out: list[str] = []
    while zone_id and zone_id not in out and (zone := data.zones.get(zone_id)):
        out.append(zone_id)
        zone_id = zone.parent_id
    return out


def last_watering(data: HomesteadData, zone_ids: set[str], planting_ids: set[str]) -> date | None:
    """The latest watering event on one of these zones or plantings."""
    dates = [
        e.done_on
        for e in data.events.values()
        if e.kind == "watering" and (e.zone_id in zone_ids or e.planting_id in planting_ids)
    ]
    return date.fromisoformat(max(dates)) if dates else None


def zone_percent(data: HomesteadData, zone_id: str | None) -> float:
    """The zone's share of the computed water, %: its own setting, else the closest parent's, else 100."""
    own = (data.zones[z].water_percent for z in zones_up(data, zone_id))
    return next((p for p in own if p), 100.0)


def _other_valve(root: Zone, zone: Zone) -> bool:
    """Watered by a valve of its own, not by the one of ``root``."""
    return bool(root.valve_entity and zone.valve_entity and zone.valve_entity != root.valve_entity)


def _scope(data: HomesteadData, root: Zone) -> set[str]:
    """The zone and its sub-zones, without the beds another valve waters."""
    out, todo = set(), [root]
    while todo:
        zone = todo.pop()
        if zone.id not in out:
            out.add(zone.id)
            todo += [z for z in data.zones.values() if z.parent_id == zone.id and not _other_valve(root, z)]
    return out


def watered_area(data: HomesteadData, root: Zone, today: date) -> float | None:
    """Square metres to water: the beds with plants when all the plants are in drawn beds (not the paths),
    else the zone, without what is watered apart (another valve, greenhouse, rain only). None: not drawn."""
    planted = {p.zone_id for p in data.growing_plantings(today)}
    children: dict[str, list[Zone]] = {}
    for zone in data.zones.values():
        if zone.parent_id:
            children.setdefault(zone.parent_id, []).append(zone)

    def apart(zone: Zone) -> bool:
        return (
            _other_valve(root, zone)
            or zone.kind in SKIPPED_ZONES
            or zone.watering == WateringMode.NONE
            or (is_covered(data, zone.id) and not is_covered(data, root.id))
        )

    def area(zone: Zone) -> float | None:
        inner = [z for z in children.get(zone.id, []) if not apart(z)]
        if zone.id not in planted:
            parts = [area(z) for z in inner if planted & {z.id, *data.zone_descendants(z.id)}]
            if parts and all(parts):
                return sum(parts)
        if not zone.area_m2:
            return None
        gone = sum(z.area_m2 or 0 for z in children.get(zone.id, []) if apart(z))
        return max(0.0, zone.area_m2 - gone) or None

    return area(root)


def event_litres(event: Event, zone: Zone | None) -> float | None:
    """Litres of a watering: measured, or the valve's minutes at the zone's rate; None = not known."""
    if event.measure != "incomplete":
        if event.quantity is not None and event.unit in LITRES:
            return event.quantity * LITRES[event.unit]
        if event.quantity is None and event.measure == "measured":
            return 0.0  # the valve opened and the meter did not move
    if event.valve_minutes and zone and zone.flow_rate:
        return event.valve_minutes * zone.flow_rate
    return None


def flow_rate(data: HomesteadData, zone: Zone) -> tuple[float | None, str | None]:
    """Litres a minute the valve gives this zone, and where the figure comes from: set by the user ("set"),
    or the median of the last runs with a flow meter ("learned")."""
    if zone.flow_rate:
        return zone.flow_rate, "set"
    runs = sorted(
        (
            e
            for e in data.events.values()
            if e.kind == "watering"
            and e.zone_id == zone.id
            and (e.valve_minutes or 0) >= RATE_MINUTES
            and e.quantity
            and e.unit in LITRES
            and e.measure in (None, "measured")
        ),
        key=lambda e: e.done_on,
    )[-RATE_RUNS:]
    if not runs:
        return None, None
    return round(median(e.quantity * LITRES[e.unit] / e.valve_minutes for e in runs), 2), "learned"


def balance(
    days: list[dict[str, Any]],
    today: date,
    watered: date | None = None,
    soil: float | None = None,
    given: list[tuple[date, float]] | None = None,
) -> dict[str, Any]:
    """Rain, evaporation and water given in the last week, the rain of the next two days.

    ``watered``: the last watering without a figure, taken as a full one; ``given``: (day, mm) of the others.
    """
    start = today - timedelta(days=WINDOW_DAYS)
    if watered and watered >= start:
        start = watered + timedelta(days=1)
    past = [d for d in days if start.isoformat() <= d["date"] < today.isoformat()]
    coming = [d for d in days if today.isoformat() <= d["date"] <= (today + timedelta(days=1)).isoformat()]
    rain = round(sum(d["rain_mm"] or 0 for d in past), 1)
    et0 = round(sum(d["et0_mm"] or 0 for d in past), 1)
    rain_next = round(sum(d["rain_mm"] or 0 for d in coming), 1)
    water = round(sum(mm for day, mm in given or [] if start <= day <= today), 1)
    deficit = max(0.0, round(et0 - rain - water, 1))
    # Which rule decided, so the panel can say why.
    if soil is not None and soil < SOIL_DRY:
        verdict, reason = "water", "soil_dry"
    elif soil is not None and soil > SOIL_WET:
        verdict, reason = "ok", "soil_wet"
    elif rain_next >= RAIN_COMING:
        verdict, reason = "ok", "rain_coming"
    elif deficit >= DEFICIT_WATER:
        verdict, reason = "water", "deficit"
    elif deficit >= DEFICIT_SOON:
        verdict, reason = "soon", "deficit"
    else:
        verdict, reason = "ok", "low_deficit"
    need = deficit
    if reason == "soil_dry" and watered != today:
        # The probe says dry and the sums do not: a small watering, once a day (the probe takes its time).
        need = max(deficit, round(DEFICIT_SOON - sum(mm for day, mm in given or [] if day == today), 1))
    last = max([*([watered] if watered else []), *(day for day, _ in given or [])], default=None)
    return {
        "reason": reason,
        "since": start.isoformat(),
        "rain_mm": rain,
        "days": len(past),
        "gauge_days": sum(d.get("rain_from") == "sensor" for d in past),  # rain from the own gauge
        "et0_mm": et0,
        "given_mm": water,
        "deficit_mm": deficit,
        "need_mm": need,
        "rain_next_mm": rain_next,
        "soil": soil,
        "watered": last.isoformat() if last else None,
        "restart": watered.isoformat() if watered else None,
        "verdict": verdict,
    }


def _waterings(
    data: HomesteadData, zone: Zone, inside: set[str], plants: set[str], area: float | None, today: date
) -> list[tuple[date, float | None]]:
    """(day, litres per m²) of every watering that reached the zone; None when the litres are not known."""
    above = set(zones_up(data, zone.id)) - {zone.id}
    out: list[tuple[date, float | None]] = []
    for event in data.events.values():
        if event.kind != "watering" or not (
            event.zone_id in inside or event.planting_id in plants or event.zone_id in above
        ):
            continue
        source = data.zones.get(event.zone_id or "")
        if event.zone_id in above and zone.valve_entity and event.valve_minutes:
            continue  # the run of another valve
        litres = event_litres(event, source)
        over = watered_area(data, source, today) if event.zone_id in above else area
        out.append(
            (date.fromisoformat(event.done_on), litres / over if litres is not None and over else None)
        )
    return out


def suggest_percent(
    days: list[dict[str, Any]],
    moisture: dict[str, float],
    waterings: list[tuple[date, float | None]],
    current: float,
    today: date,
) -> dict[str, Any] | None:
    """The percent the zone really used, from its soil moisture probe (``moisture``: daily means).

    When the soil is as wet at the end of a period as at the start, what was given is what was used, whatever
    the scale of the probe: percent = water given / (evaporation - rain). Only on periods that can tell: two
    weeks or more, little rain, soil rarely wet (water would drain away unseen), all the litres known.
    None = nothing to say yet, or the percent in use is already about right.
    """
    weather = {d["date"]: d for d in days if d.get("et0_mm") is not None and d.get("rain_mm") is not None}
    first_end = today - timedelta(days=LEARN_FRESH)
    known = sorted(date.fromisoformat(d) for d in moisture)
    best: tuple[date, date, float, float] | None = None
    for end in reversed([d for d in known if first_end <= d < today]):
        for start in known:
            length = (end - start).days
            if length < LEARN_DAYS:
                break
            if length > LEARN_WINDOW or (best and length <= (best[1] - best[0]).days):
                continue
            if abs(moisture[end.isoformat()] - moisture[start.isoformat()]) > LEARN_SAME:
                continue
            period = [(start + timedelta(days=i)).isoformat() for i in range(length)]
            given = [mm for day, mm in waterings if start <= day < end]
            if len(given) < LEARN_RUNS or None in given or not all(d in weather for d in period):
                continue
            levels = [moisture[d] for d in period if d in moisture]
            if len(levels) < length * 0.8 or sum(v > SOIL_WET for v in levels) > length * 0.2:
                continue
            et0 = sum(weather[d]["et0_mm"] for d in period)
            rain = sum(weather[d]["rain_mm"] for d in period)
            if rain > et0 / 3 or et0 - rain < LEARN_NEED:
                continue
            best = (start, end, sum(given), et0 - rain)
    if best is None:
        return None
    start, end, water, need = best
    percent = min(300, max(10, 5 * round(water / need * 20)))
    if abs(percent - current) < LEARN_STEP:
        return None
    return {
        "percent": percent,
        "from": start.isoformat(),
        "to": end.isoformat(),
        "given_mm": round(water, 1),
        "need_mm": round(need, 1),
    }


def _zone_balance(
    data: HomesteadData,
    days: list[dict[str, Any]],
    today: date,
    soil: dict[str, float],
    zone: Zone,
    history: dict[str, dict[str, float]],
) -> dict[str, Any] | None:
    """The balance of a zone with its litres and the valve's minutes; None when it is not followed."""
    if zone_kind(data, zone.id) in SKIPPED_ZONES or zone_mode(data, zone.id) == WateringMode.NONE:
        return None
    if is_covered(data, zone.id):
        return None  # a greenhouse or a heated tray: rain does not reach it, the balance means nothing
    inside = _scope(data, zone)
    plants = {p.id for p in data.growing_plantings(today) if p.zone_id in inside}
    if not plants:
        return None
    area, percent = watered_area(data, zone, today), zone_percent(data, zone.id)
    waterings = _waterings(data, zone, inside, plants, area, today)
    first = today - timedelta(days=WINDOW_DAYS)
    full = max((day for day, mm in waterings if mm is None), default=None)
    given = [(day, mm * 100 / percent) for day, mm in waterings if mm is not None and first <= day <= today]
    result = balance(days, today, full, soil.get(zone.id), given)
    rate, source_rate = flow_rate(data, zone)
    litres = round(result["need_mm"] * area * percent / 100) if area else None
    return {
        **result,
        "area_m2": round(area, 1) if area else None,
        "percent": percent,
        "litres": litres,
        "rate": rate,
        "rate_from": source_rate,
        "minutes": round(litres / rate, 1) if litres is not None and rate else None,
        "suggested": suggest_percent(days, history.get(zone.id) or {}, waterings, percent, today),
    }


def _balances(
    data: HomesteadData,
    days: list[dict[str, Any]],
    today: date,
    soil: dict[str, float],
    zones: list[Zone],
    history: dict[str, dict[str, float]] | None,
) -> dict[str, dict[str, Any]]:
    if not any(d.get("et0_mm") is not None for d in days):
        return {}
    found = ((z.id, _zone_balance(data, days, today, soil, z, history or {})) for z in zones)
    return {zone_id: result for zone_id, result in found if result}


def _is_main(data: HomesteadData, zone: Zone) -> bool:
    return not (zone.parent_id and zone.parent_id in data.zones)


def zones_balance(
    data: HomesteadData,
    days: list[dict[str, Any]],
    today: date,
    soil: dict[str, float],
    history: dict[str, dict[str, float]] | None = None,
) -> dict[str, dict[str, Any]]:
    """Per top-level garden zone that has plants and is watered (``soil``: moisture by zone id); beds count
    with their zone."""
    return _balances(data, days, today, soil, [z for z in data.zones.values() if _is_main(data, z)], history)


def beds_balance(
    data: HomesteadData,
    days: list[dict[str, Any]],
    today: date,
    soil: dict[str, float],
    history: dict[str, dict[str, float]] | None = None,
) -> dict[str, dict[str, Any]]:
    """The same for the beds with a valve of their own: each one is watered on its own."""
    beds = [z for z in data.zones.values() if z.valve_entity and not _is_main(data, z)]
    return _balances(data, days, today, soil, beds, history)


def sensor_plants(data: HomesteadData, readings: dict[str, float]) -> list[dict[str, Any]]:
    """Outdoor plants with their own soil moisture sensors (a pot, a young tree): the average against
    their threshold. Houseplants have their own watering round."""
    out = []
    for p in data.active_plantings():
        if not p.moisture_entity or zone_kind(data, p.zone_id) == ZoneKind.INDOOR:
            continue
        value = mean_reading(p.moisture_entity, readings)
        if value is None:
            continue
        low = p.moisture_min if p.moisture_min is not None else SOIL_DRY
        out.append(
            {"planting_id": p.id, "moisture": value, "min": low, "verdict": "water" if value < low else "ok"}
        )
    return sorted(out, key=lambda t: t["moisture"])


def young_trees(
    data: HomesteadData, days: list[dict[str, Any]], today: date, readings: dict[str, float] | None = None
) -> list[dict[str, Any]]:
    """Trees, shrubs and vines planted out less than two years ago, in the growing season
    (their own moisture sensors, when they have some, decide)."""
    if today.month not in YOUNG_MONTHS:
        return []
    out = []
    rain_known = any(d.get("rain_mm") is not None and d["date"] < today.isoformat() for d in days)
    rainy = [d["date"] for d in days if d["date"] < today.isoformat() and (d["rain_mm"] or 0) >= YOUNG_RAIN]
    rain_next = sum(
        d["rain_mm"] or 0
        for d in days
        if today.isoformat() <= d["date"] <= (today + timedelta(days=1)).isoformat()
    )
    for p in data.active_plantings():
        if p.plant_type not in YOUNG_TYPES or not p.planted_on:
            continue
        if zone_kind(data, p.zone_id) in SKIPPED_ZONES - {ZoneKind.WOODLAND} or is_covered(data, p.zone_id):
            continue
        planted = date.fromisoformat(p.planted_on)
        if not (0 <= (today - planted).days < YOUNG_DAYS):
            continue
        zones = set(zones_up(data, p.zone_id))  # a valve on the orchard waters its rows too
        last = [planted.isoformat(), *(r for r in rainy if r >= planted.isoformat())]
        watered = last_watering(data, zones, {p.id})
        if watered:
            last.append(watered.isoformat())
        since = date.fromisoformat(max(last))
        dry = (today - since).days
        moisture = mean_reading(p.moisture_entity, readings)
        if moisture is not None:
            verdict = (
                "water" if moisture < (p.moisture_min if p.moisture_min is not None else SOIL_DRY) else "ok"
            )
        elif not rain_known:
            continue  # Open-Meteo off or not answering: it may have rained yesterday
        else:
            verdict = "water" if dry >= YOUNG_DRY_DAYS and rain_next < RAIN_COMING else "ok"
        out.append(
            {
                "planting_id": p.id,
                "planted_on": p.planted_on,
                "until": (planted + timedelta(days=YOUNG_DAYS)).isoformat(),
                "dry_days": dry,
                "since": since.isoformat(),
                "mode": p.watering or zone_mode(data, p.zone_id),
                "moisture": moisture,
                "verdict": verdict,
            }
        )
    return sorted(out, key=lambda t: -t["dry_days"])
