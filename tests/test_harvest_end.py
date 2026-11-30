"""Harvest finished for the season, and plants taken out of a group one by one."""

from homeassistant.core import HomeAssistant
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.homestead.const import DOMAIN
from custom_components.homestead.models import Planting, remove_plants

ROW = [[7.0, 45.0], [7.00001, 45.0], [7.00002, 45.0], [7.00003, 45.0]]


def test_remove_plants_takes_the_last_positions() -> None:
    group = Planting(name="Cavoli", species="Brassica oleracea", kind="group", quantity=4, positions=ROW)
    assert remove_plants(group, 1) == [ROW[3]]
    assert (group.quantity, group.positions) == (3, ROW[:3])
    assert remove_plants(group, 3) is None  # all of them: the planting ends
    assert remove_plants(Planting(name="Melo", species="Malus domestica"), 1) is None
    few = Planting(name="Porri", species="Allium porrum", kind="group", quantity=10, positions=ROW[:2])
    assert remove_plants(few, 3) == [] and len(few.positions) == 2  # placed ones kept while enough


async def _setup(hass: HomeAssistant):
    entry = MockConfigEntry(domain=DOMAIN, title="HA Homestead")
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    return entry.runtime_data


async def _call(hass: HomeAssistant, service: str, **data):
    return await hass.services.async_call(DOMAIN, service, data, blocking=True, return_response=True)


async def test_partial_removal_and_undo(hass: HomeAssistant) -> None:
    store = await _setup(hass)
    plant = await _call(
        hass,
        "add_planting",
        name="Cavoli",
        species="Brassica oleracea",
        kind="group",
        quantity=4,
    )
    group = store.data.plantings[plant["id"]]
    group.positions = [list(p) for p in ROW]
    first = await _call(
        hass, "add_event", kind="removal", planting_id=plant["id"], quantity=1, reason="finished"
    )
    assert (group.status, group.quantity, len(group.positions)) == ("active", 3, 3)
    assert store.data.events[first["id"]].removed_positions == [ROW[3]]
    await _call(hass, "update_event", id=first["id"], quantity=2)
    assert (group.quantity, len(group.positions)) == (2, 2)
    await _call(hass, "delete_event", id=first["id"])
    assert (group.status, group.quantity, len(group.positions)) == ("active", 4, 4)
    await _call(hass, "add_event", kind="removal", planting_id=plant["id"], quantity=4, reason="finished")
    assert (group.status, group.quantity) == ("removed", 4)


async def test_harvest_finished_closes_open_harvest_tasks(hass: HomeAssistant) -> None:
    store = await _setup(hass)
    tree = await _call(hass, "add_planting", name="Melo", species="Malus domestica")
    other = await _call(hass, "add_planting", name="Pero", species="Pyrus communis")
    single = await _call(
        hass, "add_task", kind="harvest", due_on="2026-10-10", planting_id=tree["id"], yearly=True
    )
    listed = await _call(
        hass, "add_task", kind="harvest", due_on="2026-10-12", planting_ids=[tree["id"], other["id"]]
    )
    await _call(
        hass,
        "add_event",
        kind="harvest",
        planting_id=tree["id"],
        done_on="2026-10-05",
        quantity=12,
        unit="kg",
        season_done=True,
    )
    assert store.data.tasks[single["id"]].done_on == "2026-10-05"
    assert any(t.due_on == "2027-10-10" and not t.done_on for t in store.data.tasks.values())  # yearly
    assert store.data.tasks[listed["id"]].remaining == [other["id"]]
    await _call(hass, "add_event", kind="harvest", planting_id=other["id"], quantity=3, unit="kg")
    assert store.data.tasks[listed["id"]].remaining == [other["id"]]  # not finished: still planned
