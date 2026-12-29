"""0.40: skip an activity (this year, this time, one plant of a list) and the limits of the weather alerts."""

from datetime import timedelta

from homeassistant.core import HomeAssistant
from homeassistant.util import dt as dt_util
from pytest_homeassistant.common import MockConfigEntry

from custom_components.homestead.const import DOMAIN
from custom_components.homestead.outlook import PlantRisk, alerts
from custom_components.homestead.store import get_store


async def _setup(hass: HomeAssistant) -> None:
    entry = MockConfigEntry(domain=DOMAIN, title="HA Homestead")
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()


async def _call(hass: HomeAssistant, service: str, data: dict) -> dict:
    return await hass.services.async_call(DOMAIN, service, data, blocking=True, return_response=True)


def _day(offset: int) -> str:
    return (dt_util.now().date() + timedelta(days=offset)).isoformat()


async def _pears(hass: HomeAssistant) -> list[str]:
    pear = {"species": "Pyrus communis"}
    return [(await _call(hass, "add_planting", {**pear, "name": f"Pero {i}"}))["id"] for i in range(3)]


async def test_skip_a_yearly_task(hass: HomeAssistant) -> None:
    await _setup(hass)
    pears = await _pears(hass)
    data = get_store(hass).data
    task = await _call(
        hass, "add_task", {"kind": "pruning", "due_on": _day(-4), "yearly": True, "planting_ids": pears}
    )
    # One pear not pruned this year: the others stay to do, no border and no diary entry for it.
    one = await _call(hass, "skip_task", {"id": task["id"], "items": [pears[0]]})
    assert one["next"] is None
    assert data.tasks[task["id"]].remaining == pears[1:]
    # One done, the last one skipped: closed; next year the whole list is back, nothing marked.
    await _call(hass, "complete_task", {"id": task["id"], "items": [pears[1]]})
    last = await _call(hass, "skip_task", {"id": task["id"]})
    closed = data.tasks[task["id"]]
    assert closed.done_on and closed.skipped_ids == [pears[0], pears[2]]
    (following,) = [t for t in data.tasks.values() if not t.done_on]
    assert following.due_on == last["next"] and following.planting_ids == pears
    assert not following.done_ids and not following.skipped_ids
    assert [e.planting_id for e in data.events.values()] == [pears[1]]


async def test_skip_a_whole_task(hass: HomeAssistant) -> None:
    await _setup(hass)
    data = get_store(hass).data
    # It does not repeat: gone, with nothing in the diary.
    once = await _call(hass, "add_task", {"kind": "mowing", "due_on": _day(-2)})
    assert (await _call(hass, "skip_task", {"id": once["id"]}))["next"] is None
    assert not data.tasks and not data.events
    # Every 3 weeks: the next one counts from today.
    again = await _call(hass, "add_task", {"kind": "sowing", "due_on": _day(-2), "repeat_weeks": 3})
    assert (await _call(hass, "skip_task", {"id": again["id"]}))["next"] == _day(21)
    assert [t.due_on for t in data.tasks.values()] == [_day(21)] and not data.events


def test_alerts_tell_the_limit_of_each_plant() -> None:
    plants = [
        PlantRisk(id="tomato", hardiness_c=2),
        PlantRisk(id="pear", hardiness_c=-25),
        PlantRisk(id="young", hardiness_c=-5, young=True),
        PlantRisk(id="lettuce", hardiness_c=-5, heat_max_c=28),
    ]
    frost = alerts([{"date": "2027-04-18", "t_min": -1, "t_max": 12}], plants)[0]
    assert frost["limits"] == {"tomato": 2, "young": 0}
    # A heatwave is for the whole garden: only the cool-season crop has a limit of its own.
    hot = [{"date": f"2027-07-1{i}", "t_min": 24, "t_max": 37} for i in range(3)]
    wave = alerts(hot, plants)[0]
    assert wave["kind"] == "heatwave" and wave["limits"] == {"lettuce": 28}
