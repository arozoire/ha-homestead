"""0.36.1 audit: bugs found by reading the whole code again, each with the case that showed it."""

from datetime import date, datetime, timedelta

from homeassistant.core import HomeAssistant, State
from homeassistant.util import dt as dt_util
from pytest_homeassistant.common import MockConfigEntry, async_mock_service

from custom_components.homestead import forecast as forecast_module
from custom_components.homestead.climate import year_figures
from custom_components.homestead.const import DOMAIN
from custom_components.homestead.forecast import get_outlook
from custom_components.homestead.irrigation import Run
from custom_components.homestead.lights import energy_kwh
from custom_components.homestead.models import Event, HomesteadData, Planting, Zone
from custom_components.homestead.outlook import PlantRisk, alerts, daily_from_statistics
from custom_components.homestead.water import young_trees


async def _setup(hass: HomeAssistant, options: dict | None = None):
    entry = MockConfigEntry(domain=DOMAIN, title="HA Homestead", options=options or {})
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done(wait_background_tasks=True)
    return entry.runtime_data


async def _call(hass: HomeAssistant, service: str, **data) -> dict:
    return await hass.services.async_call(DOMAIN, service, data, blocking=True, return_response=True)


async def test_photo_plan_can_be_saved_after_deleting_one_of_its_plants(hass: HomeAssistant) -> None:
    store = await _setup(hass)
    keep = (await _call(hass, "add_planting", name="Melo", species="Malus domestica"))["id"]
    gone = (await _call(hass, "add_planting", name="Pero", species="Pyrus communis"))["id"]
    periods = [{"month": 5, "part": "start"}]
    await _call(hass, "set_photo_plan", zone_ids=[], planting_ids=[keep, gone], periods=periods)
    await _call(hass, "delete_planting", id=gone)
    plan = next(iter(store.data.photo_plans.values()))
    assert plan.planting_ids == [keep]  # the panel sends the plan's ids back: an unknown one was refused


async def test_last_harvest_does_not_close_next_year_task(hass: HomeAssistant) -> None:
    store = await _setup(hass)
    plant = (await _call(hass, "add_planting", name="Melo", species="Malus domestica"))["id"]
    task = (
        await _call(hass, "add_task", kind="harvest", due_on="2026-09-10", planting_id=plant, yearly=True)
    )["id"]
    await _call(
        hass,
        "add_event",
        kind="harvest",
        planting_id=plant,
        done_on="2026-09-12",
        season_done=True,
        task_id=task,
    )
    tasks = [(t.due_on, bool(t.done_on)) for t in store.data.tasks.values()]
    assert sorted(tasks) == [("2026-09-10", True), ("2027-09-10", False)]


async def test_transplant_leaves_the_old_places(hass: HomeAssistant) -> None:
    store = await _setup(hass)
    bed = (await _call(hass, "add_zone", name="Vivaio"))["id"]
    garden = (await _call(hass, "add_zone", name="Orto"))["id"]
    batch = (
        await _call(
            hass,
            "add_planting",
            name="Porri",
            species="Allium porrum",
            kind="group",
            quantity=3,
            zone_id=bed,
            latitude=45.0,
            longitude=10.0,
            positions=[[10.0, 45.0], [10.1, 45.0], [10.2, 45.0]],
            row_to=[10.2, 45.0],
        )
    )["id"]
    part = (await _call(hass, "transplant", id=batch, zone_id=garden, quantity=1))["id"]
    assert store.data.plantings[part].positions == []
    assert store.data.plantings[part].row_to is None
    assert len(store.data.plantings[batch].positions) == 2
    await _call(hass, "transplant", id=batch, zone_id=garden, latitude=45.5, longitude=10.5)
    moved = store.data.plantings[batch]
    assert (moved.positions, moved.row_to, moved.latitude) == ([], None, 45.5)


async def test_repeat_planting_keeps_the_places_of_the_group(hass: HomeAssistant) -> None:
    store = await _setup(hass)
    spots = [[10.0, 45.0], [10.1, 45.0]]
    group = (
        await _call(
            hass, "add_planting", name="Pomodori 2026", species="Solanum lycopersicum", kind="group",
            quantity=2, latitude=45.0, longitude=10.0, positions=spots, row_to=[10.1, 45.0],
        )
    )["id"]  # fmt: skip
    again = store.data.plantings[(await _call(hass, "repeat_planting", id=group))["id"]]
    assert (again.positions, again.row_to) == (spots, [10.1, 45.0])


def test_young_tree_without_rain_data_is_not_thirsty() -> None:
    data = HomesteadData()
    tree = Planting(name="Melo", species="Malus domestica", plant_type="fruit_tree", planted_on="2026-03-01")
    data.plantings[tree.id] = tree
    # Open-Meteo switched off or not answering: nothing is known about the rain
    assert [t for t in young_trees(data, [], date(2026, 7, 1)) if t["verdict"] == "water"] == []


def test_young_tree_watered_with_its_parent_zone() -> None:
    data = HomesteadData()
    orchard = Zone(name="Frutteto")
    row = Zone(name="Fila", parent_id=orchard.id)
    data.zones.update({orchard.id: orchard, row.id: row})
    tree = Planting(
        name="Melo", species="Malus", plant_type="fruit_tree", planted_on="2026-03-01", zone_id=row.id
    )  # fmt: skip
    data.plantings[tree.id] = tree
    event = Event(kind="watering", done_on="2026-06-29", zone_id=orchard.id)
    data.events[event.id] = event
    days = [{"date": f"2026-06-{d:02d}", "rain_mm": 0, "et0_mm": 5} for d in range(1, 31)]
    assert young_trees(data, days, date(2026, 7, 1))[0]["dry_days"] == 2


def test_cold_alert_covers_only_the_cold_nights() -> None:
    days = [{"date": f"2026-05-{d:02d}", "t_min": 3 if d == 12 else 14, "t_max": 20} for d in range(10, 20)]
    cold = alerts(days, [PlantRisk("p", hardiness_c=5)])
    assert [(a["kind"], a["start"], a["end"]) for a in cold] == [("cold", "2026-05-12", "2026-05-12")]


def test_zero_degrees_is_a_value() -> None:
    assert year_figures([{"date": "2026-04-02", "t_min": 0.0, "t_max": 9}])["2026"]["last_spring"] == "04-02"
    assert (
        daily_from_statistics([{"date": "2026-01-02", "min": -5, "max": 0.0}], [])["2026-01-02"]["t_max"] == 0
    )


def test_a_meter_that_goes_back_a_little_has_not_restarted() -> None:
    start = datetime(2026, 7, 1, 6, tzinfo=dt_util.UTC)
    run = Run(meter="sensor.total", opened=start, total_at_start=1000.0, last_total=1000.0)
    run.total(1010.0)
    run.total(1009.9)
    assert run.water(start + timedelta(minutes=10), 1020.0) == 20.0
    unit = {"unit_of_measurement": "kWh"}
    states = [
        State("sensor.e", str(v), unit, last_changed=start + timedelta(hours=i), last_updated=start)
        for i, v in enumerate((500.0, 501.0, 500.9, 502.0))
    ]
    assert energy_kwh(states, start, start + timedelta(hours=5))[0] == 2.0


async def test_cold_shelter_is_notified_once_a_day(hass: HomeAssistant) -> None:
    calls = async_mock_service(hass, "notify", "mobile_app_x")
    store = await _setup(hass, {"notify_services": ["notify.mobile_app_x"], "alert_notify": "always"})
    zone = Zone(name="Garage", id="0abc", shelter="heated", air_entity=["sensor.garage"])
    store.data.zones[zone.id] = zone
    plant = Planting(name="Peperoni", species="Capsicum annuum", zone_id=zone.id)
    store.data.plantings[plant.id] = plant
    hass.states.async_set("sensor.garage", "2", {"unit_of_measurement": "°C"})
    for _ in range(3):
        await get_outlook(hass).async_refresh()
    assert len([c for c in calls if "shelter_cold" in c.data["data"]["tag"]]) == 1


async def test_a_long_frost_is_notified_once(hass: HomeAssistant, freezer) -> None:
    freezer.move_to("2026-12-22 09:00:00")
    calls = async_mock_service(hass, "notify", "mobile_app_x")
    await _setup(hass, {"notify_services": ["notify.mobile_app_x"], "alert_notify": "always"})
    outlook = get_outlook(hass)

    def frost(first: int, low: float = -2) -> None:
        outlook.alerts = [
            {"kind": "frost", "start": f"2026-12-{first}", "end": "2026-12-30", "value": low,
             "plantings": [], "key": f"frost:2026-12-{first}"}
        ]  # fmt: skip

    for day in (22, 23, 24):
        freezer.move_to(f"2026-12-{day} 09:00:00")
        frost(day)
        await outlook._async_notify()
    assert len(calls) == 1
    frost(24, -9)  # much colder than announced: worth saying again
    await outlook._async_notify()
    assert len(calls) == 2


async def test_climate_history_survives_a_failed_refresh(hass: HomeAssistant, monkeypatch) -> None:
    await _setup(hass)
    outlook = get_outlook(hass)
    good = {
        "computed_on": "2026-01-01",
        "frost": {"last_spring": "04-10"},
        "weeks": None,
        "years": {},
        "first_day": "2016-01-01",
    }
    outlook.climate = dict(good)

    async def down(*_args, **_kwargs):
        raise TimeoutError

    monkeypatch.setattr(forecast_module, "_open_meteo", down)
    await outlook.async_refresh()
    assert outlook.climate["frost"] == {"last_spring": "04-10"}
    assert outlook._stale()  # and it is asked again at the next refresh


async def test_adding_a_plant_to_a_list_keeps_its_zones(hass: HomeAssistant) -> None:
    store = await _setup(hass)
    zone = (await _call(hass, "add_zone", name="Orto"))["id"]
    one = (await _call(hass, "add_planting", name="Melo", species="Malus domestica"))["id"]
    two = (await _call(hass, "add_planting", name="Pero", species="Pyrus communis"))["id"]
    task = (
        await _call(
            hass, "add_task", kind="treatment", due_on="2027-03-01", planting_ids=[one], zone_ids=[zone]
        )
    )["id"]
    await _call(hass, "update_task", id=task, planting_ids=[one, two])  # ＋ Add in the to-do
    assert store.data.tasks[task].planting_ids == [one, two]
    assert store.data.tasks[task].zone_ids == [zone]


async def test_price_added_later_to_a_supply_becomes_an_expense(hass: HomeAssistant) -> None:
    store = await _setup(hass)
    bag = (await _call(hass, "add_supply", name="Mangime", kind="feed"))["id"]
    await _call(hass, "update_supply", id=bag, price=18.5)
    await _call(hass, "update_supply", id=bag, price=19)
    assert [(e.amount, e.supply_id) for e in store.data.expenses.values()] == [(19, bag)]
