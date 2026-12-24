"""Websocket commands used by the sidebar panel."""

from __future__ import annotations

import base64
import binascii
import logging
import time
from typing import Any

import voluptuous as vol
from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.dispatcher import async_dispatcher_connect
from homeassistant.helpers.storage import Store
from homeassistant.loader import async_get_integration
from homeassistant.util import dt as dt_util

from .backup import BackupError, make_backup, read_backup, summary
from .backup_zip import keep_existing_photos, read_last_backup
from .const import (
    CONF_PHOTO_MEDIA,
    CONF_SOIL,
    CONF_SOIL_EC,
    CONF_SOIL_TEMP,
    DOMAIN,
    SIGNAL_DATA_CHANGES,
    SIGNAL_OUTLOOK_UPDATED,
)
from .crops import GENUS_TYPES
from .forecast import async_crops, get_outlook
from .lights import LIGHTS, async_energy_price
from .models import HomesteadData, Photo, entity_list, growth_stage
from .photos import MAX_PHOTO_BYTES, delete_all, image_type, photo_dir, photo_roots, write_photo
from .species import SourcesUnavailable, combine, search_local, search_remote
from .store import get_store
from .units import resolve_units

_LOGGER = logging.getLogger(__name__)
SEARCH_CACHE = f"{DOMAIN}_species_cache"
SEARCH_CACHE_TTL_S = 24 * 3600
SEARCH_CACHE_SIZE = 200


@callback
def async_register_websocket(hass: HomeAssistant) -> None:
    websocket_api.async_register_command(hass, ws_subscribe)
    websocket_api.async_register_command(hass, ws_backup_export)
    websocket_api.async_register_command(hass, ws_backup_import)
    websocket_api.async_register_command(hass, ws_backup_last)
    websocket_api.async_register_command(hass, ws_backup_restore_last)
    websocket_api.async_register_command(hass, ws_reset)
    websocket_api.async_register_command(hass, ws_photo_upload)
    websocket_api.async_register_command(hass, ws_photo_storage)
    websocket_api.async_register_command(hass, ws_photo_queue)
    websocket_api.async_register_command(hass, ws_soil_sensors)
    websocket_api.async_register_command(hass, ws_lights)
    websocket_api.async_register_command(hass, ws_units)
    websocket_api.async_register_command(hass, ws_search_species)
    websocket_api.async_register_command(hass, ws_crop_defaults)
    websocket_api.async_register_command(hass, ws_outlook_subscribe)
    websocket_api.async_register_command(hass, ws_outlook_refresh)
    websocket_api.async_register_command(hass, ws_forecast_day)
    websocket_api.async_register_command(hass, ws_forecast_days)
    websocket_api.async_register_command(hass, ws_photo_forget)


PHOTO_QUEUES = f"{DOMAIN}_photo_queues"
# Kept across restarts (an update from HACS restarts Home Assistant): ``.storage/homestead.photo_queues``.
PHOTO_QUEUES_KEY = f"{DOMAIN}.photo_queues"
PHOTO_FORGOTTEN = f"{DOMAIN}_photo_forgotten"
_QUEUE_ITEM = vol.Schema(
    {
        vol.Required("id"): str,
        vol.Required("item"): str,
        vol.Optional("view_id"): vol.Any(None, str),
        vol.Optional("done_on"): vol.Any(None, str),
        vol.Optional("sent"): bool,
        vol.Optional("error"): vol.Any(None, vol.All(str, vol.Length(max=300))),
        vol.Optional("tries"): int,
        vol.Optional("size"): int,
        # The name of the copy saved in the phone's gallery (to find it again from another address).
        vol.Optional("name"): vol.Any(None, vol.All(str, vol.Length(max=200))),
        vol.Optional("task_id"): vol.Any(None, str),
    },
    extra=vol.REMOVE_EXTRA,
)


@websocket_api.websocket_command(
    {
        vol.Required("type"): "homestead/photo/queue",
        vol.Required("origin"): vol.All(str, vol.Length(max=300)),
        vol.Required("items"): vol.All([_QUEUE_ITEM], vol.Length(max=500)),
    }
)
@websocket_api.async_response
async def ws_photo_queue(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Photos still waiting on a device, by the address the panel was opened from (each address keeps its
    own queue in the browser): this one's list is kept, the other addresses' lists of the same user come back.
    Only the list, never the pictures; kept on disk so a restart of Home Assistant does not forget it."""
    queues, store = await _photo_queues(hass)
    user = connection.user.id if connection.user else ""
    # Photos already on the server in full (from the gallery on another address) or given up ("not on the
    # phone any more"): this device drops them without sending them again, and nobody sees them as missing.
    done = _arrived(hass) | hass.data[PHOTO_FORGOTTEN]
    drop = [p["id"] for p in msg["items"] if p["id"] in done]
    items = [p for p in msg["items"] if p["id"] not in done]
    _log_queue(queues.get((user, msg["origin"]), []), items, msg["origin"])
    queues[(user, msg["origin"])] = items
    if not items:
        queues.pop((user, msg["origin"]), None)
    _save_queues(hass)
    others = []
    for (owner, origin), waiting in queues.items():
        missing = [p for p in waiting if p["id"] not in done]
        if owner == user and origin != msg["origin"] and missing:
            others.append({"origin": origin, "items": missing})
    connection.send_result(msg["id"], {"others": others, "drop": drop})


@websocket_api.websocket_command(
    {
        vol.Required("type"): "homestead/photo/forget",
        vol.Required("ids"): vol.All([str], vol.Length(max=500)),
    }
)
@websocket_api.async_response
async def ws_photo_forget(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Photos that will never arrive (deleted from the phone before being sent): a light copy already on the
    server becomes the photo; otherwise the photo is given up. Gone from every list, and the device that still
    keeps it drops it at its next report."""
    queues, _ = await _photo_queues(hass)
    user = connection.user.id if connection.user else ""
    ids = set(msg["ids"])
    entries = hass.config_entries.async_entries(DOMAIN)
    store = getattr(entries[0], "runtime_data", None) if entries else None
    kept = False
    for photo in store.data.photos.values() if store else []:
        if photo.client_id in ids and photo.original_pending:
            photo.original_pending = False
            kept = True
    if kept:
        await store.async_save()
    forgotten = hass.data[PHOTO_FORGOTTEN]
    forgotten.update(ids)
    for key, items in list(queues.items()):
        if key[0] == user:
            queues[key] = [p for p in items if p["id"] not in ids]
            if not queues[key]:
                queues.pop(key)
    _save_queues(hass)
    connection.send_result(msg["id"], {"forgotten": sorted(ids)})


def _arrived(hass: HomeAssistant) -> set[str]:
    """client_id of the photos whose original is on the server."""
    entries = hass.config_entries.async_entries(DOMAIN)
    store = getattr(entries[0], "runtime_data", None) if entries else None
    if store is None:
        return set()
    return {p.client_id for p in store.data.photos.values() if p.client_id and not p.original_pending}


async def _photo_queues(hass: HomeAssistant) -> tuple[dict[tuple[str, str], list[dict[str, Any]]], Store]:
    """The queues reported by each user and address, loaded from disk the first time (with the photos given
    up: a list until 0.28.5, then ``{"queues": [...], "forgotten": [...]}``)."""
    if PHOTO_QUEUES not in hass.data:
        store: Store = Store(hass, 1, PHOTO_QUEUES_KEY)
        saved = await store.async_load() or []
        if isinstance(saved, list):
            saved = {"queues": saved}
        queues = {
            (q["user"], q["origin"]): q["items"]
            for q in saved.get("queues", [])
            if isinstance(q, dict) and q.get("items")
        }
        hass.data[PHOTO_QUEUES] = (queues, store)
        hass.data[PHOTO_FORGOTTEN] = set(saved.get("forgotten", []))
    return hass.data[PHOTO_QUEUES]


def _save_queues(hass: HomeAssistant) -> None:
    queues, store = hass.data[PHOTO_QUEUES]
    forgotten = hass.data[PHOTO_FORGOTTEN]
    store.async_delay_save(
        lambda: {
            "queues": [{"user": u, "origin": o, "items": i} for (u, o), i in queues.items()],
            # The last ones are enough: a phone reports its queue at every opening.
            "forgotten": sorted(forgotten)[-1000:],
        },
        5,
    )


async def async_remove_photo_queues(hass: HomeAssistant) -> None:
    """Removing the integration leaves nothing behind."""
    hass.data.pop(PHOTO_QUEUES, None)
    hass.data.pop(PHOTO_FORGOTTEN, None)
    await Store(hass, 1, PHOTO_QUEUES_KEY).async_remove()


def _log_queue(before: list[dict[str, Any]], items: list[dict[str, Any]], origin: str) -> None:
    """Why photos stay on a phone: each new error goes to the HA log (the server never saw them)."""
    seen = {(p["id"], p.get("error")) for p in before}
    for item in items:
        if item.get("error") and (item["id"], item.get("error")) not in seen:
            _LOGGER.warning(
                "Photo still on a device (%s): %s, %d KB, %d tries, last error: %s",
                origin,
                "light copy sent, original missing" if item.get("sent") else "not sent",
                item.get("size", 0) // 1024,
                item.get("tries", 0),
                item["error"],
            )


@websocket_api.websocket_command({vol.Required("type"): "homestead/crops/defaults"})
@websocket_api.async_response
async def ws_crop_defaults(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """The built-in crop table for this garden, keyed by normalized species name, and ``calendar``: the
    user's choice and the garden's climate next to the reference table's."""
    crops = await async_crops(hass)
    connection.send_result(
        msg["id"], {"crops": crops["crops"], "calendar": crops["calendar"], "genus_types": GENUS_TYPES}
    )


@websocket_api.websocket_command({vol.Required("type"): "homestead/outlook/subscribe"})
@callback
def ws_outlook_subscribe(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Forecast, alerts and climate now and after every refresh."""
    msg_id = msg["id"]

    @callback
    def send() -> None:
        outlook = get_outlook(hass)
        connection.send_message(websocket_api.event_message(msg_id, outlook.as_dict() if outlook else {}))

    connection.subscriptions[msg_id] = async_dispatcher_connect(hass, SIGNAL_OUTLOOK_UPDATED, send)
    connection.send_result(msg_id)
    send()


@websocket_api.websocket_command(
    {vol.Required("type"): "homestead/forecast/day", vol.Required("date"): cv.date}
)
@callback
def ws_forecast_day(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """The versions of the forecast for one day, and what the sensors measured."""
    outlook = get_outlook(hass)
    day = msg["date"].isoformat()
    connection.send_result(msg["id"], outlook.day_history(day) if outlook else {"date": day, "versions": []})


@websocket_api.websocket_command(
    {
        vol.Required("type"): "homestead/forecast/days",
        vol.Optional("count", default=14): vol.All(int, vol.Range(min=1, max=400)),
    }
)
@callback
def ws_forecast_days(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """The last days over: forecast of the day before against what the sensors measured."""
    outlook = get_outlook(hass)
    connection.send_result(msg["id"], {"days": outlook.past_days(msg["count"]) if outlook else []})


@websocket_api.websocket_command(
    {vol.Required("type"): "homestead/outlook/refresh", vol.Optional("history", default=False): bool}
)
@websocket_api.async_response
async def ws_outlook_refresh(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Fetch the forecast again now (and the history with ``history``)."""
    if outlook := get_outlook(hass):
        await outlook.async_refresh(history=msg["history"])
    connection.send_result(msg["id"], outlook.as_dict() if outlook else {})


@websocket_api.websocket_command({vol.Required("type"): "homestead/subscribe"})
@callback
def ws_subscribe(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Send all data now, then only the records that change (``changed`` / ``removed`` by collection)."""
    msg_id = msg["id"]

    def growth(store: Any) -> dict[str, float]:
        # Today's growth stage of every planting (1-10), for the plan
        today = dt_util.now().date()
        return {pid: growth_stage(p, today) for pid, p in store.data.plantings.items()}

    @callback
    def send_changes(changes: dict[str, Any]) -> None:
        if store := get_store(hass):
            connection.send_message(websocket_api.event_message(msg_id, {**changes, "growth": growth(store)}))

    connection.subscriptions[msg_id] = async_dispatcher_connect(hass, SIGNAL_DATA_CHANGES, send_changes)
    connection.send_result(msg_id)
    store = get_store(hass)
    data: dict[str, Any] = (
        {"full": True, **store.snapshot(), "growth": growth(store)} if store else {"full": True}
    )
    connection.send_message(websocket_api.event_message(msg_id, data))


@websocket_api.websocket_command(
    {
        vol.Required("type"): "homestead/species/search",
        vol.Required("query"): vol.All(str, vol.Length(min=2, max=100)),
        vol.Optional("language"): vol.All(str, vol.Length(min=2, max=10)),
    }
)
@websocket_api.async_response
async def ws_search_species(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Imported species first, then GBIF and Wikidata (cached for a day); works offline on local ones."""
    query = msg["query"].strip()
    language = (msg.get("language") or hass.config.language).split("-")[0].lower()
    store = get_store(hass)
    local = search_local(store.data, query, language) if store else []

    cache: dict[tuple[str, str], tuple[float, list]] = hass.data.setdefault(SEARCH_CACHE, {})
    key = (query.casefold(), language)
    offline = False
    cached = cache.get(key)
    if cached and time.monotonic() - cached[0] < SEARCH_CACHE_TTL_S:
        remote = cached[1]
    else:
        try:
            remote, complete = await search_remote(async_get_clientsession(hass), query, language)
        except SourcesUnavailable:
            remote, offline = [], True
        else:
            # When a source or a kingdom check failed, don't cache: the next search retries.
            if complete:
                if len(cache) >= SEARCH_CACHE_SIZE:
                    cache.pop(next(iter(cache)))
                cache[key] = (time.monotonic(), remote)
    connection.send_result(msg["id"], {"results": combine(local, remote), "offline": offline})


@websocket_api.websocket_command({vol.Required("type"): "homestead/backup/export"})
@websocket_api.async_response
async def ws_backup_export(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """All data as a backup file the panel downloads."""
    if (store := get_store(hass)) is None:
        connection.send_error(msg["id"], "not_loaded", "HA Homestead is not loaded")
        return
    version = str((await async_get_integration(hass, DOMAIN)).version)
    connection.send_result(msg["id"], make_backup(store.data, dt_util.now().isoformat(), version))


@websocket_api.require_admin
@websocket_api.websocket_command(
    {vol.Required("type"): "homestead/backup/import", vol.Required("backup"): dict}
)
@websocket_api.async_response
async def ws_backup_import(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Replace all data with the content of a backup file (admin only)."""
    if (store := get_store(hass)) is None:
        connection.send_error(msg["id"], "not_loaded", "HA Homestead is not loaded")
        return
    try:
        data = read_backup(msg["backup"])
    except BackupError as err:
        connection.send_error(msg["id"], "invalid_format", str(err))
        return
    await hass.async_add_executor_job(keep_existing_photos, hass, data)
    store.data = data
    await store.async_save()
    connection.send_result(msg["id"], summary(data))


@websocket_api.websocket_command({vol.Required("type"): "homestead/backup/last"})
@websocket_api.async_response
async def ws_backup_last(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """The backup left next to the photos when the integration was removed: date and counts, or None."""
    raw = await hass.async_add_executor_job(read_last_backup, hass)
    try:
        data = read_backup(raw)
    except BackupError:
        connection.send_result(msg["id"], None)
        return
    connection.send_result(msg["id"], {"exported_at": raw.get("exported_at"), "counts": summary(data)})


@websocket_api.require_admin
@websocket_api.websocket_command({vol.Required("type"): "homestead/backup/restore_last"})
@websocket_api.async_response
async def ws_backup_restore_last(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Put back the data of that backup; its photos are still in the media folder (admin only)."""
    if (store := get_store(hass)) is None:
        connection.send_error(msg["id"], "not_loaded", "HA Homestead is not loaded")
        return
    raw = await hass.async_add_executor_job(read_last_backup, hass)
    try:
        data = read_backup(raw)
    except BackupError as err:
        connection.send_error(msg["id"], "invalid_format", str(err))
        return
    await hass.async_add_executor_job(keep_existing_photos, hass, data)
    store.data = data
    await store.async_save()
    connection.send_result(msg["id"], summary(data))


@websocket_api.require_admin
@websocket_api.websocket_command({vol.Required("type"): "homestead/reset", vol.Required("confirm"): "RESET"})
@websocket_api.async_response
async def ws_reset(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Delete all the garden data and photos (admin only); settings and the weather history stay."""
    if (store := get_store(hass)) is None:
        connection.send_error(msg["id"], "not_loaded", "HA Homestead is not loaded")
        return
    for folder in photo_roots(hass, store.data.photos.values()):
        await hass.async_add_executor_job(delete_all, folder)
    store.data = HomesteadData()
    await store.async_save()
    connection.send_result(msg["id"], summary(store.data))


@websocket_api.websocket_command(
    {
        vol.Required("type"): "homestead/photo/upload",
        vol.Exclusive("planting_id", "target"): str,
        vol.Exclusive("event_id", "target"): str,
        # Damage of a storm to the house or the car (caption: which): no diary entry of its own
        vol.Exclusive("storm_id", "target"): str,
        vol.Required("content"): str,
        vol.Optional("taken_on"): vol.Any(None, cv.date),
        vol.Optional("caption"): vol.Any(None, str),
    }
)
@websocket_api.async_response
async def ws_photo_upload(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Store a photo (base64; the panel already shrinks it) for a planting or a diary event."""
    store = get_store(hass)
    event = store.data.events.get(msg.get("event_id") or "") if store else None
    planting_id = event.planting_id if event else msg.get("planting_id")
    storm = store.data.storms.get(msg.get("storm_id") or "") if store else None
    if store is None or (event is None and storm is None and planting_id not in store.data.plantings):
        connection.send_error(msg["id"], "not_found", "unknown planting, event or storm")
        return
    try:
        content = base64.b64decode(msg["content"], validate=True)
    except (binascii.Error, ValueError):
        connection.send_error(msg["id"], "invalid_format", "invalid base64 content")
        return
    kind = image_type(content)
    if kind is None or len(content) > MAX_PHOTO_BYTES:
        connection.send_error(msg["id"], "invalid_format", "JPEG, PNG or WebP up to 3 MB")
        return
    taken_on = msg.get("taken_on") or dt_util.now().date()
    photo = Photo(
        planting_id=planting_id,
        event_id=event.id if event else None,
        storm_id=storm.id if storm else None,
        file="",
        taken_on=taken_on.isoformat(),
        caption=msg.get("caption"),
    )
    photo.file = f"{photo.planting_id or 'events'}/{photo.id}.{kind[0]}"
    await hass.async_add_executor_job(write_photo, photo_dir(hass), photo.file, content)
    store.data.photos[photo.id] = photo
    await store.async_save()
    connection.send_result(msg["id"], {"id": photo.id})


@websocket_api.websocket_command({vol.Required("type"): "homestead/photo/storage"})
@callback
def ws_photo_storage(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Where the originals of the photo plan go: the media folder chosen in the options, and its path."""
    entries = hass.config_entries.async_entries(DOMAIN)
    media = entries[0].options.get(CONF_PHOTO_MEDIA) if entries else None
    if media not in hass.config.media_dirs:
        media = "local"
    result = {"media": media, "path": str(photo_dir(hass, media)), "folders": list(hass.config.media_dirs)}
    connection.send_result(msg["id"], result)


@websocket_api.websocket_command({vol.Required("type"): "homestead/units"})
@callback
def ws_units(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """Metric or imperial, as chosen in the options (auto = as Home Assistant)."""
    entries = hass.config_entries.async_entries(DOMAIN)
    connection.send_result(
        msg["id"], {"system": resolve_units(hass, dict(entries[0].options) if entries else {})}
    )


@websocket_api.websocket_command({vol.Required("type"): "homestead/lights"})
@websocket_api.async_response
async def ws_lights(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """Lamps and heat mats of the zones: today so far, the days kept, the price of a kWh."""
    log = hass.data.get(LIGHTS)
    if log is None:
        connection.send_result(msg["id"], {"today": {}, "days": {}, "price": None, "currency": None})
        return
    connection.send_result(
        msg["id"], {"today": await log.async_today(), "days": log.days, **(await async_energy_price(hass))}
    )


@websocket_api.websocket_command({vol.Required("type"): "homestead/soil"})
@callback
def ws_soil_sensors(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]
) -> None:
    """The soil sensors chosen in the options (the panel reads their states): moisture, temperature, EC."""
    entries = hass.config_entries.async_entries(DOMAIN)
    options = entries[0].options if entries else {}
    keys = {"moisture": CONF_SOIL, "temperature": CONF_SOIL_TEMP, "ec": CONF_SOIL_EC}
    connection.send_result(msg["id"], {name: entity_list(options.get(key)) for name, key in keys.items()})
