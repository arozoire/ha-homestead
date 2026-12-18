"""0.33: the plan (planned plantings started from their month) and tasks over a period."""

from datetime import timedelta

from homeassistant.core import HomeAssistant
from homeassistant.util import dt as dt_util
from pytest_homeassistant.common import MockConfigEntry

from custom_components.homestead.backup import make_backup, read_backup
from custom_components.homestead.const import DOMAIN
from custom_components.homestead.forecast import get_outlook
from custom_components.homestead.labels import plan_items
from custom_components.homestead.models import HomesteadData, Planting, Task, Zone
from custom_components.homestead.store import get_store


async def _setup(hass: HomeAssistant) -> None:
    entry = MockConfigEntry(domain=DOMAIN, title="HA Homestead")
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()


async def _call(hass: HomeAssistant, service: str, data: dict) -> dict:
    return await hass.services.async_call(DOMAIN, service, data, blocking=True, return_response=True)


SPOTS = [[10.0, 45.0], [10.00001, 45.0], [10.00002, 45.0], [10.00003, 45.0]]


async def test_planned_planting_sown_in_a_tray_then_back_to_its_place(hass: HomeAssistant) -> None:
    await _setup(hass)
    bed = (await _call(hass, "add_zone", {"name": "Aiuola 2"}))["id"]
    tray = (await _call(hass, "add_zone", {"name": "Semenzaio", "kind": "nursery"}))["id"]
    planned = (
        await _call(
            hass,
            "add_planting",
            {
                "name": "Pomodoro",
                "species": "Solanum lycopersicum",
                "kind": "group",
                "quantity": 4,
                "zone_id": bed,
                "positions": SPOTS,
                "latitude": 45.0,
                "longitude": 10.0,
                "planned_on": "2027-05-17",
                "planned_start": "nursery",
                "planned_sow_on": "2027-03-09",
            },
        )
    )["id"]
    data = get_store(hass).data
    plan = data.plantings[planned]
    assert (
        plan.status == "planned" and plan.planned_on == "2027-05-01" and plan.planned_sow_on == "2027-03-01"
    )
    assert planned not in {r.id for r in await get_outlook(hass).async_plant_risks()}

    # Two of the four sown in the tray: a new planting there, the plan keeps the other two.
    started = await _call(
        hass,
        "start_planned",
        {"id": planned, "how": "nursery", "zone_id": tray, "quantity": 2, "sown_count": 6},
    )
    assert started["left"] == 2
    seedlings = data.plantings[started["id"]]
    today = dt_util.now().date().isoformat()
    assert seedlings.status == "active" and seedlings.zone_id == tray and seedlings.sown_on == today
    assert seedlings.origin == "sown" and seedlings.sown_count == 6 and seedlings.planned_on is None
    assert seedlings.target_zone_id == bed and seedlings.target_positions == SPOTS[:2]
    assert seedlings.positions == [] and seedlings.latitude is None
    plan = data.plantings[planned]
    assert plan.status == "planned" and plan.quantity == 2 and plan.positions == SPOTS[2:]
    assert [plan.longitude, plan.latitude] == SPOTS[2]

    # Planted out: back to the two places of the plan without being told where.
    await _call(hass, "transplant", {"id": seedlings.id, "zone_id": bed})
    moved = data.plantings[seedlings.id]
    assert (
        moved.zone_id == bed
        and moved.positions == SPOTS[:2]
        and [moved.longitude, moved.latitude] == SPOTS[0]
    )
    assert moved.target_zone_id is None and moved.planted_on == today

    # The rest planted out directly.
    started = await _call(hass, "start_planned", {"id": planned, "how": "planted"})
    assert started == {"id": planned, "name": "Pomodoro", "left": 0}
    plan = data.plantings[planned]
    assert plan.status == "active" and plan.planted_on == today and plan.planned_on is None
    assert plan.positions == SPOTS[2:]


async def test_start_planned_needs_a_planned_planting_and_a_tray(hass: HomeAssistant) -> None:
    await _setup(hass)
    plant = (await _call(hass, "add_planting", {"name": "Lattuga", "species": "Lactuca sativa"}))["id"]
    try:
        await _call(hass, "start_planned", {"id": plant, "how": "planted"})
        raise AssertionError("not in the plan")
    except Exception as err:  # noqa: BLE001
        assert "plan" in str(err).lower() or "not_planned" in repr(err)
    plan = (
        await _call(
            hass, "add_planting", {"name": "Carota", "species": "Daucus carota", "planned_on": "2027-04-01"}
        )
    )["id"]
    try:
        await _call(hass, "start_planned", {"id": plan, "how": "nursery"})
        raise AssertionError("needs a tray")
    except Exception as err:  # noqa: BLE001
        assert "nursery_required" in repr(err) or "tray" in str(err).lower()
    sown = await _call(hass, "start_planned", {"id": plan, "how": "sown", "done_on": "2027-04-03"})
    carrot = get_store(hass).data.plantings[sown["id"]]
    assert carrot.sown_on == "2027-04-03" and carrot.origin == "sown" and carrot.planted_on is None


def test_plan_in_the_calendar_and_backup() -> None:
    data = HomesteadData()
    bed = Zone(name="Aiuola")
    data.zones[bed.id] = bed
    tomato = Planting(
        name="Pomodoro",
        species="x",
        quantity=4,
        status="planned",
        planned_on="2027-05-01",
        planned_start="nursery",
        planned_sow_on="2027-03-01",
        zone_id=bed.id,
    )
    carrot = Planting(
        name="Carota", species="x", status="planned", planned_on="2027-04-01", planned_start="direct"
    )
    seedling = Planting(name="Peperone", species="x", target_zone_id="gone", sown_on="2027-03-01")
    for p in (tomato, carrot, seedling):
        data.plantings[p.id] = p
    names = {"planted": "Planted out", "sown": "Sown in place", "nursery": "Sown in a seed tray"}
    items = {uid: (day, text) for uid, day, text in plan_items(data, names)}
    assert items[f"plan-sow-{tomato.id}"] == ("2027-03-01", "🗓️ 🌱 Sown in a seed tray — Pomodoro ×4")
    assert items[f"plan-{tomato.id}"] == ("2027-05-01", "🗓️ ↪️ Planted out — Pomodoro ×4")
    assert items[f"plan-{carrot.id}"] == ("2027-04-01", "🗓️ 🌱 Sown in place — Carota")
    assert len(items) == 3

    restored = read_backup(make_backup(data, "2026-12-18T00:00:00", "0.33.0"))
    assert restored.plantings[tomato.id].planned_sow_on == "2027-03-01"
    assert restored.plantings[seedling.id].target_zone_id is None


def test_task_period() -> None:
    assert Task(kind="pruning", due_on="2027-03-03", due_until="2027-03-03").due_until is None
    task = Task(kind="pruning", due_on="2027-03-03", due_until="2027-03-31", yearly=True)
    assert task.period == timedelta(days=28)
    following = task.next_year()
    assert (following.due_on, following.due_until) == ("2028-03-03", "2028-03-31")
    succession = Task(kind="sowing", due_on="2027-04-01", due_until="2027-04-07", repeat_weeks=2)
    again = succession.next_repeat("2027-04-05")
    assert (again.due_on, again.due_until) == ("2027-04-19", "2027-04-25")


async def test_task_period_by_service(hass: HomeAssistant) -> None:
    await _setup(hass)
    task_id = (
        await _call(hass, "add_task", {"kind": "pruning", "due_on": "2027-03-03", "due_until": "2027-03-31"})
    )["id"]
    tasks = get_store(hass).data.tasks
    assert tasks[task_id].due_until == "2027-03-31"
    await _call(hass, "update_task", {"id": task_id, "due_until": None})
    assert tasks[task_id].due_until is None
    await _call(hass, "update_task", {"id": task_id, "due_until": "2027-03-10"})
    events = await hass.services.async_call(
        "calendar",
        "get_events",
        {"start_date_time": "2027-03-01 00:00:00", "end_date_time": "2027-03-31 00:00:00"},
        target={"entity_id": "calendar.ha_homestead_garden"},
        blocking=True,
        return_response=True,
    )
    [event] = next(iter(events.values()))["events"]
    assert (event["start"], event["end"]) == ("2027-03-03", "2027-03-11")
