"""How much water each zone needs, for the user's own automations (action ``homestead.water_advice``).

Homestead never opens a valve: it works out the litres and the minutes, Home Assistant or the irrigation
controller do the watering. The figures are worked out at the call, with the sensors as they are now.
"""

from __future__ import annotations

from typing import Any

from homeassistant.core import HomeAssistant
from homeassistant.util.unit_conversion import VolumeConverter

from .forecast import get_outlook
from .irrigation import flow_meter, litres, watered_zones
from .models import Zone
from .store import HomesteadStore


def _advice(
    hass: HomeAssistant, store: HomesteadStore, zone: Zone, balance: dict[str, Any]
) -> dict[str, Any]:
    zones = list(store.data.zones.values())
    valve = zone.valve_entity
    reached = watered_zones(zones, valve) if valve else []
    meter = flow_meter(zones, valve) if valve else None
    amount, reason = balance.get("litres"), balance.get("reason")
    water = balance.get("verdict") == "water" and (amount is None or amount > 0)
    if valve and reached and zone not in reached:
        water, reason = False, "hose_elsewhere"  # opening the valve would water another zone
    # The reading of a volume meter at which it is enough; a run is split between the zones on the valve.
    target = None
    state = hass.states.get(meter) if meter else None
    if amount is not None and (now := litres(state)) is not None:
        unit = state.attributes["unit_of_measurement"]
        target = round(VolumeConverter.convert(now + amount * max(1, len(reached)), "L", unit), 4)
    return {
        "zone_id": zone.id,
        "name": zone.name,
        "water": water,
        "reason": reason,
        "litres": amount,
        "minutes": balance.get("minutes"),
        "litres_per_minute": balance.get("rate"),
        "deficit_mm": balance.get("deficit_mm"),
        "area_m2": balance.get("area_m2"),
        "percent": balance.get("percent"),
        "soil_moisture": balance.get("soil"),
        "last_watering": balance.get("watered"),
        "valve_entity": valve,
        "flow_entity": meter,
        "meter_target": target,
    }


def _balances(hass: HomeAssistant) -> dict[str, dict[str, Any]]:
    outlook = get_outlook(hass)
    if outlook is None:
        return {}
    found = outlook.water_balances()
    return {**found["zones"], **found["beds"]}


def advice_for_zones(hass: HomeAssistant, store: HomesteadStore) -> list[dict[str, Any]]:
    """Every main zone and every bed with its own valve (a bed counts in its main zone too)."""
    return [
        _advice(hass, store, store.data.zones[zone_id], balance)
        for zone_id, balance in _balances(hass).items()
    ]


def advice_for_zone(hass: HomeAssistant, store: HomesteadStore, zone_id: str) -> dict[str, Any]:
    """One zone. Not followed (no plants, greenhouse, rain only, no weather data): no water, and says so."""
    balance = _balances(hass).get(zone_id) or {"reason": "no_balance", "litres": 0}
    return _advice(hass, store, store.data.zones[zone_id], balance)
