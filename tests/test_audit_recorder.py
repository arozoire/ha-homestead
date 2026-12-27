"""Sensors in °F and inches (US system): the statistics come in the sensor's unit, the data is metric."""

from datetime import date, timedelta

import pytest
from homeassistant.components.recorder.models import StatisticMeanType
from homeassistant.components.recorder.statistics import async_import_statistics
from homeassistant.core import HomeAssistant
from homeassistant.util import dt as dt_util
from pytest_homeassistant.common import MockConfigEntry
from pytest_homeassistant.components.recorder.common import async_wait_recording_done

from custom_components.homestead.const import CONF_RAIN, CONF_TEMPERATURE, DOMAIN
from custom_components.homestead.forecast import _sensor_days, async_gauge_rain, get_outlook
from custom_components.homestead.models import Zone
from custom_components.homestead.weather import async_snapshot

TEMP = "sensor.outdoor_temperature"
RAIN = "sensor.rain_total"


@pytest.fixture(autouse=True)
def auto_enable_custom_integrations(recorder_mock, enable_custom_integrations):
    yield


async def test_fahrenheit_and_inches(hass: HomeAssistant) -> None:
    await hass.config.async_set_time_zone("UTC")
    hass.states.async_set(TEMP, "50", {"unit_of_measurement": "°F", "device_class": "temperature"})
    hass.states.async_set(RAIN, "1", {"unit_of_measurement": "in", "device_class": "precipitation"})
    start = dt_util.parse_datetime("2026-02-05T00:00:00+00:00")
    meta = {"source": "recorder", "name": None}
    async_import_statistics(
        hass,
        {
            **meta,
            "statistic_id": TEMP,
            "unit_of_measurement": "°F",
            "has_sum": False,
            "mean_type": StatisticMeanType.ARITHMETIC,
            "unit_class": "temperature",
        },
        [{"start": start + timedelta(hours=h), "mean": 50, "min": 32, "max": 68} for h in range(24 * 8)],
    )
    async_import_statistics(
        hass,
        {
            **meta,
            "statistic_id": RAIN,
            "unit_of_measurement": "in",
            "has_sum": True,
            "mean_type": StatisticMeanType.NONE,
            "unit_class": "distance",
        },
        [{"start": start + timedelta(hours=h), "state": h / 24, "sum": h / 24} for h in range(24 * 8 + 1)],
    )
    await async_wait_recording_done(hass)
    options = {CONF_TEMPERATURE: TEMP, CONF_RAIN: RAIN, "open_meteo": False}
    snap = await async_snapshot(hass, options, "pruning", date(2026, 2, 12))
    assert (snap["t_mean"], snap["t_min"], snap["t_max"]) == (10.0, 0.0, 20.0)
    assert snap["rain_mm"] == pytest.approx(203, abs=2)
    day = (await _sensor_days(hass, options, date(2026, 2, 8), date(2026, 2, 8)))["2026-02-08"]
    assert (day["t_min"], day["t_max"]) == (0.0, 20.0)
    assert day["rain_mm"] == pytest.approx(25.4, abs=0.2)


async def test_daily_means_of_the_moisture_probes(hass: HomeAssistant) -> None:
    await hass.config.async_set_time_zone("UTC")
    entry = MockConfigEntry(domain=DOMAIN, title="HA Homestead")
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    midnight = dt_util.start_of_local_day()
    async_import_statistics(
        hass,
        {
            "source": "recorder",
            "name": None,
            "statistic_id": "sensor.soil",
            "unit_of_measurement": "%",
            "has_sum": False,
            "mean_type": StatisticMeanType.ARITHMETIC,
            "unit_class": None,
        },
        [{"start": midnight - timedelta(hours=h), "mean": 30, "min": 28, "max": 32} for h in range(1, 73)],
    )
    await async_wait_recording_done(hass)
    zone = Zone(name="Orto", soil_moisture_entity="sensor.soil")
    entry.runtime_data.data.zones[zone.id] = zone
    outlook = get_outlook(hass)
    await outlook._async_soil_history()
    days = {(midnight - timedelta(days=i)).date().isoformat(): 30.0 for i in (1, 2, 3)}
    assert outlook.soil_history == {"sensor.soil": days}


async def _setup_gauge(hass: HomeAssistant) -> date:
    """0.1 in every hour of the last 4 days, but nothing recorded for most of the second to last."""
    await hass.config.async_set_time_zone("UTC")
    hass.states.async_set(RAIN, "1", {"unit_of_measurement": "in", "device_class": "precipitation"})
    midnight = dt_util.start_of_local_day()
    start = midnight - timedelta(days=4)
    async_import_statistics(
        hass,
        {
            "source": "recorder",
            "name": None,
            "statistic_id": RAIN,
            "unit_of_measurement": "in",
            "has_sum": True,
            "mean_type": StatisticMeanType.NONE,
            "unit_class": "distance",
        },
        [
            {"start": start + timedelta(hours=h), "state": h / 10, "sum": h / 10}
            for h in range(-1, 24 * 4)
            if not 50 <= h < 72
        ],
    )
    await async_wait_recording_done(hass)
    return midnight.date()


async def test_rain_of_the_gauge(hass: HomeAssistant) -> None:
    today = await _setup_gauge(hass)
    rain = await async_gauge_rain(hass, {CONF_RAIN: RAIN}, today - timedelta(days=4))
    # 2.4 in a day; the day with two hours recorded is left to Open-Meteo, today is not over.
    days = [(today - timedelta(days=i)).isoformat() for i in (4, 3, 2, 1)]
    assert sorted(rain) == [days[0], days[1], days[3]]
    assert rain[days[0]] == rain[days[1]] == pytest.approx(61, abs=0.1)
    assert await async_gauge_rain(hass, {}, today - timedelta(days=4)) == {}


async def test_the_gauge_replaces_the_rain_of_open_meteo(hass: HomeAssistant, monkeypatch) -> None:
    today = await _setup_gauge(hass)

    async def fetched(*_args):
        days = [today + timedelta(days=i) for i in range(-6, 3)]
        return [{"date": d.isoformat(), "rain_mm": 1.0, "et0_mm": 5.0} for d in days], []

    monkeypatch.setattr("custom_components.homestead.forecast.async_fetch_water", fetched)
    entry = MockConfigEntry(domain=DOMAIN, title="HA Homestead", options={CONF_RAIN: [RAIN]})
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    outlook = get_outlook(hass)
    await outlook.async_refresh()
    found = {d["date"]: (d["rain_mm"], d.get("rain_from")) for d in outlook.water_days}
    assert found[(today - timedelta(days=4)).isoformat()] == (pytest.approx(61, abs=0.1), "sensor")
    for i in (-6, -2, 0, 1):  # not recorded, recorded in part, not over, still to come
        assert found[(today + timedelta(days=i)).isoformat()] == (1.0, None)
