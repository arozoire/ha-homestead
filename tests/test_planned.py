"""Plantings planned for later (no date yet, or a date to come) are not in the ground: no alerts, no water."""

from datetime import date, timedelta

from homeassistant.core import HomeAssistant
from homeassistant.util import dt as dt_util
from pytest_homeassistant.common import MockConfigEntry

from custom_components.homestead.const import DOMAIN
from custom_components.homestead.forecast import get_outlook
from custom_components.homestead.models import HomesteadData, Planting, Zone, is_planned
from custom_components.homestead.water import zones_balance


def test_is_planned() -> None:
    today = date(2026, 12, 17)
    assert is_planned(Planting(name="x", species="x", origin="planted"), today)
    assert is_planned(Planting(name="x", species="x", origin="sown"), today)
    assert is_planned(Planting(name="x", species="x", planted_on="2027-04-20"), today)
    assert not is_planned(Planting(name="x", species="x", planted_on="2026-12-17"), today)
    # Sown in a tray, planting out still to come: already growing.
    tray = Planting(name="x", species="x", sown_on="2026-12-01", planted_on="2027-04-20")
    assert not is_planned(tray, today)
    # Older data with no origin, and plants that were already there: in the ground.
    assert not is_planned(Planting(name="x", species="x"), today)
    assert not is_planned(Planting(name="x", species="x", origin="existing"), today)


def test_no_water_balance_for_a_bed_only_planned() -> None:
    data = HomesteadData()
    planned, growing = Zone(name="Next year"), Zone(name="Now")
    for zone in (planned, growing):
        data.zones[zone.id] = zone
    for zone, origin in ((planned, "planted"), (growing, "existing")):
        plant = Planting(name="x", species="x", zone_id=zone.id, origin=origin)
        data.plantings[plant.id] = plant
    today = date(2026, 7, 10)
    days = [
        {"date": (today - timedelta(days=i)).isoformat(), "rain_mm": 0, "et0_mm": 5} for i in range(-2, 8)
    ]
    assert set(zones_balance(data, days, today, {})) == {growing.id}


async def test_no_frost_risk_before_planting(hass: HomeAssistant) -> None:
    entry = MockConfigEntry(domain=DOMAIN, title="HA Homestead")
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()

    async def add(data: dict) -> str:
        response = await hass.services.async_call(
            DOMAIN,
            "add_planting",
            {"species": "Solanum lycopersicum", **data},
            blocking=True,
            return_response=True,
        )
        return response["id"]

    later = (dt_util.now().date() + timedelta(days=120)).isoformat()
    plan = await add({"name": "Plan", "origin": "planted"})
    dated = await add({"name": "Dated", "origin": "planted", "planted_on": later})
    old = await add({"name": "Old"})
    risks = {r.id for r in await get_outlook(hass).async_plant_risks()}
    assert old in risks and plan not in risks and dated not in risks

    # Planted today: the frost alerts start.
    await hass.services.async_call(
        DOMAIN, "update_planting", {"id": plan, "planted_on": dt_util.now().date().isoformat()}, blocking=True
    )
    risks = {r.id for r in await get_outlook(hass).async_plant_risks()}
    assert plan in risks


async def test_new_planting_sent_as_planned(hass: HomeAssistant) -> None:
    """#97: the panel sends status "planned" with a new planting of the plan."""
    entry = MockConfigEntry(domain=DOMAIN, title="HA Homestead")
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    data = {
        "name": "Proba",
        "species": "Brassica oleracea var. italica",
        "kind": "single",
        "status": "planned",
        "planned_on": "2027-04-01",
        "planned_start": "direct",
        "planned_sow_on": None,
        "sown_on": None,
        "planted_on": None,
        "origin": "sown",
    }
    result = await hass.services.async_call(DOMAIN, "add_planting", data, blocking=True, return_response=True)
    assert entry.runtime_data.data.plantings[result["id"]].status == "planned"
