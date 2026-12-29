"""Backup file of all HA Homestead data: create and validate (no Home Assistant dependency)."""

from __future__ import annotations

from typing import Any

from .geo import validate_polygon
from .models import _COLLECTIONS, HomesteadData, photo_target, view_ids

FORMAT = "ha-homestead-backup"
VERSION = 1

# Fields a record cannot do without; everything else has a default.
REQUIRED = {
    "zones": ("name",),
    "taxa": ("scientific_name",),
    "plantings": ("name", "species"),
    "expenses": ("spent_on", "amount", "category"),
    "tools": ("name",),
    "photos": ("file",),
    "events": ("kind", "done_on"),
    "tasks": ("kind", "due_on"),
    "seeds": ("species",),
    "crops": ("species",),
    "fish_species": ("name",),
    "fish_lots": ("name",),
    "supplies": ("name",),
    "products": ("name",),
    "map_images": ("name", "file"),
    "storms": ("day",),
    "projects": ("name",),
}

# (collection, field, referenced collection): dangling references are cleared.
REFERENCES = (
    ("zones", "parent_id", "zones"),
    ("plantings", "zone_id", "zones"),
    ("plantings", "target_zone_id", "zones"),
    ("plantings", "taxon_id", "taxa"),
    ("expenses", "planting_id", "plantings"),
    ("expenses", "tool_id", "tools"),
    ("photos", "planting_id", "plantings"),
    ("events", "planting_id", "plantings"),
    ("events", "zone_id", "zones"),
    ("expenses", "event_id", "events"),
    ("photos", "event_id", "events"),
    ("tasks", "planting_id", "plantings"),
    ("tasks", "zone_id", "zones"),
    ("tasks", "product_id", "products"),
    ("tasks", "event_id", "events"),
    ("seeds", "taxon_id", "taxa"),
    ("plantings", "seed_lot_id", "seeds"),
    ("plantings", "from_planting_id", "plantings"),
    ("tasks", "plan_id", "photo_plans"),
    ("seeds", "from_planting_id", "plantings"),
    ("fish_lots", "species_id", "fish_species"),
    ("events", "lot_id", "fish_lots"),
    ("supplies", "zone_id", "zones"),
    ("expenses", "supply_id", "supplies"),
    ("supplies", "product_id", "products"),
    ("events", "product_id", "products"),
    ("events", "card_id", "animal_cards"),
    ("events", "storm_id", "storms"),
    ("photos", "storm_id", "storms"),
    ("events", "project_id", "projects"),
    ("expenses", "project_id", "projects"),
    ("photos", "expense_id", "expenses"),
)


class BackupError(ValueError):
    """The file is not a valid HA Homestead backup."""


def make_backup(data: HomesteadData, exported_at: str, version: str) -> dict[str, Any]:
    return {
        "format": FORMAT,
        "version": VERSION,
        "integration_version": version,
        "exported_at": exported_at,
        "data": data.to_dict(),
    }


def read_backup(raw: Any) -> HomesteadData:
    if not isinstance(raw, dict) or raw.get("format") != FORMAT:
        raise BackupError("not an HA Homestead backup")
    if not isinstance(raw.get("version"), int) or raw["version"] > VERSION:
        raise BackupError("backup made by a newer version: update HA Homestead first")
    content = raw.get("data")
    if not isinstance(content, dict):
        raise BackupError("backup without data")

    for name in _COLLECTIONS:
        items = content.get(name, [])
        if not isinstance(items, list):
            raise BackupError(f"{name}: expected a list")
        ids = set()
        for item in items:
            if not isinstance(item, dict) or not isinstance(item.get("id"), str) or not item["id"]:
                raise BackupError(f"{name}: every element needs an id")
            if item["id"] in ids:
                raise BackupError(f"{name}: duplicate id {item['id']}")
            ids.add(item["id"])
            missing = [field for field in REQUIRED.get(name, ()) if item.get(field) in (None, "")]
            if missing:
                raise BackupError(f"{name} {item['id']}: missing {', '.join(missing)}")
            if name == "zones" and item.get("geometry") is not None:
                try:
                    item["geometry"] = validate_polygon(item["geometry"])
                except ValueError as err:
                    raise BackupError(f"zone {item['id']}: {err}") from err

    try:
        data = HomesteadData.from_dict(content)
    except (TypeError, ValueError) as err:
        raise BackupError(f"invalid values: {err}") from err

    # a named animal lives in a yard: without it the card goes (its events lose the name)
    data.animal_cards = {k: c for k, c in data.animal_cards.items() if c.zone_id in data.zones}
    for collection, field, target in REFERENCES:
        known = getattr(data, target)
        for record in getattr(data, collection).values():
            if getattr(record, field) and getattr(record, field) not in known:
                setattr(record, field, None)
    for task in data.tasks.values():
        task.planting_ids = [i for i in task.planting_ids if i in data.plantings]
        task.seed_ids = [i for i in task.seed_ids if i in data.seeds]
        task.zone_ids = [i for i in task.zone_ids if i in data.zones]
        task.done_ids = [i for i in task.done_ids if i in task.items]
        task.skipped_ids = [i for i in task.skipped_ids if i in task.done_ids]
    for plan in data.photo_plans.values():
        plan.zone_ids = [i for i in plan.zone_ids if i in data.zones]
        plan.planting_ids = [i for i in plan.planting_ids if i in data.plantings]
    for project in data.projects.values():
        project.zone_ids = [i for i in project.zone_ids if i in data.zones]
    for event in data.events.values():
        if event.view_id and event.view_id not in view_ids(photo_target(data, event)):
            event.view_id = None
    for lot in data.fish_lots.values():
        lot.parent_ids = [i for i in lot.parent_ids if i in data.fish_lots]
    for zone in data.zones.values():
        for item in zone.species:
            if item["taxon_id"] not in data.taxa:
                item["taxon_id"] = None
    return data


def summary(data: HomesteadData) -> dict[str, int]:
    return {name: len(getattr(data, name)) for name in _COLLECTIONS}
