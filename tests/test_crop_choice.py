"""The user chooses the crop calendar, no silent fallback, a light payload computed once (review of #69,
docs/design/crop-calendars.md: "The user chooses, the panel explains" and the sections after it)."""

import json
from unittest.mock import patch

from homeassistant.core import HomeAssistant
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.homestead import forecast
from custom_components.homestead.const import DOMAIN
from custom_components.homestead.crops import (
    compare,
    compute_for_panel,
    entry_for_garden,
    full_table,
    load_crops,
    lookup,
    uses_table,
)
from custom_components.homestead.forecast import OUTLOOK, Outlook

from .test_crop_climate import MILAN, PHOENIX, _weeks

# Winters at -20 °C, summers at 40 °C: nothing fits a tomato or garlic.
HARSH = _weeks(
    [
        (-8, -20, -30),
        (-4, -17, -27),
        (5, -8, -18),
        (16, 2, -6),
        (28, 12, 4),
        (38, 20, 14),
        (41, 24, 18),
        (40, 22, 16),
        (30, 12, 4),
        (15, 0, -8),
        (2, -10, -20),
        (-6, -18, -28),
    ]
)


def test_the_choice_wins_over_the_thresholds():
    crops = load_crops()
    # Phoenix with the reference table: the temperate months, as in Milan.
    tomato = full_table(crops, PHOENIX, choice="reference")["solanum lycopersicum"]
    assert tomato["calendar"] == "temperate" and tomato["plant_out"] == [4, 5, 6]
    # Milan computed from its own weather: not the table.
    assert full_table(crops, MILAN, choice="computed")["solanum lycopersicum"]["calendar"] == "climate"
    # Automatic: the thresholds, as before.
    assert full_table(crops, MILAN, choice="auto")["solanum lycopersicum"]["calendar"] == "temperate"
    assert full_table(crops, PHOENIX, choice="auto")["solanum lycopersicum"]["calendar"] == "climate"
    # "Computed" without any history cannot compute: the table, as before.
    assert uses_table("computed", None, None)


def test_the_comparison_shows_the_gardens_own_figures():
    phoenix = compare(PHOENIX, None, None)
    assert phoenix["ready"] and phoenix["choice"] == "auto"
    assert phoenix["suggested"] == "computed" and phoenix["uses"] == "computed"
    assert phoenix["garden"]["summer_max"] > phoenix["reference"]["summer_max"] + 10
    assert phoenix["garden"]["coldest"] > phoenix["reference"]["coldest"]
    milan = compare(MILAN, None, "computed")
    assert milan["suggested"] == "reference" and milan["uses"] == "computed"
    assert abs(milan["garden"]["coldest"] - milan["reference"]["coldest"]) < 1
    waiting = compare(None, None, None)
    assert not waiting["ready"] and waiting["garden"] is None and waiting["uses"] == "reference"


def test_no_window_is_said_not_hidden():
    crops = load_crops()
    for name in ("Solanum lycopersicum", "Allium sativum"):
        entry = entry_for_garden(lookup(name, crops), HARSH, None, near=False)
        assert entry["calendar"] == "none", name
        assert "frost" in entry["no_window"] or "heat" in entry["no_window"], name
        # No months from the table or CropGraph's frost windows.
        assert not any(entry.get(k) for k in ("plant_out", "sow_outdoor", "harvest")), name
    tomato = entry_for_garden(lookup("Solanum lycopersicum", crops), HARSH, None, near=False)
    assert set(tomato["no_window"]) == {"frost", "heat"}
    # A crop whose limits are only estimates is not ruled out: it keeps the fallback months.
    wheat = entry_for_garden(lookup("Triticum aestivum", crops), PHOENIX, None, near=False)
    assert "no_window" not in wheat


def test_crop_groups_follow_the_choice():
    crops = load_crops()
    milan = full_table(crops, MILAN, choice="auto")
    broccoli = lookup("Brassica oleracea", milan, "Broccoli 1")
    species = milan["brassica oleracea"]
    assert broccoli["name"] == "Broccoli" and broccoli["calendar"] == "temperate"
    assert broccoli["plant_out"] == species["plant_out"] and broccoli["harvest"] == species["harvest"]
    # Computed: the group's own needs (less hardy than kale) give its own months.
    phoenix = full_table(crops, PHOENIX, choice="computed")
    assert lookup("Brassica oleracea", phoenix, "Broccoli 1")["calendar"] == "climate"


def test_group_names_in_the_six_languages():
    table = full_table(load_crops(), MILAN)
    expected = {
        "Broccoli": ["Broccolo 2", "Broccoli", "Brocolis", "Brokkoli", "Brócoli"],
        "Cauliflower": ["Cavolfiore", "Cavolfiori", "Chou-fleur", "Blumenkohl", "Coliflor", "Bloemkool"],
        "Cabbage": ["Cavolo cappuccio", "Verza", "Chou de Milan", "Wirsing", "Repollo", "Savooiekool"],
        "Brussels sprouts": ["Cavolini di Bruxelles", "Choux de Bruxelles", "Rosenkohl", "Coles de Bruselas"],
    }
    for name, hints in expected.items():
        for hint in hints:
            assert lookup("Brassica oleracea", table, hint)["name"] == name, hint
    assert lookup("Brassica oleracea", table, "Cavolo nero")["name"] == "Kale"
    assert lookup("Brassica oleracea var. botrytis", table)["name"] == "Cauliflower"


def test_the_panel_gets_only_what_it_shows():
    result = compute_for_panel(PHOENIX, None, "auto")
    crops = result["crops"]
    size = len(json.dumps(crops, separators=(",", ":")))
    assert size < 360_000, size
    for entry in crops.values():
        assert not {"frost_windows", "care", "category", "weeks", "life", "season", "overwinter"} & set(entry)
    tomato = crops["solanum lycopersicum"]
    assert tomato["days_to_harvest"] == {"days": [60, 85], "from": "plant_out"}
    assert tomato["indoor_weeks"] == [6, 8] and tomato["soil_c"] == [16, 35] and tomato["feed_weeks"] == 3
    assert "species" not in tomato  # just the key with a capital
    assert crops["brassica oleracea italica"]["species"] == "Brassica oleracea"
    sesame = crops["sesamum indicum"]
    assert {"hardiness_c", "soil_max"} <= set(sesame["estimated"])
    assert result["calendar"]["uses"] == "computed"


async def _setup(hass: HomeAssistant) -> MockConfigEntry:
    entry = MockConfigEntry(domain=DOMAIN, title="HA Homestead")
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    return entry


async def test_computed_once_saved_with_the_climate(
    hass: HomeAssistant, hass_ws_client, hass_storage
) -> None:
    entry = await _setup(hass)
    outlook: Outlook = hass.data[OUTLOOK]
    calls = []

    def counted(*args):
        calls.append(args)
        return compute_for_panel(*args)

    ws = await hass_ws_client(hass)
    with patch.object(forecast, "compute_for_panel", counted):
        outlook.climate = {"weeks": PHOENIX, "frost": None, "computed_on": "2026-12-01"}
        await ws.send_json({"id": 1, "type": "homestead/crops/defaults"})
        result = (await ws.receive_json())["result"]
        assert result["calendar"]["uses"] == "computed" and result["calendar"]["choice"] == "auto"
        assert result["crops"]["solanum lycopersicum"]["calendar"] == "climate"
        assert len(calls) == 1
        await hass.async_block_till_done()
        saved = hass_storage[f"{DOMAIN}.climate"]["data"]
        assert saved["crops"]["calendar"]["uses"] == "computed"
        assert "solanum lycopersicum" in saved["crops"]["crops"]

        # A restart reads the saved table: nothing is worked out again.
        again = Outlook(hass, entry.runtime_data, {})
        await again.async_load()
        hass.data[OUTLOOK] = again
        await ws.send_json({"id": 2, "type": "homestead/crops/defaults"})
        assert (await ws.receive_json())["result"]["calendar"]["uses"] == "computed"
        assert len(calls) == 1

        # The user's choice changes it.
        response = await hass.services.async_call(
            DOMAIN, "set_crop_calendar", {"calendar": "reference"}, blocking=True, return_response=True
        )
        assert response == {"calendar": "reference"}
        await hass.async_block_till_done()
        await ws.send_json({"id": 3, "type": "homestead/crops/defaults"})
        result = (await ws.receive_json())["result"]
        assert result["calendar"]["choice"] == "reference" and result["calendar"]["uses"] == "reference"
        assert result["crops"]["solanum lycopersicum"]["calendar"] == "temperate"
        assert entry.runtime_data.data.settings["crop_calendar"] == "reference"
        computed = len(calls)

        # A new climate history: worked out again.
        again.climate = {**again.climate, "computed_on": "2027-01-01"}
        await ws.send_json({"id": 4, "type": "homestead/crops/defaults"})
        await ws.receive_json()
        assert len(calls) == computed + 1
