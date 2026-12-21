"""0.34: one activity for several plants and zones with a product, copied into the diary when done."""

from homeassistant.core import HomeAssistant
from pytest_homeassistant.common import MockConfigEntry

from custom_components.homestead.const import DOMAIN
from custom_components.homestead.models import Task
from custom_components.homestead.store import get_store


async def _setup(hass: HomeAssistant) -> None:
    entry = MockConfigEntry(domain=DOMAIN, title="HA Homestead")
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()


async def _call(hass: HomeAssistant, service: str, data: dict) -> dict:
    return await hass.services.async_call(DOMAIN, service, data, blocking=True, return_response=True)


async def test_treatment_of_plants_and_zones_with_a_product(hass: HomeAssistant) -> None:
    await _setup(hass)
    orchard = (await _call(hass, "add_zone", {"name": "Frutteto"}))["id"]
    bed = (await _call(hass, "add_zone", {"name": "Aiuola"}))["id"]
    melo = {"name": "Melo", "species": "Malus domestica", "zone_id": orchard}
    apple = (await _call(hass, "add_planting", melo))["id"]
    product = (await _call(hass, "add_product", {"name": "Poltiglia bordolese", "kind": "treatment"}))["id"]
    task = (
        await _call(
            hass,
            "add_task",
            {
                "kind": "treatment",
                "due_on": "2027-03-10",
                "planting_ids": [apple],
                "zone_ids": [bed],
                "product_id": product,
                "dose": "20 g/l",
            },
        )
    )["id"]
    data = get_store(hass).data
    planned = data.tasks[task]
    assert planned.items == [bed, apple] and planned.product == "Poltiglia bordolese"

    # Done: one diary entry per plant and per zone, with the product and the dose.
    result = await _call(hass, "complete_task", {"id": task, "done_on": "2027-03-11"})
    events = [data.events[i] for i in result["ids"]]
    assert {(e.planting_id, e.zone_id) for e in events} == {(apple, None), (None, bed)}
    assert {(e.product_id, e.product, e.dose) for e in events} == {(product, "Poltiglia bordolese", "20 g/l")}
    assert data.tasks[task].done_on == "2027-03-11"

    # The product deleted: the tasks forget it, the name stays.
    await _call(hass, "delete_product", {"id": product})
    assert data.tasks[task].product_id is None and data.tasks[task].product == "Poltiglia bordolese"


def test_product_follows_yearly_and_postponed_tasks() -> None:
    task = Task(kind="treatment", due_on="2027-03-10", yearly=True, product="Rame", dose="30 g/10 l")
    assert task.next_year().product == "Rame" and task.next_year().dose == "30 g/10 l"
