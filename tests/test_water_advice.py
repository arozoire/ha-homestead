"""Litres and minutes per zone, and the action that hands them to the user's automations (#104)."""

import asyncio
import re
from datetime import date, timedelta
from pathlib import Path

import pytest
import yaml
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import ServiceValidationError
from homeassistant.setup import async_setup_component
from pytest_homeassistant.common import MockConfigEntry, async_fire_time_changed, async_mock_service

from custom_components.homestead.const import DOMAIN
from custom_components.homestead.forecast import get_outlook
from custom_components.homestead.models import Event, HomesteadData, Planting, Zone
from custom_components.homestead.water import balance, beds_balance, flow_rate, suggest_percent, zones_balance

TODAY = date(2026, 7, 15)
DAYS = [
    {"date": (TODAY + timedelta(days=i)).isoformat(), "rain_mm": 0.0, "et0_mm": 5.0} for i in range(-20, 4)
]
METER = {"unit_of_measurement": "m³", "device_class": "water"}


def _square(metres: float, lon: float = 10.0) -> dict:
    """A square of this side near the equator (1° = 111.3 km both ways)."""
    d = metres / 111319.49
    ring = [[lon, 0], [lon + d, 0], [lon + d, d], [lon, d], [lon, 0]]
    return {"type": "Polygon", "coordinates": [ring]}


def _data(*zones: Zone, plants: tuple[Zone, ...] = ()) -> HomesteadData:
    data = HomesteadData()
    data.zones = {z.id: z for z in zones}
    for zone in plants or zones:
        p = Planting(
            name="Pomodoro", species="Solanum lycopersicum", zone_id=zone.id, planted_on="2026-05-01"
        )
        data.plantings[p.id] = p
    return data


def _water(data: HomesteadData, zone: Zone, day: date, **fields) -> Event:
    event = Event(kind="watering", done_on=day.isoformat(), zone_id=zone.id, **fields)
    data.events[event.id] = event
    return event


def _run(
    data: HomesteadData, zone: Zone, ago: int, litres: float, minutes: float, measure="measured"
) -> None:
    day = TODAY - timedelta(days=ago)
    _water(data, zone, day, quantity=litres, unit="l", valve_minutes=minutes, measure=measure)


def test_litres_from_the_area_and_the_percent() -> None:
    zone = Zone(name="Orto", geometry=_square(10))
    data = _data(zone)
    result = zones_balance(data, DAYS, TODAY, {})[zone.id]
    assert (result["deficit_mm"], result["verdict"]) == (35.0, "water")
    assert result["litres"] == pytest.approx(3500, rel=0.01)
    assert result["minutes"] is None  # the rate is not known
    zone.water_percent, zone.flow_rate = 60, 20
    result = zones_balance(data, DAYS, TODAY, {})[zone.id]
    assert result["litres"] == pytest.approx(2100, rel=0.01)
    assert (result["rate"], result["rate_from"]) == (20, "set")
    assert result["minutes"] == pytest.approx(105, rel=0.01)


def test_not_drawn_has_no_litres() -> None:
    zone = Zone(name="Orto", flow_rate=10)
    result = zones_balance(_data(zone), DAYS, TODAY, {})[zone.id]
    assert (result["verdict"], result["litres"], result["minutes"]) == ("water", None, None)


def test_a_small_watering_takes_off_its_litres_only() -> None:
    zone = Zone(name="Orto", geometry=_square(10))
    data = _data(zone)
    _run(data, zone, 1, 500, 25)
    result = zones_balance(data, DAYS, TODAY, {})[zone.id]
    assert result["given_mm"] == pytest.approx(5, abs=0.1)
    assert result["deficit_mm"] == pytest.approx(30, abs=0.1)
    assert (result["watered"], result["restart"]) == ("2026-07-14", None)
    # At half the need, the same litres are worth twice as many mm.
    zone.water_percent = 50
    assert zones_balance(data, DAYS, TODAY, {})[zone.id]["given_mm"] == pytest.approx(10, abs=0.1)
    # What is still missing after today's run is still there tonight.
    _run(data, zone, 0, 750, 30)
    result = zones_balance(data, DAYS, TODAY, {})[zone.id]
    assert result["deficit_mm"] == pytest.approx(10, abs=0.2)


def test_a_watering_without_a_figure_is_a_full_one() -> None:
    zone = Zone(name="Orto", geometry=_square(10))
    data = _data(zone)
    _water(data, zone, TODAY - timedelta(days=2))
    result = zones_balance(data, DAYS, TODAY, {})[zone.id]
    assert (result["deficit_mm"], result["restart"]) == (5.0, "2026-07-13")
    # A valve run counts by its minutes once the rate is known; a meter that lost readings does not.
    data.events.clear()
    _water(data, zone, TODAY - timedelta(days=2), valve_minutes=30)
    assert zones_balance(data, DAYS, TODAY, {})[zone.id]["deficit_mm"] == 5.0
    zone.flow_rate = 20
    assert zones_balance(data, DAYS, TODAY, {})[zone.id]["given_mm"] == pytest.approx(6, abs=0.1)
    data.events.clear()
    zone.flow_rate = None
    _run(data, zone, 2, 100, 30, "incomplete")
    assert zones_balance(data, DAYS, TODAY, {})[zone.id]["restart"] == "2026-07-13"


def test_a_blocked_valve_gives_no_water() -> None:
    zone = Zone(name="Orto", geometry=_square(10))
    data = _data(zone)
    _water(data, zone, TODAY - timedelta(days=1), valve_minutes=30, measure="measured")
    assert zones_balance(data, DAYS, TODAY, {})[zone.id]["deficit_mm"] == 35.0


def test_the_rate_is_learned_from_the_last_measured_runs() -> None:
    zone = Zone(name="Orto", geometry=_square(10))
    data = _data(zone)
    assert flow_rate(data, zone) == (None, None)
    _run(data, zone, 90, 9000, 30)  # an old hose, out of the last five
    for ago, litres in ((50, 300), (40, 310), (30, 290), (20, 300), (10, 60)):
        _run(data, zone, ago, litres, 30)
    _run(data, zone, 9, 900, 30, "estimated")
    _run(data, zone, 8, 50, 1)
    assert flow_rate(data, zone) == (10.0, "learned")


def test_beds_paths_and_their_own_valves() -> None:
    garden = Zone(name="Orto", geometry=_square(20))
    a = Zone(name="A", parent_id=garden.id, geometry=_square(3, 10.0))
    b = Zone(name="B", parent_id=garden.id, geometry=_square(4, 10.0001), valve_entity="valve.b")
    data = _data(garden, a, b, plants=(a, b))
    assert zones_balance(data, DAYS, TODAY, {})[garden.id]["area_m2"] == pytest.approx(25, rel=0.01)
    beds = beds_balance(data, DAYS, TODAY, {})
    assert set(beds) == {b.id}
    assert beds[b.id]["area_m2"] == pytest.approx(16, rel=0.01)
    # With a valve on the garden too, bed B is not its business, nor are its runs.
    garden.valve_entity = "valve.garden"
    _run(data, b, 1, 160, 10)
    assert zones_balance(data, DAYS, TODAY, {})[garden.id]["area_m2"] == pytest.approx(9, rel=0.01)
    assert zones_balance(data, DAYS, TODAY, {})[garden.id]["given_mm"] == 0
    assert beds_balance(data, DAYS, TODAY, {})[b.id]["given_mm"] == pytest.approx(10, abs=0.2)
    _run(data, garden, 1, 90, 10)
    assert beds_balance(data, DAYS, TODAY, {})[b.id]["given_mm"] == pytest.approx(10, abs=0.2)
    assert zones_balance(data, DAYS, TODAY, {})[garden.id]["given_mm"] == pytest.approx(10, abs=0.2)


def test_a_dry_probe_asks_for_a_small_watering_once_a_day() -> None:
    wet = [{**d, "rain_mm": 6.0 if d["date"] < TODAY.isoformat() else 0.0} for d in DAYS]
    result = balance(wet, TODAY, soil=18.0)
    assert (result["verdict"], result["deficit_mm"], result["need_mm"]) == ("water", 0, 8.0)
    assert balance(wet, TODAY, soil=18.0, given=[(TODAY, 5.0)])["need_mm"] == 3.0
    assert balance(wet, TODAY, soil=18.0, given=[(TODAY, 8.0)])["need_mm"] == 0
    assert balance(wet, TODAY, watered=TODAY, soil=18.0)["need_mm"] == 0


def _probe(start: float = 28.0, end: float = 28.0, count: int = 28) -> dict[str, float]:
    """Daily means of a probe over the last weeks, up to yesterday, going from ``start`` to ``end``."""
    step = (end - start) / (count - 1)
    return {(TODAY - timedelta(days=count - i)).isoformat(): start + step * i for i in range(count)}


WEEKS = [{**DAYS[0], "date": (TODAY + timedelta(days=i)).isoformat()} for i in range(-40, 4)]


def _every(step: int, mm: float | None) -> list[tuple[date, float | None]]:
    return [(TODAY - timedelta(days=i), mm) for i in range(1, 40, step)]


def test_the_probe_suggests_the_percent() -> None:
    # 5 mm a day evaporate, 9 mm every third day keep the soil as it is: 60 %.
    found = suggest_percent(WEEKS, _probe(), _every(3, 9.0), 100, TODAY)
    assert found["percent"] == 60
    assert (found["from"], found["to"]) == ("2026-06-17", "2026-07-14")
    # The scale of the probe does not matter, and a percent already right is left alone.
    assert suggest_percent(WEEKS, _probe(12, 12), _every(3, 9.0), 100, TODAY)["percent"] == 60
    assert suggest_percent(WEEKS, _probe(), _every(3, 9.0), 65, TODAY) is None


def test_the_probe_says_nothing_when_it_cannot_tell() -> None:
    assert suggest_percent(WEEKS, {}, _every(3, 9.0), 100, TODAY) is None
    assert suggest_percent(WEEKS, _probe(count=10), _every(3, 9.0), 100, TODAY) is None  # too short
    assert suggest_percent(WEEKS, _probe(34, 20), _every(3, 9.0), 100, TODAY) is None  # drying out
    assert suggest_percent(WEEKS, _probe(40, 40), _every(3, 9.0), 100, TODAY) is None  # wet: it drains
    assert suggest_percent(WEEKS, _probe(), _every(20, 9.0), 100, TODAY) is None  # too few waterings
    assert (
        suggest_percent(WEEKS, _probe(), [*_every(3, 9.0), (TODAY - timedelta(days=9), None)], 100, TODAY)
        is None
    )
    rainy = [{**d, "rain_mm": 3.0} for d in WEEKS]
    assert suggest_percent(rainy, _probe(), _every(3, 9.0), 100, TODAY) is None


# ----- the action -----


async def _setup(hass: HomeAssistant, freezer, **zone):
    await hass.config.async_set_time_zone("Europe/Rome")
    freezer.move_to("2026-07-15T21:00:00+02:00")
    entry = MockConfigEntry(domain=DOMAIN, title="HA Homestead")
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    garden = await _call(
        hass, "add_zone", {"name": "Vegetable garden", "geometry": _square(10), "water_percent": 50, **zone}
    )
    await _call(
        hass,
        "add_planting",
        {"name": "T", "species": "Solanum lycopersicum", "zone_id": garden["id"], "planted_on": "2026-05-01"},
    )
    get_outlook(hass).water_days = DAYS
    return entry.runtime_data, garden["id"]


async def test_the_suggestion_from_the_recorded_probe(hass: HomeAssistant, freezer) -> None:
    hass.states.async_set("sensor.soil", "22", {"unit_of_measurement": "%"})
    store, garden = await _setup(hass, freezer, soil_moisture_entity="sensor.soil")
    for day, mm in _every(3, 9.0):
        await _call(
            hass,
            "add_event",
            {"kind": "watering", "zone_id": garden, "done_on": day, "quantity": mm * 100, "unit": "l"},
        )
    outlook = get_outlook(hass)
    outlook.water_days = WEEKS
    outlook.soil_history = {"sensor.soil": _probe()}
    assert outlook.water_balances()["zones"][garden]["suggested"]["percent"] == 60  # now 50
    await _call(hass, "update_zone", {"id": garden, "water_percent": 60})
    assert outlook.water_balances()["zones"][garden]["suggested"] is None
    await _call(hass, "update_zone", {"id": garden, "water_percent": None})
    assert outlook.water_balances()["zones"][garden]["suggested"]["percent"] == 60


async def _call(hass: HomeAssistant, service: str, data: dict) -> dict:
    return await hass.services.async_call(DOMAIN, service, data, blocking=True, return_response=True)


async def test_the_action_gives_litres_minutes_and_the_meter_reading(hass: HomeAssistant, freezer) -> None:
    hass.states.async_set("sensor.water_meter", "12.5", METER)
    store, garden = await _setup(
        hass, freezer, valve_entity="valve.vegetable_garden", flow_entity="sensor.water_meter", flow_rate=50
    )
    advice = await _call(hass, "water_advice", {"zone": "vegetable garden"})
    assert (advice["zone_id"], advice["water"], advice["reason"]) == (garden, True, "deficit")
    assert advice["litres"] == pytest.approx(1750, rel=0.01)
    assert advice["minutes"] == pytest.approx(35, rel=0.01)
    assert advice["meter_target"] == pytest.approx(14.25, abs=0.02)
    assert (await _call(hass, "water_advice", {}))["zones"] == [advice]
    # A flow rate sensor has no reading to stop at: minutes only.
    hass.states.async_set("sensor.water_meter", "0", {"unit_of_measurement": "L/min"})
    assert (await _call(hass, "water_advice", {"zone": garden}))["meter_target"] is None


async def test_shared_valve_unknown_and_unfollowed_zones(hass: HomeAssistant, freezer) -> None:
    store, garden = await _setup(hass, freezer, valve_entity="valve.hose", hose_here=False)
    other = await _call(hass, "add_zone", {"name": "Orchard", "valve_entity": "valve.hose"})
    advice = await _call(hass, "water_advice", {"zone": garden})
    assert (advice["water"], advice["reason"]) == (False, "hose_elsewhere")
    empty = await _call(hass, "water_advice", {"zone": other["id"]})
    assert (empty["water"], empty["reason"], empty["litres"]) == (False, "no_balance", 0)
    with pytest.raises(ServiceValidationError, match="Unknown zone"):
        await _call(hass, "water_advice", {"zone": "Nowhere"})
    await _call(hass, "add_zone", {"name": "orchard"})
    with pytest.raises(ServiceValidationError, match="zone id"):
        await _call(hass, "water_advice", {"zone": "Orchard"})


async def _automations(hass: HomeAssistant, examples: list[dict]) -> None:
    assert await async_setup_component(hass, "automation", {"automation": examples})
    await hass.async_block_till_done()


async def _switch_off(hass: HomeAssistant) -> None:
    await hass.services.async_call("automation", "turn_off", {"entity_id": "all"}, blocking=True)


async def _settle() -> None:
    """Let the automation go on; async_block_till_done would wait for its whole run."""
    for _ in range(100):
        await asyncio.sleep(0)


def _examples() -> list[dict]:
    text = (Path(__file__).parent.parent / "docs" / "irrigation.md").read_text()
    return [yaml.safe_load(block) for block in re.findall(r"```yaml\n(.*?)```", text, re.S)]


async def test_the_documented_automation_stops_at_the_litres(hass: HomeAssistant, freezer) -> None:
    hass.states.async_set("sensor.water_meter", "12.5", METER)
    hass.states.async_set("sensor.outdoor_temperature", "21")
    await _setup(hass, freezer, valve_entity="valve.vegetable_garden", flow_entity="sensor.water_meter")
    opened = async_mock_service(hass, "valve", "open_valve")
    closed = async_mock_service(hass, "valve", "close_valve")
    await _automations(hass, [_examples()[0]])
    freezer.move_to("2026-07-15T23:00:01+02:00")
    async_fire_time_changed(hass)
    await _settle()
    assert (len(opened), len(closed)) == (1, 0)
    hass.states.async_set("sensor.water_meter", "14.0", METER)
    await _settle()
    assert not closed
    hass.states.async_set("sensor.water_meter", "14.3", METER)
    await _settle()
    assert len(closed) == 1
    await _switch_off(hass)


async def test_the_documented_automation_by_time(hass: HomeAssistant, freezer) -> None:
    await _setup(hass, freezer, flow_rate=50)
    opened = async_mock_service(hass, "valve", "open_valve")
    closed = async_mock_service(hass, "valve", "close_valve")
    await _automations(hass, [_examples()[1], _examples()[3]])
    freezer.move_to("2026-07-15T23:00:01+02:00")
    async_fire_time_changed(hass)
    await _settle()
    assert (len(opened), len(closed)) == (1, 0)
    freezer.tick(timedelta(minutes=30))
    async_fire_time_changed(hass)
    await _settle()
    assert not closed
    freezer.tick(timedelta(minutes=6))
    async_fire_time_changed(hass)
    await _settle()
    assert len(closed) == 1
    await _switch_off(hass)


async def test_the_documented_automation_for_a_controller(hass: HomeAssistant, freezer) -> None:
    await _setup(hass, freezer)
    sent = async_mock_service(hass, "number", "set_value")
    started = async_mock_service(hass, "switch", "turn_on")
    advice = await _call(hass, "water_advice", {"zone": "Vegetable garden"})
    await _automations(hass, [_examples()[2]])
    freezer.move_to("2026-07-15T23:00:01+02:00")
    async_fire_time_changed(hass)
    await _settle()
    assert advice["litres"] > 0
    assert ([c.data["value"] for c in sent], len(started)) == ([round(advice["litres"])], 1)
    await _switch_off(hass)


def test_the_balance_counts_the_days_of_the_gauge() -> None:
    days = [{**d, "rain_from": "sensor"} if d["date"] == "2026-07-14" else d for d in DAYS]
    result = balance(days, TODAY)
    assert (result["gauge_days"], result["days"]) == (1, 7)
