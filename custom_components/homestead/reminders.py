"""Phone reminders for planned activities, sent through the chosen notify services.

Tapping a notification opens the panel on the diary form already filled in
(`/homestead?task=<id>`); its "✔ Done" button completes the task directly.
"""

from __future__ import annotations

import logging
from collections.abc import Callable
from datetime import time, timedelta
from typing import Any

from homeassistant.core import Event, HomeAssistant, callback
from homeassistant.helpers.event import async_track_time_change
from homeassistant.helpers.translation import async_get_translations
from homeassistant.util import dt as dt_util

from .const import CONF_NOTIFY, CONF_NOTIFY_TIME, DEFAULT_NOTIFY_TIME, DOMAIN
from .forecast import advice_text, alert_text, get_outlook, sensor_readings
from .labels import async_kind_names, plan_label, summary
from .models import COMPOST_TURN_DAYS, EventKind, PlantingStatus, compost_due, watering_due
from .notify import async_send
from .store import HomesteadStore
from .tasks import async_complete_task
from .units import IMPERIAL, resolve_units, temperature_text
from .weekly import week_lines

_LOGGER = logging.getLogger(__name__)

ACTION_DONE = "HOMESTEAD_DONE_"
PANEL_URL = f"/{DOMAIN}"


def task_url(task_id: str) -> str:
    return f"{PANEL_URL}?task={task_id}"


def week_url(day: str) -> str:
    """The page of the week that holds that day."""
    return f"{PANEL_URL}?week={day}"


def turn_url(zone_id: str) -> str:
    return f"{PANEL_URL}?zone={zone_id}&kind=compost_turn"


async def _texts(hass: HomeAssistant) -> dict[str, str]:
    strings = await async_get_translations(hass, hass.config.language, "common", [DOMAIN])
    prefix = f"component.{DOMAIN}.common."
    return {key.removeprefix(prefix): value for key, value in strings.items() if key.startswith(prefix)}


async def async_send_reminders(hass: HomeAssistant, store: HomesteadStore, services: list[str]) -> int:
    """One notification per task due today, one summary of the overdue ones, compost to turn."""
    now = dt_util.now().date()
    today = now.isoformat()
    open_tasks = [t for t in store.data.tasks.values() if not t.done_on]
    # A period (the photo plan) is announced on its first day and again three days before its end.
    closing = (now + timedelta(days=3)).isoformat()
    due = sorted(
        (t for t in open_tasks if t.due_on == today or (t.due_on < today and t.due_until == closing)),
        key=lambda t: t.id,
    )
    late = [t for t in open_tasks if (t.due_until or t.due_on) < today]
    planned = {t.zone_id for t in open_tasks if t.kind == "compost_turn"}
    # Once at four weeks, then once a week until it is done (or planned as a task).
    compost = [
        (zone, days)
        for zone, days in compost_due(store.data, now)
        if zone.id not in planned and (days - COMPOST_TURN_DAYS) % 7 == 0
    ]
    tools = sorted(
        (t for t in store.data.tools.values() if t.next_service_on == today and t.status != "broken"),
        key=lambda t: t.name,
    )
    thirsty = watering_due(store.data, now, _moisture(hass, store))
    outlook = get_outlook(hass)
    water = outlook.water if outlook else {}
    dry_zones = [
        store.data.zones[z]
        for z, b in (water.get("zones") or {}).items()
        if b["verdict"] == "water" and z in store.data.zones
    ]
    # Plants with their own moisture sensors (pots, young trees with a probe): by the reading.
    dry_pots = [
        store.data.plantings[t["planting_id"]]
        for t in water.get("plants") or []
        if t["verdict"] == "water" and t["planting_id"] in store.data.plantings
    ]
    dry_trees = [
        (store.data.plantings[t["planting_id"]], t["dry_days"])
        for t in water.get("young") or []
        if t["verdict"] == "water" and t.get("moisture") is None and t["planting_id"] in store.data.plantings
    ]
    # The plan: on the first day of the month, what to sow or plant out in it.
    month = f"{today[:7]}-01"
    plan = (
        sorted(
            (
                p
                for p in store.data.plantings.values()
                if p.status == PlantingStatus.PLANNED and month in (p.planned_on, p.planned_sow_on)
            ),
            key=lambda p: p.name,
        )
        if now.day == 1
        else []
    )
    if not services or not (
        due or late or compost or tools or thirsty or dry_zones or dry_pots or dry_trees or plan
    ):
        return 0
    kinds = await async_kind_names(hass)
    texts = await _texts(hass)
    title = texts.get("notification_title", "Garden")

    def text(task) -> str:
        weather = advice_text(outlook.advice.get(task.id) if outlook else None, texts)
        return summary(store.data, task, kinds) + (f"\n{weather}" if weather else "")

    messages = [
        {
            "title": title,
            "message": text(t),
            "data": {
                "url": task_url(t.id),  # iOS
                "clickAction": task_url(t.id),  # Android
                "tag": f"{DOMAIN}-{t.id}",
                # No "Done" on a photo round: it would tick every zone without a picture.
                "actions": []
                if t.kind == EventKind.PHOTO
                else [{"action": f"{ACTION_DONE}{t.id}", "title": texts.get("notification_done", "✔ Done")}],
            },
        }
        for t in due
    ]
    for zone, days in compost:
        url = turn_url(zone.id)
        messages.append(
            {
                "title": title,
                "message": texts.get("notification_compost", "♻️ {zone}: turn the compost ({days} days)")
                .replace("{zone}", zone.name)
                .replace("{days}", str(days)),
                "data": {"url": url, "clickAction": url, "tag": f"{DOMAIN}-compost-{zone.id}"},
            }
        )
    if thirsty:
        messages.append(
            {
                "title": title,
                "message": texts.get("notification_water", "🪴 To water: {plants}").replace(
                    "{plants}", ", ".join(p.name for p in thirsty)
                ),
                "data": {"url": PANEL_URL, "clickAction": PANEL_URL, "tag": f"{DOMAIN}-water"},
            }
        )
    if dry_zones or dry_pots or dry_trees:
        lines = []
        if dry_zones or dry_pots:
            lines.append(
                texts.get("notification_dry_zones", "💧 To water today: {zones}").replace(
                    "{zones}", ", ".join([z.name for z in dry_zones] + [p.name for p in dry_pots])
                )
            )
        for planting, days in dry_trees:
            lines.append(
                texts.get("notification_young", "🌳 {plant}: no water for {days} days")
                .replace("{plant}", planting.name)
                .replace("{days}", str(days))
            )
        messages.append(
            {
                "title": title,
                "message": "\n".join(lines),
                "data": {"url": PANEL_URL, "clickAction": PANEL_URL, "tag": f"{DOMAIN}-dry"},
            }
        )
    if plan:
        messages.append(
            {
                "title": title,
                "message": texts.get("notification_plan", "🗓️ This month from the plan: {plants}").replace(
                    "{plants}", ", ".join(plan_label(p) for p in plan)
                ),
                "data": {"url": PANEL_URL, "clickAction": PANEL_URL, "tag": f"{DOMAIN}-plan"},
            }
        )
    for tool in tools:
        messages.append(
            {
                "title": title,
                "message": texts.get("notification_tool", "🔧 {tool}: service due").replace(
                    "{tool}", tool.name
                ),
                "data": {"url": PANEL_URL, "clickAction": PANEL_URL, "tag": f"{DOMAIN}-tool-{tool.id}"},
            }
        )
    if late:
        messages.append(
            {
                "title": title,
                "message": texts.get("notification_late", "{count} overdue").replace(
                    "{count}", str(len(late))
                ),
                "data": {"url": PANEL_URL, "clickAction": PANEL_URL, "tag": f"{DOMAIN}-late"},
            }
        )
    sent = 0
    for service in services:
        name = service.removeprefix("notify.")
        if not hass.services.has_service("notify", name):
            _LOGGER.warning("Notify service notify.%s not found", name)
            continue
        for message in messages:
            sent += await async_send(hass, name, message)
    return sent


# Languages that write 4,2 rather than 4.2.
DECIMAL_COMMA = (
    "it",
    "fr",
    "de",
    "es",
    "nl",
    "pt",
    "pl",
    "cs",
    "sk",
    "sl",
    "hr",
    "sr",
    "bs",
    "ro",
    "hu",
    "da",
    "sv",
    "nb",
    "fi",
)


async def async_week_summary(
    hass: HomeAssistant, store: HomesteadStore, options: dict[str, Any]
) -> list[str]:
    """The lines of the Sunday summary (empty when there is nothing to say)."""
    outlook = get_outlook(hass)
    texts = await _texts(hass)
    units = resolve_units(hass, options)
    imperial = units == IMPERIAL
    decimal = "," if hass.config.language.split("-")[0] in DECIMAL_COMMA else "."

    def rain(mm: float) -> str:
        value = f"{mm / 25.4:.1f} in" if imperial else f"{round(mm):g} mm"
        return value.replace(".", decimal)

    return week_lines(
        store.data,
        dt_util.now().date(),
        texts=texts,
        alerts=outlook.alerts if outlook else [],
        alert_text=lambda alert: alert_text(alert, texts, store, units),
        water_days=outlook.water_days if outlook else [],
        water_zones=(outlook.water.get("zones") or {}) if outlook else {},
        log=outlook.log if outlook else {},
        temperature=lambda value: temperature_text(value, units),
        rain=rain,
        decimal=decimal,
    )


async def async_send_summary(
    hass: HomeAssistant, store: HomesteadStore, options: dict[str, Any], services: list[str]
) -> list[str]:
    """Send the summary to the phones (one notification, the page of the week on tap); returns its lines."""
    lines = await async_week_summary(hass, store, options)
    if not lines:
        return []
    texts = await _texts(hass)
    url = week_url(dt_util.now().date().isoformat())
    message = {
        "title": texts.get("summary_title", "Your garden this week"),
        "message": "\n".join(lines),
        "data": {"url": url, "clickAction": url, "tag": f"{DOMAIN}-summary"},
    }
    for service in services:
        name = service.removeprefix("notify.")
        if hass.services.has_service("notify", name):
            await async_send(hass, name, message)
    return lines


def _moisture(hass: HomeAssistant, store: HomesteadStore) -> dict[str, float]:
    """Current readings of the soil moisture sensors linked to plantings."""
    # Unavailable or unknown sensors are left out: the interval is used instead.
    return sensor_readings(hass, [e for p in store.data.plantings.values() for e in p.moisture_entity])


def _parse_time(value: str | None) -> time:
    try:
        return time.fromisoformat(value or DEFAULT_NOTIFY_TIME)
    except ValueError:
        return time.fromisoformat(DEFAULT_NOTIFY_TIME)


@callback
def async_setup_reminders(
    hass: HomeAssistant, store: HomesteadStore, options: dict[str, Any]
) -> Callable[[], None]:
    """Schedule the daily reminders and listen to the notification buttons; returns the unsubscribe."""
    services = list(options.get(CONF_NOTIFY) or [])
    at = _parse_time(options.get(CONF_NOTIFY_TIME))

    async def daily(_now: Any) -> None:
        try:
            await async_send_reminders(hass, store, services)
        except Exception:
            _LOGGER.exception("Sending garden reminders failed")
        # Sunday: the week in a few lines, once the user said yes to it.
        if dt_util.now().weekday() == 6 and store.data.settings.get("weekly_summary"):
            try:
                await async_send_summary(hass, store, options, services)
            except Exception:
                _LOGGER.exception("Sending the weekly summary failed")

    async def button(event: Event) -> None:
        action = str(event.data.get("action", ""))
        if not action.startswith(ACTION_DONE):
            return
        task = store.data.tasks.get(action.removeprefix(ACTION_DONE))
        if task and not task.done_on:
            await async_complete_task(hass, store, task.id)

    unsubscribers = [hass.bus.async_listen("mobile_app_notification_action", button)]
    if services:
        unsubscribers.append(async_track_time_change(hass, daily, hour=at.hour, minute=at.minute, second=0))

    @callback
    def unsubscribe() -> None:
        for unsub in unsubscribers:
            unsub()

    return unsubscribe
