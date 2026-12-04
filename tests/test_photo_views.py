"""0.28: viewpoints of a zone or plant, one per angle, with the photo events that belong to them."""

import aiohttp
from homeassistant.core import HomeAssistant
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.homestead.backup import make_backup, read_backup
from custom_components.homestead.const import DOMAIN
from custom_components.homestead.models import clean_views

JPEG = b"\xff\xd8\xff\xe0" + b"\x00" * 64


def test_clean_views() -> None:
    raw = [{"name": " Da sud "}, {"id": "a", "name": "Cancello"}, {"id": "a", "name": "x"}, {}, "no"]
    views = clean_views(raw)
    assert [v["name"] for v in views] == ["Da sud", "Cancello"]
    assert views[1]["id"] == "a" and views[0]["id"]


async def test_views_and_photo_events(hass: HomeAssistant, tmp_path, hass_client) -> None:
    hass.config.media_dirs = {"local": str(tmp_path / "local")}
    entry = MockConfigEntry(domain=DOMAIN, title="HA Homestead")
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    store = entry.runtime_data

    async def call(service: str, data: dict) -> dict:
        return await hass.services.async_call(DOMAIN, service, data, blocking=True, return_response=True)

    zone_id = (await call("add_zone", {"name": "Orto"}))["id"]
    wanted = [{"name": "Da sud"}, {"name": "Cancello"}]
    views = (await call("set_photo_views", {"zone_id": zone_id, "views": wanted}))["views"]
    south, gate = views[0]["id"], views[1]["id"]
    assert [v["name"] for v in store.data.zones[zone_id].photo_views] == ["Da sud", "Cancello"]

    # The upload creates the event on the viewpoint; an unknown viewpoint = the main one.
    client = await hass_client()

    async def upload(view_id: str) -> str:
        data = aiohttp.FormData()
        for key, value in {"zone_id": zone_id, "done_on": "2026-12-01", "view_id": view_id}.items():
            data.add_field(key, value)
        data.add_field("file", JPEG, filename="shot.jpg", content_type="image/jpeg")
        response = await client.post("/api/homestead/photo/upload", data=data)
        assert response.status == 200
        return (await response.json())["event_id"]

    on_gate = await upload(gate)
    assert store.data.events[on_gate].view_id == gate
    assert store.data.events[await upload("nope")].view_id is None

    # Moving an old photo to a viewpoint, and a viewpoint of another zone is refused (main one).
    other = (await call("add_zone", {"name": "Frutteto"}))["id"]
    old = (await call("add_event", {"kind": "photo", "zone_id": zone_id, "view_id": south}))["id"]
    assert store.data.events[old].view_id == south
    await call("update_event", {"id": old, "zone_id": other})
    assert store.data.events[old].view_id is None

    # Renaming keeps the ids; a viewpoint taken away sends its photos back to the main one.
    await call("set_photo_views", {"zone_id": zone_id, "views": [{"id": south, "name": "Sud"}]})
    assert store.data.zones[zone_id].photo_views == [{"id": south, "name": "Sud"}]
    assert store.data.events[on_gate].view_id is None

    # A backup keeps them, and drops a viewpoint that no longer exists.
    store.data.events[old].zone_id = zone_id
    store.data.events[old].view_id = south
    store.data.events[on_gate].view_id = "gone"
    data = read_backup(make_backup(store.data, "now", "0.28.0"))
    assert data.events[old].view_id == south
    assert data.events[on_gate].view_id is None


async def test_sort_photos_and_retry_once(hass: HomeAssistant, tmp_path, hass_client) -> None:
    hass.config.media_dirs = {"local": str(tmp_path / "local")}
    entry = MockConfigEntry(domain=DOMAIN, title="HA Homestead")
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    store = entry.runtime_data

    async def call(service: str, data: dict) -> dict:
        return await hass.services.async_call(DOMAIN, service, data, blocking=True, return_response=True)

    zone_id = (await call("add_zone", {"name": "Orto"}))["id"]
    client = await hass_client()

    async def upload(client_id: str) -> dict:
        data = aiohttp.FormData()
        for key, value in {"zone_id": zone_id, "done_on": "2026-12-01", "client_id": client_id}.items():
            data.add_field(key, value)
        data.add_field("file", JPEG, filename="shot.jpg", content_type="image/jpeg")
        response = await client.post("/api/homestead/photo/upload", data=data)
        assert response.status == 200
        return await response.json()

    # The phone gave up waiting and sends again: the same photo, not a second one.
    first = await upload("p1")
    assert await upload("p1") == first
    assert len(store.data.photos) == 1
    second = await upload("p2")

    # Old photos sorted into new viewpoints in one call.
    views = [{"id": "south", "name": "Da sud"}, {"id": "gate", "name": "Cancello"}]
    assign = {first["event_id"]: "south", second["event_id"]: "gate"}
    await call("set_photo_views", {"zone_id": zone_id, "views": views, "assign": assign})
    assert store.data.events[first["event_id"]].view_id == "south"
    assert store.data.events[second["event_id"]].view_id == "gate"
    await call("set_photo_views", {"zone_id": zone_id, "views": views, "assign": {second["event_id"]: None}})
    assert store.data.events[second["event_id"]].view_id is None
