"""0.31: flow meters that drop out or restart during a valve run."""

from datetime import timedelta

from homeassistant.core import HomeAssistant
from homeassistant.util import dt as dt_util
from pytest_homeassistant.common import MockConfigEntry

from custom_components.homestead.const import DOMAIN
from custom_components.homestead.irrigation import Run
from custom_components.homestead.store import get_store

RATE = {"unit_of_measurement": "L/min", "device_class": "volume_flow_rate"}
TOTAL = {"unit_of_measurement": "L", "device_class": "water", "state_class": "total_increasing"}


def test_a_meter_reset_keeps_what_came_before() -> None:
    run = Run(meter="sensor.total", total_at_start=1000.0, last_total=1000.0)
    run.total(1080.0)
    run.total(5.0)  # the meter restarted from zero
    assert run.water(dt_util.now(), 30.0) == 110.0
    assert run.measure == "estimated"


def test_no_reading_at_the_end_is_a_lower_bound() -> None:
    run = Run(meter="sensor.total", total_at_start=1000.0, last_total=1000.0)
    run.total(1040.0)
    assert run.water(dt_util.now(), None) == 40.0
    assert run.measure == "incomplete"


def test_a_clean_run_is_measured_and_no_meter_says_nothing() -> None:
    run = Run(meter="sensor.total", total_at_start=10.0, last_total=10.0)
    assert run.water(dt_util.now(), 25.0) == 15.0
    assert run.measure == "measured"
    assert Run(meter=None).measure is None


async def _zone(hass: HomeAssistant, meter: str) -> str:
    entry = MockConfigEntry(domain=DOMAIN, title="HA Homestead")
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    hass.states.async_set("valve.bed", "closed")
    out = await hass.services.async_call(
        DOMAIN,
        "add_zone",
        {"name": "Bed", "valve_entity": "valve.bed", "flow_entity": meter},
        blocking=True,
        return_response=True,
    )
    await hass.async_block_till_done()
    return out["id"]


def _watering(hass: HomeAssistant):
    return [e for e in get_store(hass).data.events.values() if e.kind == "watering"]


async def test_flow_rate_gap_is_filled_and_flagged(hass: HomeAssistant, freezer) -> None:
    hass.states.async_set("sensor.flow", "10", RATE)
    await _zone(hass, "sensor.flow")
    hass.states.async_set("valve.bed", "open")
    await hass.async_block_till_done()
    freezer.tick(timedelta(minutes=2))
    hass.states.async_set("sensor.flow", "unavailable", RATE)
    await hass.async_block_till_done()
    freezer.tick(timedelta(minutes=2))
    hass.states.async_set("sensor.flow", "10", RATE)
    await hass.async_block_till_done()
    freezer.tick(timedelta(minutes=1))
    hass.states.async_set("valve.bed", "closed")
    await hass.async_block_till_done()
    [event] = _watering(hass)
    assert event.quantity == 50.0  # 5 minutes at 10 L/min, the gap filled with the last rate
    assert event.measure == "estimated"


async def test_total_meter_reset_and_lost_at_the_end(hass: HomeAssistant, freezer) -> None:
    hass.states.async_set("sensor.water", "500", TOTAL)
    await _zone(hass, "sensor.water")
    hass.states.async_set("valve.bed", "open")
    await hass.async_block_till_done()
    freezer.tick(timedelta(minutes=2))
    hass.states.async_set("sensor.water", "530", TOTAL)
    hass.states.async_set("sensor.water", "4", TOTAL)  # restarted
    await hass.async_block_till_done()
    freezer.tick(timedelta(minutes=2))
    hass.states.async_set("sensor.water", "unavailable", TOTAL)
    hass.states.async_set("valve.bed", "closed")
    await hass.async_block_till_done()
    [event] = _watering(hass)
    assert event.quantity == 34.0  # 30 before the reset + 4 after, the end unknown
    assert event.measure == "incomplete"


async def test_meter_never_read_logs_the_run_without_water(hass: HomeAssistant, freezer) -> None:
    hass.states.async_set("sensor.water", "unavailable", TOTAL)
    await _zone(hass, "sensor.water")
    hass.states.async_set("valve.bed", "open")
    await hass.async_block_till_done()
    freezer.tick(timedelta(minutes=3))
    hass.states.async_set("valve.bed", "closed")
    await hass.async_block_till_done()
    [event] = _watering(hass)
    assert event.quantity is None and event.valve_minutes == 3
    assert event.measure == "incomplete"


async def test_events_sharing_a_window_ask_open_meteo_once(hass: HomeAssistant) -> None:
    import asyncio
    from datetime import date
    from unittest.mock import patch

    from custom_components.homestead import weather

    calls = []

    async def fake(_session, _lat, _lon, start, end, _today):
        calls.append((start, end))
        await asyncio.sleep(0)
        if len(calls) == 2:
            raise OSError("down")
        return {"t_mean": 12.0}

    today = date(2026, 12, 16)
    window = (date(2026, 6, 1), date(2026, 6, 8))
    with patch.object(weather, "_open_meteo", fake):
        first = await asyncio.gather(*(weather._shared_open_meteo(hass, *window, today) for _ in range(3)))
        assert first == [{"t_mean": 12.0}] * 3 and len(calls) == 1  # in flight: shared
        other = (date(2026, 7, 1), date(2026, 7, 8))
        try:
            await weather._shared_open_meteo(hass, *other, today)
        except OSError:
            pass
        assert await weather._shared_open_meteo(hass, *other, today) == {"t_mean": 12.0}  # retried
        assert len(calls) == 3


def _states(entity: str, rows, unit: str | None = None):
    from datetime import datetime

    from homeassistant.core import State

    attrs = {"unit_of_measurement": unit} if unit else {}
    return [
        State(entity, value, attrs, last_changed=datetime.fromisoformat(f"2026-12-15T{at}:00+00:00"))
        for at, value in rows
    ]


def _day():
    from datetime import datetime

    start = datetime.fromisoformat("2026-12-15T00:00:00+00:00")
    return start, datetime.fromisoformat("2026-12-16T00:00:00+00:00")


def test_lamp_hours_cross_midnight_and_outages_are_partial() -> None:
    from custom_components.homestead.lights import on_hours

    # on since before midnight (the history gives the state at the start), off at 03:00, on 18:00-21:00
    rows = [("00:00", "on"), ("03:00", "off"), ("18:00", "on"), ("21:00", "off")]
    assert on_hours(_states("light.shelf", rows), *_day()) == (6.0, False)
    rows = [("00:00", "on"), ("03:00", "unavailable"), ("09:00", "off")]
    assert on_hours(_states("light.shelf", rows), *_day()) == (3.0, True)
    assert on_hours([], *_day()) == (0.0, True)  # no history: unknown, not "off"


def test_energy_from_power_or_a_total() -> None:
    from custom_components.homestead.lights import energy_kwh

    power = [("00:00", "0"), ("06:00", "150"), ("18:00", "0")]
    assert energy_kwh(_states("sensor.lamp_w", power, "W"), *_day()) == (1.8, False)
    total = [("00:00", "10.0"), ("12:00", "11.5"), ("13:00", "0.3")]  # the plug restarted its counter
    assert energy_kwh(_states("sensor.lamp_kwh", total, "kWh"), *_day()) == (1.8, False)


def test_grid_price_from_the_energy_dashboard() -> None:
    from homeassistant.core import State

    from custom_components.homestead.lights import grid_price

    fixed = {"energy_sources": [{"type": "grid", "flow_from": [{"number_energy_price": 0.25}]}]}
    assert grid_price(fixed, {}) == 0.25
    entity = {"energy_sources": [{"type": "grid", "entity_energy_price": "sensor.price"}]}
    states = {"sensor.price": State("sensor.price", "210", {"unit_of_measurement": "EUR/MWh"})}
    assert grid_price(entity, states) == 0.21
    assert grid_price({"energy_sources": [{"type": "solar"}]}, {}) is None


async def test_days_are_kept_with_their_cost(hass: HomeAssistant) -> None:
    from datetime import date
    from unittest.mock import patch

    from custom_components.homestead import lights

    zone_id = await _zone(hass, "sensor.none")
    store = get_store(hass)
    store.data.zones[zone_id].light_entity = "light.shelf"
    store.data.zones[zone_id].light_power_entity = "sensor.lamp_w"
    log = hass.data[lights.LIGHTS]

    async def history(_hass, ids, start, end):
        if start is None:
            return {}
        lamp = [("00:00", "off"), ("06:00", "on"), ("18:00", "off")]
        power = [("00:00", "0"), ("06:00", "150"), ("18:00", "0")]
        return {
            "light.shelf": _states("light.shelf", lamp),
            "sensor.lamp_w": _states("sensor.lamp_w", power, "W"),
        }

    async def price(_hass):
        return {"price": 0.3, "currency": "EUR"}

    with (
        patch.object(lights, "_history", history),
        patch.object(lights, "async_energy_price", price),
        patch.object(lights, "_bounds", lambda d: _day() if d == date(2026, 12, 15) else (None, None)),
    ):
        assert await log.async_record(date(2026, 12, 16)) == 1
        assert await log.async_record(date(2026, 12, 16)) == 0  # kept once
    assert log.days[zone_id]["2026-12-15"] == {"h": 12.0, "kwh": 1.8, "cost": 0.54}
