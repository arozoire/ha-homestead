"""The Sunday summary: the week that was and the week to come, in at most five lines (pure, no HA).

Not called summary.py: that name would replace, in the package, the backup summary imported by __init__.
"""

from __future__ import annotations

from collections.abc import Callable
from datetime import date, timedelta
from typing import Any

from .forecast_log import RAIN_DAY_MM, past_days
from .models import EventKind, HomesteadData, PlannedStart, PlantingStatus

MAX_LINES = 5
TOP_CROPS = 3

# A line's key and its text; the order is the order of importance (the first five are kept).
ORDER = ("alerts", "tasks", "weather", "plan", "harvest", "water", "eggs", "honey", "wood")


def _number(value: float, decimal: str) -> str:
    text = f"{round(value, 1):g}"
    return text.replace(".", decimal)


def _modules_on(data: HomesteadData) -> set[str] | None:
    """The modules switched on (None = all of them)."""
    modules = data.settings.get("modules")
    return None if modules is None else set(modules)


def _week(today: date) -> tuple[str, str]:
    return (today - timedelta(days=6)).isoformat(), today.isoformat()


def week_lines(
    data: HomesteadData,
    today: date,
    *,
    texts: dict[str, str],
    alerts: list[dict[str, Any]],
    alert_text: Callable[[dict[str, Any]], str],
    water_days: list[dict[str, Any]],
    water_zones: dict[str, dict[str, Any]],
    log: dict[str, Any],
    temperature: Callable[[float], str],
    rain: Callable[[float], str],
    decimal: str = ".",
) -> list[str]:
    """The lines of the summary, most important first, only those with something to say."""
    first, last = _week(today)
    ahead = (today + timedelta(days=7)).isoformat()
    lines: dict[str, str] = {}

    def text(key: str, default: str, **values: Any) -> str:
        out = texts.get(key, default)
        for name, value in values.items():
            out = out.replace("{" + name + "}", str(value))
        return out

    # Alerts of the coming week.
    soon = [a for a in alerts if a.get("start", "") <= ahead]
    if soon:
        lines["alerts"] = "⚠️ " + " · ".join(alert_text(a) for a in soon[:2]) + (" …" if len(soon) > 2 else "")

    # Activities of the coming week, and the overdue ones.
    open_tasks = [t for t in data.tasks.values() if not t.done_on]
    coming = [t for t in open_tasks if today.isoformat() <= t.due_on <= ahead]
    late = [t for t in open_tasks if (t.due_until or t.due_on) < today.isoformat()]
    if coming or late:
        lines["tasks"] = text("summary_tasks", "📋 {count} this week", count=len(coming)) + (
            " · " + text("summary_late", "{count} overdue", count=len(late)) if late else ""
        )

    # The week that was: rain, warmest day, coldest night, and how right the rain forecast was.
    past = [d for d in water_days if first <= d.get("date", "") <= last]
    if past:
        rain_mm = sum(d.get("rain_mm") or 0 for d in past)
        highs = [d["t_max"] for d in past if d.get("t_max") is not None]
        lows = [d["t_min"] for d in past if d.get("t_min") is not None]
        weather = text("summary_rain", "🌦️ Rain {rain}", rain=rain(rain_mm))
        if highs and lows:
            weather += " · " + text(
                "summary_range",
                "{high}° / {low}°",
                high=temperature(max(highs)),
                low=temperature(min(lows)),
            )
        checked = [
            d
            for d in past_days(log, today + timedelta(days=1), 7)
            if d["forecast"]
            and d["actual"]
            and d["forecast"].get("rain_mm") is not None
            and d["actual"].get("rain_mm") is not None
        ]
        if checked:
            right = sum(
                (d["forecast"]["rain_mm"] >= RAIN_DAY_MM) == (d["actual"]["rain_mm"] >= RAIN_DAY_MM)
                for d in checked
            )
            weather += " · " + text(
                "summary_forecast", "forecast right {right}/{days}", right=right, days=len(checked)
            )
        lines["weather"] = weather

    # The plan: what to sow or plant out by next week.
    month_ahead = f"{ahead[:7]}-01"
    plan = [
        p
        for p in data.plantings.values()
        if p.status == PlantingStatus.PLANNED
        and p.planned_on
        and (
            p.planned_sow_on if p.planned_start == PlannedStart.NURSERY and p.planned_sow_on else p.planned_on
        )
        <= month_ahead
    ]
    if plan:
        names = ", ".join(
            p.name + (f" ×{p.quantity}" if p.quantity > 1 else "")
            for p in sorted(plan, key=lambda p: p.name)[:3]
        )
        lines["plan"] = text(
            "summary_plan", "🗓️ From the plan: {plants}", plants=names + (" …" if len(plan) > 3 else "")
        )

    # Harvest of the week, by crop (kg and other units apart).
    by_crop: dict[tuple[str, str], float] = {}
    for e in data.events.values():
        if e.kind != EventKind.HARVEST or not (first <= e.done_on <= last) or not e.quantity:
            continue
        planting = data.plantings.get(e.planting_id or "")
        name = planting.name if planting else data.zones[e.zone_id].name if e.zone_id in data.zones else "?"
        key = (name, e.unit or "")
        by_crop[key] = by_crop.get(key, 0) + e.quantity
    if by_crop:
        top = sorted(by_crop.items(), key=lambda item: -item[1])
        parts = [f"{name} {_number(qty, decimal)} {unit}".strip() for (name, unit), qty in top[:TOP_CROPS]]
        lines["harvest"] = "🧺 " + " · ".join(parts) + (" …" if len(top) > TOP_CROPS else "")

    # Zones to water today.
    dry = [
        data.zones[z].name for z, b in water_zones.items() if b.get("verdict") == "water" and z in data.zones
    ]
    if dry:
        lines["water"] = text("summary_water", "💧 To water: {zones}", zones=", ".join(dry[:4]))

    modules = _modules_on(data)

    def module(name: str) -> bool:
        return modules is None or name in modules

    def week_sum(kind: str, start: str, end: str) -> tuple[float, str]:
        units: dict[str, float] = {}
        for e in data.events.values():
            if e.kind == kind and start <= e.done_on <= end and e.quantity:
                units[e.unit or ""] = units.get(e.unit or "", 0) + e.quantity
        if not units:
            return 0, ""
        unit, total = max(units.items(), key=lambda item: item[1])
        return total, unit

    if module("coop"):
        eggs, _ = week_sum(EventKind.EGGS, first, last)
        before, _ = week_sum(
            EventKind.EGGS, (today - timedelta(days=13)).isoformat(), (today - timedelta(days=7)).isoformat()
        )
        if eggs:
            diff = round(eggs - before)
            change = f" ({'+' if diff > 0 else ''}{diff})" if before and diff else ""
            lines["eggs"] = text("summary_eggs", "🥚 {count} eggs", count=round(eggs)) + change
    if module("bees"):
        honey, unit = week_sum(EventKind.HONEY_HARVEST, first, last)
        if honey:
            lines["honey"] = f"🍯 {_number(honey, decimal)} {unit or 'kg'}"
    if module("woodland"):
        wood, unit = week_sum(EventKind.WOOD_CUTTING, first, last)
        if wood:
            lines["wood"] = f"🪓 {_number(wood, decimal)} {unit}".strip()

    return [lines[key] for key in ORDER if key in lines][:MAX_LINES]
