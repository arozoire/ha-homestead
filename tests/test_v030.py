"""0.30: microclimate of a zone (a heated seed tray in a garage): no outdoor frost, rain or weather for it."""

from datetime import date, timedelta

from homeassistant.core import HomeAssistant
from pytest_homeassistant.common import MockConfigEntry

from custom_components.homestead.const import DOMAIN
from custom_components.homestead.forecast import get_outlook
from custom_components.homestead.models import (
    Event,
    HomesteadData,
    Planting,
    Zone,
    is_covered,
    is_heated,
    zone_shelter,
)
from custom_components.homestead.water import zones_balance
from custom_components.homestead.weather import _indoor


async def _setup(hass: HomeAssistant) -> MockConfigEntry:
    entry = MockConfigEntry(domain=DOMAIN, title="HA Homestead")
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    return entry


async def _call(hass: HomeAssistant, service: str, data: dict) -> dict:
    return await hass.services.async_call(DOMAIN, service, data, blocking=True, return_response=True)


def test_shelter_follows_the_parent_zone() -> None:
    data = HomesteadData()
    garage = Zone(name="Garage", shelter="heated", heated_c=22)
    tray = Zone(name="Vassoio", parent_id=garage.id)
    garden = Zone(name="Orto", geometry=None)
    greenhouse = Zone(name="Serra", shelter="unheated")
    for zone in (garage, tray, garden, greenhouse):
        data.zones[zone.id] = zone
    tomato = Planting(name="Pomodoro", species="x", zone_id=tray.id)
    outside = Planting(name="Zucchina", species="x", zone_id=garden.id)
    assert zone_shelter(data, tray.id) == "heated" and is_heated(data, tomato)
    assert zone_shelter(data, garden.id) == "outdoor" and not is_heated(data, outside)
    assert is_covered(data, greenhouse.id) and is_covered(data, tray.id) and not is_covered(data, garden.id)


def test_no_water_balance_under_a_cover() -> None:
    data = HomesteadData()
    garden, tray = Zone(name="Orto"), Zone(name="Semenzaio", shelter="heated")
    for zone in (garden, tray):
        data.zones[zone.id] = zone
    for zone in (garden, tray):
        plant = Planting(name="x", species="x", zone_id=zone.id)
        data.plantings[plant.id] = plant
    today = date(2026, 7, 10)
    days = [
        {"date": (today - timedelta(days=i)).isoformat(), "rain_mm": 0, "et0_mm": 5} for i in range(-2, 8)
    ]
    assert set(zones_balance(data, days, today, {})) == {garden.id}


def test_no_outdoor_weather_for_a_heated_tray() -> None:
    class Store:
        data = HomesteadData()

    tray = Zone(name="Semenzaio", shelter="heated")
    Store.data.zones[tray.id] = tray
    plant = Planting(name="Pomodoro", species="x", zone_id=tray.id)
    Store.data.plantings[plant.id] = plant
    assert _indoor(Store, Event(kind="sowing", done_on="2026-12-14", planting_id=plant.id))
    assert _indoor(Store, Event(kind="note", done_on="2026-12-14", zone_id=tray.id))
    assert not _indoor(Store, Event(kind="note", done_on="2026-12-14", zone_id="elsewhere"))


async def test_heated_tray_no_frost_and_cold_garage_alert(hass: HomeAssistant) -> None:
    await _setup(hass)
    garden = (await _call(hass, "add_zone", {"name": "Orto"}))["id"]
    tray = (
        await _call(
            hass,
            "add_zone",
            {
                "name": "Semenzaio",
                "kind": "nursery",
                "shelter": "heated",
                "heated_c": 22,
                "air_entity": "sensor.garage",
                "grow_light": True,
            },
        )
    )["id"]
    seedling = (
        await _call(
            hass, "add_planting", {"name": "Pomodoro", "species": "Solanum lycopersicum", "zone_id": tray}
        )
    )["id"]
    outside = (
        await _call(hass, "add_planting", {"name": "Lattuga", "species": "Lactuca sativa", "zone_id": garden})
    )["id"]
    outlook = get_outlook(hass)
    risks = {r.id for r in await outlook.async_plant_risks()}
    assert outside in risks and seedling not in risks

    # The garage gets cold: an alert for the plants inside, once per day; °F sensors are converted.
    hass.states.async_set("sensor.garage", "38", {"unit_of_measurement": "°F"})
    [alert] = outlook._shelter_alerts()
    assert alert["kind"] == "shelter_cold" and alert["plantings"] == [seedling] and alert["value"] == 3.3
    assert outlook._relevant(alert)
    hass.states.async_set("sensor.garage", "12", {"unit_of_measurement": "°C"})
    assert outlook._shelter_alerts() == []

    # Back outdoors: the zone loses its microclimate.
    await _call(hass, "update_zone", {"id": tray, "shelter": None})
    risks = {r.id for r in await outlook.async_plant_risks()}
    assert seedling in risks


def test_water_balance_says_why() -> None:
    from custom_components.homestead.water import balance

    today = date(2026, 7, 10)
    dry = [{"date": (today - timedelta(days=i)).isoformat(), "rain_mm": 0, "et0_mm": 4} for i in range(-1, 8)]
    result = balance(dry, today)
    assert result["reason"] == "deficit" and result["verdict"] == "water" and result["since"] == "2026-07-03"
    assert balance(dry, today, soil=20)["reason"] == "soil_dry"
    assert balance(dry, today, soil=40)["reason"] == "soil_wet"
    wet = [*dry[:-1], {"date": "2026-07-11", "rain_mm": 8, "et0_mm": 1}]
    assert balance(wet, today)["reason"] == "rain_coming"


def test_year_figures() -> None:
    from custom_components.homestead.climate import year_figures

    days = []
    start = date(2025, 1, 1)
    for i in range(365):
        day = start + timedelta(days=i)
        summer = 150 <= i < 240
        days.append(
            {
                "date": day.isoformat(),
                "t_min": -3 if day == date(2025, 3, 18) else 5,
                "t_max": 33 if summer else 15,
            }
        )
    days.append({"date": "2026-01-02", "t_min": -1, "t_max": 4})
    figures = year_figures(days)
    assert figures["2025"] == {
        "last_spring": "03-18",
        "summer_max": 33.0,
        "coldest": -3.0,
        "until": "2025-12-31",
    }
    assert figures["2026"]["summer_max"] is None and figures["2026"]["last_spring"] == "01-02"
