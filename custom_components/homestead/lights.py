"""Grow lights and heat mats on zones: hours on, energy and cost, kept day by day.

A zone can name the lamp over it (``light_entity``, a light or a switch), how many hours a day it should
give (``light_hours``), a heat mat switch (``mat_entity``) and a power or energy sensor for each
(``light_power_entity``, ``mat_power_entity``). Schedules stay with the user's automations: we only watch.

Home Assistant's history keeps states for about ten days, so every night the day before is worked out from
it and kept in ``.storage/homestead.lights`` (a few numbers a day per zone) for the yearly report. A day is
``partial`` when the history does not cover it or an entity was unavailable for a while: an outage must not
look like time off. A heat mat's hours are not counted: its thermostat switches it all day long.

The price of a kWh comes from Home Assistant's Energy dashboard when it has one (fixed or from an entity).
"""

from __future__ import annotations

import logging
from datetime import date, datetime, time, timedelta
from typing import Any

from homeassistant.core import HomeAssistant, State
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util
from homeassistant.util.unit_conversion import EnergyConverter, PowerConverter

from .store import HomesteadStore

_LOGGER = logging.getLogger(__name__)

STORAGE_KEY = "homestead.lights"
LIGHTS = "homestead_lights"  # the LightLog in hass.data
ON_STATES = {"on"}
LOST_STATES = {"unavailable", "unknown"}
RESET_RATIO = 0.9
HISTORY_DAYS = 9  # the recorder keeps 10 days by default: what can still be read after a restart
LIGHT_FIELDS = ("light_entity", "mat_entity", "light_power_entity", "mat_power_entity")


def on_hours(states: list[State], start: datetime, end: datetime) -> tuple[float, bool]:
    """Hours "on" between start and end from a history; True when part of it is unknown."""
    hours, partial = 0.0, False
    if not states or states[0].last_changed > start + timedelta(minutes=1):
        partial = True
    for i, st in enumerate(states):
        begin = max(st.last_changed, start)
        stop = min(states[i + 1].last_changed if i + 1 < len(states) else end, end)
        if stop <= begin:
            continue
        if st.state in ON_STATES:
            hours += (stop - begin).total_seconds() / 3600
        elif st.state in LOST_STATES and (stop - begin) > timedelta(minutes=5):
            partial = True
    return round(hours, 2), partial


def _number(st: State) -> float | None:
    try:
        return float(st.state)
    except (TypeError, ValueError):
        return None


def energy_kwh(states: list[State], start: datetime, end: datetime) -> tuple[float | None, bool]:
    """kWh between start and end from a power sensor (added up over time) or an energy total."""
    if not states:
        return None, True
    unit = states[-1].attributes.get("unit_of_measurement")
    partial = states[0].last_changed > start + timedelta(minutes=1)
    if unit in EnergyConverter.VALID_UNITS:
        readings = [
            (st.last_changed, EnergyConverter.convert(v, unit, "kWh"))
            for st in states
            if (v := _number(st)) is not None and st.attributes.get("unit_of_measurement", unit) == unit
        ]
        if not readings:
            return None, True
        used, last = 0.0, readings[0][1]
        for _, value in readings[1:]:
            # Much lower: the meter restarted; a little lower is a correction (as HA's statistics)
            used += value if value < last * RESET_RATIO else value - last
            last = value
        return round(used, 3), partial or len(readings) < len(states)
    if unit in PowerConverter.VALID_UNITS:
        used = 0.0
        for i, st in enumerate(states):
            begin = max(st.last_changed, start)
            stop = min(states[i + 1].last_changed if i + 1 < len(states) else end, end)
            if stop <= begin:
                continue
            value = _number(st)
            if value is None:
                if (stop - begin) > timedelta(minutes=5):
                    partial = True
                continue
            watts = PowerConverter.convert(value, unit, "W")
            used += max(0.0, watts) * (stop - begin).total_seconds() / 3600 / 1000
        return round(used, 3), partial
    return None, True


def _price_unit(unit: str | None) -> float:
    """How many kWh the price's unit is for (EUR/kWh → 1, EUR/MWh → 1000, EUR/Wh → 0.001)."""
    if unit and unit.endswith("/MWh"):
        return 1000.0
    if unit and unit.endswith("/Wh"):
        return 0.001
    return 1.0


def grid_price(prefs: dict[str, Any] | None, states: dict[str, State | None]) -> float | None:
    """The price of a kWh bought from the grid in the Energy dashboard preferences (fixed or an entity)."""
    for source in (prefs or {}).get("energy_sources", []):
        if source.get("type") != "grid":
            continue
        for flow in [source, *source.get("flow_from", [])]:
            if (number := flow.get("number_energy_price")) is not None:
                return float(number)
            entity = flow.get("entity_energy_price")
            if entity and (st := states.get(entity)) is not None and (value := _number(st)) is not None:
                return value / _price_unit(st.attributes.get("unit_of_measurement"))
    return None


async def async_energy_price(hass: HomeAssistant) -> dict[str, Any]:
    """{"price": per kWh or None, "currency": …} from the Energy dashboard, when it is set up."""
    price = None
    if "energy" in hass.config.components:
        try:
            from homeassistant.components.energy.data import async_get_manager

            manager = await async_get_manager(hass)
            prefs = manager.data
            entities = {
                flow.get("entity_energy_price")
                for source in (prefs or {}).get("energy_sources", [])
                for flow in [source, *source.get("flow_from", [])]
                if flow.get("entity_energy_price")
            }
            price = grid_price(prefs, {e: hass.states.get(e) for e in entities})
        except Exception as err:  # noqa: BLE001 - a missing price only hides the cost
            _LOGGER.debug("Energy price not read: %s", err)
    return {"price": price, "currency": hass.config.currency}


def light_zones(store: HomesteadStore) -> list[Any]:
    return [z for z in store.data.zones.values() if any(getattr(z, f, None) for f in LIGHT_FIELDS)]


async def _history(
    hass: HomeAssistant, entity_ids: list[str], start: datetime, end: datetime
) -> dict[str, list[State]]:
    if "recorder" not in hass.config.components or not entity_ids:
        return {}
    from homeassistant.components.recorder import get_instance, history

    def read() -> dict[str, list[State]]:
        return {
            e: history.state_changes_during_period(hass, start, end, e, include_start_time_state=True).get(
                e, []
            )
            for e in entity_ids
        }

    return await get_instance(hass).async_add_executor_job(read)


async def async_zone_day(hass: HomeAssistant, zone: Any, start: datetime, end: datetime) -> dict[str, Any]:
    """Hours of the lamp and kWh of the lamp and the mat between start and end."""
    ids = [e for e in (getattr(zone, f, None) for f in LIGHT_FIELDS) if e]
    states = await _history(hass, ids, start, end)
    out: dict[str, Any] = {}
    partial = False
    if zone.light_entity:
        out["h"], gap = on_hours(states.get(zone.light_entity, []), start, end)
        partial |= gap
    for key, field in (("kwh", "light_power_entity"), ("mat_kwh", "mat_power_entity")):
        if entity := getattr(zone, field, None):
            value, gap = energy_kwh(states.get(entity, []), start, end)
            if value is not None:
                out[key] = value
            partial |= gap
    if partial:
        out["partial"] = True
    return out


def _bounds(day: date) -> tuple[datetime, datetime]:
    zone = dt_util.get_default_time_zone()
    return (
        dt_util.as_utc(datetime.combine(day, time.min, zone)),
        dt_util.as_utc(datetime.combine(day + timedelta(days=1), time.min, zone)),
    )


class LightLog:
    """Day by day hours and energy of the zones' lamps and mats, kept for the yearly report."""

    def __init__(self, hass: HomeAssistant, store: HomesteadStore) -> None:
        self.hass = hass
        self.store = store
        self._storage: Store = Store(hass, 1, STORAGE_KEY)
        self.days: dict[str, dict[str, dict[str, Any]]] = {}

    async def async_load(self) -> None:
        saved = await self._storage.async_load() or {}
        self.days = saved.get("days", {})

    async def async_remove(self) -> None:
        await self._storage.async_remove()

    async def async_record(self, today: date | None = None) -> int:
        """Work out the finished days not kept yet (as far back as the history goes); returns how many."""
        today = today or dt_util.now().date()
        price = (await async_energy_price(self.hass))["price"]
        added = 0
        for zone in light_zones(self.store):
            kept = self.days.setdefault(zone.id, {})
            for back in range(HISTORY_DAYS, 0, -1):
                day = today - timedelta(days=back)
                if day.isoformat() in kept:
                    continue
                figures = await async_zone_day(self.hass, zone, *_bounds(day))
                if not figures or (
                    figures.get("partial") and not any(figures.get(k) for k in ("h", "kwh", "mat_kwh"))
                ):
                    continue  # nothing was read for that day (before the lamp was set, or no history)
                kwh = (figures.get("kwh") or 0) + (figures.get("mat_kwh") or 0)
                if price is not None and kwh:
                    figures["cost"] = round(kwh * price, 2)
                kept[day.isoformat()] = figures
                added += 1
        for zone_id in list(self.days):
            if zone_id not in self.store.data.zones:
                self.days.pop(zone_id)
        if added:
            await self._storage.async_save({"days": self.days})
        return added

    async def async_today(self) -> dict[str, dict[str, Any]]:
        """Each lit zone since midnight, read now."""
        start, _ = _bounds(dt_util.now().date())
        now = dt_util.utcnow()
        return {
            zone.id: await async_zone_day(self.hass, zone, start, now) for zone in light_zones(self.store)
        }
