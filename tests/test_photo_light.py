"""0.28.2: a light copy first on a weak network, the original later; queues of other addresses."""

import aiohttp
from homeassistant.core import HomeAssistant
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.homestead.const import DOMAIN
from custom_components.homestead.photos import photo_dir

LIGHT = b"\xff\xd8\xff\xe0" + b"\x01" * 64
ORIGINAL = b"\x89PNG\r\n\x1a\n" + b"\x02" * 256


async def _setup(hass: HomeAssistant, tmp_path) -> MockConfigEntry:
    hass.config.media_dirs = {"local": str(tmp_path / "local")}
    entry = MockConfigEntry(domain=DOMAIN, title="HA Homestead")
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    return entry


async def test_light_copy_then_original(hass: HomeAssistant, tmp_path, hass_client) -> None:
    store = (await _setup(hass, tmp_path)).runtime_data
    added = await hass.services.async_call(
        DOMAIN, "add_zone", {"name": "Orto"}, blocking=True, return_response=True
    )
    zone_id = added["id"]
    client = await hass_client()

    async def upload(content: bytes, full: str) -> dict:
        data = aiohttp.FormData()
        fields = {"zone_id": zone_id, "done_on": "2026-12-07", "client_id": "p1", "full": full}
        for key, value in fields.items():
            data.add_field(key, value)
        data.add_field("file", content, filename="shot")
        response = await client.post("/api/homestead/photo/upload", data=data)
        assert response.status == 200
        return await response.json()

    light = await upload(LIGHT, "0")
    photo = store.data.photos[light["id"]]
    assert photo.original_pending
    assert (photo_dir(hass) / photo.file).read_bytes() == LIGHT
    old_file = photo.file

    # The original takes the copy's place: same photo and event, the file of its own type, the copy gone.
    assert await upload(ORIGINAL, "1") == light
    assert not photo.original_pending
    assert photo.file.endswith(".png")
    assert (photo_dir(hass) / photo.file).read_bytes() == ORIGINAL
    assert not (photo_dir(hass) / old_file).exists()
    assert len(store.data.photos) == len(store.data.events) == 1

    # Sent again after a timeout: nothing changes.
    assert await upload(ORIGINAL, "1") == light
    assert len(store.data.photos) == 1


async def test_queues_of_other_addresses(hass: HomeAssistant, tmp_path, hass_ws_client) -> None:
    await _setup(hass, tmp_path)
    ws = await hass_ws_client(hass)
    n = 0

    async def queue(origin: str, items: list) -> dict:
        nonlocal n
        n += 1
        await ws.send_json({"id": n, "type": "homestead/photo/queue", "origin": origin, "items": items})
        reply = await ws.receive_json()
        assert reply["success"]
        return {"others": reply["result"]["others"]}

    outside = [{"id": "q1", "item": "z1", "view_id": None, "done_on": "2026-12-07", "sent": True}]
    home = "http://192.168.1.2:8123"
    assert await queue("https://outside.example", outside) == {"others": []}
    assert await queue(home, []) == {"others": [{"origin": "https://outside.example", "items": outside}]}
    # Sent from outside: the list empties and disappears.
    await queue("https://outside.example", [])
    assert await queue(home, []) == {"others": []}


async def test_queue_errors_go_to_the_log(hass: HomeAssistant, tmp_path, hass_ws_client, caplog) -> None:
    await _setup(hass, tmp_path)
    ws = await hass_ws_client(hass)
    item = {
        "id": "q1",
        "item": "z1",
        "sent": False,
        "error": "no answer from Home Assistant",
        "tries": 3,
        "size": 4096000,
    }
    for n in (1, 2):
        await ws.send_json(
            {"id": n, "type": "homestead/photo/queue", "origin": "https://outside.example", "items": [item]}
        )
        assert (await ws.receive_json())["success"]
    lines = [r.getMessage() for r in caplog.records if "still on a device" in r.getMessage()]
    # Once per new error, with what it was.
    assert len(lines) == 1
    assert "outside.example" in lines[0] and "no answer" in lines[0] and "3 tries" in lines[0]


async def test_queues_survive_a_restart(hass: HomeAssistant, tmp_path, hass_ws_client, hass_storage) -> None:
    await _setup(hass, tmp_path)
    ws = await hass_ws_client(hass)
    items = [{"id": "q1", "item": "z1", "sent": False}]
    await ws.send_json(
        {"id": 1, "type": "homestead/photo/queue", "origin": "https://outside.example", "items": items}
    )
    assert (await ws.receive_json())["success"]
    # A restart: the queue comes back from .storage (the phone may not open the panel from outside for days).
    from custom_components.homestead.websocket_api import PHOTO_QUEUES, PHOTO_QUEUES_KEY

    queues, store = hass.data.pop(PHOTO_QUEUES)
    await store.async_save([{"user": u, "origin": o, "items": i} for (u, o), i in queues.items()])
    await ws.send_json(
        {"id": 2, "type": "homestead/photo/queue", "origin": "http://192.168.1.2:8123", "items": []}
    )
    reply = await ws.receive_json()
    assert reply["result"]["others"][0]["origin"] == "https://outside.example"
    assert PHOTO_QUEUES_KEY in hass_storage


async def test_original_in_pieces(hass: HomeAssistant, tmp_path, hass_client) -> None:
    store = (await _setup(hass, tmp_path)).runtime_data
    zone_id = (
        await hass.services.async_call(
            DOMAIN, "add_zone", {"name": "Orto"}, blocking=True, return_response=True
        )
    )["id"]
    client = await hass_client()

    async def post(url: str, fields: dict, content: bytes | None = None, name: str = "file"):
        data = aiohttp.FormData(default_to_multipart=True)
        for key, value in fields.items():
            data.add_field(key, value)
        if content is not None:
            data.add_field(name, content, filename="shot")
        return await client.post(url, data=data)

    async def piece(offset: int, content: bytes | None) -> int:
        fields = {"client_id": "p2", "offset": str(offset), "total": str(len(ORIGINAL))}
        response = await post("/api/homestead/photo/chunk", fields, content, "data")
        assert response.status == 200
        return (await response.json())["received"]

    base = {"zone_id": zone_id, "done_on": "2026-12-07", "client_id": "p2"}
    light = await (await post("/api/homestead/photo/upload", {**base, "full": "0"}, LIGHT)).json()

    # Nothing arrived yet: the final call says so and the phone starts the pieces.
    assert (await post("/api/homestead/photo/upload", {**base, "chunked": "1"})).status == 409
    assert await piece(0, None) == 0
    assert await piece(0, ORIGINAL[:100]) == 100
    # The network dropped after the piece arrived: sent again, it is not added twice.
    assert await piece(0, ORIGINAL[:100]) == 100
    assert await piece(100, ORIGINAL[100:]) == len(ORIGINAL)
    # Past the end, or a bad id: refused.
    assert (
        await post(
            "/api/homestead/photo/chunk", {"client_id": "p2", "offset": "0", "total": "4"}, b"12345", "data"
        )
    ).status == 400
    assert (
        await post(
            "/api/homestead/photo/chunk", {"client_id": "../x", "offset": "0", "total": "4"}, b"1", "data"
        )
    ).status == 400

    response = await post("/api/homestead/photo/upload", {**base, "chunked": "1"})
    assert await response.json() == light
    photo = store.data.photos[light["id"]]
    assert not photo.original_pending
    assert (photo_dir(hass) / photo.file).read_bytes() == ORIGINAL
    assert not list((tmp_path / "config").rglob("*.part")) and len(store.data.photos) == 1


async def test_photos_sent_from_another_address_are_not_missing(
    hass: HomeAssistant, tmp_path, hass_client, hass_ws_client
) -> None:
    store = (await _setup(hass, tmp_path)).runtime_data
    zone_id = (
        await hass.services.async_call(
            DOMAIN, "add_zone", {"name": "Orto"}, blocking=True, return_response=True
        )
    )["id"]
    ws = await hass_ws_client(hass)
    outside = [
        {
            "id": "q1",
            "item": zone_id,
            "size": len(ORIGINAL),
            "name": "homestead-Orto-2026-12-08-ab12.jpg",
            "sent": True,
        },
        {"id": "q2", "item": zone_id, "size": 999},
    ]
    await ws.send_json(
        {"id": 1, "type": "homestead/photo/queue", "origin": "https://outside.example", "items": outside}
    )
    assert (await ws.receive_json())["success"]

    # At home the original of q1 is picked in the gallery and sent with the same id.
    client = await hass_client()
    data = aiohttp.FormData()
    for key, value in {"zone_id": zone_id, "done_on": "2026-12-08", "client_id": "q1"}.items():
        data.add_field(key, value)
    data.add_field("file", ORIGINAL, filename="shot")
    assert (await client.post("/api/homestead/photo/upload", data=data)).status == 200
    assert len(store.data.photos) == 1

    await ws.send_json(
        {"id": 2, "type": "homestead/photo/queue", "origin": "http://192.168.1.2:8123", "items": []}
    )
    others = (await ws.receive_json())["result"]["others"]
    # Only q2 is still missing.
    assert [p["id"] for p in others[0]["items"]] == ["q2"]


async def test_forget_and_drop(hass: HomeAssistant, tmp_path, hass_client, hass_ws_client) -> None:
    store = (await _setup(hass, tmp_path)).runtime_data
    zone_id = (
        await hass.services.async_call(
            DOMAIN, "add_zone", {"name": "Orto"}, blocking=True, return_response=True
        )
    )["id"]
    client = await hass_client()
    data = aiohttp.FormData()
    for key, value in {"zone_id": zone_id, "done_on": "2026-12-08", "client_id": "q1", "full": "0"}.items():
        data.add_field(key, value)
    data.add_field("file", LIGHT, filename="shot")
    assert (await client.post("/api/homestead/photo/upload", data=data)).status == 200
    ws = await hass_ws_client(hass)
    n = 0

    async def send(msg: dict) -> dict:
        nonlocal n
        n += 1
        await ws.send_json({"id": n, **msg})
        reply = await ws.receive_json()
        assert reply["success"]
        return reply["result"]

    outside = [{"id": "q1", "item": zone_id, "sent": True}, {"id": "q2", "item": zone_id}]
    assert (await send({"type": "homestead/photo/queue", "origin": "https://out", "items": outside}))[
        "drop"
    ] == []
    # Deleted from the phone at home: q1 keeps its light copy as the photo, q2 is given up.
    await send({"type": "homestead/photo/forget", "ids": ["q1", "q2"]})
    assert not next(iter(store.data.photos.values())).original_pending
    home = await send({"type": "homestead/photo/queue", "origin": "http://home", "items": []})
    assert home["others"] == []
    # The phone outside still has both: it is told to drop them instead of sending them again.
    again = await send({"type": "homestead/photo/queue", "origin": "https://out", "items": outside})
    assert sorted(again["drop"]) == ["q1", "q2"]
