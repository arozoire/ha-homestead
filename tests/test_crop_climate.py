"""Crop calendars from the garden's own climate (docs/design/crop-calendars.md, issue #51).

The weekly normals below: Phoenix from a real garden's own 10-year history; Milan (Po plain) and
Saigon built from monthly climate normals. Milan is near the climate of the temperate reference table,
so its full table uses those months; the computed months are also checked for Milan (``near=False``),
as a garden just outside "near" (say Lyon or Graz) would get them.
"""

from datetime import date, timedelta

from custom_components.homestead.climate import weekly_normals
from custom_components.homestead.crops import (
    climate_frost,
    crop_hint,
    entry_for_garden,
    full_table,
    load_crops,
    lookup,
    near_reference,
    normalize,
)


def _c(f: float) -> float:
    return round((f - 32) * 5 / 9, 1)


def _weeks(monthly: list[tuple[float, float, float]]) -> list[dict]:
    """52 weeks interpolated from 12 monthly (mean max, mean min, 1-in-10 coldest night) in °C."""
    out = []
    for week in range(52):
        day = date(2025, 1, 1) + timedelta(days=week * 7 + 3)
        here, frac = day.month - 1, (day.day - 15) / 30
        there = (here + 1) % 12 if frac > 0 else (here - 1) % 12
        a, b, f = monthly[here], monthly[there], abs(frac)
        out.append({k: round(a[i] * (1 - f) + b[i] * f, 1) for i, k in enumerate(("t_max", "t_min", "low"))})
    return out


# A real garden in central Phoenix: 52 weekly normals from 10 years of its own weather (Homestead's
# climate history, sensors then Open-Meteo archive). Mean max, mean min, 1-in-10 coldest night, °C.
PHOENIX = [
    {"t_max": 17.8, "t_min": 5.7, "low": 0.7},
    {"t_max": 18.3, "t_min": 5.5, "low": 0.4},
    {"t_max": 19.3, "t_min": 6.8, "low": 1.4},
    {"t_max": 18.1, "t_min": 5.3, "low": 0.8},
    {"t_max": 21.3, "t_min": 7.2, "low": 0.0},
    {"t_max": 22.1, "t_min": 7.5, "low": 0.1},
    {"t_max": 21.1, "t_min": 8.2, "low": 0.7},
    {"t_max": 21.0, "t_min": 7.3, "low": 1.3},
    {"t_max": 23.6, "t_min": 8.8, "low": 2.2},
    {"t_max": 24.2, "t_min": 10.0, "low": 5.2},
    {"t_max": 24.7, "t_min": 10.8, "low": 4.6},
    {"t_max": 26.8, "t_min": 12.1, "low": 6.4},
    {"t_max": 27.0, "t_min": 12.5, "low": 5.7},
    {"t_max": 29.2, "t_min": 13.9, "low": 6.3},
    {"t_max": 29.7, "t_min": 15.0, "low": 9.8},
    {"t_max": 30.7, "t_min": 15.4, "low": 10.7},
    {"t_max": 32.0, "t_min": 17.3, "low": 11.9},
    {"t_max": 32.9, "t_min": 18.2, "low": 12.5},
    {"t_max": 33.7, "t_min": 19.2, "low": 13.1},
    {"t_max": 34.3, "t_min": 20.3, "low": 15.2},
    {"t_max": 34.7, "t_min": 19.9, "low": 13.4},
    {"t_max": 37.4, "t_min": 22.4, "low": 17.2},
    {"t_max": 39.9, "t_min": 24.6, "low": 19.6},
    {"t_max": 40.6, "t_min": 25.6, "low": 19.9},
    {"t_max": 41.2, "t_min": 26.3, "low": 19.9},
    {"t_max": 41.4, "t_min": 27.7, "low": 23.7},
    {"t_max": 41.9, "t_min": 28.5, "low": 23.0},
    {"t_max": 42.3, "t_min": 29.7, "low": 24.3},
    {"t_max": 40.7, "t_min": 29.1, "low": 23.9},
    {"t_max": 40.5, "t_min": 28.9, "low": 23.2},
    {"t_max": 41.3, "t_min": 29.2, "low": 24.5},
    {"t_max": 40.1, "t_min": 28.4, "low": 22.6},
    {"t_max": 40.0, "t_min": 27.5, "low": 23.8},
    {"t_max": 40.2, "t_min": 27.6, "low": 23.0},
    {"t_max": 40.2, "t_min": 28.1, "low": 22.1},
    {"t_max": 39.9, "t_min": 27.4, "low": 22.0},
    {"t_max": 38.4, "t_min": 25.2, "low": 20.8},
    {"t_max": 36.3, "t_min": 23.3, "low": 18.0},
    {"t_max": 35.0, "t_min": 22.0, "low": 15.7},
    {"t_max": 34.5, "t_min": 20.8, "low": 14.5},
    {"t_max": 32.3, "t_min": 18.8, "low": 12.0},
    {"t_max": 31.5, "t_min": 17.2, "low": 11.9},
    {"t_max": 30.2, "t_min": 15.9, "low": 8.5},
    {"t_max": 27.7, "t_min": 13.7, "low": 6.0},
    {"t_max": 26.8, "t_min": 13.0, "low": 5.9},
    {"t_max": 25.5, "t_min": 11.2, "low": 5.8},
    {"t_max": 23.3, "t_min": 10.5, "low": 6.5},
    {"t_max": 21.3, "t_min": 8.7, "low": 3.0},
    {"t_max": 20.6, "t_min": 8.1, "low": 3.8},
    {"t_max": 20.0, "t_min": 7.0, "low": 2.0},
    {"t_max": 19.8, "t_min": 6.5, "low": 1.1},
    {"t_max": 17.8, "t_min": 6.4, "low": 0.6},
]
MILAN = _weeks(
    [
        (6, -2, -8),
        (9, 0, -6),
        (14, 3, -3),
        (18, 7, 1),
        (23, 11, 5),
        (27, 15, 9),
        (30, 17, 12),
        (29, 17, 11),
        (25, 13, 6),
        (18, 9, 1),
        (11, 4, -3),
        (6, -1, -7),
    ]
)


# Tropical monsoon (Saigon): never frost, hot all year.
SAIGON = _weeks([(32, 22, 19), (33, 23, 20), (34, 24, 21), (35, 26, 23), (34, 26, 23), (33, 25, 23)] * 2)


def computed(name: str, weeks: list[dict]) -> dict:
    """Months worked out from the normals, without the temperate table."""
    return entry_for_garden(lookup(name, load_crops()), weeks, None, near=False)


def test_tomato_has_two_seasons_in_the_desert_and_one_in_the_north():
    crops = load_crops()
    phoenix = full_table(crops, PHOENIX)["solanum lycopersicum"]
    milan = computed("Solanum lycopersicum", MILAN)
    assert phoenix["calendar"] == milan["calendar"] == "climate"
    # Desert: plant out in spring (March; February nights can still freeze here) and Aug-Sep, never in
    # the summer heat or the winter.
    assert {3, 8, 9} <= set(phoenix["plant_out"]) and not {5, 6, 7, 11, 12, 1} & set(phoenix["plant_out"])
    assert {5, 6, 10, 11} <= set(phoenix["harvest"])
    # North: one season, after the frosts.
    assert set(milan["plant_out"]) <= {4, 5, 6, 7} and 5 in milan["plant_out"]
    assert set(milan["sow_indoor"]) <= {2, 3, 4, 5}
    assert 8 in milan["harvest"] and not {12, 1, 2} & set(milan["harvest"])
    assert phoenix["warm"] is True and phoenix["hardiness_c"] == 2 and phoenix["min_soil_c"] == 16
    assert phoenix["weeks"]["plant_out"] and all(1 <= w <= 52 for w in phoenix["weeks"]["plant_out"])


def test_cool_crops_follow_the_mild_season():
    table = full_table(load_crops(), PHOENIX)
    lettuce = table["lactuca sativa"]
    assert set(lettuce["harvest"]) <= {11, 12, 1, 2, 3, 4} and lettuce["heat_max_c"] == 27
    assert not {5, 6, 7, 8} & set(lettuce.get("sow_outdoor", []))


def test_crop_groups_split_one_species():
    table = full_table(load_crops(), PHOENIX)
    assert normalize("Brassica oleracea var. italica") == "brassica oleracea italica"
    assert normalize("Brassica oleracea Italica Group") == "brassica oleracea italica"
    broccoli = lookup("Brassica oleracea", table, "Broccoli 1")
    kale = lookup("Brassica oleracea", table, "Kale")
    assert broccoli["name"] == "Broccoli" and kale["name"] == "Kale"
    assert lookup("Brassica oleracea var. italica", table)["name"] == "Broccoli"
    assert broccoli["hardiness_c"] > kale["hardiness_c"]

    class Planting:
        name, variety = "Broccoli 1", None

    assert crop_hint(Planting()) == "Broccoli 1"


def test_fruit_trees_bloom_after_the_cold_and_are_pruned_dormant():
    peach_phx = full_table(load_crops(), PHOENIX)["prunus persica"]
    peach_mil = computed("Prunus persica", MILAN)
    assert set(peach_phx["flowering"]) <= {1, 2, 3} and set(peach_mil["flowering"]) <= {3, 4}
    assert min(peach_phx["harvest"]) < min(peach_mil["harvest"])
    assert set(peach_phx["pruning"]) <= {11, 12, 1, 2}
    assert peach_phx["fertilizing"] and peach_phx["chill_hours"] == [250, 1000]


def test_without_history_the_frost_windows_are_used():
    crops = load_crops()
    table = full_table(crops, None)
    # No history and no frost dates: the temperate table, then CropGraph's windows.
    assert table["solanum lycopersicum"]["calendar"] == "temperate"
    assert table["solanum lycopersicum"]["plant_out"] == [4, 5, 6]
    assert table["capsicum chinense"]["calendar"] == "frost" and table["capsicum chinense"]["plant_out"]
    assert table["ficus carica"]["name"] == "Fig"
    # A frost-free garden anchors CropGraph's windows on its coldest week.
    frost = climate_frost(SAIGON)
    assert frost["last_spring"] == frost["first_fall"]
    assert climate_frost(PHOENIX)["last_spring"] < "03-01"
    assert climate_frost(MILAN)["last_spring"] < "05-01"


def test_needs_are_complete_and_estimates_are_marked():
    crops = load_crops()
    assert len(crops) > 1300
    curated = [c for c in crops.values() if c["source"] == "curated"]
    assert len(curated) >= 40 and not any("estimated" in c for c in curated)
    for crop in crops.values():
        assert crop.get("frost") in (None, "tender", "half-hardy", "hardy")
        assert crop["life"] in ("annual", "biennial", "perennial")
    assert crops["capsicum annuum"]["name"] == "Pepper" and crops["capsicum annuum"]["grown_as"] == "annual"


def test_weekly_normals_need_three_years():
    days = []
    for year in (2021, 2022, 2023):
        day = date(year, 1, 1)
        while day.year == year:
            cold = day.month in (12, 1, 2)
            days.append(
                {"date": day.isoformat(), "t_max": 10 if cold else 30, "t_min": -1 - year % 3 if cold else 15}
            )
            day += timedelta(days=1)
    weeks = weekly_normals(days)
    assert weeks and len(weeks) == 52
    assert weeks[0]["t_max"] == 10 and weeks[0]["low"] == -3 and weeks[26]["t_min"] == 15
    assert weekly_normals(days[:400]) is None


# --- Acceptance table of docs/design/crop-calendars.md ------------------------------------------------


def test_which_gardens_use_the_temperate_table():
    assert near_reference(MILAN, None)
    assert not near_reference(PHOENIX, None)
    assert not near_reference(SAIGON, None)
    assert near_reference(None, None)  # nothing known: the table, as before
    assert not near_reference(None, {"last_spring": "02-15", "first_fall": "12-01"})
    table = full_table(load_crops(), MILAN)
    assert table["solanum lycopersicum"]["calendar"] == "temperate"
    assert "weeks" not in table["solanum lycopersicum"]
    # A species without its own row takes its genus's months (Tagetes erecta from 'Tagetes').
    assert lookup("Tagetes erecta", table)["flowering"] == [6, 7, 8, 9, 10]


def test_milan_like():
    table = full_table(load_crops(), MILAN)
    expected = {
        "Solanum lycopersicum": {"sow_indoor": [2, 3, 4], "plant_out": [4, 5, 6], "harvest": [7, 8, 9, 10]},
        "Cucurbita pepo": {"sow_outdoor": [4, 5, 6]},
        "Allium sativum": {"sow_outdoor": [2, 3, 10, 11], "harvest": [6, 7]},
        "Allium cepa": {"sow_indoor": [1, 2], "harvest": [6, 7, 8]},
        "Prunus avium": {"pruning": [7, 8], "harvest": [5, 6]},
        "Prunus persica": {"pruning": [2, 3], "harvest": [6, 7, 8, 9]},
        "Olea europaea": {"pruning": [3, 4], "harvest": [10, 11, 12]},
        "Vitis vinifera": {"pruning": [1, 2], "harvest": [8, 9, 10]},
    }
    for name, months in expected.items():
        entry = lookup(name, table)
        for key, value in months.items():
            assert entry[key] == value, (name, key)
    assert not {6, 7} & set(lookup("Lactuca sativa", table)["plant_out"])
    for name in ("Tagetes", "Zinnia"):
        assert lookup(name, table)["flowering"] and (
            lookup(name, table).get("sow_indoor") or lookup(name, table).get("sow_outdoor")
        )


def test_milan_like_computed():
    """The cases that came out wrong with the first version (garlic all year, cherries pruned in winter,
    no olive or grape harvest) are now worked out right even without the temperate table."""
    garlic = computed("Allium sativum", MILAN)
    assert set(garlic["harvest"]) <= {6, 7} and set(garlic["sow_outdoor"]) <= {2, 3, 10, 11}
    onion = computed("Allium cepa", MILAN)
    assert set(onion["harvest"]) <= {6, 7, 8} and set(onion["sow_outdoor"]) <= {9, 10, 11}
    assert set(onion["sow_indoor"]) <= {12, 1, 2, 3}
    cherry = computed("Prunus avium", MILAN)
    assert set(cherry["pruning"]) <= {6, 7, 8} and set(cherry["harvest"]) <= {5, 6}
    peach = computed("Prunus persica", MILAN)
    assert set(peach["pruning"]) <= {2, 3} and set(peach["harvest"]) <= {6, 7, 8, 9}
    olive = computed("Olea europaea", MILAN)
    assert set(olive["harvest"]) <= {10, 11, 12} and set(olive["pruning"]) <= {3, 4, 5}
    grape = computed("Vitis vinifera", MILAN)
    assert set(grape["harvest"]) <= {8, 9, 10} and set(grape["pruning"]) <= {1, 2}
    zucchini = computed("Cucurbita pepo", MILAN)
    assert set(zucchini["sow_outdoor"]) <= {4, 5, 6, 7} and 5 in zucchini["sow_outdoor"]
    lettuce = computed("Lactuca sativa", MILAN)
    assert not {7, 8} & set(lettuce["harvest"]) and {4, 10} <= set(lettuce["harvest"])
    for name in ("Tagetes erecta", "Zinnia elegans"):
        flower = computed(name, MILAN)
        assert "harvest" not in flower and set(flower["flowering"]) <= {5, 6, 7, 8, 9, 10}


def test_phoenix_like():
    table = full_table(load_crops(), PHOENIX)
    assert {3, 8, 9} <= set(table["solanum lycopersicum"]["plant_out"])
    zucchini = set(table["cucurbita pepo"]["sow_outdoor"])
    assert zucchini & {2, 3, 4} and zucchini & {7, 8, 9} and not zucchini & {5, 6, 11, 12, 1}
    assert set(table["lactuca sativa"]["harvest"]) <= {11, 12, 1, 2, 3}
    garlic = table["allium sativum"]
    assert set(garlic["sow_outdoor"]) <= {10, 11} and set(garlic["harvest"]) <= {4, 5, 6}
    onion = table["allium cepa"]
    assert set(onion["sow_outdoor"]) | set(onion.get("plant_out", [])) <= {9, 10, 11, 12, 1, 2, 3}
    assert set(onion["harvest"]) <= {4, 5, 6}
    peach = table["prunus persica"]
    assert set(peach["harvest"]) <= {4, 5, 6} and 5 in peach["harvest"]
    # A sweet cherry's winter is not cold enough here: no bloom, no harvest.
    cherry = table["prunus avium"]
    assert cherry["chill_short"] and "harvest" not in cherry and "flowering" not in cherry


def test_no_annual_window_runs_all_year():
    """A single sowing of an annual never gives a window over 7 months (a sign of a bug)."""
    for weeks in (MILAN, PHOENIX):
        for name in ("Allium sativum", "Allium cepa", "Solanum lycopersicum", "Lactuca sativa"):
            entry = computed(name, weeks)
            for key in ("sow_outdoor", "plant_out", "harvest"):
                assert len(entry.get(key) or []) <= 7, (name, key)


def test_chill_comes_from_the_winter():
    from custom_components.homestead.crops import Climate

    milan, phoenix, saigon = Climate(MILAN), Climate(PHOENIX), Climate(SAIGON)
    assert milan.chill_met(1000) is not None
    assert phoenix.chill_met(250) is not None and phoenix.chill_met(700) is None
    assert saigon.chill_met(100) is None
