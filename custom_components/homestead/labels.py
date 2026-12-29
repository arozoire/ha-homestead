"""Readable titles for tasks and diary events in the HA to-do list and calendar."""

from __future__ import annotations

from homeassistant.core import HomeAssistant
from homeassistant.helpers.translation import async_get_translations

from .const import DOMAIN
from .models import Event, HomesteadData, PlannedStart, Planting, PlantingStatus, Task

ICONS = {
    "pruning": "✂️",
    "fertilizing": "🌿",
    "watering": "💧",
    "treatment": "🧪",
    "sowing": "🌱",
    "harvest": "🍎",
    "grafting": "🔀",
    "problem": "🐛",
    "note": "📝",
    "removal": "🏁",
    "review": "⭐",
    "tillage": "⛏️",
    "weeding": "🧤",
    "mulching": "🍂",
    "mowing": "🌾",
    "clearing": "🧹",
    "wood_cutting": "🪓",
    "brushwood": "🪵",
    "foraging": "🍄",
    "compost_turn": "♻️",
    "compost_harvest": "🪱",
    "eggs": "🥚",
    "flock_in": "🐔",
    "flock_out": "🦊",
    "animal_care": "🥣",
    "coop_cleaning": "🧹",
    "repotting": "🪴",
    "wood_burned": "🔥",
    "photo": "📸",
    "storm_damage": "🌩️",
}


async def async_kind_names(hass: HomeAssistant) -> dict[str, str]:
    """Event kind names in the HA language, from the selector translations."""
    strings = await async_get_translations(hass, hass.config.language, "selector", [DOMAIN])
    prefix = f"component.{DOMAIN}.selector.event_kind.options."
    return {key.removeprefix(prefix): value for key, value in strings.items() if key.startswith(prefix)}


async def async_start_names(hass: HomeAssistant) -> dict[str, str]:
    """How a planned planting starts (planted out, sown in place, in a seed tray), in the HA language."""
    strings = await async_get_translations(hass, hass.config.language, "selector", [DOMAIN])
    prefix = f"component.{DOMAIN}.selector.start_how.options."
    return {key.removeprefix(prefix): value for key, value in strings.items() if key.startswith(prefix)}


def plan_label(planting: Planting) -> str:
    return planting.name + (f" ×{planting.quantity}" if planting.quantity > 1 else "")


def plan_items(data: HomesteadData, names: dict[str, str]) -> list[tuple[str, str, str]]:
    """The plan in the calendar: (uid, first day of the month, summary) for each sowing and planting out."""
    out = []
    for p in data.plantings.values():
        if p.status != PlantingStatus.PLANNED or not p.planned_on:
            continue
        label = plan_label(p)
        if p.planned_start == PlannedStart.NURSERY and p.planned_sow_on:
            text = f"🗓️ 🌱 {names.get('nursery', 'nursery')} — {label}"
            out.append((f"plan-sow-{p.id}", p.planned_sow_on, text))
        if p.planned_start == PlannedStart.DIRECT:
            out.append((f"plan-{p.id}", p.planned_on, f"🗓️ 🌱 {names.get('sown', 'sown')} — {label}"))
        else:
            out.append((f"plan-{p.id}", p.planned_on, f"🗓️ ↪️ {names.get('planted', 'planted')} — {label}"))
    return out


def target_name(data: HomesteadData, item: Task | Event) -> str | None:
    if isinstance(item, Task) and item.items:
        names = [data.zones[i].name for i in item.zone_ids if i in data.zones]
        names += [data.plantings[i].name for i in item.planting_ids if i in data.plantings]
        lots = [data.seeds[i] for i in item.seed_ids if i in data.seeds]
        names += [" ".join(filter(None, [lot.species, lot.variety])) for lot in lots]
        return ", ".join(names[:3]) + (f" +{len(names) - 3}" if len(names) > 3 else "")
    if (card_id := getattr(item, "card_id", None)) and (card := data.animal_cards.get(card_id)):
        return card.name
    if (project_id := getattr(item, "project_id", None)) and (project := data.projects.get(project_id)):
        return project.name
    if item.planting_id and (planting := data.plantings.get(item.planting_id)):
        return planting.name
    if item.zone_id and (zone := data.zones.get(item.zone_id)):
        return zone.name
    return None


def summary(data: HomesteadData, item: Task | Event, kinds: dict[str, str]) -> str:
    """ "✂️ Pruning — Apple tree" (a task's own title wins over the kind name)."""
    name = getattr(item, "title", None) or kinds.get(item.kind, item.kind)
    target = target_name(data, item)
    return f"{ICONS.get(item.kind, '📝')} {name}" + (f" — {target}" if target else "")
