"""After a storm: recognised from Hail Watch, a gust sensor or Open-Meteo, asked once, answered in full."""

from datetime import timedelta

import aiohttp
import pytest
from freezegun.api import FrozenDateTimeFactory
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import ServiceValidationError
from homeassistant.helpers import entity_registry as er
from homeassistant.util import dt as dt_util
from pytest_homeassistant.common import MockConfigEntry, async_fire_time_changed, async_mock_service
from voluptuous import Invalid

from custom_components.homestead.backup import make_backup, read_backup
from custom_components.homestead.const import CONF_GUST, CONF_NOTIFY, DOMAIN
from custom_components.homestead.forecast import get_outlook
from custom_components.homestead.models import Storm
from custom_components.homestead.photos import photo_dir
from custom_components.homestead.storms import record_guess, record_signal

JPEG = b"\xff\xd8\xff\xe0" + b"\x00" * 64
GUST = "sensor.gust"
KMH = {"unit_of_measurement": "km/h"}


@pytest.fixture
async def sent(hass: HomeAssistant, freezer: FrozenDateTimeFactory):
    await hass.config.async_set_time_zone("Europe/Rome")
    freezer.move_to("2026-08-28T15:00:00+02:00")
    return async_mock_service(hass, "notify", "mobile_app_pixel")


async def _setup(hass: HomeAssistant, **options):
    entry = MockConfigEntry(
        domain=DOMAIN, title="HA Homestead", options={CONF_NOTIFY: ["notify.mobile_app_pixel"], **options}
    )
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    return entry.runtime_data


async def _call(hass: HomeAssistant, service: str, data: dict) -> dict:
    return await hass.services.async_call(DOMAIN, service, data, blocking=True, return_response=True)


async def _wait(hass: HomeAssistant, freezer: FrozenDateTimeFactory, minutes: int) -> None:
    """Time goes by in steps of five minutes, as the checks do."""
    for _ in range(minutes // 5):
        freezer.tick(timedelta(minutes=5))
        async_fire_time_changed(hass)
        await hass.async_block_till_done()


def _hail_watch(hass: HomeAssistant, key: str, state: str, **attributes) -> None:
    entity = er.async_get(hass).async_get_or_create("sensor", "hail_watch", key, translation_key=key)
    hass.states.async_set(entity.entity_id, state, attributes)


def _hail(hass: HomeAssistant, start: str, end: str, probability: int = 80) -> None:
    _hail_watch(hass, "last_hail", start, end=end, probability=probability)


async def test_hail_asks_once_when_it_is_over(hass: HomeAssistant, freezer, sent) -> None:
    store = await _setup(hass)
    _hail(hass, "2026-08-28T12:50:00+00:00", "2026-08-28T13:00:00+00:00", 72)
    await _wait(hass, freezer, 25)
    (storm,) = store.data.storms.values()
    assert (storm.day, storm.kind, storm.source, storm.probability) == (
        "2026-08-28",
        "hail",
        "hail_watch",
        72,
    )
    assert not sent

    # Another cell overhead: not over yet, and it is the same storm
    _hail(hass, "2026-08-28T13:25:00+00:00", "2026-08-28T13:30:00+00:00", 90)
    _hail_watch(hass, "status", "hail_now")
    await _wait(hass, freezer, 45)
    assert not sent
    _hail_watch(hass, "status", "clear")
    await _wait(hass, freezer, 5)
    assert len(sent) == 1
    message = sent[0].data
    assert message["message"] == "🧊 It hailed at 14:50. Any damage?"
    assert message["data"]["url"] == message["data"]["clickAction"] == f"/homestead?storm={storm.id}"
    (storm,) = store.data.storms.values()
    assert storm.probability == 90

    await _wait(hass, freezer, 180)
    assert len(sent) == 1 and len(store.data.storms) == 1

    # "No damage" closes everything
    action = message["data"]["actions"][0]["action"]
    hass.bus.async_fire("mobile_app_notification_action", {"action": action})
    await hass.async_block_till_done()
    assert store.data.storms[storm.id].answered_at and not store.data.events


async def test_hail_at_night_asks_in_the_morning(hass: HomeAssistant, freezer, sent) -> None:
    await _setup(hass)
    freezer.move_to("2026-08-29T01:00:00+02:00")
    _hail(hass, "2026-08-28T22:50:00+00:00", "2026-08-28T23:00:00+00:00")
    await _wait(hass, freezer, 355)
    assert not sent
    await _wait(hass, freezer, 10)
    assert len(sent) == 1


async def test_notifications_switched_off(hass: HomeAssistant, freezer, sent) -> None:
    store = await _setup(hass)
    assert (await _call(hass, "set_storm_settings", {"notify": False}))["notify"] is False
    _hail(hass, "2026-08-28T12:50:00+00:00", "2026-08-28T13:00:00+00:00")
    await _wait(hass, freezer, 60)
    # Still recognised: the Diary asks
    (storm,) = store.data.storms.values()
    assert not sent and storm.notified_at is None
    await _call(hass, "set_storm_settings", {"checks": ["car"]})
    assert store.data.settings["storm_notify"] is False
    await _call(hass, "set_storm_settings", {"notify": True})
    await _wait(hass, freezer, 5)
    assert len(sent) == 1


async def test_queue_keeps_the_target_of_damage_photos(hass: HomeAssistant, hass_ws_client) -> None:
    """Another address of the app can send the picture only if it knows what it is of."""
    await _setup(hass)
    ws = await hass_ws_client(hass)
    item = {"id": "q1", "item": "car", "target": {"storm_id": "s1", "caption": "car"}}
    for n, (origin, items) in enumerate((("https://out.example", [item]), ("http://home", [])), 1):
        await ws.send_json({"id": n, "type": "homestead/photo/queue", "origin": origin, "items": items})
        reply = await ws.receive_json()
        assert reply["success"]
    assert reply["result"]["others"][0]["items"] == [item]


async def test_old_or_missing_hail_is_not_asked(hass: HomeAssistant, freezer, sent) -> None:
    store = await _setup(hass)
    for state in ("unknown", "unavailable", "2026-08-20T12:00:00+00:00"):
        _hail_watch(hass, "last_hail", state)
        await _wait(hass, freezer, 40)
    assert not sent and not store.data.storms


async def test_strong_gust_asks_once_a_day(hass: HomeAssistant, freezer, sent) -> None:
    hass.states.async_set(GUST, "20", KMH)
    store = await _setup(hass, **{CONF_GUST: GUST})
    hass.states.async_set(GUST, "69", KMH)
    await hass.async_block_till_done()
    assert not store.data.storms
    hass.states.async_set(GUST, "20", {"unit_of_measurement": "m/s"})  # 72 km/h
    await hass.async_block_till_done()
    await _wait(hass, freezer, 35)
    assert [c.data["message"] for c in sent] == ["💨 Strong wind at 15:00 (72 km/h). Any damage?"]

    # Still windy in the evening, and a sensor back after a restart: nothing more
    await _wait(hass, freezer, 240)
    for value in ("30", "85", "unavailable", "90"):
        hass.states.async_set(GUST, value, KMH)
        await hass.async_block_till_done()
    await _wait(hass, freezer, 60)
    assert len(sent) == 1 and len(store.data.storms) == 1

    # The threshold is the user's
    assert await _call(hass, "set_storm_settings", {"gust_kmh": 100}) == {
        "checks": None,
        "notify": None,
        "gust_kmh": 100,
    }
    freezer.move_to("2026-08-31T10:00:00+02:00")
    for value in ("30", "95"):
        hass.states.async_set(GUST, value, KMH)
        await hass.async_block_till_done()
    assert len(store.data.storms) == 1


async def test_hail_after_the_wind_asks_again(hass: HomeAssistant, freezer, sent) -> None:
    hass.states.async_set(GUST, "20", KMH)
    store = await _setup(hass, **{CONF_GUST: GUST})
    hass.states.async_set(GUST, "80", KMH)
    await hass.async_block_till_done()
    await _wait(hass, freezer, 40)
    assert len(sent) == 1
    now = dt_util.utcnow().isoformat()
    _hail(hass, now, now)
    await _wait(hass, freezer, 40)
    assert len(sent) == 2 and "hailed" in sent[1].data["message"]
    (storm,) = store.data.storms.values()
    assert (storm.kind, storm.source, storm.gust_kmh) == ("hail", "hail_watch", 80)


async def test_open_meteo_only_asks_in_the_diary(hass: HomeAssistant, freezer, sent) -> None:
    store = await _setup(hass)
    day = {"t_min": 18, "t_max": 30, "rain_mm": 12, "et0_mm": 4}
    get_outlook(hass).water_days = [
        {"date": "2026-08-27", "code": 96, **day},
        {"date": "2026-08-28", "code": 99, **day},
    ]
    await _wait(hass, freezer, 60)
    (storm,) = store.data.storms.values()
    assert (storm.day, storm.source, storm.started_at) == ("2026-08-27", "open_meteo", None)
    assert not sent

    # With Hail Watch the radar counts, not the model
    store.data.storms.clear()
    _hail_watch(hass, "last_hail", "unknown")
    await _wait(hass, freezer, 10)
    assert not store.data.storms


async def test_guess_nobody_answered_is_dropped(hass: HomeAssistant, freezer, sent) -> None:
    store = await _setup(hass)
    today = dt_util.now().date()
    old = Storm(day="2026-08-20", source="open_meteo")
    known = Storm(day="2026-08-19", source="open_meteo", answered_at="2026-08-20T10:00:00+02:00")
    store.data.storms = {old.id: old, known.id: known}
    assert record_guess(store.data, [], today)
    assert list(store.data.storms) == [known.id]


async def test_storm_after_the_answer_is_a_new_one(hass: HomeAssistant, freezer, sent) -> None:
    store = await _setup(hass)
    now = dt_util.now()
    signal = {"kind": "hail", "source": "hail_watch"}
    assert record_signal(store.data, start=now, end=now, **signal)
    (first,) = store.data.storms
    freezer.tick(timedelta(minutes=40))
    await _call(hass, "answer_storm", {"id": first})
    assert not record_signal(store.data, start=now, end=now, **signal)  # the same signal again
    later = now + timedelta(hours=1)
    assert record_signal(store.data, start=later, end=later, **signal)
    assert len(store.data.storms) == 2


async def test_answer_writes_the_diary(hass: HomeAssistant, freezer, sent, tmp_path, hass_client) -> None:
    hass.config.media_dirs = {"local": str(tmp_path)}
    store = await _setup(hass)
    orchard = (await _call(hass, "add_zone", {"name": "Frutteto", "kind": "orchard"}))["id"]
    cherry = (await _call(hass, "add_planting", {"name": "Ciliegio", "species": "Prunus avium"}))["id"]
    reply = await _call(
        hass,
        "answer_storm",
        {
            "day": "2026-08-27",
            "hail": "heavy",
            "zones": {orchard: "light"},
            "plantings": {cherry: "heavy"},
            "other": {"car": "light"},
        },
    )
    storm = store.data.storms[reply["id"]]
    assert (storm.day, storm.hail, storm.other, storm.source) == (
        "2026-08-27",
        "heavy",
        {"car": "light"},
        "manual",
    )
    event = store.data.events[reply["events"][cherry]]
    assert (event.kind, event.done_on, event.damage, event.storm_id) == (
        "storm_damage",
        "2026-08-27",
        "heavy",
        storm.id,
    )

    # Photos: of the damaged zone, and of the car (no diary entry of its own)
    client = await hass_client()

    async def upload(client_id: str, full: str = "1", **target: str) -> int:
        form = aiohttp.FormData()
        for key, value in {"client_id": client_id, "full": full, **target}.items():
            form.add_field(key, value)
        form.add_field("file", JPEG, filename="shot.jpg", content_type="image/jpeg")
        return (await client.post("/api/homestead/photo/upload", data=form)).status

    car = {"storm_id": storm.id, "caption": "car"}
    assert await upload("a", event_id=reply["events"][orchard]) == 200
    assert await upload("b", full="0", **car) == 200  # a light copy first, then its original
    assert await upload("b", **car) == 200
    assert len(store.data.photos) == 2
    photo = next(p for p in store.data.photos.values() if p.storm_id)
    assert (photo.caption, photo.taken_on, photo.event_id) == ("car", "2026-08-27", None)
    assert not photo.original_pending and (photo_dir(hass) / photo.file).read_bytes() == JPEG
    # Not damaged, or no such storm: refused
    assert await upload("c", storm_id=storm.id, caption="house") == 400
    assert await upload("d", storm_id="nope", caption="car") == 400

    # Corrected: the same entry follows, the zone is fine after all
    again = await _call(
        hass,
        "answer_storm",
        {"id": storm.id, "day": "2026-08-26", "plantings": {cherry: "light"}, "other": {"car": "heavy"}},
    )
    assert again["events"] == {cherry: event.id}
    event = store.data.events[event.id]
    assert (event.damage, event.done_on) == ("light", "2026-08-26")
    assert len(store.data.events) == 1 and [p.storm_id for p in store.data.photos.values()] == [storm.id]

    # The car is fine after all: its photo goes too, file included
    file = photo_dir(hass) / photo.file
    await _call(hass, "answer_storm", {"id": storm.id, "plantings": {cherry: "light"}})
    assert not store.data.photos and not file.exists()
    assert await upload("e", **car) == 400

    # The backup keeps the storm and its links
    copy = read_backup(make_backup(store.data, exported_at="x", version="x"))
    assert copy.storms[storm.id].day == "2026-08-26" and copy.events[event.id].storm_id == storm.id

    await _call(hass, "delete_storm", {"id": storm.id})
    assert not store.data.storms and not store.data.events and not store.data.photos


async def test_deleted_radar_storm_does_not_come_back(hass: HomeAssistant, freezer, sent) -> None:
    store = await _setup(hass)
    _hail(hass, "2026-08-28T12:50:00+00:00", "2026-08-28T13:00:00+00:00")
    await _wait(hass, freezer, 5)
    (storm_id,) = store.data.storms
    await _call(hass, "delete_storm", {"id": storm_id})
    await _wait(hass, freezer, 60)
    assert list(store.data.storms) == [storm_id] and store.data.storms[storm_id].hidden
    assert not sent


async def test_wrong_answers_are_refused(hass: HomeAssistant, freezer, sent) -> None:
    await _setup(hass)
    for data in ({"day": "2026-08-29"}, {"id": "nope"}, {"zones": {"nope": "light"}}):
        with pytest.raises(ServiceValidationError):
            await _call(hass, "answer_storm", data)
    for service, data in (
        ("answer_storm", {"other": {"boat": "light"}}),
        ("add_event", {"kind": "storm_damage"}),
        ("add_task", {"kind": "storm_damage", "due_on": "2026-08-30"}),
    ):
        with pytest.raises(Invalid):
            await _call(hass, service, data)


async def test_two_people_answer_the_same_storm(hass: HomeAssistant, freezer, sent) -> None:
    store = await _setup(hass)
    orchard = (await _call(hass, "add_zone", {"name": "Frutteto", "kind": "orchard"}))["id"]
    cherry, plum = [
        (await _call(hass, "add_planting", {"name": name, "species": species}))["id"]
        for name, species in (("Ciliegio", "Prunus avium"), ("Susino", "Prunus domestica"))
    ]
    first = {"zones": {orchard: "light"}, "plantings": {plum: "light"}, "notes": "One"}
    storm_id = (await _call(hass, "answer_storm", first))["id"]

    def saved() -> dict[str, str]:
        return {e.planting_id or e.zone_id: e.damage for e in store.data.events.values()}

    # Both pages are open on the first answer; the other phone saves first
    other = {"id": storm_id, "base": first, "hail": "heavy", "notes": "Two"}
    await _call(
        hass,
        "answer_storm",
        {
            **other,
            "zones": {orchard: "heavy"},
            "plantings": {plum: "light", cherry: "heavy"},
            "other": {"car": "light"},
        },
    )
    # Mine: the plum is fine after all, everything else untouched
    await _call(
        hass, "answer_storm", {"id": storm_id, "base": first, "zones": {orchard: "light"}, "notes": "Three"}
    )
    storm = store.data.storms[storm_id]
    assert saved() == {orchard: "heavy", cherry: "heavy"}
    assert (storm.hail, storm.other, storm.notes) == ("heavy", {"car": "light"}, "Two\nThree")

    # Without "base" (an automation) the answer is the whole answer
    await _call(hass, "answer_storm", {"id": storm_id, "zones": {orchard: "light"}})
    assert saved() == {orchard: "light"} and storm.hail is None


async def test_reported_hail_is_the_storm_just_detected(hass: HomeAssistant, freezer, sent) -> None:
    """Reported before the notification: one storm, and it is not asked again."""
    store = await _setup(hass)
    _hail(hass, "2026-08-28T12:50:00+00:00", "2026-08-28T13:00:00+00:00")
    await _wait(hass, freezer, 5)
    (storm_id,) = store.data.storms
    assert (await _call(hass, "answer_storm", {"day": "2026-08-28", "hail": "light"}))["id"] == storm_id
    await _wait(hass, freezer, 60)
    assert list(store.data.storms) == [storm_id] and not sent
    # Another day, or answered already: a storm of its own
    await _call(hass, "answer_storm", {"day": "2026-08-27"})
    await _call(hass, "answer_storm", {"day": "2026-08-28"})
    assert len(store.data.storms) == 3


async def test_button_of_a_deleted_storm_does_nothing(hass: HomeAssistant, freezer, sent) -> None:
    store = await _setup(hass)
    _hail(hass, "2026-08-28T12:50:00+00:00", "2026-08-28T13:00:00+00:00")
    await _wait(hass, freezer, 40)
    (storm_id,) = store.data.storms
    await _call(hass, "delete_storm", {"id": storm_id})
    action = sent[0].data["data"]["actions"][0]["action"]
    hass.bus.async_fire("mobile_app_notification_action", {"action": action})
    await hass.async_block_till_done()
    assert store.data.storms[storm_id].hidden and not store.data.storms[storm_id].answered_at


async def test_hail_after_a_deleted_storm_asks(hass: HomeAssistant, freezer, sent) -> None:
    store = await _setup(hass)
    _hail(hass, "2026-08-28T12:50:00+00:00", "2026-08-28T13:00:00+00:00")
    await _wait(hass, freezer, 5)
    (deleted,) = store.data.storms
    await _call(hass, "delete_storm", {"id": deleted})
    # The same cell goes on: still quiet
    _hail(hass, "2026-08-28T12:50:00+00:00", "2026-08-28T13:10:00+00:00")
    await _wait(hass, freezer, 45)
    assert list(store.data.storms) == [deleted] and not sent
    _hail(hass, "2026-08-28T14:00:00+00:00", "2026-08-28T14:05:00+00:00")
    await _wait(hass, freezer, 45)
    assert len(store.data.storms) == 2 and len(sent) == 1
