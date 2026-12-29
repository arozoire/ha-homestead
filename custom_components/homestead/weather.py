"""Weekly weather snapshot for diary events.

The user's sensors come first, read from Home Assistant long-term statistics (hourly
mean/min/max/change, kept forever); Open-Meteo (free, no account) fills what is missing.
The snapshot is stored in the event, so it survives sensor changes.
"""

from __future__ import annotations

import asyncio
import logging
import time as clock
from datetime import date, datetime, time, timedelta
from typing import Any

import aiohttp
from homeassistant.core import HomeAssistant
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.util import dt as dt_util

from .const import (
    CONF_HUMIDITY,
    CONF_OPEN_METEO,
    CONF_RAIN,
    CONF_SOIL,
    CONF_SOIL_EC,
    CONF_SOIL_TEMP,
    CONF_TEMPERATURE,
)
from .models import NO_WEATHER_KINDS, Shelter, entity_list, is_indoor, zone_shelter, zone_soil_sensors

_LOGGER = logging.getLogger(__name__)

DAYS_BEFORE = 7
# Rain right after a treatment or a sowing matters too.
DAYS_AFTER = {"treatment": 3, "sowing": 3}
# A sensor counts only if it covers at least half of the window.
MIN_COVERAGE = 0.5

ARCHIVE_API = "https://archive-api.open-meteo.com/v1/archive"
FORECAST_API = "https://api.open-meteo.com/v1/forecast"
# The archive lags a few days behind; the forecast API also serves the recent past.
ARCHIVE_DELAY_DAYS = 6
DAILY = (
    "temperature_2m_mean,temperature_2m_min,temperature_2m_max,relative_humidity_2m_mean,precipitation_sum"
)

# Events that share a window share one Open-Meteo answer (a CSV import or a refresh asks for many at once):
# kept 1 h while the window is recent (the forecast API still changes), 24 h once the archive has it.
CACHE_KEY = "homestead_open_meteo_cache"
CACHE_SIZE = 200
CACHE_RECENT_S = 3600
CACHE_ARCHIVED_S = 86400

# The recorder answers in each sensor's own unit (°F, in): the garden's data is always metric.
STATISTICS_UNITS = {"temperature": "°C", "distance": "mm"}

FIELDS = (
    "t_mean",
    "t_min",
    "t_max",
    "rh_mean",
    "rain_mm",
    "soil_mean",
    "soil_t_mean",
    "soil_t_min",
    "soil_t_max",
    "ec_mean",
)
# Only a sensor in the ground knows these: Open-Meteo is not asked for them.
SOIL_FIELDS = frozenset({"soil_mean", "soil_t_mean", "soil_t_min", "soil_t_max", "ec_mean"})


def window(kind: str, done_on: date) -> tuple[date, date]:
    """Inclusive days: the week before the event, plus a few days after for some kinds."""
    return done_on - timedelta(days=DAYS_BEFORE), done_on + timedelta(days=DAYS_AFTER.get(kind, 0))


def _avg(values: list[float]) -> float | None:
    return round(sum(values) / len(values), 1) if values else None


def summarize_statistics(
    rows: dict[str, list[dict]], sensors: dict[str, Any], hours: float
) -> dict[str, Any]:
    """Weekly values from hourly long-term statistics rows, per configured sensor (one id or several:
    several are averaged, temperature extremes are the lowest and highest of all)."""
    out: dict[str, Any] = {}

    def usable(key_name: str, key: str) -> list[list[dict]]:
        series = []
        for entity_id in entity_list(sensors.get(key_name)):
            found = [r for r in rows.get(entity_id, []) if r.get(key) is not None]
            if len(found) >= hours * MIN_COVERAGE:
                series.append(found)
        return series

    def mean(series: list[list[dict]]) -> float | None:
        return _avg([_avg([r["mean"] for r in s]) for s in series])

    if temp := usable(CONF_TEMPERATURE, "mean"):
        out["t_mean"] = mean(temp)
        out["t_min"] = round(min(r.get("min", r["mean"]) for s in temp for r in s), 1)
        out["t_max"] = round(max(r.get("max", r["mean"]) for s in temp for r in s), 1)
    if hum := usable(CONF_HUMIDITY, "mean"):
        out["rh_mean"] = mean(hum)
    if soil := usable(CONF_SOIL, "mean"):
        out["soil_mean"] = mean(soil)
    if soil_t := usable(CONF_SOIL_TEMP, "mean"):
        out["soil_t_mean"] = mean(soil_t)
        out["soil_t_min"] = round(min(r.get("min", r["mean"]) for s in soil_t for r in s), 1)
        out["soil_t_max"] = round(max(r.get("max", r["mean"]) for s in soil_t for r in s), 1)
    if ec := usable(CONF_SOIL_EC, "mean"):
        out["ec_mean"] = round(mean(ec))
    if rain := usable(CONF_RAIN, "change"):
        out["rain_mm"] = _avg([round(sum(max(r["change"], 0) for r in s), 1) for s in rain])
    return out


def parse_open_meteo(raw: dict[str, Any]) -> dict[str, Any]:
    daily = raw.get("daily") or {}

    def values(key: str) -> list[float]:
        return [v for v in daily.get(key) or [] if v is not None]

    out: dict[str, Any] = {}
    if mean := values("temperature_2m_mean"):
        out["t_mean"] = _avg(mean)
    if low := values("temperature_2m_min"):
        out["t_min"] = round(min(low), 1)
    if high := values("temperature_2m_max"):
        out["t_max"] = round(max(high), 1)
    if hum := values("relative_humidity_2m_mean"):
        out["rh_mean"] = _avg(hum)
    if rain := values("precipitation_sum"):
        out["rain_mm"] = round(sum(rain), 1)
    return out


async def _sensor_statistics(
    hass: HomeAssistant, entity_ids: set[str], start: datetime, end: datetime
) -> dict[str, list[dict]]:
    if "recorder" not in hass.config.components or not entity_ids:
        return {}
    from homeassistant.components.recorder import get_instance
    from homeassistant.components.recorder.statistics import statistics_during_period

    return await get_instance(hass).async_add_executor_job(
        statistics_during_period,
        hass,
        start,
        end,
        entity_ids,
        "hour",
        STATISTICS_UNITS,
        {"mean", "min", "max", "change"},
    )


async def _open_meteo(
    session: aiohttp.ClientSession, latitude: float, longitude: float, start: date, end: date, today: date
) -> dict[str, Any]:
    api = ARCHIVE_API if end <= today - timedelta(days=ARCHIVE_DELAY_DAYS) else FORECAST_API
    params = {
        "latitude": latitude,
        "longitude": longitude,
        "start_date": start.isoformat(),
        "end_date": min(end, today).isoformat(),
        "daily": DAILY,
        "timezone": "auto",
    }
    async with session.get(api, params=params, timeout=aiohttp.ClientTimeout(total=15)) as response:
        response.raise_for_status()
        return parse_open_meteo(await response.json())


async def _shared_open_meteo(hass: HomeAssistant, start: date, end: date, today: date) -> dict[str, Any]:
    """Open-Meteo for a window, asked once for all the events that share it; a failure is not kept."""
    lat, lon = hass.config.latitude, hass.config.longitude
    archived = end <= today - timedelta(days=ARCHIVE_DELAY_DAYS)
    key = (round(lat, 4), round(lon, 4), start.isoformat(), min(end, today).isoformat(), archived)
    cache: dict[tuple, tuple[float, asyncio.Future]] = hass.data.setdefault(CACHE_KEY, {})
    now = clock.monotonic()
    hit = cache.get(key)
    if hit is not None and hit[0] > now:
        return dict(await asyncio.shield(hit[1]))
    future: asyncio.Future = hass.loop.create_future()
    cache[key] = (now + (CACHE_ARCHIVED_S if archived else CACHE_RECENT_S), future)
    while len(cache) > CACHE_SIZE:
        cache.pop(next(iter(cache)))
    try:
        result = await _open_meteo(async_get_clientsession(hass), lat, lon, start, end, today)
    except BaseException as err:
        if cache.get(key, (0, None))[1] is future:
            cache.pop(key)
        future.set_exception(err)
        future.exception()  # read: nobody else may be waiting
        raise
    future.set_result(result)
    return dict(result)


async def async_snapshot(
    hass: HomeAssistant, options: dict[str, Any], kind: str, done_on: date
) -> dict | None:
    """Weather around an event, or None when its window has not started yet or nothing answered."""
    today = dt_util.now().date()
    start, end = window(kind, done_on)
    if start > today:
        return None
    last = min(end, today)
    sensors = {
        key: entity_list(options.get(key))
        for key in (CONF_TEMPERATURE, CONF_HUMIDITY, CONF_RAIN, CONF_SOIL, CONF_SOIL_TEMP, CONF_SOIL_EC)
        if entity_list(options.get(key))
    }
    start_dt = dt_util.as_utc(datetime.combine(start, time.min, dt_util.get_default_time_zone()))
    end_dt = dt_util.as_utc(
        datetime.combine(last + timedelta(days=1), time.min, dt_util.get_default_time_zone())
    )
    hours = (end_dt - start_dt).total_seconds() / 3600

    result: dict[str, Any] = {}
    sources = []
    try:
        rows = await _sensor_statistics(hass, {e for ids in sensors.values() for e in ids}, start_dt, end_dt)
        result = summarize_statistics(rows, sensors, hours)
    except Exception as err:  # noqa: BLE001 - a broken recorder must not break the diary
        _LOGGER.debug("Statistics for the weather snapshot failed: %s", err)
    if result:
        sources.append("sensors")

    if options.get(CONF_OPEN_METEO, True) and any(f not in result for f in FIELDS if f not in SOIL_FIELDS):
        try:
            remote = await _shared_open_meteo(hass, start, end, today)
        except Exception as err:  # noqa: BLE001 - weather is a bonus: never break the diary
            _LOGGER.debug("Open-Meteo request failed: %s", err)
            remote = {}
        added = {k: v for k, v in remote.items() if k not in result}
        if added:
            result.update(added)
            sources.append("open-meteo")

    if not result:
        return None
    return {
        "from": start.isoformat(),
        "to": end.isoformat(),
        **result,
        "source": "+".join(sources),
        "complete": end < today,
    }


def _entry_options(hass: HomeAssistant) -> dict[str, Any]:
    from .const import DOMAIN

    entries = hass.config_entries.async_entries(DOMAIN)
    return dict(entries[0].options) if entries else {}


ZONE_SOIL_OPTIONS = {"moisture": CONF_SOIL, "temperature": CONF_SOIL_TEMP, "ec": CONF_SOIL_EC}


def _event_options(store: Any, event: Any, options: dict[str, Any]) -> dict[str, Any]:
    """The zone's own soil sensors (or its parents') replace the general ones for its events."""
    zone_id = event.zone_id
    if not zone_id and (planting := store.data.plantings.get(event.planting_id)):
        zone_id = planting.zone_id
    own = zone_soil_sensors(store.data, zone_id)
    return {**options, **{ZONE_SOIL_OPTIONS[name]: entity for name, entity in own.items()}}


def _indoor(store: Any, event: Any) -> bool:
    """Houseplants and heated shelters live at their own temperature: no outdoor weather snapshot.

    Animals with a name have no weather either (their photos and care are about the animal), nor projects."""
    if getattr(event, "card_id", None) or getattr(event, "project_id", None):
        return True
    planting = store.data.plantings.get(event.planting_id) if event.planting_id else None
    if planting is not None and is_indoor(store.data, planting):
        return True
    zone_id = planting.zone_id if planting is not None else event.zone_id
    return zone_shelter(store.data, zone_id) == Shelter.HEATED


async def async_fill_event(hass: HomeAssistant, store: Any, event_id: str) -> bool:
    """Store the weather snapshot on an event; True when it changed."""
    event = store.data.events.get(event_id)
    if event is None or event.kind in NO_WEATHER_KINDS or _indoor(store, event):
        return False
    snapshot = await async_snapshot(
        hass,
        _event_options(store, event, _entry_options(hass)),
        event.kind,
        date.fromisoformat(event.done_on),
    )
    event = store.data.events.get(event_id)  # it may have been deleted meanwhile
    if event is None or snapshot is None or snapshot == event.weather:
        return False
    event.weather = snapshot
    return True


async def async_refresh(hass: HomeAssistant, store: Any, force: bool = False, limit: int = 20) -> int:
    """Fill missing or incomplete snapshots (all of them with ``force``); returns how many changed."""
    today = dt_util.now().date()
    todo = [
        e.id
        for e in sorted(store.data.events.values(), key=lambda e: e.done_on, reverse=True)
        if e.kind not in NO_WEATHER_KINDS
        and not _indoor(store, e)
        and (force or not e.weather or not e.weather.get("complete"))
        and window(e.kind, date.fromisoformat(e.done_on))[0] <= today
    ]
    changed = 0
    for event_id in todo if force else todo[:limit]:
        changed += await async_fill_event(hass, store, event_id)
    if changed:
        await store.async_save()
    return changed


def schedule_weather(hass: HomeAssistant, store: Any, event_id: str) -> None:
    """Fetching weather may take seconds: never make a service wait for it."""

    async def fill() -> None:
        if await async_fill_event(hass, store, event_id):
            await store.async_save()

    hass.async_create_background_task(fill(), f"homestead weather {event_id}")
