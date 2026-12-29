"""Garden projects: an easy archive — status and dates, budget, photos, receipts, zones."""

import aiohttp
import pytest
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import ServiceValidationError
from homeassistant.util import dt as dt_util
from pytest_homeassistant.common import MockConfigEntry

from custom_components.homestead.backup import make_backup, read_backup
from custom_components.homestead.const import DOMAIN
from custom_components.homestead.projects import cost

JPEG = b"\xff\xd8\xff\xe0" + b"\x00" * 64


async def _setup(hass: HomeAssistant):
    entry = MockConfigEntry(domain=DOMAIN, title="HA Homestead")
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    return entry.runtime_data


async def _call(hass: HomeAssistant, service: str, data: dict) -> dict:
    return await hass.services.async_call(DOMAIN, service, data, blocking=True, return_response=True)


async def _upload(client, **fields: str) -> dict:
    form = aiohttp.FormData()
    for key, value in fields.items():
        form.add_field(key, value)
    form.add_field("file", JPEG, filename="a.jpg", content_type="image/jpeg")
    response = await client.post("/api/homestead/photo/upload", data=form)
    return await response.json() if response.status == 200 else {"status": response.status}


async def test_status_and_dates(hass: HomeAssistant) -> None:
    store = await _setup(hass)
    today = dt_util.now().date().isoformat()
    shed = (await _call(hass, "add_project", {"name": "Shed", "budget": 1500}))["id"]
    project = lambda: store.data.projects[shed]  # noqa: E731
    assert (project().status, project().created_on, project().started_on) == ("idea", today, None)
    await _call(hass, "update_project", {"id": shed, "status": "active", "started_on": "2026-03-06"})
    await _call(hass, "update_project", {"id": shed, "status": "paused", "reason": "Winter"})
    assert (project().status_on, project().reason, project().started_on) == (today, "Winter", "2026-03-06")
    # Another correction keeps the reason; a new status does not
    await _call(hass, "update_project", {"id": shed, "budget": 1600})
    assert project().reason == "Winter"
    await _call(hass, "update_project", {"id": shed, "status": "abandoned"})
    assert project().reason is None
    # Taken up again, whatever it was: the first day stays
    await _call(hass, "update_project", {"id": shed, "status": "active"})
    assert (project().started_on, project().finished_on) == ("2026-03-06", None)
    await _call(hass, "update_project", {"id": shed, "status": "done", "finished_on": "2026-05-10"})
    assert project().finished_on == "2026-05-10"
    with pytest.raises(ServiceValidationError):
        await _call(
            hass, "update_project", {"id": shed, "started_on": "2026-05-10", "finished_on": "2026-05-01"}
        )
    await _call(hass, "update_project", {"id": shed, "status": "active"})
    assert project().finished_on is None


async def test_cost_and_upkeep(hass: HomeAssistant) -> None:
    store = await _setup(hass)
    # An old project, archived finished
    shed = (
        await _call(
            hass,
            "add_project",
            {"name": "Shed", "status": "done", "started_on": "2024-03-06", "finished_on": "2024-05-10"},
        )
    )["id"]
    spend = {"category": "projects", "project_id": shed}
    await _call(hass, "add_expense", {**spend, "amount": 700, "spent_on": "2024-03-20"})
    sold = {**spend, "amount": 50, "spent_on": "2024-05-10", "income": True}
    await _call(hass, "add_expense", sold)
    # Two years later: after the end, out of the cost by itself
    await _call(hass, "add_expense", {**spend, "amount": 38, "spent_on": "2026-06-01"})
    assert (cost(store.data, shed), cost(store.data, shed, upkeep=True)) == (650, 38)
    # Reopened: the care stays apart
    await _call(hass, "update_project", {"id": shed, "status": "active"})
    assert cost(store.data, shed, upkeep=True) == 38
    # An expense already there, given to the project and taken off
    plants = (
        await _call(hass, "add_expense", {"amount": 90, "category": "plants", "spent_on": "2024-04-01"})
    )["id"]
    await _call(hass, "update_expense", {"id": plants, "project_id": shed})
    assert cost(store.data, shed) == 740 and store.data.expenses[plants].category == "plants"
    await _call(hass, "update_expense", {"id": plants, "project_id": None})
    assert cost(store.data, shed) == 650
    with pytest.raises(ServiceValidationError):
        await _call(hass, "add_expense", {**spend, "amount": 1, "project_id": "nope"})
    # Deleted: the money was spent, the expenses stay in the list
    await _call(hass, "delete_project", {"id": shed})
    assert not store.data.projects and len(store.data.expenses) == 4
    assert not any(e.project_id or e.upkeep for e in store.data.expenses.values())


async def test_photos_and_receipts(hass: HomeAssistant, hass_client, tmp_path) -> None:
    hass.config.media_dirs = {"local": str(tmp_path)}
    store = await _setup(hass)
    client = await hass_client()
    views = [{"id": "overview", "name": "Overview"}, {"id": "detail", "name": "Details"}]
    shed = (await _call(hass, "add_project", {"name": "Shed", "status": "active", "photo_views": views}))[
        "id"
    ]
    photo = await _upload(client, project_id=shed, view_id="detail", done_on="2026-03-06")
    event = store.data.events[photo["event_id"]]
    assert (event.kind, event.project_id, event.view_id, event.zone_id) == ("photo", shed, "detail", None)
    await _call(hass, "update_event", {"id": event.id, "notes": "Walnut stain"})
    assert store.data.events[event.id].notes == "Walnut stain"
    # A viewpoint moved, through the same service as zones
    await _call(
        hass, "set_photo_views", {"project_id": shed, "views": views, "assign": {event.id: "overview"}}
    )
    assert store.data.events[event.id].view_id == "overview"
    assert (await _upload(client, project_id="nope", done_on="2026-03-06"))["status"] == 400
    # The receipt: a picture of the expense, not a diary entry; gone with it
    timber = (await _call(hass, "add_expense", {"amount": 340, "category": "projects", "project_id": shed}))[
        "id"
    ]
    receipt = store.data.photos[(await _upload(client, expense_id=timber))["id"]]
    assert receipt.expense_id == timber and len(store.data.events) == 1
    folder = tmp_path / "homestead"
    assert (folder / receipt.file).is_file()
    copy = read_backup(make_backup(store.data, "2026-12-29T10:00:00", "0"))
    assert copy.projects[shed].photo_views == views and copy.photos[receipt.id].expense_id == timber
    await _call(hass, "delete_expense", {"id": timber})
    assert receipt.id not in store.data.photos and not (folder / receipt.file).exists()
    await _call(hass, "delete_project", {"id": shed})
    assert not store.data.photos and not store.data.events
    assert not [f for f in folder.rglob("*") if f.is_file()]


async def test_zones_and_module(hass: HomeAssistant) -> None:
    store = await _setup(hass)
    garden = (await _call(hass, "add_zone", {"name": "Garden", "kind": "vegetable_garden"}))["id"]
    bed = (await _call(hass, "add_zone", {"name": "Bed", "kind": "vegetable_garden", "parent_id": garden}))[
        "id"
    ]
    hedge = (await _call(hass, "add_project", {"name": "Hedge", "zone_ids": [bed, garden, bed]}))["id"]
    assert store.data.projects[hedge].zone_ids == [bed, garden]
    await _call(hass, "delete_zone", {"id": bed})
    assert store.data.projects[hedge].zone_ids == [garden]
    with pytest.raises(ServiceValidationError):
        await _call(hass, "update_project", {"id": hedge, "zone_ids": ["nope"]})
    await _call(hass, "delete_zone", {"id": garden})
    assert store.data.projects[hedge].zone_ids == []
    # Off until switched on, without touching the other modules (none chosen = all on)
    assert "projects" not in store.data.settings
    await _call(hass, "set_modules", {"projects": True})
    assert store.data.settings["projects"] is True and "modules" not in store.data.settings
    await _call(hass, "set_modules", {"modules": ["coop"]})
    assert store.data.settings["projects"] is True and store.data.settings["modules"] == ["coop"]


async def test_backup_cleans_references(hass: HomeAssistant) -> None:
    store = await _setup(hass)
    zone = (await _call(hass, "add_zone", {"name": "Garden", "kind": "vegetable_garden"}))["id"]
    shed = (await _call(hass, "add_project", {"name": "Shed", "zone_ids": [zone]}))["id"]
    await _call(hass, "add_expense", {"amount": 5, "category": "projects", "project_id": shed})
    raw = make_backup(store.data, "2026-12-29T10:00:00", "0")
    raw["data"]["zones"] = []
    copy = read_backup(raw)
    assert copy.projects[shed].zone_ids == []
    raw["data"]["projects"] = []
    copy = read_backup(raw)
    assert next(iter(copy.expenses.values())).project_id is None
