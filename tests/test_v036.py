"""0.36: animal cards — a name and photos on top of the yard's counts, which stay right."""

import aiohttp
from homeassistant.core import HomeAssistant
from pytest_homeassistant.common import MockConfigEntry

from custom_components.homestead.backup import make_backup, read_backup
from custom_components.homestead.const import DOMAIN
from custom_components.homestead.models import animals

JPEG = b"\xff\xd8\xff\xe0" + b"\x00" * 64


async def _setup(hass: HomeAssistant):
    entry = MockConfigEntry(domain=DOMAIN, title="HA Homestead")
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    return entry.runtime_data


async def _call(hass: HomeAssistant, service: str, data: dict) -> dict:
    return await hass.services.async_call(DOMAIN, service, data, blocking=True, return_response=True)


async def test_card_keeps_the_counts_right(hass: HomeAssistant) -> None:
    store = await _setup(hass)
    yard = (await _call(hass, "add_zone", {"name": "Pollaio", "kind": "coop"}))["id"]
    await _call(
        hass, "add_event", {"kind": "flock_in", "zone_id": yard, "quantity": 3, "done_on": "2026-03-01"}
    )
    # Already counted: a name only, no arrival
    rosina = (await _call(hass, "add_animal_card", {"name": "Rosina", "zone_id": yard, "arrival": "here"}))[
        "id"
    ]
    assert animals(store.data, yard) == {"hens": 3}
    # Bought: one more, the arrival is in the diary with the card
    nina = (
        await _call(
            hass,
            "add_animal_card",
            {
                "name": "Nina",
                "zone_id": yard,
                "animal": "ducks",
                "breed": "Pechino",
                "arrival": "bought",
                "arrived_on": "2026-05-02",
            },
        )
    )["id"]
    assert animals(store.data, yard) == {"hens": 3, "ducks": 1}
    arrival = next(e for e in store.data.events.values() if e.card_id == nina)
    assert (arrival.kind, arrival.done_on, arrival.product, arrival.reason) == (
        "flock_in",
        "2026-05-02",
        "Pechino",
        "bought",
    )
    # Correction: the arrival follows
    await _call(hass, "update_animal_card", {"id": nina, "arrived_on": "2026-05-04", "animal": "geese"})
    assert (arrival.done_on, arrival.animal) == ("2026-05-04", "geese")

    # Care on the card: the yard's diary has it too
    care = (await _call(hass, "add_event", {"kind": "animal_care", "card_id": rosina, "notes": "zampa"}))[
        "id"
    ]
    assert store.data.events[care].zone_id == yard

    # Left: one less, the card stays
    await _call(hass, "leave_animal_card", {"id": rosina, "reason": "predator", "done_on": "2026-09-01"})
    card = store.data.animal_cards[rosina]
    assert (card.left_on, card.leave_reason) == ("2026-09-01", "predator")
    assert animals(store.data, yard) == {"hens": 2, "geese": 1}
    # The departure deleted from the diary: back in the yard
    out = next(e for e in store.data.events.values() if e.card_id == rosina and e.kind == "flock_out")
    await _call(hass, "delete_event", {"id": out.id})
    assert store.data.animal_cards[rosina].left_on is None
    assert animals(store.data, yard) == {"hens": 3, "geese": 1}

    # A card made by mistake goes with its arrival
    await _call(hass, "delete_animal_card", {"id": nina})
    assert nina not in store.data.animal_cards
    assert animals(store.data, yard) == {"hens": 3}
    assert not any(e.card_id == nina for e in store.data.events.values())


async def test_card_photos_and_viewpoints(hass: HomeAssistant, tmp_path, hass_client) -> None:
    hass.config.media_dirs = {"local": str(tmp_path / "local")}
    store = await _setup(hass)
    yard = (await _call(hass, "add_zone", {"name": "Cortile", "kind": "coop"}))["id"]
    card = (await _call(hass, "add_animal_card", {"name": "Bianca", "zone_id": yard, "animal": "rabbits"}))[
        "id"
    ]
    views = (await _call(hass, "set_photo_views", {"card_id": card, "views": [{"name": "Di profilo"}]}))[
        "views"
    ]
    client = await hass_client()
    form = aiohttp.FormData()
    for key, value in {"card_id": card, "done_on": "2026-12-20", "view_id": views[0]["id"]}.items():
        form.add_field(key, value)
    form.add_field("file", JPEG, filename="shot.jpg", content_type="image/jpeg")
    response = await client.post("/api/homestead/photo/upload", data=form)
    assert response.status == 200
    event = store.data.events[(await response.json())["event_id"]]
    # The photo is the animal's alone (not in the yard's photos), no weather
    assert (event.card_id, event.zone_id, event.view_id) == (card, None, views[0]["id"])
    assert store.data.photos[(await response.json())["id"]].file.startswith(f"plan/{card}/")
    assert event.weather is None

    # Backup: cards travel; a card whose yard is gone does not
    data = read_backup(make_backup(store.data, "2026-12-21", "0.36.0"))
    assert card in data.animal_cards
    raw = make_backup(store.data, "2026-12-21", "0.36.0")
    raw["data"]["zones"] = []
    assert read_backup(raw).animal_cards == {}

    # The yard deleted (no parent): the card goes with its photos
    await _call(hass, "delete_zone", {"id": yard})
    assert store.data.animal_cards == {}
    assert event.id not in store.data.events
