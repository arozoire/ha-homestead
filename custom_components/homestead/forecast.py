"""Garden weather outlook: the coming days, frost dates and past extremes, alerts and their notifications.

Forecast: the chosen HA weather entity (no extra calls), else Open-Meteo.
History (frost dates, extremes): the user's temperature and rain sensors first (recorder daily
long-term statistics), Open-Meteo for the years or values they lack. Kept in ``.storage/homestead.climate``.
Forecast versions and what the sensors measured (how far it can be trusted): ``.storage/homestead.forecasts``.
"""

from __future__ import annotations

import asyncio
import logging
from collections.abc import Callable
from datetime import date, datetime, timedelta
from typing import Any

import aiohttp
from homeassistant.const import UnitOfTemperature
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.dispatcher import async_dispatcher_connect, async_dispatcher_send
from homeassistant.helpers.storage import Store
from homeassistant.helpers.translation import async_get_translations
from homeassistant.loader import async_get_integration
from homeassistant.util import dt as dt_util
from homeassistant.util.unit_conversion import PressureConverter, TemperatureConverter

from . import forecast_log
from .climate import (
    CHILL_NEEDS,
    chill_hours,
    chill_start,
    gdd_by_year,
    gdd_today,
    parse_hourly,
    soil_days,
    weekly_normals,
    year_figures,
)
from .const import (
    CONF_ALERT_NOTIFY,
    CONF_HEAT_DAYS,
    CONF_HEAT_EXTREME,
    CONF_HEAT_MAX,
    CONF_HEAT_NIGHT,
    CONF_NOTIFY,
    CONF_OPEN_METEO,
    CONF_PRESSURE,
    CONF_RAIN,
    CONF_TEMPERATURE,
    CONF_WEATHER_ENTITY,
    DEFAULT_ALERT_NOTIFY,
    DOMAIN,
    SIGNAL_DATA_UPDATED,
    SIGNAL_OUTLOOK_UPDATED,
)
from .crops import compute_for_panel, crop_hint, crop_traits
from .models import SHELTER_COLD_C, entity_list, is_heated, is_indoor, mean_reading, zone_soil_sensors
from .notify import async_send
from .outlook import (
    YOUNG_DAYS,
    PlantRisk,
    Thresholds,
    advice,
    alerts,
    daily_from_statistics,
    extremes,
    frost_dates,
    merge_days,
    parse_ha_forecast,
    parse_open_meteo_daily,
)
from .store import HomesteadStore
from .units import IMPERIAL, METRIC, resolve_units, temperature_text
from .water import beds_balance, parse_water_days, sensor_plants, young_trees, zones_balance
from .weather import STATISTICS_UNITS

_LOGGER = logging.getLogger(__name__)

SOIL_HISTORY_DAYS = 42
GAUGE_HOURS = 20  # hours a rain gauge must have recorded for its day to count
OUTLOOK = f"{DOMAIN}_outlook"
CROP_DEFAULTS = f"{DOMAIN}_crop_defaults"
CLIMATE_STORAGE_KEY = f"{DOMAIN}.climate"
FORECASTS_STORAGE_KEY = f"{DOMAIN}.forecasts"
FORECAST_REFRESH = timedelta(hours=3)
WATER_KEEP = timedelta(hours=24)  # Open-Meteo not answering: the last rain and evaporation stay this long
WORSE_C = 3.0  # an alert already sent is sent again when it gets this much colder or hotter
HISTORY_YEARS = 10
HISTORY_MAX_AGE = timedelta(days=30)
FORECAST_API = "https://api.open-meteo.com/v1/forecast"
ARCHIVE_API = "https://archive-api.open-meteo.com/v1/archive"
FORECAST_DAILY = (
    "temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,"
    "wind_speed_10m_max,wind_gusts_10m_max,weather_code"
)
ARCHIVE_DAILY = "temperature_2m_max,temperature_2m_min,precipitation_sum,weather_code"
WATER_DAILY = (
    "precipitation_sum,et0_fao_evapotranspiration,temperature_2m_max,temperature_2m_min,weather_code"
)


async def async_crops(hass: HomeAssistant) -> dict[str, Any]:
    """The built-in crops worked out for this garden, as the panel reads them, and the comparison of its
    climate with the reference table's (``crops.compute_for_panel``).

    Saved with the climate (``.storage/homestead.climate``): a restart reads it. It is worked out again, in
    the executor, only when the climate history is refreshed, the user's choice changes or the
    integration version changes."""
    outlook = get_outlook(hass)
    climate = outlook.climate if outlook else {}
    weeks = climate.get("weeks") or None
    frost = climate.get("frost") or None
    choice = outlook.crop_choice() if outlook else "auto"
    version = str((await async_get_integration(hass, DOMAIN)).version)
    key = [version, climate.get("computed_on") if weeks else None, frost, choice]
    cache: dict[str, Any] = outlook.crops if outlook else hass.data.setdefault(CROP_DEFAULTS, {})
    if cache.get("key") == key:
        return cache
    lock: asyncio.Lock = hass.data.setdefault(f"{CROP_DEFAULTS}_lock", asyncio.Lock())
    async with lock:
        if cache.get("key") != key:
            result = await hass.async_add_executor_job(compute_for_panel, weeks, frost, choice)
            cache.clear()
            cache.update(result, key=key)
            if outlook:
                await outlook.async_save()
    return cache


async def async_crop_defaults(hass: HomeAssistant) -> dict[str, dict[str, Any]]:
    """The crop table (see ``async_crops``), keyed by normalized species name."""
    return (await async_crops(hass))["crops"]


def get_outlook(hass: HomeAssistant) -> Outlook | None:
    return hass.data.get(OUTLOOK)


def thresholds_from(options: dict[str, Any]) -> Thresholds:
    base = Thresholds()
    return Thresholds(
        heat_max=float(options.get(CONF_HEAT_MAX, base.heat_max)),
        heat_night=float(options.get(CONF_HEAT_NIGHT, base.heat_night)),
        heat_days=int(options.get(CONF_HEAT_DAYS, base.heat_days)),
        heat_extreme=float(options.get(CONF_HEAT_EXTREME, base.heat_extreme)),
    )


async def _open_meteo(hass: HomeAssistant, url: str, params: dict[str, Any]) -> list[dict[str, Any]]:
    session = async_get_clientsession(hass)
    query = {
        "latitude": hass.config.latitude,
        "longitude": hass.config.longitude,
        "timezone": "auto",
        **params,
    }
    async with session.get(url, params=query, timeout=aiohttp.ClientTimeout(total=30)) as response:
        response.raise_for_status()
        return parse_open_meteo_daily(await response.json())


async def async_fetch_water(
    hass: HomeAssistant, options: dict[str, Any]
) -> tuple[list[dict[str, Any]], list[tuple[str, float]]]:
    """Rain, evapotranspiration and temperatures of the last 45 days and the next week, plus the hourly
    soil temperature forecast at 6 cm (Open-Meteo only)."""
    if not options.get(CONF_OPEN_METEO, True):
        return [], []
    session = async_get_clientsession(hass)
    query = {
        "latitude": hass.config.latitude,
        "longitude": hass.config.longitude,
        "timezone": "auto",
        "daily": WATER_DAILY,
        "hourly": "soil_temperature_6cm",
        "past_days": 45,
        "forecast_days": 7,
    }
    try:
        async with session.get(
            FORECAST_API, params=query, timeout=aiohttp.ClientTimeout(total=30)
        ) as response:
            response.raise_for_status()
            raw = await response.json()
            return parse_water_days(raw), parse_hourly(raw, "soil_temperature_6cm")
    except Exception as err:  # noqa: BLE001 - no balance this time, the rest of the outlook still works
        _LOGGER.debug("Open-Meteo water balance failed: %s", err)
        return [], []


async def async_gauge_rain(hass: HomeAssistant, options: dict[str, Any], start: date) -> dict[str, float]:
    """Rain (mm) the own gauges measured on each finished day since ``start``; several gauges are averaged.

    Only days recorded almost whole: a gauge that was off or just installed would hide the rain it missed.
    """
    gauges = entity_list(options.get(CONF_RAIN))
    midnight = datetime.combine(start, datetime.min.time(), dt_util.get_default_time_zone())
    rows = await _statistics(hass, set(gauges), midnight, dt_util.start_of_local_day(), "hour", {"change"})
    by_day: dict[str, list[float]] = {}
    for gauge in gauges:
        hours: dict[str, list[float]] = {}
        for row in rows.get(gauge, []):
            if row.get("change") is not None and (when := _row_time(row)):
                hours.setdefault(when.date().isoformat(), []).append(max(row["change"], 0))
        for day, values in hours.items():
            if len(values) >= GAUGE_HOURS:
                by_day.setdefault(day, []).append(sum(values))
    return {day: round(sum(values) / len(values), 1) for day, values in by_day.items()}


async def _hourly_temperatures(
    hass: HomeAssistant, url: str, params: dict[str, Any]
) -> list[tuple[str, float]]:
    session = async_get_clientsession(hass)
    query = {"latitude": hass.config.latitude, "longitude": hass.config.longitude, "timezone": "auto"}
    query |= {"hourly": "temperature_2m", **params}
    async with session.get(url, params=query, timeout=aiohttp.ClientTimeout(total=60)) as response:
        response.raise_for_status()
        return parse_hourly(await response.json(), "temperature_2m")


async def async_fetch_chill(hass: HomeAssistant, options: dict[str, Any]) -> dict[str, Any]:
    """Cold hours of this winter from 1 November (Open-Meteo hourly temperatures)."""
    now = dt_util.now()
    start = chill_start(now.date())
    if start is None or not options.get(CONF_OPEN_METEO, True):
        return {}
    days = (now.date() - start).days + 1
    try:
        if days <= 90:
            hours = await _hourly_temperatures(hass, FORECAST_API, {"past_days": days, "forecast_days": 1})
        else:  # the forecast API keeps 92 days: the archive for the older part of the winter
            end = now.date() - timedelta(days=6)
            archive = {"start_date": start.isoformat(), "end_date": end.isoformat()}
            hours = await _hourly_temperatures(hass, ARCHIVE_API, archive)
            hours += await _hourly_temperatures(hass, FORECAST_API, {"past_days": 7, "forecast_days": 1})
    except Exception as err:  # noqa: BLE001
        _LOGGER.debug("Open-Meteo hourly temperatures failed: %s", err)
        return {}
    until = now.strftime("%Y-%m-%dT%H:00")
    return {
        "since": start.isoformat(),
        "hours": chill_hours(hours, start, until),
        "on": now.date().isoformat(),
    }


def _with_sensor_state(
    hass: HomeAssistant, data: Any, zones: dict[str, dict[str, Any]]
) -> dict[str, dict[str, Any]]:
    """Each zone's balance says whether it has a moisture sensor and whether it answers ("ok",
    "unavailable" or None for none): a sensor that does not answer is part of why the advice is a guess."""
    for zone_id, balance in zones.items():
        entities = zone_soil_sensors(data, zone_id).get("moisture") or []
        if not entities:
            balance["sensor"] = None
        else:
            balance["sensor"] = "ok" if sensor_readings(hass, entities) else "unavailable"
    return zones


def _mean_by_day(series: list[dict[str, float]]) -> dict[str, float]:
    """Several probes in one: the mean of each day all of them have (one missing would shift the level)."""
    full = [s for s in series if s]
    if not full:
        return {}
    common = set(full[0]).intersection(*full[1:])
    return {day: sum(s[day] for s in full) / len(full) for day in common}


def _zone_moisture(hass: HomeAssistant, data: Any) -> dict[str, float]:
    """Soil moisture now of each zone with its own (or a parent's) moisture sensor."""
    out = {}
    for zone in data.zones.values():
        entities = zone_soil_sensors(data, zone.id).get("moisture") or []
        if (value := mean_reading(entities, sensor_readings(hass, entities))) is not None:
            out[zone.id] = value
    return out


def sensor_readings(hass: HomeAssistant, entities: list[str]) -> dict[str, float]:
    """Numeric states of these sensors (unavailable or unknown ones left out)."""
    out = {}
    for entity_id in entities:
        if state := hass.states.get(entity_id):
            try:
                out[entity_id] = float(state.state)
            except ValueError:
                continue
    return out


def celsius_readings(hass: HomeAssistant, entities: list[str]) -> dict[str, float]:
    """Temperature sensors in °C, whatever unit they report."""
    out = {}
    for entity_id, value in sensor_readings(hass, entities).items():
        unit = hass.states.get(entity_id).attributes.get("unit_of_measurement")
        if unit in (UnitOfTemperature.FAHRENHEIT, UnitOfTemperature.KELVIN):
            value = TemperatureConverter.convert(value, unit, UnitOfTemperature.CELSIUS)
        out[entity_id] = value
    return out


async def _forecast_from_entity(hass: HomeAssistant, entity_id: str) -> list[dict[str, Any]]:
    response = await hass.services.async_call(
        "weather",
        "get_forecasts",
        {"entity_id": entity_id, "type": "daily"},
        blocking=True,
        return_response=True,
    )
    items = []
    for item in (response or {}).get(entity_id, {}).get("forecast") or []:
        when = dt_util.parse_datetime(str(item.get("datetime") or ""))
        if when is not None:  # daily forecasts often start at local midnight, written in UTC
            items.append({**item, "datetime": dt_util.as_local(when).date().isoformat()})
    state = hass.states.get(entity_id)
    return parse_ha_forecast(items, dict(state.attributes) if state else {})


async def async_fetch_forecast(hass: HomeAssistant, options: dict[str, Any]) -> tuple[list[dict], str | None]:
    """(days, source): the weather entity first, Open-Meteo if allowed; ``[]`` when nothing answers."""
    if entity_id := options.get(CONF_WEATHER_ENTITY):
        try:
            if days := await _forecast_from_entity(hass, entity_id):
                return days, entity_id
        except Exception as err:  # noqa: BLE001 - a broken weather entity must not break the panel
            _LOGGER.debug("Forecast from %s failed: %s", entity_id, err)
    if options.get(CONF_OPEN_METEO, True):
        try:
            return await _open_meteo(
                hass, FORECAST_API, {"daily": FORECAST_DAILY, "forecast_days": 16}
            ), "open-meteo"
        except Exception as err:  # noqa: BLE001
            _LOGGER.debug("Open-Meteo forecast failed: %s", err)
    return [], None


async def _sensor_days(
    hass: HomeAssistant, options: dict[str, Any], start: date, end: date
) -> dict[str, dict]:
    temp, rain = entity_list(options.get(CONF_TEMPERATURE)), entity_list(options.get(CONF_RAIN))
    ids = {*temp, *rain}
    if "recorder" not in hass.config.components or not ids:
        return {}
    from homeassistant.components.recorder import get_instance  # noqa: PLC0415
    from homeassistant.components.recorder.statistics import statistics_during_period  # noqa: PLC0415

    tz = dt_util.get_default_time_zone()
    rows = await get_instance(hass).async_add_executor_job(
        statistics_during_period,
        hass,
        dt_util.as_utc(datetime.combine(start, datetime.min.time(), tz)),
        dt_util.as_utc(datetime.combine(end + timedelta(days=1), datetime.min.time(), tz)),
        ids,
        "day",
        STATISTICS_UNITS,
        {"min", "max", "change"},
    )

    def dated(series: list[dict]) -> list[dict]:
        out = []
        for row in series:
            begin = row.get("start")
            when = dt_util.utc_from_timestamp(begin) if isinstance(begin, int | float) else begin
            if isinstance(when, datetime):
                out.append({**row, "date": dt_util.as_local(when).date().isoformat()})
        return out

    return daily_from_statistics(
        [r for e in temp for r in dated(rows.get(e, []))], [r for e in rain for r in dated(rows.get(e, []))]
    )


async def _statistics(
    hass: HomeAssistant, ids: set[str], start: datetime, end: datetime, period: str, types: set[str]
) -> dict[str, list[dict]]:
    if "recorder" not in hass.config.components or not ids:
        return {}
    from homeassistant.components.recorder import get_instance  # noqa: PLC0415
    from homeassistant.components.recorder.statistics import statistics_during_period  # noqa: PLC0415

    return await get_instance(hass).async_add_executor_job(
        statistics_during_period,
        hass,
        dt_util.as_utc(start),
        dt_util.as_utc(end),
        ids,
        period,
        STATISTICS_UNITS,
        types,
    )


def _row_time(row: dict) -> datetime | None:
    begin = row.get("start")
    when = dt_util.utc_from_timestamp(begin) if isinstance(begin, int | float) else begin
    return dt_util.as_local(when) if isinstance(when, datetime) else None


def _to_hpa(hass: HomeAssistant, entity_id: str) -> Callable[[float], float]:
    """Pressure sensors in mbar, inHg, kPa…: the recorder keeps the sensor's own unit."""
    state = hass.states.get(entity_id)
    unit = state.attributes.get("unit_of_measurement") if state else None
    if not unit or unit == "hPa" or unit not in PressureConverter.VALID_UNITS:
        return lambda value: value
    return lambda value: PressureConverter.convert(value, unit, "hPa")


async def async_pressure_hours(
    hass: HomeAssistant, options: dict[str, Any], start: datetime, end: datetime
) -> list[tuple[datetime, float]]:
    """Hourly mean pressure in hPa (several sensors averaged), oldest first."""
    ids = entity_list(options.get(CONF_PRESSURE))
    rows = await _statistics(hass, set(ids), start, end, "hour", {"mean"})
    hours: dict[datetime, list[float]] = {}
    for entity_id in ids:
        convert = _to_hpa(hass, entity_id)
        for row in rows.get(entity_id, []):
            if (when := _row_time(row)) is not None and row.get("mean") is not None:
                hours.setdefault(when, []).append(convert(row["mean"]))
    return [(when, sum(v) / len(v)) for when, v in sorted(hours.items())]


async def async_actuals(
    hass: HomeAssistant, options: dict[str, Any], days: list[str]
) -> dict[str, dict[str, Any]]:
    """What the own sensors measured on those days: minimum, maximum, rain, largest pressure fall."""
    if not days:
        return {}
    start, end = date.fromisoformat(days[0]), date.fromisoformat(days[-1])
    measured = await _sensor_days(hass, options, start, end)
    tz = dt_util.get_default_time_zone()
    hours = await async_pressure_hours(
        hass,
        options,
        datetime.combine(start - timedelta(days=1), datetime.min.time(), tz),
        datetime.combine(end + timedelta(days=1), datetime.min.time(), tz),
    )
    drops = forecast_log.pressure_drop(hours)
    out = {}
    for day in days:
        actual = {k: v for k, v in (measured.get(day) or {}).items() if k != "date"}
        if hours and day in drops:
            actual["p_drop"] = drops[day]
        if actual:
            out[day] = actual
    return out


async def async_today_so_far(
    hass: HomeAssistant, options: dict[str, Any]
) -> tuple[dict[str, Any], float | None]:
    """Today until the last full hour (minimum, maximum, rain) and the pressure change of the last 3 hours."""
    now = dt_util.now()
    midnight = dt_util.start_of_local_day()
    temp, rain = entity_list(options.get(CONF_TEMPERATURE)), entity_list(options.get(CONF_RAIN))
    rows = await _statistics(hass, {*temp, *rain}, midnight, now, "hour", {"min", "max", "change"})
    so_far: dict[str, Any] = {}
    lows = [r["min"] for e in temp for r in rows.get(e, []) if r.get("min") is not None]
    highs = [r["max"] for e in temp for r in rows.get(e, []) if r.get("max") is not None]
    if lows:
        so_far["t_min"] = round(min(lows), 1)
    if highs:
        so_far["t_max"] = round(max(highs), 1)
    sums = [sum(max(r.get("change") or 0, 0) for r in rows.get(e, [])) for e in rain if rows.get(e)]
    if sums:
        so_far["rain_mm"] = round(sum(sums) / len(sums), 1)
    pressure = None
    ids = entity_list(options.get(CONF_PRESSURE))
    if ids:
        hours = await async_pressure_hours(hass, options, now - timedelta(hours=4), now)
        current = [_to_hpa(hass, e)(v) for e, v in sensor_readings(hass, ids).items()]
        before = [v for when, v in hours if now - when >= timedelta(hours=3)]
        if current and before:
            pressure = round(sum(current) / len(current) - before[-1], 1)
    return so_far, pressure


async def async_history(
    hass: HomeAssistant, options: dict[str, Any], thresholds: Thresholds
) -> dict[str, Any]:
    """Frost dates and past extremes from the last years: own sensors, Open-Meteo for the rest."""
    today = dt_util.now().date()
    start, end = today.replace(year=today.year - HISTORY_YEARS, month=1, day=1), today - timedelta(days=6)
    sources = []
    sensors: dict[str, dict] = {}
    try:
        sensors = await _sensor_days(hass, options, start, end)
    except Exception as err:  # noqa: BLE001
        _LOGGER.debug("Recorder statistics for the climate failed: %s", err)
    if sensors:
        sources.append("sensors")
    remote: list[dict] = []
    if options.get(CONF_OPEN_METEO, True):
        try:
            params = {"daily": ARCHIVE_DAILY, "start_date": start.isoformat(), "end_date": end.isoformat()}
            remote = await _open_meteo(hass, ARCHIVE_API, params)
        except Exception as err:  # noqa: BLE001
            _LOGGER.debug("Open-Meteo archive failed: %s", err)
    if remote:
        sources.append("open-meteo")
    days = merge_days(sensors, remote)
    return {
        "computed_on": today.isoformat(),
        "frost": frost_dates(days),
        "extremes": extremes(days, thresholds),
        "gdd": gdd_by_year(days),
        "weeks": weekly_normals(days),
        "years": year_figures(days),
        "sources": sources,
        "metric": True,
        "first_day": days[0]["date"] if days else None,
        # Open-Meteo asked and silent: not the whole history, to be asked again
        "partial": bool(options.get(CONF_OPEN_METEO, True)) and not remote,
    }


def _task_plants(data: Any, task: Any) -> set[str]:
    """The plants a task is about: its own, and those in its zones."""
    plants = {task.planting_id, *task.planting_ids} - {None}
    zones: set[str] = set()
    for zone_id in filter(None, (task.zone_id, *task.zone_ids)):
        zones |= {zone_id, *data.zone_descendants(zone_id)}
    return plants | {p.id for p in data.plantings.values() if p.zone_id in zones}


class Outlook:
    """Forecast, alerts and climate of one config entry; refreshed every few hours."""

    def __init__(self, hass: HomeAssistant, store: HomesteadStore, options: dict[str, Any]) -> None:
        self.hass = hass
        self.store = store
        self.options = options
        self.thresholds = thresholds_from(options)
        self.forecast: list[dict[str, Any]] = []
        self.source: str | None = None
        self.alerts: list[dict[str, Any]] = []
        self.advice: dict[str, dict[str, Any]] = {}
        self.water_days: list[dict[str, Any]] = []
        self.water_fetched: str | None = None
        self.water: dict[str, Any] = {}
        self.soil_hours: list[tuple[str, float]] = []
        self.chill: dict[str, Any] = {}
        self.soil_history: dict[str, dict[str, float]] = {}  # moisture probes: daily means by date
        self._soil_history_for: tuple | None = None
        self.gdd: dict[str, Any] = {}
        self.climate: dict[str, Any] = {}
        self.updated: str | None = None
        self._notified: list[dict[str, Any]] = []
        self.crops: dict[str, Any] = {}
        self._storage: Store = Store(hass, 1, CLIMATE_STORAGE_KEY)
        self.log: dict[str, Any] = {}
        self.trust: dict[str, Any] = {}
        self._log_storage: Store = Store(hass, 1, FORECASTS_STORAGE_KEY)

    async def async_load(self) -> None:
        saved = await self._storage.async_load() or {}
        self.climate = saved.get("climate") or {}
        self.crops = saved.get("crops") or {}
        self._notified = [{"key": s} if isinstance(s, str) else s for s in saved.get("notified") or []]
        self.log = await self._log_storage.async_load() or {}

    async def async_save(self) -> None:
        data = {"climate": self.climate, "crops": self.crops, "notified": self._notified}
        await self._storage.async_save(data)

    def crop_choice(self) -> str:
        """Which months the crops use: auto, reference or computed (``settings.crop_calendar``)."""
        return self.store.data.settings.get("crop_calendar") or "auto"

    async def async_remove(self) -> None:
        await self._storage.async_remove()
        await self._log_storage.async_remove()

    async def _async_track_forecast(self) -> None:
        """Keep the new forecast where it changed, the measurements of the days just over, the summary."""
        now = dt_util.now()
        today = now.date()
        changed = forecast_log.record(self.log, self.forecast, now.replace(tzinfo=None))
        try:
            measured = await async_actuals(
                self.hass, self.options, forecast_log.missing_actuals(self.log, today)
            )
            so_far, pressure = await async_today_so_far(self.hass, self.options)
        except Exception as err:  # noqa: BLE001 - the recorder must not break the forecast
            _LOGGER.debug("Sensor statistics for the forecast check failed: %s", err)
            measured, so_far, pressure = {}, {}, None
        for day, actual in measured.items():
            forecast_log.set_actual(self.log, day, actual)
        forecast_log.prune(self.log, today)
        summary = forecast_log.stats(self.log)
        self.trust = {
            "stats": summary,
            "days": forecast_log.reliability(self.log, summary, today),
            "today": forecast_log.today_check(self.log, today, so_far, pressure),
            "correction": forecast_log.night_correction(summary),
            "pressure": bool(entity_list(self.options.get(CONF_PRESSURE))),
            "sensors": bool(
                entity_list(self.options.get(CONF_TEMPERATURE)) or entity_list(self.options.get(CONF_RAIN))
            ),
        }
        if changed or measured:
            await self._log_storage.async_save(self.log)

    def past_days(self, count: int) -> list[dict[str, Any]]:
        return forecast_log.past_days(self.log, dt_util.now().date(), count)

    def day_history(self, day: str) -> dict[str, Any]:
        entry = (self.log.get("days") or {}).get(day) or {}
        return {"date": day, "versions": entry.get("versions") or [], "actual": entry.get("actual")}

    def _stale(self) -> bool:
        computed = self.climate.get("computed_on")
        # Saved before these existed ("metric": before 0.36.1 sensors in °F or inches were read as °C and mm)
        if not {"weeks", "years", "metric"} <= self.climate.keys():
            return True
        return not computed or date.fromisoformat(computed) + HISTORY_MAX_AGE <= dt_util.now().date()

    async def async_plant_risks(self) -> list[PlantRisk]:
        table = await async_crop_defaults(self.hass)
        today = dt_util.now().date()
        risks = []
        for planting in self.store.data.growing_plantings(today):
            if is_indoor(self.store.data, planting) or is_heated(self.store.data, planting):
                continue  # houseplants and heated trays: no outdoor frost, no heatwave
            traits = (
                crop_traits(
                    planting.species, table, list(self.store.data.crops.values()), crop_hint(planting)
                )
                or {}
            )
            started = max(filter(None, [planting.sown_on, planting.planted_on]), default=None)
            young = bool(started) and date.fromisoformat(started) + timedelta(days=YOUNG_DAYS) > today
            risks.append(
                PlantRisk(
                    planting.id,
                    traits.get("hardiness_c"),
                    traits.get("heat_max_c"),
                    young,
                    bool(traits.get("warm")),
                )
            )
        return risks

    async def _async_evaluate(self) -> None:
        """Alerts and per-activity advice from the forecast already fetched."""
        risks = await self.async_plant_risks()
        # Nights colder than forecast here: the measured offset moves the minimum.
        local = forecast_log.corrected(self.forecast, self.trust.get("correction"))
        self.alerts = alerts(local, risks, self.thresholds) + self._shelter_alerts()
        tender = {r.id for r in risks if r.warm or (r.hardiness_c is not None and r.hardiness_c > 0)}
        self.advice = {}
        for task in self.store.data.tasks.values():
            if task.done_on:
                continue
            tender_plant = bool(tender & _task_plants(self.store.data, task))
            verdict = advice(task.kind, self.forecast, task.due_on, tender_plant)
            if verdict is not None:
                self.advice[task.id] = verdict
        today = dt_util.now().date()
        data = self.store.data
        readings = sensor_readings(self.hass, [e for p in data.plantings.values() for e in p.moisture_entity])
        self.water = {
            "days": self.water_days,
            **self.water_balances(),
            "fetched": self.water_fetched,
            "young": young_trees(data, self.water_days, today, readings),
            "plants": sensor_plants(data, readings),
        }
        series = self.climate.get("gdd") or {}
        now_gdd = gdd_today(series, self.water_days, today)
        same_day = {
            year: values[min(len(values), today.timetuple().tm_yday) - 1]
            for year, values in series.items()
            if values and year != str(today.year) and len(values) >= today.timetuple().tm_yday - 1
        }
        self.gdd = {"today": now_gdd, "years": same_day} if now_gdd is not None else {}

    async def _async_soil_history(self) -> None:
        """Daily means of the zones' moisture probes for the last weeks, once a day (or with a new probe)."""
        probes = {e for z in self.store.data.zones.values() for e in z.soil_moisture_entity}
        today = dt_util.now().date()
        if self._soil_history_for == (today, probes):
            return
        midnight = dt_util.start_of_local_day()
        rows = await _statistics(
            self.hass, probes, midnight - timedelta(days=SOIL_HISTORY_DAYS), midnight, "day", {"mean"}
        )
        self.soil_history = {
            entity: {
                dt_util.as_local(when).date().isoformat(): row["mean"]
                for row in rows.get(entity, [])
                if row.get("mean") is not None and (when := _row_time(row))
            }
            for entity in probes
        }
        self._soil_history_for = (today, probes)

    def water_balances(self) -> dict[str, dict[str, dict[str, Any]]]:
        """Water balance now of the main zones, and of the beds with a valve of their own."""
        data, today = self.store.data, dt_util.now().date()
        soil = _zone_moisture(self.hass, data)
        # Its own probe only: the one of a zone above says little about this one's water.
        history = {
            z.id: _mean_by_day([self.soil_history.get(e) or {} for e in z.soil_moisture_entity])
            for z in data.zones.values()
            if z.soil_moisture_entity
        }
        return {
            key: _with_sensor_state(self.hass, data, balances(data, self.water_days, today, soil, history))
            for key, balances in (("zones", zones_balance), ("beds", beds_balance))
        }

    def async_listen(self) -> Callable[[], None]:
        """Re-evaluate when plantings or tasks change; returns the unsubscribe."""

        # A CSV import saves once per row: one evaluation at a time, plus one more if data changed meanwhile.
        state = {"running": False, "dirty": False}

        async def changed() -> None:
            try:
                while state["dirty"]:
                    state["dirty"] = False
                    await self._async_evaluate()
            finally:
                state["running"] = False
            async_dispatcher_send(self.hass, SIGNAL_OUTLOOK_UPDATED)

        @callback
        def on_data() -> None:
            state["dirty"] = True
            if not state["running"]:
                state["running"] = True
                self.hass.async_create_task(changed(), f"{DOMAIN} outlook re-evaluation")

        return async_dispatcher_connect(self.hass, SIGNAL_DATA_UPDATED, on_data)

    async def async_refresh(self, history: bool = False) -> None:
        self.forecast, self.source = await async_fetch_forecast(self.hass, self.options)
        today = dt_util.now().date().isoformat()
        self.forecast = [d for d in self.forecast if d["date"] >= today]
        await self._async_track_forecast()
        water_days, soil_hours = await async_fetch_water(self.hass, self.options)
        if water_days or not self.options.get(CONF_OPEN_METEO, True):
            self.water_days, self.soil_hours = water_days, soil_hours
            self.water_fetched = dt_util.now().isoformat() if water_days else None
        elif self.water_fetched and dt_util.now() - datetime.fromisoformat(self.water_fetched) > WATER_KEEP:
            self.water_days, self.soil_hours = [], []  # too old to say anything about today
        if self.water_days:
            gauge = await async_gauge_rain(
                self.hass, self.options, date.fromisoformat(self.water_days[0]["date"])
            )
            self.water_days = [
                {**d, "rain_mm": gauge[d["date"]], "rain_from": "sensor"} if d["date"] in gauge else d
                for d in self.water_days
            ]
        await self._async_soil_history()
        if self.chill.get("on") != dt_util.now().date().isoformat():
            chill = await async_fetch_chill(self.hass, self.options)
            if chill or chill_start(dt_util.now().date()) is None:
                self.chill = chill
        if history or self._stale():
            climate = await async_history(self.hass, self.options, self.thresholds)
            if climate.pop("partial"):
                climate["computed_on"] = None  # tried again at the next refresh
            # A failed answer does not wipe the history worked out before.
            if climate["computed_on"] or not self.climate.get("first_day"):
                self.climate = climate
        await self._async_evaluate()
        self.updated = dt_util.now().isoformat()
        await self._async_notify()
        await self.async_save()
        async_dispatcher_send(self.hass, SIGNAL_OUTLOOK_UPDATED)

    def _shelter_alerts(self) -> list[dict[str, Any]]:
        """A heated shelter whose air sensor (a garage) is now below SHELTER_COLD_C, with plants inside."""
        data = self.store.data
        today = dt_util.now().date().isoformat()
        out = []
        for zone in data.zones.values():
            if zone.shelter != "heated" or not zone.air_entity:
                continue
            value = mean_reading(zone.air_entity, celsius_readings(self.hass, zone.air_entity))
            if value is None or value >= SHELTER_COLD_C:
                continue
            inside = {zone.id, *data.zone_descendants(zone.id)}
            plants = [p.id for p in data.growing_plantings(dt_util.now().date()) if p.zone_id in inside]
            if plants:
                out.append(
                    {
                        "kind": "shelter_cold",
                        "start": today,
                        "end": today,
                        "value": round(value, 1),
                        "plantings": plants,
                        "zone_id": zone.id,
                        "key": f"shelter_cold:{zone.id}:{today}",
                    }
                )
        return out

    def _relevant(self, alert: dict[str, Any]) -> bool:
        """Notify only if a planned activity falls in the alert days (on a plant it hits, or untargeted)."""
        if alert["kind"] == "shelter_cold":
            return True  # plants in danger now, whatever is planned
        hit = set(alert["plantings"])
        data = self.store.data
        for task in data.tasks.values():
            if task.done_on or task.due_on > alert["end"] or (task.due_until or task.due_on) < alert["start"]:
                continue
            if not hit:
                # Frost or cold that hurts none of the plants: not worth a notification.
                if alert["kind"] in ("heatwave", "heat_extreme"):
                    return True
                continue
            if not task.planting_id and not task.zone_id and not task.items:
                return True
            if hit & _task_plants(data, task):
                return True
        return False

    def _already_notified(self, alert: dict[str, Any]) -> bool:
        """The same alert, or the same frost or heat going on: every day it starts one day later in the
        forecast. Not when it hits other plants or gets much worse."""
        for sent in self._notified:
            if sent["key"] == alert["key"] and "kind" not in sent:
                return True  # sent before 0.36.1: only the key is known
            if sent.get("kind") != alert["kind"]:
                continue
            if alert["kind"] == "shelter_cold":
                if sent["key"] == alert["key"]:
                    return True
                continue
            until = (date.fromisoformat(sent["end"]) + timedelta(days=1)).isoformat()
            if alert["start"] > until or alert["end"] < sent["start"]:
                continue
            everyone = alert["kind"] in ("heatwave", "heat_extreme")
            if not everyone and not set(alert["plantings"]) <= set(sent["plantings"]):
                continue
            change = alert["value"] - sent["value"]
            if (-change if alert["kind"] in ("frost", "cold") else change) >= WORSE_C:
                continue
            sent["end"] = max(sent["end"], alert["end"])
            return True
        return False

    async def _async_notify(self) -> None:
        mode = self.options.get(CONF_ALERT_NOTIFY, DEFAULT_ALERT_NOTIFY)
        services = [s.removeprefix("notify.") for s in self.options.get(CONF_NOTIFY) or []]
        cutoff = (dt_util.now().date() - timedelta(days=30)).isoformat()
        self._notified = [
            s for s in self._notified if (s.get("end") or s["key"].rsplit(":", 1)[-1]) >= cutoff
        ]
        if mode == "off" or not services:
            return
        new = [
            a
            for a in self.alerts
            if (mode == "always" or self._relevant(a)) and not self._already_notified(a)
        ]
        if not new:
            return
        texts = await _texts(self.hass)
        for alert in new:
            message = {
                "title": texts.get("notification_title", "Garden"),
                "message": alert_text(alert, texts, self.store, resolve_units(self.hass, self.options)),
                "data": {"url": f"/{DOMAIN}", "clickAction": f"/{DOMAIN}", "tag": f"{DOMAIN}-{alert['key']}"},
            }
            for name in services:
                if self.hass.services.has_service("notify", name):
                    await async_send(self.hass, name, message)
            self._notified.append(
                {k: alert[k] for k in ("key", "kind", "start", "end", "value", "plantings")}
            )

    def as_dict(self) -> dict[str, Any]:
        return {
            "forecast": self.forecast,
            "source": self.source,
            "alerts": self.alerts,
            "advice": self.advice,
            "water": self.water,
            "chill": {**self.chill, "needs": CHILL_NEEDS} if self.chill else {},
            "gdd": self.gdd,
            "soil_forecast": soil_days(self.soil_hours),
            "climate": self.climate,
            "thresholds": vars(self.thresholds),
            "trust": self.trust,
            "updated": self.updated,
        }


async def _texts(hass: HomeAssistant) -> dict[str, str]:
    strings = await async_get_translations(hass, hass.config.language, "common", [DOMAIN])
    prefix = f"component.{DOMAIN}.common."
    return {key.removeprefix(prefix): value for key, value in strings.items() if key.startswith(prefix)}


def advice_text(verdict: dict[str, Any] | None, texts: dict[str, str]) -> str:
    """ "⚠️ rain within 48 h · better on 08/10" (empty for a good day)."""
    if not verdict or not verdict["issues"]:
        return ""
    reasons = ", ".join(texts.get(f"issue_{issue}", issue) for issue in verdict["issues"])
    text = f"⚠️ {reasons}"
    if best := verdict.get("best"):
        text += " · " + texts.get("better_on", "better on {date}").replace(
            "{date}", f"{best[8:10]}/{best[5:7]}"
        )
    return text


def alert_text(
    alert: dict[str, Any], texts: dict[str, str], store: HomesteadStore, units: str = METRIC
) -> str:
    def day(iso: str) -> str:
        return f"{iso[8:10]}/{iso[5:7]}"

    names = [store.data.plantings[p].name for p in alert["plantings"] if p in store.data.plantings]
    plants = ", ".join(names[:4]) + (" …" if len(names) > 4 else "")
    when = (
        day(alert["start"])
        if alert["start"] == alert["end"]
        else f"{day(alert['start'])}–{day(alert['end'])}"
    )
    template = texts.get(f"alert_{alert['kind']}", "{when}: {value} °C {plants}")
    text = template.replace("{when}", when).replace("{value}", temperature_text(alert["value"], units))
    if units == IMPERIAL:
        text = text.replace("°C", "°F")
    if alert["kind"] in ("heatwave", "heat_extreme") or not plants:
        return text.replace("{plants}", "").rstrip(" —:")
    return text.replace("{plants}", plants)
