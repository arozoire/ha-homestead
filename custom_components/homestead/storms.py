"""After a storm: was the garden hit, and what did it damage?

Hail comes from the Hail Watch integration when it is installed (radar, over the house), strong wind from
the garden's own gust sensor. Both ask once with a notification, half an hour after the storm and never at
night. Without Hail Watch, hail in Open-Meteo's weather of yesterday only asks in the Diary: it is a guess.
"""

from __future__ import annotations

import logging
from collections.abc import Callable
from dataclasses import replace
from datetime import date, datetime, time, timedelta
from typing import Any

from homeassistant.const import UnitOfSpeed
from homeassistant.core import Event as HAEvent
from homeassistant.core import EventStateChangedData, HomeAssistant, callback
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.event import async_track_state_change_event, async_track_time_interval
from homeassistant.util import dt as dt_util
from homeassistant.util.unit_conversion import SpeedConverter

from .const import CONF_GUST, CONF_NOTIFY, DOMAIN
from .forecast import get_outlook
from .models import DEFAULT_GUST_KMH, Damage, Event, EventKind, HomesteadData, Storm, StormSource, entity_list
from .notify import async_send
from .reminders import PANEL_URL, _texts
from .store import HomesteadStore
from .units import IMPERIAL, resolve_units

_LOGGER = logging.getLogger(__name__)

HAIL_WATCH = "hail_watch"
ACTION_NO_DAMAGE = "HOMESTEAD_NO_DAMAGE_"
CHECK_EVERY = timedelta(minutes=5)
SAME_STORM = timedelta(hours=3)
SAME_WIND = timedelta(hours=24)  # a windy day asks once, not at every gust
ASK_AFTER = timedelta(minutes=30)
TOO_OLD = timedelta(hours=24)  # hail from before Homestead knew about Hail Watch
ASK_WITHIN = timedelta(hours=48)
QUIET_FROM, QUIET_TO = time(22, 30), time(7, 0)
GUESS_DAYS = 4  # a guess nobody answered is dropped
HAIL_CODES = (96, 99)
_RANK = {StormSource.MANUAL: 0, StormSource.OPEN_METEO: 0, StormSource.SENSOR: 1, StormSource.HAIL_WATCH: 2}


def storm_url(storm_id: str) -> str:
    return f"{PANEL_URL}?storm={storm_id}"


def _time(value: str | None) -> datetime | None:
    parsed = dt_util.parse_datetime(value) if value else None
    return dt_util.as_local(parsed) if parsed else None


# ----- the records (no Home Assistant state) -----


def _find(data: HomesteadData, kind: str, start: datetime, end: datetime) -> tuple[Storm | None, bool]:
    """The storm a signal belongs to, and whether it is the same one going on (else just a windy day)."""
    windy = None
    for storm in sorted(data.storms.values(), key=lambda s: s.started_at or s.day, reverse=True):
        first, last = _time(storm.started_at), _time(storm.ended_at)
        answered = _time(storm.answered_at)
        if storm.hidden:
            # Deleted: only the very same signal stays quiet, what comes later is new.
            near = first is not None and last is not None and start <= last and end >= first
            if near:
                return storm, True
            if kind == "wind" and first and abs(start - first) <= SAME_WIND:
                windy = windy or storm
            continue
        if first is None or last is None:
            near = storm.day == dt_util.as_local(start).date().isoformat()
        else:
            near = start <= last + SAME_STORM and end >= first - SAME_STORM
            if kind == "wind" and abs(start - first) <= SAME_WIND:
                windy = windy or storm
        # What comes after the answer is another storm.
        if near and (answered is None or start <= answered):
            return storm, True
    return windy, False


def record_signal(
    data: HomesteadData,
    *,
    kind: str,
    source: str,
    start: datetime,
    end: datetime,
    probability: int | None = None,
    gust_kmh: float | None = None,
) -> bool:
    """Hail or a strong gust on the garden: a new storm, or more of the same one. True when it changed."""
    storm, same = _find(data, kind, start, end)
    if storm is None:
        storm = Storm(
            day=dt_util.as_local(start).date().isoformat(),
            kind=kind,
            source=source,
            started_at=start.isoformat(),
            ended_at=end.isoformat(),
            probability=probability,
            gust_kmh=gust_kmh,
        )
        data.storms[storm.id] = storm
        return True
    if not same:
        return False
    before = replace(storm)
    if kind == "hail" and storm.kind == "wind":
        storm.kind, storm.notified_at = "hail", None  # worth asking again: hail does other damage
    if _RANK[StormSource(source)] > _RANK[StormSource(storm.source)]:
        storm.source = source
    first, last = _time(storm.started_at), _time(storm.ended_at)
    if first is None or start < first:
        storm.started_at = start.isoformat()
    if last is None or end - last >= CHECK_EVERY:
        storm.ended_at = end.isoformat()
    if probability is not None:
        storm.probability = max(storm.probability or 0, probability)
    if gust_kmh is not None:
        storm.gust_kmh = max(storm.gust_kmh or 0, gust_kmh)
    return storm != before


def record_guess(data: HomesteadData, days: list[dict[str, Any]], today: date) -> bool:
    """Hail in the weather model of yesterday: asked only in the Diary, dropped when nobody answers."""
    oldest = (today - timedelta(days=GUESS_DAYS)).isoformat()
    old = [
        s.id
        for s in data.storms.values()
        if s.source == StormSource.OPEN_METEO and not s.answered_at and s.day < oldest
    ]
    for storm_id in old:
        del data.storms[storm_id]
    yesterday = (today - timedelta(days=1)).isoformat()
    hail = any(d["date"] == yesterday and d.get("code") in HAIL_CODES for d in days)
    if not hail or any(s.day == yesterday for s in data.storms.values()):
        return bool(old)
    storm = Storm(day=yesterday, source=StormSource.OPEN_METEO)
    data.storms[storm.id] = storm
    return True


def storms_to_ask(data: HomesteadData, now: datetime) -> list[Storm]:
    """Storms over for half an hour and not asked yet, oldest first; none at night."""
    if now.time() >= QUIET_FROM or now.time() < QUIET_TO:
        return []
    return sorted(
        (
            s
            for s in data.storms.values()
            if s.source in (StormSource.HAIL_WATCH, StormSource.SENSOR)
            and not (s.hidden or s.answered_at or s.notified_at)
            and (end := _time(s.ended_at))
            and ASK_AFTER <= now - end <= ASK_WITHIN
        ),
        key=lambda s: s.started_at or "",
    )


def damage_events(data: HomesteadData, storm_id: str) -> list[Event]:
    return [e for e in data.events.values() if e.storm_id == storm_id]


def _merge(mine: dict[str, str], base: dict[str, str], now: dict[str, str]) -> dict[str, str]:
    """What the user changed since the page was opened wins; the rest is as it is now."""
    merged = {key: (mine if mine.get(key) != base.get(key) else now).get(key) for key in mine | now}
    return {key: level for key, level in merged.items() if level}


def _unanswered(data: HomesteadData, day: str) -> Storm | None:
    """The storm of that day still waiting for an answer: "it hailed" is about that one."""
    waiting = [s for s in data.storms.values() if s.day == day and not (s.hidden or s.answered_at)]
    return max(waiting, key=lambda s: s.started_at or "", default=None)


def answer_storm(
    data: HomesteadData,
    now: datetime,
    id: str | None = None,
    day: str | None = None,
    hail: str | None = None,
    zones: dict[str, str] | None = None,
    plantings: dict[str, str] | None = None,
    other: dict[str, str] | None = None,
    notes: str | None = None,
    base: dict[str, Any] | None = None,
) -> tuple[Storm, list[Event], list[Event]]:
    """Write the answer; returns the storm, its diary entries and the ones to remove (no damage after all).

    With ``base``, the answer as it was when the page was opened, what somebody else saved meanwhile stays.
    """
    day = day or (None if id else now.date().isoformat())
    if not id and (known := _unanswered(data, day)):
        id = known.id
    if id:
        storm = data.storms[id]
        # A detected storm keeps its own day.
        if day and storm.source == StormSource.MANUAL:
            storm.day = day
    else:
        storm = Storm(day=day)
        data.storms[storm.id] = storm
    zones, plantings, other = zones or {}, plantings or {}, other or {}
    # Deleted meanwhile: nothing to merge with, the answer brings it back as it is.
    if base is not None and not storm.hidden:
        events = damage_events(data, storm.id)
        level = {e.planting_id or e.zone_id: e.damage or Damage.LIGHT for e in events}
        in_zones = {e.zone_id for e in events if not e.planting_id}
        zones = _merge(zones, base.get("zones", {}), {k: v for k, v in level.items() if k in in_zones})
        plantings = _merge(
            plantings, base.get("plantings", {}), {k: v for k, v in level.items() if k not in in_zones}
        )
        other = _merge(other, base.get("other", {}), storm.other)
        if hail == base.get("hail"):
            hail = storm.hail or hail
        if notes == base.get("notes"):
            notes = storm.notes
        elif storm.notes not in (None, base.get("notes"), notes):
            notes = "\n".join(filter(None, (storm.notes, notes)))  # both wrote something
    storm.answered_at = now.isoformat()
    storm.hail, storm.other, storm.notes, storm.hidden = hail, dict(other), notes, False
    wanted = {("zone_id", z): level for z, level in zones.items()}
    wanted |= {("planting_id", p): level for p, level in plantings.items()}
    kept, gone, found = [], [], set()
    for event in damage_events(data, storm.id):
        key = ("planting_id", event.planting_id) if event.planting_id else ("zone_id", event.zone_id)
        if key not in wanted:
            gone.append(event)
            continue
        found.add(key)
        data.events[event.id] = event = replace(event, damage=wanted[key], done_on=storm.day, moon_phase=None)
        kept.append(event)
    for (field, target), level in wanted.items():
        if (field, target) not in found:
            event = Event(
                kind=EventKind.STORM_DAMAGE,
                done_on=storm.day,
                storm_id=storm.id,
                damage=level,
                **{field: target},
            )
            data.events[event.id] = event
            kept.append(event)
    return storm, kept, gone


# ----- Home Assistant: the sources and the question -----


def _hail_watch_states(hass: HomeAssistant, key: str) -> list[Any] | None:
    """States of a Hail Watch sensor (one per installed entry); None when it is not installed."""
    entities = [
        e
        for e in er.async_get(hass).entities.values()
        if e.platform == HAIL_WATCH and e.translation_key == key and not e.disabled_by
    ]
    return [s for e in entities if (s := hass.states.get(e.entity_id))] if entities else None


def _speed_kmh(state: Any) -> float | None:
    try:
        value = float(state.state)
        unit = state.attributes.get("unit_of_measurement") or UnitOfSpeed.KILOMETERS_PER_HOUR
        return SpeedConverter.convert(value, unit, UnitOfSpeed.KILOMETERS_PER_HOUR)
    except (AttributeError, TypeError, ValueError):
        return None
    except Exception:  # noqa: BLE001 - a unit that is not a speed
        return None


class StormWatch:
    def __init__(self, hass: HomeAssistant, store: HomesteadStore, options: dict[str, Any]) -> None:
        self.hass = hass
        self.store = store
        self.options = options

    def _record_hail(self, now: datetime) -> bool:
        states = _hail_watch_states(self.hass, "last_hail")
        if states is None:
            outlook = get_outlook(self.hass)
            return record_guess(self.store.data, outlook.water_days if outlook else [], now.date())
        changed = False
        for state in states:
            start = _time(state.state)
            if start is None:
                continue  # never, or not available now
            end = _time(state.attributes.get("end")) or start
            if now - end > TOO_OLD:
                continue
            chance = state.attributes.get("probability")
            changed |= record_signal(
                self.store.data,
                kind="hail",
                source=StormSource.HAIL_WATCH,
                start=start,
                end=max(start, end),
                probability=round(chance) if isinstance(chance, int | float) else None,
            )
        return changed

    async def async_check(self, _now: Any = None) -> None:
        now = dt_util.now()
        changed = self._record_hail(now)
        # Another cell is over the house: ask when all is over.
        asking = self.store.data.settings.get("storm_notify", True)
        overhead = any(s.state.endswith("_now") for s in _hail_watch_states(self.hass, "status") or [])
        if asking and not overhead and (asked := storms_to_ask(self.store.data, now)):
            changed |= await self._async_ask(asked, now)
        if changed:
            await self.store.async_save()

    async def _async_ask(self, storms: list[Storm], now: datetime) -> bool:
        """One notification, about the latest storm with hail (the others wait in the Diary)."""
        services = [s.removeprefix("notify.") for s in self.options.get(CONF_NOTIFY) or []]
        services = [s for s in services if self.hass.services.has_service("notify", s)]
        if not services:
            return False
        storm = next((s for s in reversed(storms) if s.kind == "hail"), storms[-1])
        for other in storms:
            other.notified_at = now.isoformat()
        texts = await _texts(self.hass)
        start = _time(storm.started_at) or now
        if storm.kind == "hail":
            text = texts.get("notification_hail", "🧊 It hailed at {time}. Any damage?")
        else:
            text = texts.get("notification_gust", "💨 Strong wind at {time} ({gust}). Any damage?")
        url = storm_url(storm.id)
        message = {
            "title": texts.get("notification_title", "Garden"),
            "message": text.replace("{time}", start.strftime("%H:%M")).replace(
                "{gust}", self._gust_text(storm.gust_kmh)
            ),
            "data": {
                "url": url,  # iOS
                "clickAction": url,  # Android
                "tag": f"{DOMAIN}-storm",
                "actions": [
                    {
                        "action": f"{ACTION_NO_DAMAGE}{storm.id}",
                        "title": texts.get("notification_no_damage", "✔ No damage"),
                    }
                ],
            },
        }
        for name in services:
            await async_send(self.hass, name, message)
        return True

    def _gust_text(self, kmh: float | None) -> str:
        if resolve_units(self.hass, self.options) == IMPERIAL:
            return f"{(kmh or 0) / 1.609344:.0f} mph"
        return f"{kmh or 0:.0f} km/h"

    async def async_gust(self, event: HAEvent[EventStateChangedData]) -> None:
        old, new = event.data["old_state"], event.data["new_state"]
        # Only a new reading: a "highest gust today" sensor keeps its value for hours.
        if new is None or (old is not None and old.state == new.state):
            return
        speed = _speed_kmh(new)
        if speed is None or speed < self.store.data.settings.get("storm_gust_kmh", DEFAULT_GUST_KMH):
            return
        # Coming back after a restart is not a new gust either.
        if old is None or _speed_kmh(old) is None:
            return
        now = dt_util.now()
        if record_signal(
            self.store.data,
            kind="wind",
            source=StormSource.SENSOR,
            start=now,
            end=now,
            gust_kmh=round(speed),
        ):
            await self.store.async_save()

    async def async_button(self, event: HAEvent) -> None:
        action = str(event.data.get("action", ""))
        if not action.startswith(ACTION_NO_DAMAGE):
            return
        storm = self.store.data.storms.get(action.removeprefix(ACTION_NO_DAMAGE))
        if storm and not (storm.answered_at or storm.hidden):
            answer_storm(self.store.data, dt_util.now(), id=storm.id)
            await self.store.async_save()


@callback
def async_setup_storms(
    hass: HomeAssistant, store: HomesteadStore, options: dict[str, Any]
) -> Callable[[], None]:
    """Watch the sources and ask after a storm; returns the unsubscribe."""
    watch = StormWatch(hass, store, options)

    async def check(_now: Any = None) -> None:
        try:
            await watch.async_check()
        except Exception:
            _LOGGER.exception("Storm check failed")

    unsubscribers = [
        async_track_time_interval(hass, check, CHECK_EVERY),
        hass.bus.async_listen("mobile_app_notification_action", watch.async_button),
    ]
    if sensors := entity_list(options.get(CONF_GUST)):
        unsubscribers.append(async_track_state_change_event(hass, sensors, watch.async_gust))

    @callback
    def unsubscribe() -> None:
        for unsub in unsubscribers:
            unsub()

    return unsubscribe
