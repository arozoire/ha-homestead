"""0.35: the Sunday summary — the week that was and the week to come, five lines at most."""

from datetime import date, timedelta

from homeassistant.core import HomeAssistant
from pytest_homeassistant.common import MockConfigEntry, async_mock_service

from custom_components.homestead.const import DOMAIN
from custom_components.homestead.models import Event, HomesteadData, Planting, Task, Zone
from custom_components.homestead.store import get_store
from custom_components.homestead.weekly import week_lines

TODAY = date(2027, 6, 13)  # a Sunday


def _day(back: int) -> str:
    return (TODAY - timedelta(days=back)).isoformat()


def _lines(data: HomesteadData, **extra) -> list[str]:
    args = {
        "texts": {},
        "alerts": [],
        "alert_text": lambda a: f"frost {a['start']}",
        "water_days": [],
        "water_zones": {},
        "log": {},
        "temperature": lambda v: f"{v:g}",
        "rain": lambda mm: f"{mm:g} mm",
        "decimal": ",",
    }
    return week_lines(data, TODAY, **{**args, **extra})


def test_nothing_to_say_is_no_summary() -> None:
    assert _lines(HomesteadData()) == []


def test_week_in_five_lines() -> None:
    data = HomesteadData()
    bed = Zone(name="Orto")
    data.zones[bed.id] = bed
    zucchini = Planting(name="Zucchine", species="Cucurbita pepo", zone_id=bed.id)
    beans = Planting(name="Fagiolini", species="Phaseolus vulgaris", zone_id=bed.id)
    plan = Planting(
        name="Cavolo",
        species="Brassica oleracea",
        status="planned",
        planned_on="2027-06-01",
        planned_start="bought",
    )
    for p in (zucchini, beans, plan):
        data.plantings[p.id] = p
    for back, planting, kg in ((1, zucchini, 1.2), (3, zucchini, 0.9), (2, beans, 1.3), (9, beans, 5)):
        e = Event(kind="harvest", done_on=_day(back), planting_id=planting.id, quantity=kg, unit="kg")
        data.events[e.id] = e
    for t in (Task(kind="pruning", due_on=_day(-2)), Task(kind="treatment", due_on=_day(10))):
        data.tasks[t.id] = t
    water_days = [{"date": _day(i), "rain_mm": 3, "t_max": 25 + i, "t_min": 10 - i} for i in range(7)]
    log = {
        "days": {
            _day(i): {
                "versions": [{"lead": 1, "rain_mm": 0 if i < 5 else 4}],
                "actual": {"rain_mm": 0, "t_max": 25, "t_min": 10},
            }
            for i in range(1, 8)
        }
    }
    lines = _lines(
        data,
        alerts=[{"start": _day(-3), "kind": "frost"}],
        water_days=water_days,
        water_zones={bed.id: {"verdict": "water"}},
        log=log,
    )
    assert lines == [
        f"⚠️ frost {_day(-3)}",
        "📋 1 this week · 1 overdue",
        "🌦️ Rain 21 mm · 31° / 4° · forecast right 4/6",
        "🗓️ From the plan: Cavolo",
        "🧺 Zucchine 2,1 kg · Fagiolini 1,3 kg",
    ]


def test_eggs_compared_with_the_week_before_and_modules_off() -> None:
    data = HomesteadData()
    coop = Zone(name="Pollaio", kind="coop")
    data.zones[coop.id] = coop
    for back, n in ((1, 20), (4, 18), (8, 30)):
        e = Event(kind="eggs", done_on=_day(back), zone_id=coop.id, quantity=n)
        data.events[e.id] = e
    assert _lines(data) == ["🥚 38 eggs (+8)"]
    data.settings = {"modules": ["bees"]}
    assert _lines(data) == []


async def test_weekly_summary_setting_and_send_now(hass: HomeAssistant) -> None:
    entry = MockConfigEntry(
        domain=DOMAIN, title="HA Homestead", options={"notify_services": ["notify.mobile_app_phone"]}
    )
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    sent = async_mock_service(hass, "notify", "mobile_app_phone")

    async def call(service: str, data: dict) -> dict:
        return await hass.services.async_call(DOMAIN, service, data, blocking=True, return_response=True)

    assert (await call("set_weekly_summary", {"enabled": True}))["enabled"] is True
    assert get_store(hass).data.settings["weekly_summary"] is True
    # Nothing to say: nothing sent.
    assert (await call("send_summary", {}))["lines"] == []
    assert not sent
    task = Task(kind="pruning", due_on=(date.today() + timedelta(days=1)).isoformat())
    get_store(hass).data.tasks[task.id] = task
    lines = (await call("send_summary", {}))["lines"]
    assert len(lines) == 1 and lines[0].startswith("📋 1")
    assert (
        len(sent) == 1
        and sent[0].data["message"] == lines[0]
        and sent[0].data["data"]["url"].startswith(f"/{DOMAIN}?week=")
    )
