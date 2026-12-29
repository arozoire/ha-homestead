"""Services to record plantings, zones, expenses and tools."""

from __future__ import annotations

import re
from collections.abc import Iterable
from dataclasses import replace
from datetime import date
from typing import Any

import voluptuous as vol
from homeassistant.core import HomeAssistant, ServiceCall, ServiceResponse, SupportsResponse, callback
from homeassistant.exceptions import ServiceValidationError
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.util import dt as dt_util

from .const import CONF_NOTIFY, DOMAIN
from .crops import normalize
from .geo import validate_polygon
from .map_images import delete_map_file
from .models import (
    BASE_BACKGROUNDS,
    CROP_CALENDARS,
    EVENT_COST_CATEGORY,
    MANUAL_KINDS,
    MAP_LAYER_TYPES,
    MODULES,
    PHOTO_PARTS,
    PHOTO_VIEWS_MAX,
    SOIL_SENSOR_FIELDS,
    STORM_CHECKS,
    SUPPLY_EXPENSE,
    SUPPLY_UNITS,
    WATER_READINGS,
    Abundance,
    Animal,
    AnimalCard,
    ArrivalReason,
    CropProfile,
    Damage,
    DeathCause,
    EndReason,
    Event,
    EventKind,
    Expense,
    ExpenseCategory,
    FishLot,
    FishSpecies,
    Hail,
    HarvestUnit,
    InitialForm,
    LeaveReason,
    PhotoPlan,
    PlannedStart,
    Planting,
    PlantingKind,
    PlantingOrigin,
    PlantingStatus,
    PlantType,
    Product,
    Project,
    ProjectStatus,
    SeedLot,
    Severity,
    Shelter,
    StormSource,
    SupplyKind,
    SupplyLot,
    Task,
    Tool,
    ToolPower,
    ToolStatus,
    WateringMode,
    Worked,
    Zone,
    ZoneKind,
    clean_settings,
    clean_views,
    give_back_plants,
    merge_plantings,
    new_id,
    photo_target,
    remove_plants,
    view_ids,
)
from .photos import delete_photo_files, photo_dir
from .projects import set_status
from .reminders import async_send_summary
from .shopping import async_shop_supplies
from .species import SourcesUnavailable, fetch_details, upsert_taxon
from .store import HomesteadStore, get_store
from .storms import answer_storm, damage_events
from .tasks import (
    async_complete_task,
    drop_item,
    end_harvest,
    mark_task_done,
    postpone_task,
    retire_planting,
    skip_task,
    sync_photo_tasks,
)
from .water_advice import advice_for_zone, advice_for_zones
from .weather import async_fill_event, async_refresh, schedule_weather

_opt_str = vol.Any(None, cv.string)
# Water ranges {reading: [low, high]}, either side may be None (no limit)
_TARGETS = {
    vol.In(WATER_READINGS): vol.All(
        cv.ensure_list, [vol.Any(None, vol.Coerce(float))], vol.Length(min=2, max=2)
    )
}
_opt_date = vol.Any(None, cv.date)
_positive = vol.All(vol.Coerce(float), vol.Range(min=0))

ADD_ZONE_SCHEMA = vol.Schema(
    {
        vol.Required("name"): cv.string,
        vol.Optional("parent_id"): _opt_str,
        vol.Optional("kind"): vol.Any(None, vol.In([k.value for k in ZoneKind])),
        vol.Optional("area_id"): _opt_str,
        vol.Optional("geometry"): vol.Any(None, validate_polygon),
        vol.Optional("species"): vol.All(
            cv.ensure_list,
            [
                vol.Any(
                    cv.string,
                    {
                        vol.Required("name"): cv.string,
                        vol.Optional("taxon_id"): _opt_str,
                        vol.Optional("nectar"): [vol.All(vol.Coerce(int), vol.Range(min=1, max=12))],
                        vol.Optional("pollen"): [vol.All(vol.Coerce(int), vol.Range(min=1, max=12))],
                    },
                )
            ],
        ),
        vol.Optional("notes"): _opt_str,
        # One entity id or several (averaged).
        **{vol.Optional(attr): vol.Any(None, cv.entity_ids) for attr in SOIL_SENSOR_FIELDS.values()},
        vol.Optional("watering"): vol.Any(None, vol.In([m.value for m in WateringMode])),
        # The valve that waters the zone, and where a hand-moved hose is
        vol.Optional("valve_entity"): vol.Any(None, cv.entity_id),
        vol.Optional("hose_here"): cv.boolean,
        vol.Optional("flow_entity"): vol.Any(None, cv.entity_id),
        # Litres a minute the valve gives here; the zone's share of the computed water, %
        vol.Optional("flow_rate"): vol.Any(None, vol.All(vol.Coerce(float), vol.Range(min=0.01, max=10000))),
        vol.Optional("water_percent"): vol.Any(None, vol.All(vol.Coerce(float), vol.Range(min=10, max=300))),
        # Apiary: varroa threshold (mites a day), by month if the user wants it; hornet traps
        vol.Optional("varroa_threshold"): vol.Any(None, _positive),
        vol.Optional("varroa_months"): vol.Any(None, {vol.Coerce(str): _positive}),
        vol.Optional("traps"): vol.Any(None, vol.All(vol.Coerce(int), vol.Range(min=0))),
        # Water circuit: pH probes; fish tank: the water it should have
        vol.Optional("ph_entity"): vol.Any(None, cv.entity_ids),
        vol.Optional("water_targets"): vol.Any(None, _TARGETS),
        # Microclimate: outdoors / unheated cover / heated; the heated soil temperature; the air around
        vol.Optional("shelter"): vol.Any(None, vol.In([s.value for s in Shelter])),
        vol.Optional("heated_c"): vol.Any(None, vol.All(vol.Coerce(float), vol.Range(min=0, max=45))),
        vol.Optional("air_entity"): vol.Any(None, cv.entity_ids),
        vol.Optional("grow_light"): cv.boolean,
        vol.Optional("light_entity"): vol.Any(None, cv.entity_id),
        vol.Optional("light_hours"): vol.Any(None, vol.All(vol.Coerce(float), vol.Range(min=0, max=24))),
        vol.Optional("light_power_entity"): vol.Any(None, cv.entity_id),
        vol.Optional("mat_entity"): vol.Any(None, cv.entity_id),
        vol.Optional("mat_power_entity"): vol.Any(None, cv.entity_id),
    }
)

UPDATE_ZONE_SCHEMA = vol.Schema(
    {
        vol.Required("id"): cv.string,
        **{vol.Optional(str(key)): value for key, value in ADD_ZONE_SCHEMA.schema.items()},
    }
)

DELETE_ZONE_SCHEMA = vol.Schema({vol.Required("id"): cv.string})

ADD_PLANTING_SCHEMA = vol.Schema(
    {
        vol.Required("name"): cv.string,
        vol.Optional("species"): cv.string,
        vol.Optional("taxon_id"): _opt_str,
        vol.Optional("variety"): _opt_str,
        vol.Optional("plant_type"): vol.Any(None, vol.In([t.value for t in PlantType])),
        vol.Optional("kind", default=PlantingKind.SINGLE): vol.In([k.value for k in PlantingKind]),
        vol.Optional("quantity", default=1): vol.All(vol.Coerce(int), vol.Range(min=1)),
        vol.Optional("origin"): vol.Any(None, vol.In([o.value for o in PlantingOrigin])),
        vol.Optional("sown_on"): _opt_date,
        vol.Optional("planted_on"): _opt_date,
        vol.Optional("birth_year"): vol.Any(None, vol.All(vol.Coerce(int), vol.Range(min=1000, max=2200))),
        vol.Optional("initial_form"): vol.Any(None, vol.In([f.value for f in InitialForm])),
        vol.Optional("initial_height_cm"): vol.Any(None, _positive),
        vol.Optional("rootstock"): _opt_str,
        vol.Optional("supplier"): _opt_str,
        vol.Optional("zone_id"): _opt_str,
        vol.Optional("latitude"): vol.Any(None, cv.latitude),
        vol.Optional("longitude"): vol.Any(None, cv.longitude),
        vol.Optional("row_to"): vol.Any(None, vol.All([vol.Coerce(float)], vol.Length(min=2, max=2))),
        # A group placed plant by plant: one [longitude, latitude] per plant
        vol.Optional("positions"): vol.Any(None, [vol.All([vol.Coerce(float)], vol.Length(min=2, max=2))]),
        vol.Optional("watering"): vol.Any(None, vol.In([m.value for m in WateringMode])),
        vol.Optional("seed_lot_id"): _opt_str,
        vol.Optional("sown_count"): vol.Any(None, vol.All(vol.Coerce(int), vol.Range(min=1))),
        vol.Optional("germinated_on"): _opt_date,
        vol.Optional("germinated_count"): vol.Any(None, vol.All(vol.Coerce(int), vol.Range(min=0))),
        vol.Optional("water_days"): vol.Any(None, vol.All(vol.Coerce(int), vol.Range(min=1, max=365))),
        vol.Optional("fertilize_weeks"): vol.Any(None, vol.All(vol.Coerce(int), vol.Range(min=1, max=52))),
        vol.Optional("moisture_entity"): vol.Any(None, cv.entity_ids),
        vol.Optional("moisture_min"): vol.Any(None, vol.All(vol.Coerce(float), vol.Range(min=0, max=100))),
        vol.Optional("price"): vol.Any(None, _positive),
        vol.Optional("care"): _opt_str,
        vol.Optional("notes"): _opt_str,
        # Growth
        vol.Optional("growth_start"): vol.Any(None, vol.All(vol.Coerce(int), vol.Range(min=1, max=10))),
        vol.Optional("growth_days"): vol.Any(None, vol.All(vol.Coerce(int), vol.Range(min=1, max=36500))),
        # The plan: in the ground in that month, started how (and sown in a tray in that month)
        vol.Optional("planned_on"): _opt_date,
        vol.Optional("planned_start"): vol.Any(None, vol.In([s.value for s in PlannedStart])),
        vol.Optional("planned_sow_on"): _opt_date,
        # A new planting is in the ground or in the plan (dead or removed ones are ended with an event)
        vol.Optional("status"): vol.In([PlantingStatus.ACTIVE, PlantingStatus.PLANNED]),
    }
)

# Plants of the same crop split by mistake: back into one group (the first id)
MERGE_PLANTINGS_SCHEMA = vol.Schema(
    {vol.Required("id"): cv.string, vol.Required("ids"): vol.All(cv.ensure_list, [cv.string])}
)

# The hose of a shared valve is now in this zone (the other zones on the valve lose it)
SET_HOSE_SCHEMA = vol.Schema({vol.Required("zone_id"): cv.string})

# Set a planting's growth stage by hand; it keeps growing from there
SET_GROWTH_SCHEMA = vol.Schema(
    {
        vol.Required("id"): cv.string,
        vol.Required("stage"): vol.All(vol.Coerce(float), vol.Range(min=1, max=10)),
    }
)

UPDATE_PLANTING_SCHEMA = vol.Schema(
    {
        vol.Required("id"): cv.string,
        **{
            vol.Optional(str(key)): value
            for key, value in ADD_PLANTING_SCHEMA.schema.items()
            if key != "price"
        },
        vol.Optional("status"): vol.In([s.value for s in PlantingStatus]),
    }
)

# A planting of the plan starts: planted out, sown where it grows or sown in a seed tray
# (it goes there and remembers its place); a number smaller than the group starts only those.
START_PLANNED_SCHEMA = vol.Schema(
    {
        vol.Required("id"): cv.string,
        vol.Required("how"): vol.In(["planted", "sown", "nursery"]),
        vol.Optional("done_on"): _opt_date,
        vol.Optional("quantity"): vol.All(vol.Coerce(int), vol.Range(min=1)),
        vol.Optional("zone_id"): cv.string,
        vol.Optional("sown_count"): vol.Any(None, vol.All(vol.Coerce(int), vol.Range(min=1))),
        vol.Optional("seed_lot_id"): _opt_str,
    }
)

DELETE_PLANTING_SCHEMA = vol.Schema({vol.Required("id"): cv.string})

IMPORT_TAXON_SCHEMA = vol.All(
    vol.Schema(
        {
            vol.Optional("gbif_key"): vol.All(vol.Coerce(int), vol.Range(min=1)),
            vol.Optional("wikidata_id"): vol.Match(r"^Q[1-9][0-9]*$"),
        }
    ),
    cv.has_at_least_one_key("gbif_key", "wikidata_id"),
)

ADD_EXPENSE_SCHEMA = vol.Schema(
    {
        vol.Required("amount"): _positive,
        vol.Required("category"): vol.In([c.value for c in ExpenseCategory]),
        vol.Optional("spent_on"): _opt_date,
        vol.Optional("supplier"): _opt_str,
        vol.Optional("planting_id"): _opt_str,
        vol.Optional("tool_id"): _opt_str,
        vol.Optional("event_id"): _opt_str,
        vol.Optional("income", default=False): cv.boolean,
        vol.Optional("project_id"): _opt_str,
        # care of a finished project, out of its cost (left out: yes when the project is finished by then)
        vol.Optional("upkeep"): cv.boolean,
        vol.Optional("notes"): _opt_str,
    }
)

UPDATE_EXPENSE_SCHEMA = vol.Schema(
    {
        vol.Required("id"): cv.string,
        **{vol.Optional(str(key)): value for key, value in ADD_EXPENSE_SCHEMA.schema.items()},
    }
)

ADD_TOOL_SCHEMA = vol.Schema(
    {
        vol.Required("name"): cv.string,
        vol.Optional("category"): _opt_str,
        vol.Optional("brand"): _opt_str,
        vol.Optional("model"): _opt_str,
        vol.Optional("purchased_on"): _opt_date,
        vol.Optional("power", default=ToolPower.MANUAL): vol.In([p.value for p in ToolPower]),
        vol.Optional("status", default=ToolStatus.OK): vol.In([s.value for s in ToolStatus]),
        vol.Optional("next_service_on"): _opt_date,
        vol.Optional("service_months"): vol.Any(None, vol.All(vol.Coerce(int), vol.Range(min=1, max=120))),
        vol.Optional("price"): vol.Any(None, _positive),
        vol.Optional("notes"): _opt_str,
    }
)


UPDATE_TOOL_SCHEMA = vol.Schema(
    {
        vol.Required("id"): cv.string,
        **{vol.Optional(str(key)): value for key, value in ADD_TOOL_SCHEMA.schema.items() if key != "price"},
    }
)

ID_SCHEMA = vol.Schema({vol.Required("id"): cv.string})

SET_PHOTO_PLAN_SCHEMA = vol.Schema(
    {
        vol.Optional("zone_ids", default=list): vol.All(cv.ensure_list, [cv.string]),
        vol.Optional("planting_ids", default=list): vol.All(cv.ensure_list, [cv.string]),
        vol.Optional("periods", default=list): [
            vol.Schema(
                {
                    vol.Required("month"): vol.All(vol.Coerce(int), vol.Range(min=1, max=12)),
                    vol.Optional("part", default="start"): vol.In(list(PHOTO_PARTS)),
                }
            )
        ],
        vol.Optional("every_weeks"): vol.Any(None, vol.All(vol.Coerce(int), vol.Range(min=1, max=52))),
    }
)

SET_MODULES_SCHEMA = vol.All(
    vol.Schema(
        {
            vol.Optional("modules"): vol.All(cv.ensure_list, [vol.In(MODULES)]),
            vol.Optional("projects"): cv.boolean,  # garden projects: off until switched on
        }
    ),
    cv.has_at_least_one_key("modules", "projects"),
)
SET_CROP_CALENDAR_SCHEMA = vol.Schema({vol.Required("calendar"): vol.In(CROP_CALENDARS)})

# The Sunday summary on or off (for the whole house), and one sent now (to try it).
SET_WEEKLY_SUMMARY_SCHEMA = vol.Schema({vol.Required("enabled"): cv.boolean})
SEND_SUMMARY_SCHEMA = vol.Schema({})

MAP_LAYER_SCHEMA = vol.Schema(
    {
        vol.Optional("id"): cv.string,
        vol.Required("name"): cv.string,
        vol.Required("type"): vol.In(MAP_LAYER_TYPES),
        vol.Required("url"): vol.All(cv.string, vol.Match(r"^https?://")),
        vol.Optional("layers"): cv.string,
        vol.Optional("attribution"): cv.string,
        vol.Optional("max_zoom"): vol.All(vol.Coerce(int), vol.Range(min=1, max=23)),
    }
)

SET_MAP_BACKGROUNDS_SCHEMA = vol.Schema(
    {
        vol.Optional("layers"): vol.All(cv.ensure_list, [MAP_LAYER_SCHEMA]),
        vol.Optional("background"): vol.Any(
            vol.In(BASE_BACKGROUNDS), vol.All(cv.string, vol.Match(r"^(layer|image):[A-Za-z0-9_-]+$"))
        ),
    }
)

UPDATE_MAP_IMAGE_SCHEMA = vol.Schema(
    {
        vol.Required("id"): cv.string,
        vol.Optional("name"): cv.string,
        vol.Optional("corners"): vol.All(
            cv.ensure_list,
            vol.Length(min=3, max=3),
            [vol.All(cv.ensure_list, vol.Length(min=2, max=2), [vol.Coerce(float)])],
        ),
        vol.Optional("opacity"): vol.All(vol.Coerce(float), vol.Range(min=0.2, max=1)),
        vol.Optional("taken_on"): vol.Any(None, cv.date),
        vol.Optional("source"): vol.Any(None, cv.string),
    }
)

SET_PHOTO_ORDER_SCHEMA = vol.Schema(
    {
        vol.Optional("order"): vol.All(cv.ensure_list, [cv.string]),
        vol.Optional("sort"): vol.In(["manual", "zone"]),
    }
)

SET_PHOTO_VIEWS_SCHEMA = vol.All(
    vol.Schema(
        {
            vol.Exclusive("zone_id", "target"): cv.string,
            vol.Exclusive("planting_id", "target"): cv.string,
            vol.Exclusive("card_id", "target"): cv.string,
            vol.Exclusive("project_id", "target"): cv.string,
            vol.Required("views"): vol.All(
                cv.ensure_list,
                vol.Length(max=PHOTO_VIEWS_MAX),
                [{vol.Optional("id"): _opt_str, vol.Required("name"): cv.string}],
            ),
            # Photos sorted into the viewpoints: {photo event id: viewpoint id, or None = the main one}
            vol.Optional("assign"): {cv.string: vol.Any(None, cv.string)},
        }
    ),
    cv.has_at_least_one_key("planting_id", "zone_id", "card_id", "project_id"),
)

ADD_SEED_LOT_SCHEMA = vol.Schema(
    {
        vol.Optional("species"): cv.string,
        vol.Optional("taxon_id"): _opt_str,
        vol.Optional("variety"): _opt_str,
        vol.Optional("year"): vol.Any(None, vol.All(vol.Coerce(int), vol.Range(min=1900, max=2200))),
        vol.Optional("supplier"): _opt_str,
        vol.Optional("quantity"): _opt_str,
        vol.Optional("viability_years"): vol.Any(None, vol.All(vol.Coerce(int), vol.Range(min=1, max=50))),
        vol.Optional("finished"): cv.boolean,
        vol.Optional("from_planting_id"): _opt_str,
        vol.Optional("price"): vol.Any(None, _positive),
        vol.Optional("notes"): _opt_str,
    }
)

_months = vol.All(cv.ensure_list, [vol.All(vol.Coerce(int), vol.Range(min=1, max=12))])

SET_CROP_PROFILE_SCHEMA = vol.Schema(
    {
        vol.Required("species"): cv.string,
        vol.Optional("exposure"): vol.All(cv.ensure_list, [vol.In(["sun", "partial", "shade"])]),
        vol.Optional("hardiness_c"): vol.Any(None, vol.All(vol.Coerce(float), vol.Range(min=-60, max=30))),
        vol.Optional("sow_indoor"): _months,
        vol.Optional("sow_outdoor"): _months,
        vol.Optional("plant_out"): _months,
        vol.Optional("flowering"): _months,
        vol.Optional("harvest"): _months,
        vol.Optional("pruning"): _months,
        vol.Optional("fertilizing"): _months,
        vol.Optional("end"): _months,
        vol.Optional("spacing_cm"): vol.Any(None, vol.All(vol.Coerce(int), vol.Range(min=1, max=5000))),
        vol.Optional("heat_max_c"): vol.Any(None, vol.All(vol.Coerce(float), vol.Range(min=10, max=50))),
        vol.Optional("notes"): _opt_str,
    }
)

ADD_FISH_SPECIES_SCHEMA = vol.Schema(
    {
        vol.Required("name"): cv.string,
        vol.Optional("scientific_name"): _opt_str,
        vol.Optional("targets"): vol.Any(None, _TARGETS),
        vol.Optional("feeding"): _opt_str,
        vol.Optional("notes"): _opt_str,
    }
)
UPDATE_FISH_SPECIES_SCHEMA = vol.Schema(
    {
        vol.Required("id"): cv.string,
        **{vol.Optional(str(k)): v for k, v in ADD_FISH_SPECIES_SCHEMA.schema.items()},
    }
)
ADD_FISH_LOT_SCHEMA = vol.Schema(
    {
        vol.Required("name"): cv.string,
        vol.Optional("species_id"): _opt_str,
        vol.Optional("parent_ids"): vol.All(cv.ensure_list, [cv.string]),
        vol.Optional("started_on"): vol.Any(None, cv.date),
        vol.Optional("finished"): cv.boolean,
        vol.Optional("notes"): _opt_str,
    }
)
UPDATE_FISH_LOT_SCHEMA = vol.Schema(
    {
        vol.Required("id"): cv.string,
        **{vol.Optional(str(k)): v for k, v in ADD_FISH_LOT_SCHEMA.schema.items()},
    }
)

_CARD_FIELDS = {
    vol.Optional("animal"): vol.In([a.value for a in Animal]),
    vol.Optional("breed"): _opt_str,
    vol.Optional("arrived_on"): _opt_date,
    vol.Optional("notes"): _opt_str,
}
ADD_ANIMAL_CARD_SCHEMA = vol.Schema(
    {
        vol.Required("name"): cv.string,
        vol.Required("zone_id"): cv.string,
        # bought / born: an arrival is recorded (one more animal); here: already in the count
        vol.Optional("arrival"): vol.In([ArrivalReason.BOUGHT, ArrivalReason.BORN, "here"]),
        **_CARD_FIELDS,
    }
)
UPDATE_ANIMAL_CARD_SCHEMA = vol.Schema(
    {
        vol.Required("id"): cv.string,
        vol.Optional("name"): cv.string,
        vol.Optional("zone_id"): cv.string,
        **_CARD_FIELDS,
    }
)
LEAVE_ANIMAL_CARD_SCHEMA = vol.Schema(
    {
        vol.Required("id"): cv.string,
        vol.Required("reason"): vol.In([r.value for r in LeaveReason]),
        vol.Optional("done_on"): _opt_date,
        vol.Optional("notes"): _opt_str,
    }
)

_PROJECT_FIELDS = {
    vol.Optional("status"): vol.In([s.value for s in ProjectStatus]),
    vol.Optional("budget"): vol.Any(None, _positive),
    vol.Optional("reason"): _opt_str,
    vol.Optional("zone_ids"): vol.All(cv.ensure_list, [cv.string]),
    vol.Optional("notes"): _opt_str,
    vol.Optional("started_on"): _opt_date,
    vol.Optional("finished_on"): _opt_date,
}
ADD_PROJECT_SCHEMA = vol.Schema(
    {
        vol.Required("name"): cv.string,
        **_PROJECT_FIELDS,
        vol.Optional("photo_views"): vol.All(
            cv.ensure_list,
            vol.Length(max=PHOTO_VIEWS_MAX),
            [{vol.Optional("id"): _opt_str, vol.Required("name"): cv.string}],
        ),
    }
)
UPDATE_PROJECT_SCHEMA = vol.Schema(
    {vol.Required("id"): cv.string, vol.Optional("name"): cv.string, **_PROJECT_FIELDS}
)

ADD_SUPPLY_SCHEMA = vol.Schema(
    {
        vol.Required("name"): cv.string,
        vol.Optional("kind"): vol.In([k.value for k in SupplyKind]),
        vol.Optional("quantity"): vol.Any(None, _positive),
        vol.Optional("unit"): vol.In(SUPPLY_UNITS),
        vol.Optional("bought_on"): vol.Any(None, cv.date),
        vol.Optional("price"): vol.Any(None, _positive),
        vol.Optional("supplier"): _opt_str,
        vol.Optional("opened_on"): vol.Any(None, cv.date),
        vol.Optional("finished_on"): vol.Any(None, cv.date),
        vol.Optional("expires_on"): vol.Any(None, cv.date),
        vol.Optional("zone_id"): _opt_str,
        vol.Optional("animal"): vol.Any(None, vol.In([a.value for a in Animal])),
        vol.Optional("product_id"): _opt_str,
        vol.Optional("notes"): _opt_str,
    }
)
ADD_PRODUCT_SCHEMA = vol.Schema(
    {
        vol.Required("name"): cv.string,
        vol.Optional("brand"): _opt_str,
        vol.Optional("kind"): vol.In([k.value for k in SupplyKind]),
        vol.Optional("npk"): vol.Any(
            None,
            vol.All(
                cv.ensure_list, [vol.All(vol.Coerce(float), vol.Range(min=0, max=100))], vol.Length(max=3)
            ),
        ),
        vol.Optional("organic"): cv.boolean,
        vol.Optional("dose"): _opt_str,
        vol.Optional("active_ingredient"): _opt_str,
        vol.Optional("copper_percent"): vol.Any(None, vol.All(vol.Coerce(float), vol.Range(min=0, max=100))),
        vol.Optional("pre_harvest_days"): vol.Any(None, vol.All(vol.Coerce(int), vol.Range(min=0, max=365))),
        vol.Optional("notes"): _opt_str,
    }
)
UPDATE_PRODUCT_SCHEMA = vol.Schema(
    {vol.Required("id"): cv.string, **{vol.Optional(str(k)): v for k, v in ADD_PRODUCT_SCHEMA.schema.items()}}
)
UPDATE_SUPPLY_SCHEMA = vol.Schema(
    {vol.Required("id"): cv.string, **{vol.Optional(str(k)): v for k, v in ADD_SUPPLY_SCHEMA.schema.items()}}
)

UPDATE_SEED_LOT_SCHEMA = vol.Schema(
    {
        vol.Required("id"): cv.string,
        **{
            vol.Optional(str(key)): value
            for key, value in ADD_SEED_LOT_SCHEMA.schema.items()
            if key != "price"
        },
    }
)

_EVENT_FIELDS = {
    vol.Optional("product"): _opt_str,
    vol.Optional("dose"): _opt_str,
    vol.Optional("quantity"): vol.Any(None, _positive),
    vol.Optional("unit"): vol.Any(None, vol.In([u.value for u in HarvestUnit])),
    vol.Optional("rating"): vol.Any(None, vol.All(vol.Coerce(int), vol.Range(min=1, max=5))),
    vol.Optional("abundance"): vol.Any(None, vol.In([a.value for a in Abundance])),
    vol.Optional("keep"): _opt_str,
    vol.Optional("avoid"): _opt_str,
    vol.Optional("reason"): vol.Any(
        None, vol.In(list(dict.fromkeys(r.value for r in (*LeaveReason, *EndReason, *ArrivalReason))))
    ),
    vol.Optional("cause"): vol.Any(None, vol.In([c.value for c in DeathCause])),
    vol.Optional("severity"): vol.Any(None, vol.In([s.value for s in Severity])),
    vol.Optional("worked"): vol.Any(None, vol.In([w.value for w in Worked])),
    vol.Optional("notes"): _opt_str,
    vol.Optional("animal"): vol.Any(None, vol.In([a.value for a in Animal])),
    vol.Optional("queen"): vol.Any(None, cv.boolean),
    vol.Optional("readings"): vol.Any(None, {vol.In(WATER_READINGS): vol.Coerce(float)}),
    vol.Optional("lot_id"): _opt_str,
    vol.Optional("product_id"): _opt_str,
    vol.Optional("season_done"): vol.Any(None, cv.boolean),
    vol.Optional("view_id"): _opt_str,
    vol.Optional(
        "card_id"
    ): _opt_str,  # an animal with a name (with its yard as zone_id, or alone for photos)
}

TRANSPLANT_SCHEMA = vol.Schema(
    {
        vol.Required("id"): cv.string,
        vol.Optional("quantity"): vol.All(vol.Coerce(int), vol.Range(min=1)),
        vol.Required("zone_id"): cv.string,
        vol.Optional("done_on"): _opt_date,
        vol.Inclusive("latitude", "position"): cv.latitude,
        vol.Inclusive("longitude", "position"): cv.longitude,
    }
)

REPEAT_PLANTING_SCHEMA = vol.Schema(
    {
        vol.Required("id"): cv.string,
        vol.Optional("year"): vol.All(vol.Coerce(int), vol.Range(min=1900, max=2200)),
    }
)

REFRESH_WEATHER_SCHEMA = vol.Schema({vol.Optional("id"): cv.string})

_TASK_FIELDS = {
    vol.Optional("title"): _opt_str,
    vol.Exclusive("planting_id", "target"): vol.Any(None, cv.string),
    vol.Exclusive("zone_id", "target"): vol.Any(None, cv.string),
    vol.Exclusive("planting_ids", "target"): vol.All(cv.ensure_list, [cv.string]),
    # Zones in the list too (a treatment of whole beds with some plants elsewhere)
    vol.Optional("zone_ids"): vol.All(cv.ensure_list, [cv.string]),
    vol.Optional("seed_ids"): vol.All(cv.ensure_list, [cv.string]),
    # The product planned, copied into each diary entry when it is done
    vol.Optional("product"): _opt_str,
    vol.Optional("product_id"): _opt_str,
    vol.Optional("dose"): _opt_str,
    vol.Optional("yearly"): cv.boolean,
    vol.Optional("repeat_weeks"): vol.Any(None, vol.All(vol.Coerce(int), vol.Range(min=1, max=26))),
    vol.Optional("repeat_until"): _opt_date,
    vol.Optional("due_until"): _opt_date,  # a period: from due_on to this day
    vol.Optional("notes"): _opt_str,
}

ADD_TASK_SCHEMA = vol.Schema(
    {
        vol.Required("kind"): vol.In(MANUAL_KINDS),
        vol.Required("due_on"): cv.date,
        **_TASK_FIELDS,
    }
)

UPDATE_TASK_SCHEMA = vol.Schema(
    {
        vol.Required("id"): cv.string,
        vol.Optional("kind"): vol.In(MANUAL_KINDS),
        vol.Optional("due_on"): cv.date,
        **_TASK_FIELDS,
    }
)

COMPLETE_TASK_SCHEMA = vol.Schema(
    {
        vol.Required("id"): cv.string,
        vol.Optional("done_on"): cv.date,
        vol.Optional("items"): vol.All(cv.ensure_list, [cv.string]),
    }
)

WATER_ADVICE_SCHEMA = vol.Schema({vol.Optional("zone"): cv.string})  # name or id; none = all of them
SKIP_TASK_SCHEMA = vol.Schema(
    {vol.Required("id"): cv.string, vol.Optional("items"): vol.All(cv.ensure_list, [cv.string])}
)
POSTPONE_TASK_SCHEMA = vol.Schema({vol.Required("id"): cv.string, vol.Required("due_on"): cv.date})

_level = vol.In([d.value for d in Damage])

_STORM_DAMAGE = {
    # Damaged zones and plants {id: light or heavy}; the ones left out have no damage
    vol.Optional("zones", default={}): {cv.string: _level},
    vol.Optional("plantings", default={}): {cv.string: _level},
    vol.Optional("other", default={}): {vol.In(STORM_CHECKS): _level},
    vol.Optional("hail"): vol.Any(None, vol.In([h.value for h in Hail])),
    vol.Optional("notes"): _opt_str,
}

# The answer to a storm. Without an id: one the user reports ("it hailed").
ANSWER_STORM_SCHEMA = vol.Schema(
    {
        **_STORM_DAMAGE,
        vol.Optional("id"): cv.string,
        vol.Optional("day"): cv.date,
        # The answer when the page was opened: what others saved in the meantime is kept
        vol.Optional("base"): _STORM_DAMAGE,
    }
)

STORM_SETTINGS = ("checks", "notify", "gust_kmh")
SET_STORM_SETTINGS_SCHEMA = vol.Schema(
    {
        vol.Optional("checks"): vol.All(cv.ensure_list, [vol.In(STORM_CHECKS)]),
        vol.Optional("notify"): cv.boolean,
        vol.Optional("gust_kmh"): vol.All(vol.Coerce(float), vol.Range(min=30, max=200)),
    }
)

ADD_EVENT_SCHEMA = vol.All(
    vol.Schema(
        {
            vol.Required("kind"): vol.In(MANUAL_KINDS),
            vol.Optional("done_on"): _opt_date,
            vol.Exclusive("planting_id", "target"): cv.string,
            vol.Exclusive("zone_id", "target"): cv.string,
            **_EVENT_FIELDS,
            vol.Optional("cost"): vol.Any(None, _positive),
            vol.Optional("revenue"): vol.Any(None, _positive),
            vol.Optional("task_id"): cv.string,
        }
    ),
    cv.has_at_least_one_key("planting_id", "zone_id", "card_id"),
)

UPDATE_EVENT_SCHEMA = vol.Schema(
    {
        vol.Required("id"): cv.string,
        vol.Optional("kind"): vol.In([k.value for k in EventKind]),
        vol.Optional("done_on"): cv.date,
        vol.Exclusive("planting_id", "target"): cv.string,
        vol.Exclusive("zone_id", "target"): cv.string,
        **_EVENT_FIELDS,
    }
)


def _check_view(store: HomesteadStore, event: Event) -> None:
    """A viewpoint the zone or plant of the photo does not have is dropped (back to the main one)."""
    if event.view_id and event.view_id not in view_ids(photo_target(store.data, event)):
        event.view_id = None


def _store(hass: HomeAssistant) -> HomesteadStore:
    if store := get_store(hass):
        return store
    raise ServiceValidationError(translation_domain=DOMAIN, translation_key="not_loaded")


def _end_status(event: Event) -> str:
    return PlantingStatus.DEAD if event.reason == EndReason.DIED else PlantingStatus.REMOVED


def _apply_removal(store: HomesteadStore, event: Event) -> None:
    """Part of a group taken out (quantity < plants): the group goes on; otherwise the planting ends."""
    planting = store.data.plantings[event.planting_id]
    count = int(event.quantity) if event.quantity and event.quantity == int(event.quantity) else 0
    if planting.status == PlantingStatus.ACTIVE:
        event.removed_positions = remove_plants(planting, count)
    if event.removed_positions is None:
        planting.status = _end_status(event)
        retire_planting(store, event.planting_id)


def _iso(value: date | None) -> str | None:
    return value.isoformat() if value else None


def _check_position(planting: Planting) -> None:
    if (planting.latitude is None) != (planting.longitude is None):
        raise ServiceValidationError(translation_domain=DOMAIN, translation_key="incomplete_position")


def _taxon_languages(hass: HomeAssistant) -> list[str]:
    """Common names kept for the HA language plus the ones the UI is translated to."""
    return list(dict.fromkeys([hass.config.language.split("-")[0], "en", "it", "fr", "de", "es", "nl"]))


def _apply_taxon(store: HomesteadStore, args: dict[str, Any]) -> None:
    """Without a species name, a linked taxon provides it."""
    _check_ref(store.data.taxa, args.get("taxon_id"), "taxon_id")
    if not args.get("species"):
        if not args.get("taxon_id"):
            raise ServiceValidationError(translation_domain=DOMAIN, translation_key="species_required")
        args["species"] = store.data.taxa[args["taxon_id"]].scientific_name


def _check_species(store: HomesteadStore, args: dict[str, Any]) -> None:
    for item in args.get("species") or []:
        if isinstance(item, dict):
            _check_ref(store.data.taxa, item.get("taxon_id"), "taxon_id")


def _check_ref(collection: dict, ref: str | None, key: str) -> None:
    if ref and ref not in collection:
        raise ServiceValidationError(
            translation_domain=DOMAIN,
            translation_key="unknown_reference",
            translation_placeholders={"field": key, "value": ref},
        )


@callback
def async_register_services(hass: HomeAssistant) -> None:
    async def add_zone(call: ServiceCall) -> ServiceResponse:
        store = _store(hass)
        args = dict(call.data)
        _check_ref(store.data.zones, args.get("parent_id"), "parent_id")
        _check_species(store, args)
        zone = Zone(**args)
        store.data.zones[zone.id] = zone
        await store.async_save()
        return {"id": zone.id}

    async def update_zone(call: ServiceCall) -> ServiceResponse:
        store = _store(hass)
        args = dict(call.data)
        zone_id = args.pop("id")
        _check_ref(store.data.zones, zone_id, "id")
        parent_id = args.get("parent_id")
        _check_ref(store.data.zones, parent_id, "parent_id")
        if parent_id and (parent_id == zone_id or parent_id in store.data.zone_descendants(zone_id)):
            raise ServiceValidationError(translation_domain=DOMAIN, translation_key="zone_cycle")
        _check_species(store, args)
        store.data.zones[zone_id] = replace(store.data.zones[zone_id], **args)
        await store.async_save()
        return {"id": zone_id}

    async def delete_zone(call: ServiceCall) -> ServiceResponse:
        store = _store(hass)
        zone_id = call.data["id"]
        _check_ref(store.data.zones, zone_id, "id")
        zone = store.data.zones.pop(zone_id)
        for child in store.data.zones.values():
            if child.parent_id == zone_id:
                child.parent_id = zone.parent_id
        for planting in store.data.plantings.values():
            if planting.zone_id == zone_id:
                planting.zone_id = zone.parent_id
            if planting.target_zone_id == zone_id:
                planting.target_zone_id = zone.parent_id
        for task in store.data.tasks.values():
            if task.zone_id == zone_id:
                task.zone_id = zone.parent_id
        for lot in store.data.supplies.values():
            if lot.zone_id == zone_id:
                lot.zone_id = zone.parent_id
        for card in [c for c in store.data.animal_cards.values() if c.zone_id == zone_id]:
            if zone.parent_id:
                card.zone_id = zone.parent_id
            else:  # no yard left: the animal goes with it, its photos included
                await _remove_card(store, card.id)
        drop_item(store, zone_id)
        for plan in store.data.photo_plans.values():
            plan.zone_ids = [i for i in plan.zone_ids if i != zone_id]
        for project in store.data.projects.values():
            kept = [zone.parent_id if i == zone_id else i for i in project.zone_ids]
            project.zone_ids = list(dict.fromkeys(i for i in kept if i))
        for event in [e for e in store.data.events.values() if e.zone_id == zone_id]:
            if zone.parent_id:
                event.zone_id = zone.parent_id
            else:
                await _remove_event(store, event.id)
        await store.async_save()
        return {"id": zone_id}

    async def add_planting(call: ServiceCall) -> ServiceResponse:
        store = _store(hass)
        args: dict[str, Any] = dict(call.data)
        price = args.pop("price", None)
        for key in ("planted_on", "sown_on", "germinated_on", "planned_on", "planned_sow_on"):
            args[key] = _iso(args.get(key))
        if args.get("planned_on"):
            args["status"] = PlantingStatus.PLANNED
        _check_ref(store.data.zones, args.get("zone_id"), "zone_id")
        _check_ref(store.data.seeds, args.get("seed_lot_id"), "seed_lot_id")
        _apply_taxon(store, args)
        if args["kind"] == PlantingKind.SINGLE:
            args["quantity"] = 1
        planting = Planting(**args)
        _check_position(planting)
        store.data.plantings[planting.id] = planting
        if price:
            _add_expense(
                store,
                amount=price,
                category=ExpenseCategory.PLANTS,
                spent_on=planting.planted_on,
                supplier=planting.supplier,
                planting_id=planting.id,
            )
        await store.async_save()
        return {"id": planting.id}

    async def update_planting(call: ServiceCall) -> ServiceResponse:
        store = _store(hass)
        args: dict[str, Any] = dict(call.data)
        planting_id = args.pop("id")
        _check_ref(store.data.plantings, planting_id, "id")
        _check_ref(store.data.zones, args.get("zone_id"), "zone_id")
        _check_ref(store.data.seeds, args.get("seed_lot_id"), "seed_lot_id")
        if "taxon_id" in args or "species" in args:
            current = store.data.plantings[planting_id]
            merged = {"species": current.species, "taxon_id": current.taxon_id, **args}
            if args.get("taxon_id") and "species" not in args:
                merged["species"] = None
            _apply_taxon(store, merged)
            args["species"] = merged["species"]
        if "planted_on" in args:
            args["planted_on"] = _iso(args["planted_on"])
            args["moon_phase"] = None
        if "sown_on" in args:
            args["sown_on"] = _iso(args["sown_on"])
            args["sown_moon_phase"] = None
        for key in ("germinated_on", "planned_on", "planned_sow_on"):
            if key in args:
                args[key] = _iso(args[key])
        planting = replace(store.data.plantings[planting_id], **args)
        if planting.kind == PlantingKind.SINGLE:
            planting.quantity = 1
        if planting.status in (PlantingStatus.DEAD, PlantingStatus.REMOVED):
            retire_planting(store, planting_id)
        _check_position(planting)
        store.data.plantings[planting_id] = planting
        await store.async_save()
        return {"id": planting_id}

    async def delete_planting(call: ServiceCall) -> ServiceResponse:
        store = _store(hass)
        planting_id = call.data["id"]
        _check_ref(store.data.plantings, planting_id, "id")
        del store.data.plantings[planting_id]
        for photo in [p for p in store.data.photos.values() if p.planting_id == planting_id]:
            del store.data.photos[photo.id]
            await hass.async_add_executor_job(delete_photo_files, photo_dir(hass, photo.root), photo)
        for expense in store.data.expenses.values():
            if expense.planting_id == planting_id:
                expense.planting_id = None
        for event in [e for e in store.data.events.values() if e.planting_id == planting_id]:
            await _remove_event(store, event.id)
        for task in [t for t in store.data.tasks.values() if t.planting_id == planting_id]:
            del store.data.tasks[task.id]
        drop_item(store, planting_id)
        for plan in store.data.photo_plans.values():
            plan.planting_ids = [i for i in plan.planting_ids if i != planting_id]
        await store.async_save()
        return {"id": planting_id}

    async def import_taxon(call: ServiceCall) -> ServiceResponse:
        store = _store(hass)
        try:
            details = await fetch_details(
                async_get_clientsession(hass),
                call.data.get("gbif_key"),
                call.data.get("wikidata_id"),
                _taxon_languages(hass),
            )
        except SourcesUnavailable as err:
            raise ServiceValidationError(
                translation_domain=DOMAIN, translation_key="sources_unavailable"
            ) from err
        taxon = upsert_taxon(store.data, details, dt_util.now().date().isoformat())
        await store.async_save()
        return {"id": taxon.id}

    async def add_expense(call: ServiceCall) -> ServiceResponse:
        store = _store(hass)
        args = dict(call.data)
        _check_ref(store.data.plantings, args.get("planting_id"), "planting_id")
        _check_ref(store.data.tools, args.get("tool_id"), "tool_id")
        _check_ref(store.data.events, args.get("event_id"), "event_id")
        _check_ref(store.data.projects, args.get("project_id"), "project_id")
        args["spent_on"] = _iso(args.get("spent_on")) or dt_util.now().date().isoformat()
        project = store.data.projects.get(args.get("project_id") or "")
        if "upkeep" not in args and project and project.finished_on:
            args["upkeep"] = args["spent_on"] > project.finished_on
        expense = _add_expense(store, **args)
        await store.async_save()
        return {"id": expense.id}

    async def add_tool(call: ServiceCall) -> ServiceResponse:
        store = _store(hass)
        args: dict[str, Any] = dict(call.data)
        price = args.pop("price", None)
        args["purchased_on"] = _iso(args.get("purchased_on"))
        args["next_service_on"] = _iso(args.get("next_service_on"))
        tool = Tool(**args)
        store.data.tools[tool.id] = tool
        if price:
            _add_expense(
                store,
                amount=price,
                category=ExpenseCategory.TOOLS,
                spent_on=tool.purchased_on,
                tool_id=tool.id,
            )
        await store.async_save()
        return {"id": tool.id}

    async def update_expense(call: ServiceCall) -> ServiceResponse:
        store = _store(hass)
        args: dict[str, Any] = dict(call.data)
        expense_id = args.pop("id")
        _check_ref(store.data.expenses, expense_id, "id")
        _check_ref(store.data.plantings, args.get("planting_id"), "planting_id")
        _check_ref(store.data.tools, args.get("tool_id"), "tool_id")
        _check_ref(store.data.projects, args.get("project_id"), "project_id")
        if "spent_on" in args:
            args["spent_on"] = _iso(args["spent_on"]) or store.data.expenses[expense_id].spent_on
        # Given to a project (or taken off): in its cost, or after its end.
        if "project_id" in args and args["project_id"] != store.data.expenses[expense_id].project_id:
            project = store.data.projects.get(args["project_id"] or "")
            day = args.get("spent_on") or store.data.expenses[expense_id].spent_on
            args.setdefault("upkeep", bool(project and project.finished_on and day > project.finished_on))
        store.data.expenses[expense_id] = replace(store.data.expenses[expense_id], **args)
        await store.async_save()
        return {"id": expense_id}

    async def delete_expense(call: ServiceCall) -> ServiceResponse:
        store = _store(hass)
        _check_ref(store.data.expenses, call.data["id"], "id")
        del store.data.expenses[call.data["id"]]
        await _drop_photos(store, "expense_id", call.data["id"])
        await store.async_save()
        return {"id": call.data["id"]}

    async def update_tool(call: ServiceCall) -> ServiceResponse:
        store = _store(hass)
        args: dict[str, Any] = dict(call.data)
        tool_id = args.pop("id")
        _check_ref(store.data.tools, tool_id, "id")
        for key in ("purchased_on", "next_service_on"):
            if key in args:
                args[key] = _iso(args[key])
        store.data.tools[tool_id] = replace(store.data.tools[tool_id], **args)
        await store.async_save()
        return {"id": tool_id}

    async def delete_tool(call: ServiceCall) -> ServiceResponse:
        store = _store(hass)
        tool_id = call.data["id"]
        _check_ref(store.data.tools, tool_id, "id")
        del store.data.tools[tool_id]
        for expense in store.data.expenses.values():
            if expense.tool_id == tool_id:
                expense.tool_id = None
        await store.async_save()
        return {"id": tool_id}

    async def add_seed_lot(call: ServiceCall) -> ServiceResponse:
        store = _store(hass)
        args: dict[str, Any] = dict(call.data)
        price = args.pop("price", None)
        _apply_taxon(store, args)
        _check_ref(store.data.plantings, args.get("from_planting_id"), "from_planting_id")
        lot = SeedLot(**args)
        store.data.seeds[lot.id] = lot
        if price:
            _add_expense(
                store,
                amount=price,
                category=ExpenseCategory.SEEDS,
                spent_on=None,
                supplier=lot.supplier,
                notes=" ".join(filter(None, [lot.species, lot.variety])),
            )
        await store.async_save()
        return {"id": lot.id}

    async def update_seed_lot(call: ServiceCall) -> ServiceResponse:
        store = _store(hass)
        args: dict[str, Any] = dict(call.data)
        lot_id = args.pop("id")
        _check_ref(store.data.seeds, lot_id, "id")
        if "taxon_id" in args or "species" in args:
            current = store.data.seeds[lot_id]
            merged = {"species": current.species, "taxon_id": current.taxon_id, **args}
            if args.get("taxon_id") and "species" not in args:
                merged["species"] = None
            _apply_taxon(store, merged)
            args["species"] = merged["species"]
        store.data.seeds[lot_id] = replace(store.data.seeds[lot_id], **args)
        await store.async_save()
        return {"id": lot_id}

    async def delete_seed_lot(call: ServiceCall) -> ServiceResponse:
        store = _store(hass)
        lot_id = call.data["id"]
        _check_ref(store.data.seeds, lot_id, "id")
        del store.data.seeds[lot_id]
        for planting in store.data.plantings.values():
            if planting.seed_lot_id == lot_id:
                planting.seed_lot_id = None
        drop_item(store, lot_id)
        await store.async_save()
        return {"id": lot_id}

    async def add_fish_species(call: ServiceCall) -> ServiceResponse:
        store = _store(hass)
        species = FishSpecies(**dict(call.data))
        store.data.fish_species[species.id] = species
        await store.async_save()
        return {"id": species.id}

    async def update_fish_species(call: ServiceCall) -> ServiceResponse:
        store = _store(hass)
        args: dict[str, Any] = dict(call.data)
        species_id = args.pop("id")
        _check_ref(store.data.fish_species, species_id, "id")
        if "targets" in args and args["targets"] is None:
            args["targets"] = {}
        store.data.fish_species[species_id] = replace(store.data.fish_species[species_id], **args)
        await store.async_save()
        return {"id": species_id}

    async def delete_fish_species(call: ServiceCall) -> ServiceResponse:
        """The lots stay, without a species."""
        store = _store(hass)
        species_id = call.data["id"]
        _check_ref(store.data.fish_species, species_id, "id")
        del store.data.fish_species[species_id]
        for lot in store.data.fish_lots.values():
            if lot.species_id == species_id:
                lot.species_id = None
        await store.async_save()
        return {"id": species_id}

    def _fish_lot_args(store: HomesteadStore, args: dict[str, Any]) -> dict[str, Any]:
        _check_ref(store.data.fish_species, args.get("species_id"), "species_id")
        for parent in args.get("parent_ids") or []:
            _check_ref(store.data.fish_lots, parent, "parent_ids")
        if "started_on" in args:
            args["started_on"] = _iso(args["started_on"])
        return args

    async def add_fish_lot(call: ServiceCall) -> ServiceResponse:
        store = _store(hass)
        lot = FishLot(**_fish_lot_args(store, dict(call.data)))
        store.data.fish_lots[lot.id] = lot
        await store.async_save()
        return {"id": lot.id}

    async def update_fish_lot(call: ServiceCall) -> ServiceResponse:
        store = _store(hass)
        args = _fish_lot_args(store, dict(call.data))
        lot_id = args.pop("id")
        _check_ref(store.data.fish_lots, lot_id, "id")
        store.data.fish_lots[lot_id] = replace(store.data.fish_lots[lot_id], **args)
        await store.async_save()
        return {"id": lot_id}

    async def delete_fish_lot(call: ServiceCall) -> ServiceResponse:
        """Its arrivals and moves stay in the diary, without the lot; its children lose that parent."""
        store = _store(hass)
        lot_id = call.data["id"]
        _check_ref(store.data.fish_lots, lot_id, "id")
        del store.data.fish_lots[lot_id]
        for event in store.data.events.values():
            if event.lot_id == lot_id:
                event.lot_id = None
        for lot in store.data.fish_lots.values():
            lot.parent_ids = [i for i in lot.parent_ids if i != lot_id]
        await store.async_save()
        return {"id": lot_id}

    def _supply_args(store: HomesteadStore, args: dict[str, Any]) -> dict[str, Any]:
        _check_ref(store.data.zones, args.get("zone_id"), "zone_id")
        _check_ref(store.data.products, args.get("product_id"), "product_id")
        for key in ("bought_on", "opened_on", "finished_on", "expires_on"):
            if key in args:
                args[key] = _iso(args[key])
        return args

    def _supply_expense(store: HomesteadStore, lot: SupplyLot) -> None:
        _add_expense(
            store,
            amount=lot.price,
            category=SUPPLY_EXPENSE.get(lot.kind, ExpenseCategory.OTHER),
            spent_on=lot.bought_on,
            supplier=lot.supplier,
            supply_id=lot.id,
            notes=lot.name,
        )

    async def add_supply(call: ServiceCall) -> ServiceResponse:
        """A bag or box; a price becomes an expense linked to it."""
        store = _store(hass)
        lot = SupplyLot(**_supply_args(store, dict(call.data)))
        store.data.supplies[lot.id] = lot
        if lot.price:
            _supply_expense(store, lot)
        await store.async_save()
        if lot.finished_on:
            hass.async_create_task(async_shop_supplies(hass, store, dt_util.now().date()))
        return {"id": lot.id}

    async def update_supply(call: ServiceCall) -> ServiceResponse:
        store = _store(hass)
        args = _supply_args(store, dict(call.data))
        lot_id = args.pop("id")
        _check_ref(store.data.supplies, lot_id, "id")
        old = store.data.supplies[lot_id]
        if "finished_on" in args and args["finished_on"] != old.finished_on:
            args["shopping_on"] = None  # finished again or reopened: ask the list again
        lot = store.data.supplies[lot_id] = replace(old, **args)
        for expense in store.data.expenses.values():
            if expense.supply_id == lot_id and "price" in args and lot.price:
                expense.amount = lot.price
        if lot.price and not old.price:
            _supply_expense(store, lot)  # the price came later: its expense too
        await store.async_save()
        if lot.finished_on and not old.finished_on:
            hass.async_create_task(async_shop_supplies(hass, store, dt_util.now().date()))
        return {"id": lot_id}

    async def delete_supply(call: ServiceCall) -> ServiceResponse:
        """Its expense stays, unlinked."""
        store = _store(hass)
        lot_id = call.data["id"]
        _check_ref(store.data.supplies, lot_id, "id")
        del store.data.supplies[lot_id]
        for expense in store.data.expenses.values():
            if expense.supply_id == lot_id:
                expense.supply_id = None
        await store.async_save()
        return {"id": lot_id}

    async def add_product(call: ServiceCall) -> ServiceResponse:
        store = _store(hass)
        product = Product(**dict(call.data))
        store.data.products[product.id] = product
        await store.async_save()
        return {"id": product.id}

    async def update_product(call: ServiceCall) -> ServiceResponse:
        store = _store(hass)
        args: dict[str, Any] = dict(call.data)
        product_id = args.pop("id")
        _check_ref(store.data.products, product_id, "id")
        if "npk" in args and args["npk"] is None:
            args["npk"] = []
        store.data.products[product_id] = replace(store.data.products[product_id], **args)
        await store.async_save()
        return {"id": product_id}

    async def delete_product(call: ServiceCall) -> ServiceResponse:
        """Its bags and diary entries stay, without the product (the name stays in the entry)."""
        store = _store(hass)
        product_id = call.data["id"]
        _check_ref(store.data.products, product_id, "id")
        del store.data.products[product_id]
        for record in [
            *store.data.events.values(),
            *store.data.supplies.values(),
            *store.data.tasks.values(),
        ]:
            if record.product_id == product_id:
                record.product_id = None
        await store.async_save()
        return {"id": product_id}

    async def set_crop_profile(call: ServiceCall) -> ServiceResponse:
        """Replace the user's crop data for a species (one record per species)."""
        store = _store(hass)
        args: dict[str, Any] = dict(call.data)
        for key in (
            "exposure",
            "sow_indoor",
            "sow_outdoor",
            "plant_out",
            "flowering",
            "harvest",
            "pruning",
            "fertilizing",
            "end",
        ):
            args[key] = sorted(set(args.get(key) or []))
        key = normalize(args["species"])
        old = next((c for c in store.data.crops.values() if normalize(c.species) == key), None)
        profile = CropProfile(**args, **({"id": old.id} if old else {}))
        store.data.crops[profile.id] = profile
        await store.async_save()
        return {"id": profile.id}

    async def delete_crop_profile(call: ServiceCall) -> ServiceResponse:
        """Back to the built-in values."""
        store = _store(hass)
        _check_ref(store.data.crops, call.data["id"], "id")
        del store.data.crops[call.data["id"]]
        await store.async_save()
        return {"id": call.data["id"]}

    async def delete_photo(call: ServiceCall) -> ServiceResponse:
        store = _store(hass)
        _check_ref(store.data.photos, call.data["id"], "id")
        photo = store.data.photos.pop(call.data["id"])
        await hass.async_add_executor_job(delete_photo_files, photo_dir(hass, photo.root), photo)
        await store.async_save()
        return {"id": photo.id}

    async def set_hose(call: ServiceCall) -> ServiceResponse:
        store = _store(hass)
        zone_id = call.data["zone_id"]
        _check_ref(store.data.zones, zone_id, "zone_id")
        valve = store.data.zones[zone_id].valve_entity
        for zone in store.data.zones.values():
            if zone.id == zone_id:
                zone.hose_here = True
            elif valve and zone.valve_entity == valve:
                zone.hose_here = False
        await store.async_save()
        return {"id": zone_id}

    async def merge_plantings_service(call: ServiceCall) -> ServiceResponse:
        store = _store(hass)
        target_id = call.data["id"]
        _check_ref(store.data.plantings, target_id, "id")
        for other in call.data["ids"]:
            _check_ref(store.data.plantings, other, "ids")
        planting = merge_plantings(store.data, target_id, call.data["ids"])
        await store.async_save()
        return {"id": planting.id, "quantity": planting.quantity}

    async def set_growth(call: ServiceCall) -> ServiceResponse:
        store = _store(hass)
        planting_id = call.data["id"]
        _check_ref(store.data.plantings, planting_id, "id")
        planting = store.data.plantings[planting_id]
        planting.growth_set = round(float(call.data["stage"]), 1)
        planting.growth_set_on = dt_util.now().date().isoformat()
        await store.async_save()
        return {"id": planting_id, "stage": planting.growth_set}

    async def export(call: ServiceCall) -> ServiceResponse:
        return _store(hass).data.to_dict()

    async def add_event(call: ServiceCall) -> ServiceResponse:
        store = _store(hass)
        args: dict[str, Any] = dict(call.data)
        cost, revenue = args.pop("cost", None), args.pop("revenue", None)
        task_id = args.pop("task_id", None)
        _check_ref(store.data.tasks, task_id, "task_id")
        _check_ref(store.data.fish_lots, args.get("lot_id"), "lot_id")
        _check_ref(store.data.products, args.get("product_id"), "product_id")
        _check_ref(store.data.plantings, args.get("planting_id"), "planting_id")
        _check_ref(store.data.zones, args.get("zone_id"), "zone_id")
        _card_event_args(store, args)
        args["done_on"] = _iso(args.get("done_on")) or dt_util.now().date().isoformat()
        event = Event(**args)
        _check_view(store, event)
        store.data.events[event.id] = event
        link = {"spent_on": event.done_on, "planting_id": event.planting_id, "event_id": event.id}
        if cost:
            category = EVENT_COST_CATEGORY.get(EventKind(event.kind), ExpenseCategory.OTHER)
            _add_expense(store, amount=cost, category=category, **link)
        if revenue:
            _add_expense(store, amount=revenue, category=ExpenseCategory.SALES, income=True, **link)
        if event.kind == EventKind.REMOVAL and event.planting_id:
            _apply_removal(store, event)
        if task_id:
            mark_task_done(store, task_id, event)
        if event.kind == EventKind.HARVEST and event.season_done and event.planting_id:
            end_harvest(store, event)
        await store.async_save()
        schedule_weather(hass, store, event.id)
        return {"id": event.id}

    def _task_args(store: HomesteadStore, args: dict[str, Any]) -> dict[str, Any]:
        _check_ref(store.data.plantings, args.get("planting_id"), "planting_id")
        _check_ref(store.data.zones, args.get("zone_id"), "zone_id")
        if "due_on" in args:
            args["due_on"] = _iso(args["due_on"])
        for key in ("repeat_until", "due_until"):
            if key in args:
                args[key] = _iso(args[key])
        for planting_id in args.get("planting_ids", []):
            _check_ref(store.data.plantings, planting_id, "planting_ids")
        for lot_id in args.get("seed_ids", []):
            _check_ref(store.data.seeds, lot_id, "seed_ids")
        for zone_id in args.get("zone_ids", []):
            _check_ref(store.data.zones, zone_id, "zone_ids")
        _check_ref(store.data.products, args.get("product_id"), "product_id")
        if args.get("product_id") and not args.get("product"):
            args["product"] = store.data.products[args["product_id"]].name
        if "planting_id" in args or "zone_id" in args:
            # One target at most; sending only "planting_id": null clears both.
            planting_id = args.get("planting_id")
            args["planting_id"], args["zone_id"] = planting_id, None if planting_id else args.get("zone_id")
            args["planting_ids"] = []
            if "zone_ids" not in args:
                args["zone_ids"] = []
        if args.get("planting_ids") or args.get("zone_ids"):
            # A list of plants and zones instead of one plant or zone.
            # Only the ones sent: a plant added to a list leaves its zones there.
            for key in ("planting_ids", "zone_ids"):
                if key in args:
                    args[key] = list(dict.fromkeys(args[key]))
            args["planting_id"] = args["zone_id"] = None
        if "seed_ids" in args:
            args["seed_ids"] = list(dict.fromkeys(args["seed_ids"]))
        return args

    async def add_task(call: ServiceCall) -> ServiceResponse:
        store = _store(hass)
        task = Task(**_task_args(store, dict(call.data)))
        store.data.tasks[task.id] = task
        await store.async_save()
        return {"id": task.id}

    async def update_task(call: ServiceCall) -> ServiceResponse:
        store = _store(hass)
        args = dict(call.data)
        task_id = args.pop("id")
        _check_ref(store.data.tasks, task_id, "id")
        task = store.data.tasks[task_id] = replace(store.data.tasks[task_id], **_task_args(store, args))
        task.done_ids = [i for i in task.done_ids if i in task.items]
        task.skipped_ids = [i for i in task.skipped_ids if i in task.done_ids]
        await store.async_save()
        return {"id": task_id}

    async def delete_task(call: ServiceCall) -> ServiceResponse:
        store = _store(hass)
        _check_ref(store.data.tasks, call.data["id"], "id")
        del store.data.tasks[call.data["id"]]
        await store.async_save()
        return {"id": call.data["id"]}

    async def complete_task(call: ServiceCall) -> ServiceResponse:
        """Done: record it in the diary (today by default)."""
        store = _store(hass)
        _check_ref(store.data.tasks, call.data["id"], "id")
        events = await async_complete_task(
            hass, store, call.data["id"], _iso(call.data.get("done_on")), call.data.get("items")
        )
        return {"id": events[-1].id if events else None, "ids": [e.id for e in events]}

    async def set_modules(call: ServiceCall) -> ServiceResponse:
        """The parts of the garden switched on for the whole house (the others leave the menus)."""
        store = _store(hass)
        store.data.settings = clean_settings({**store.data.settings, **call.data})
        await store.async_save()
        return {key: store.data.settings[key] for key in call.data}

    async def set_crop_calendar(call: ServiceCall) -> ServiceResponse:
        """Which months the crops use: automatic, the reference table or computed from the weather."""
        store = _store(hass)
        store.data.settings = clean_settings({**store.data.settings, "crop_calendar": call.data["calendar"]})
        await store.async_save()
        return {"calendar": store.data.settings["crop_calendar"]}

    async def set_weekly_summary(call: ServiceCall) -> ServiceResponse:
        store = _store(hass)
        store.data.settings = clean_settings({**store.data.settings, "weekly_summary": call.data["enabled"]})
        await store.async_save()
        return {"enabled": store.data.settings["weekly_summary"]}

    async def send_summary(call: ServiceCall) -> ServiceResponse:
        """The week's summary now, to the phones chosen in the options; the lines are returned too."""
        store = _store(hass)
        entries = hass.config_entries.async_entries(DOMAIN)
        options = dict(entries[0].options) if entries else {}
        lines = await async_send_summary(hass, store, options, list(options.get(CONF_NOTIFY) or []))
        return {"lines": lines}

    async def water_advice(call: ServiceCall) -> ServiceResponse:
        """How much water each zone needs now, for the user's automations (nothing is opened here)."""
        store = _store(hass)
        wanted = call.data.get("zone")
        if wanted is None:
            return {"zones": advice_for_zones(hass, store)}
        zones = store.data.zones
        found = (
            [wanted]
            if wanted in zones
            else [z.id for z in zones.values() if z.name.strip().lower() == wanted.strip().lower()]
        )
        if len(found) != 1:
            raise ServiceValidationError(
                f"Several zones are called {wanted}: use the zone id" if found else f"Unknown zone: {wanted}"
            )
        return advice_for_zone(hass, store, found[0])

    async def set_map_backgrounds(call: ServiceCall) -> ServiceResponse:
        """Map backgrounds for the whole house: the ones from the internet, and the one shown by default."""
        store = _store(hass)
        settings = dict(store.data.settings)
        if "layers" in call.data:
            settings["map_layers"] = call.data["layers"]
        if "background" in call.data:
            settings["map_background"] = call.data["background"]
        store.data.settings = clean_settings(settings)
        layers = {f"layer:{layer['id']}" for layer in store.data.settings.get("map_layers", [])}
        images = {f"image:{i}" for i in store.data.map_images}
        background = store.data.settings.get("map_background")
        if background and background not in BASE_BACKGROUNDS and background not in layers | images:
            store.data.settings.pop("map_background")
        await store.async_save()
        return {
            "layers": store.data.settings.get("map_layers", []),
            "background": store.data.settings.get("map_background"),
        }

    async def update_map_image(call: ServiceCall) -> ServiceResponse:
        """Name, place (three corners), opacity, date or source of an aerial photo."""
        store = _store(hass)
        _check_ref(store.data.map_images, call.data["id"], "id")
        args = {k: v for k, v in call.data.items() if k != "id"}
        if "taken_on" in args:
            args["taken_on"] = _iso(args["taken_on"])
        image = replace(store.data.map_images[call.data["id"]], **args)
        store.data.map_images[image.id] = image
        await store.async_save()
        return {"id": image.id}

    async def delete_map_image(call: ServiceCall) -> ServiceResponse:
        """The aerial photo and its file; the map goes back to the built-in background if it was this one."""
        store = _store(hass)
        image_id = call.data["id"]
        _check_ref(store.data.map_images, image_id, "id")
        image = store.data.map_images.pop(image_id)
        if store.data.settings.get("map_background") == f"image:{image_id}":
            store.data.settings.pop("map_background")
        await hass.async_add_executor_job(delete_map_file, hass, image)
        await store.async_save()
        return {"id": image_id}

    async def set_photo_order(call: ServiceCall) -> ServiceResponse:
        """The order of the photo round: by hand (the ids in order) or zone by zone."""
        store = _store(hass)
        plan = next(iter(store.data.photo_plans.values()), None)
        if plan is None:
            raise ServiceValidationError(translation_domain=DOMAIN, translation_key="no_photo_plan")
        if "order" in call.data:
            plan.order = list(dict.fromkeys(call.data["order"]))
        if "sort" in call.data:
            plan.sort = call.data["sort"]
        await store.async_save()
        return {"id": plan.id}

    async def set_photo_views(call: ServiceCall) -> ServiceResponse:
        """The viewpoints of a zone or plant; photos of a viewpoint taken away go back to the main one."""
        store = _store(hass)
        zone_id, planting_id = call.data.get("zone_id"), call.data.get("planting_id")
        card_id, project_id = call.data.get("card_id"), call.data.get("project_id")
        _check_ref(store.data.zones, zone_id, "zone_id")
        _check_ref(store.data.plantings, planting_id, "planting_id")
        _check_ref(store.data.animal_cards, card_id, "card_id")
        _check_ref(store.data.projects, project_id, "project_id")
        record: Zone | Planting | AnimalCard | Project = (
            store.data.zones[zone_id]
            if zone_id
            else store.data.plantings[planting_id]
            if planting_id
            else store.data.animal_cards[card_id]
            if card_id
            else store.data.projects[project_id]
        )
        record.photo_views = clean_views(call.data["views"])
        kept = view_ids(record)
        for event in store.data.events.values():
            if event.view_id and event.view_id not in kept and photo_target(store.data, event) is record:
                event.view_id = None
        for event_id, view_id in call.data.get("assign", {}).items():
            event = store.data.events.get(event_id)
            if event and event.kind == EventKind.PHOTO and photo_target(store.data, event) is record:
                event.view_id = view_id if view_id in kept else None
        await store.async_save()
        return {"views": record.photo_views}

    async def set_photo_plan(call: ServiceCall) -> ServiceResponse:
        """The photo plan (one): zones and plants, periods or every N weeks; empty = no more photo tasks."""
        store = _store(hass)
        args: dict[str, Any] = dict(call.data)
        for zone_id in args["zone_ids"]:
            _check_ref(store.data.zones, zone_id, "zone_ids")
        for planting_id in args["planting_ids"]:
            _check_ref(store.data.plantings, planting_id, "planting_ids")
        today = dt_util.now().date()
        old = next(iter(store.data.photo_plans.values()), None)
        plan = PhotoPlan(
            id=old.id if old else new_id(),
            zone_ids=list(dict.fromkeys(args["zone_ids"])),
            planting_ids=list(dict.fromkeys(args["planting_ids"])),
            periods=[dict(p) for p in args["periods"]],
            every_weeks=args.get("every_weeks"),
            sort=old.sort if old else "manual",
            order=list(old.order) if old else [],
            last_window=old.last_window if old else None,
        )
        if plan.every_weeks:
            # Same rhythm kept when only the targets change; a new rhythm starts today.
            same = old and old.every_weeks == plan.every_weeks and old.start_on
            plan.start_on = old.start_on if same else today.isoformat()
            plan.periods = []
        store.data.photo_plans = {plan.id: plan}
        if not (plan.zone_ids or plan.planting_ids) or not (plan.periods or plan.every_weeks):
            store.data.photo_plans = {}
        # An open photo task follows the new targets for what is not done yet.
        for task in store.data.tasks.values():
            if task.plan_id == plan.id and not task.done_on:
                keep = set(task.done_ids) | set(plan.zone_ids) | set(plan.planting_ids)
                task.zone_ids = [i for i in task.zone_ids if i in keep]
                task.planting_ids = [i for i in task.planting_ids if i in keep]
                task.zone_ids += [i for i in plan.zone_ids if i not in task.zone_ids]
                task.planting_ids += [i for i in plan.planting_ids if i not in task.planting_ids]
        sync_photo_tasks(store, today)
        await store.async_save()
        if not store.data.photo_plans:
            return {"id": None, "next": None}
        following = plan.window_at(today) or plan.next_window(today)
        return {"id": plan.id, "next": following[0].isoformat() if following else None}

    async def postpone(call: ServiceCall) -> ServiceResponse:
        """Another day; the plants not yet done of a list move to a new task."""
        store = _store(hass)
        _check_ref(store.data.tasks, call.data["id"], "id")
        task_id = postpone_task(store, call.data["id"], _iso(call.data["due_on"]))
        await store.async_save()
        return {"id": task_id}

    async def skip(call: ServiceCall) -> ServiceResponse:
        """Not this year (or this time): off the list, without a diary entry."""
        store = _store(hass)
        _check_ref(store.data.tasks, call.data["id"], "id")
        following = skip_task(store, call.data["id"], call.data.get("items"))
        await store.async_save()
        return {"id": call.data["id"], "next": following}

    async def update_event(call: ServiceCall) -> ServiceResponse:
        store = _store(hass)
        args: dict[str, Any] = dict(call.data)
        event_id = args.pop("id")
        _check_ref(store.data.events, event_id, "id")
        _check_ref(store.data.plantings, args.get("planting_id"), "planting_id")
        _check_ref(store.data.zones, args.get("zone_id"), "zone_id")
        _check_ref(store.data.fish_lots, args.get("lot_id"), "lot_id")
        _check_ref(store.data.products, args.get("product_id"), "product_id")
        _check_ref(store.data.animal_cards, args.get("card_id"), "card_id")
        if args.get("planting_id"):
            args["zone_id"] = None
        if args.get("zone_id"):
            args["planting_id"] = None
        if "done_on" in args:
            args["done_on"] = _iso(args["done_on"])
            args["moon_phase"] = None
        old = store.data.events[event_id]
        if args.get("done_on", old.done_on) != old.done_on or args.get("kind", old.kind) != old.kind:
            args["weather"] = None
        if old.planting_id in store.data.plantings:
            give_back_plants(store.data.plantings[old.planting_id], old)
        store.data.events[event_id] = event = replace(old, **args, removed_positions=None)
        _check_view(store, event)
        card = store.data.animal_cards.get(event.card_id or "")
        if card and event.kind == EventKind.FLOCK_OUT:
            card.left_on, card.leave_reason = event.done_on, event.reason
        if event.kind == EventKind.REMOVAL and event.planting_id in store.data.plantings:
            if old.removed_positions is not None or "reason" in args or "quantity" in args:
                _apply_removal(store, event)
            else:
                event.removed_positions = old.removed_positions
        await store.async_save()
        if store.data.events[event_id].weather is None:
            schedule_weather(hass, store, event_id)
        return {"id": event_id}

    async def refresh_weather(call: ServiceCall) -> ServiceResponse:
        store = _store(hass)
        if event_id := call.data.get("id"):
            _check_ref(store.data.events, event_id, "id")
            store.data.events[event_id].weather = None
            changed = int(await async_fill_event(hass, store, event_id))
            await store.async_save()
        else:
            changed = await async_refresh(hass, store, force=True)
        return {"updated": changed}

    async def repeat_planting(call: ServiceCall) -> ServiceResponse:
        """Same crop for a new season: species, variety, zone and position; no dates."""
        store = _store(hass)
        _check_ref(store.data.plantings, call.data["id"], "id")
        source = store.data.plantings[call.data["id"]]
        year = call.data.get("year") or dt_util.now().year + 1
        name = re.sub(r"\b(19|20)\d\d\b", str(year), source.name)
        planting = Planting(
            name=name if name != source.name else f"{source.name} {year}",
            species=source.species,
            taxon_id=source.taxon_id,
            variety=source.variety,
            plant_type=source.plant_type,
            kind=source.kind,
            quantity=source.quantity,
            origin=source.origin,
            zone_id=source.zone_id,
            latitude=source.latitude,
            longitude=source.longitude,
            row_to=list(source.row_to) if source.row_to else None,
            positions=[list(p) for p in source.positions],
        )
        store.data.plantings[planting.id] = planting
        await store.async_save()
        return {"id": planting.id, "name": planting.name}

    async def transplant(call: ServiceCall) -> ServiceResponse:
        """Seedlings out of the nursery: all of them move, or a part becomes a new planting."""
        store = _store(hass)
        _check_ref(store.data.plantings, call.data["id"], "id")
        _check_ref(store.data.zones, call.data["zone_id"], "zone_id")
        batch = store.data.plantings[call.data["id"]]
        count = min(call.data.get("quantity") or batch.quantity, batch.quantity)
        day = _iso(call.data.get("done_on")) or dt_util.now().date().isoformat()
        place = {
            "zone_id": call.data["zone_id"],
            "latitude": call.data.get("latitude"),
            "longitude": call.data.get("longitude"),
            "planted_on": day,
            "moon_phase": None,
            # Its spots in the old bed stay there
            "positions": [],
            "row_to": None,
            "target_zone_id": None,
            "target_latitude": None,
            "target_longitude": None,
            "target_positions": [],
        }
        # From the plan: back to the place it was planned for, unless another one is given.
        to_target = batch.target_zone_id == call.data["zone_id"] and "latitude" not in call.data
        if to_target:
            spots = batch.target_positions[:count]
            first = spots[0] if spots else [batch.target_longitude, batch.target_latitude]
            place.update(longitude=first[0], latitude=first[1], positions=spots if len(spots) > 1 else [])
            batch.target_positions = batch.target_positions[count:]
        if count >= batch.quantity:
            moved = replace(batch, **place)
            store.data.plantings[batch.id] = moved
        else:
            moved = replace(
                batch,
                id=new_id(),
                **place,
                kind=PlantingKind.GROUP if count > 1 else PlantingKind.SINGLE,
                quantity=count,
                from_planting_id=batch.id,
                sown_count=None,
                germinated_count=None,
            )
            batch.quantity -= count
            batch.positions = batch.positions[: batch.quantity]
            if batch.quantity == 1:
                batch.kind = PlantingKind.SINGLE
            store.data.plantings[moved.id] = moved
        _check_position(moved)
        await store.async_save()
        return {"id": moved.id, "name": moved.name, "left": 0 if moved.id == batch.id else batch.quantity}

    async def start_planned(call: ServiceCall) -> ServiceResponse:
        """A planting of the plan starts today (or on done_on): all of it, or only some plants."""
        store = _store(hass)
        _check_ref(store.data.plantings, call.data["id"], "id")
        planned = store.data.plantings[call.data["id"]]
        if planned.status != PlantingStatus.PLANNED:
            raise ServiceValidationError(translation_domain=DOMAIN, translation_key="not_planned")
        how = call.data["how"]
        nursery = call.data.get("zone_id")
        if how == "nursery":
            if not nursery:
                raise ServiceValidationError(translation_domain=DOMAIN, translation_key="nursery_required")
            _check_ref(store.data.zones, nursery, "zone_id")
        _check_ref(store.data.seeds, call.data.get("seed_lot_id"), "seed_lot_id")
        count = min(call.data.get("quantity") or planned.quantity, planned.quantity)
        day = _iso(call.data.get("done_on")) or dt_util.now().date().isoformat()
        spots, rest = planned.positions[:count], planned.positions[count:]
        start: dict[str, Any] = {
            "status": PlantingStatus.ACTIVE,
            "planned_on": None,
            "planned_start": None,
            "planned_sow_on": None,
            "quantity": count,
            "kind": PlantingKind.GROUP if count > 1 else PlantingKind.SINGLE,
            "positions": spots if len(spots) > 1 else [],
        }
        if spots:
            start["longitude"], start["latitude"] = spots[0]
        if how == "planted":
            start.update(planted_on=day, moon_phase=None, origin=planned.origin or PlantingOrigin.PLANTED)
        else:
            start.update(sown_on=day, sown_moon_phase=None, origin=PlantingOrigin.SOWN)
            if call.data.get("seed_lot_id"):
                start["seed_lot_id"] = call.data["seed_lot_id"]
            if call.data.get("sown_count"):
                start["sown_count"] = call.data["sown_count"]
        if how == "nursery":
            start.update(
                target_zone_id=planned.zone_id,
                target_latitude=start.get("latitude", planned.latitude),
                target_longitude=start.get("longitude", planned.longitude),
                target_positions=spots,
                zone_id=nursery,
                latitude=None,
                longitude=None,
                positions=[],
                row_to=None,
            )
        if count >= planned.quantity:
            started = replace(planned, **start)
        else:
            started = replace(planned, id=new_id(), **start)
            planned.quantity -= count
            planned.positions = rest
            if rest:
                planned.longitude, planned.latitude = rest[0]
            if planned.quantity == 1:
                planned.kind = PlantingKind.SINGLE
        store.data.plantings[started.id] = started
        await store.async_save()
        left = 0 if started.id == planned.id else planned.quantity
        return {"id": started.id, "name": started.name, "left": left}

    async def delete_event(call: ServiceCall) -> ServiceResponse:
        store = _store(hass)
        _check_ref(store.data.events, call.data["id"], "id")
        await _remove_event(store, call.data["id"])
        await store.async_save()
        return {"id": call.data["id"]}

    async def answer_storm_service(call: ServiceCall) -> ServiceResponse:
        """What the storm did: one diary entry per damaged zone or plant."""
        store = _store(hass)
        args = dict(call.data)
        _check_ref(store.data.storms, args.get("id"), "id")
        for key, collection in (("zones", store.data.zones), ("plantings", store.data.plantings)):
            for ref in args[key]:
                _check_ref(collection, ref, key)
        now = dt_util.now()
        if args.get("day") and args["day"] > now.date():
            raise ServiceValidationError(translation_domain=DOMAIN, translation_key="storm_in_future")
        args["day"] = _iso(args.get("day"))
        storm, events, gone = answer_storm(store.data, now, **args)
        for event in gone:
            await _remove_event(store, event.id)
        await _remove_storm_photos(store, storm.id, keep=storm.other)
        await store.async_save()
        return {"id": storm.id, "events": {e.planting_id or e.zone_id: e.id for e in events}}

    async def delete_storm(call: ServiceCall) -> ServiceResponse:
        """The storm with its damage and photos. A detected one stays hidden, or it would come back."""
        store = _store(hass)
        _check_ref(store.data.storms, call.data["id"], "id")
        storm = store.data.storms[call.data["id"]]
        for event in damage_events(store.data, storm.id):
            await _remove_event(store, event.id)
        await _remove_storm_photos(store, storm.id)
        if storm.source == StormSource.MANUAL:
            del store.data.storms[storm.id]
        else:
            storm.hidden = True
        await store.async_save()
        return {"id": storm.id}

    async def set_storm_settings(call: ServiceCall) -> ServiceResponse:
        store = _store(hass)
        new = {f"storm_{key}": call.data[key] for key in STORM_SETTINGS if key in call.data}
        store.data.settings = clean_settings({**store.data.settings, **new})
        await store.async_save()
        return {key: store.data.settings.get(f"storm_{key}") for key in STORM_SETTINGS}

    async def _remove_storm_photos(store: HomesteadStore, storm_id: str, keep: Iterable[str] = ()) -> None:
        """Photos of the house, the car…: all of them, or the ones of what is not damaged after all."""
        gone = [p for p in store.data.photos.values() if p.storm_id == storm_id and p.caption not in keep]
        for photo in gone:
            del store.data.photos[photo.id]
            await hass.async_add_executor_job(delete_photo_files, photo_dir(hass, photo.root), photo)

    async def _drop_photos(store: HomesteadStore, field: str, record_id: str) -> None:
        """The photos of a deleted record, files included."""
        for photo in [p for p in store.data.photos.values() if getattr(p, field) == record_id]:
            del store.data.photos[photo.id]
            await hass.async_add_executor_job(delete_photo_files, photo_dir(hass, photo.root), photo)

    async def _remove_event(store: HomesteadStore, event_id: str) -> None:
        """Delete an event and its photos; its expenses stay, unlinked."""
        event = store.data.events.pop(event_id)
        if event.planting_id in store.data.plantings:
            give_back_plants(store.data.plantings[event.planting_id], event)
        card = store.data.animal_cards.get(event.card_id or "")
        if card and event.kind == EventKind.FLOCK_OUT:
            card.left_on = card.leave_reason = None
        for task in store.data.tasks.values():
            if task.event_id == event_id:
                task.event_id = None
        await _drop_photos(store, "event_id", event_id)
        for expense in store.data.expenses.values():
            if expense.event_id == event_id:
                expense.event_id = None

    def _card_event_args(store: HomesteadStore, args: dict[str, Any]) -> None:
        """An event of a named animal: yard and kind of animal follow the card (photos: the card alone)."""
        card_id = args.get("card_id")
        if not card_id:
            return
        _check_ref(store.data.animal_cards, card_id, "card_id")
        card = store.data.animal_cards[card_id]
        kind = args.get("kind")
        if kind == EventKind.PHOTO:
            args.pop("zone_id", None)
            args.pop("planting_id", None)
        elif kind is not None:
            args.setdefault("zone_id", card.zone_id)
            args.pop("planting_id", None)
            if kind in (EventKind.FLOCK_IN, EventKind.FLOCK_OUT):
                args["animal"] = card.animal
                args["quantity"] = 1

    def _arrival(store: HomesteadStore, card: AnimalCard) -> Event | None:
        return next(
            (e for e in store.data.events.values() if e.card_id == card.id and e.kind == EventKind.FLOCK_IN),
            None,
        )

    async def add_animal_card(call: ServiceCall) -> ServiceResponse:
        """A named animal; bought or born = one more in the yard's count (an arrival in the diary)."""
        store = _store(hass)
        args: dict[str, Any] = dict(call.data)
        _check_ref(store.data.zones, args["zone_id"], "zone_id")
        args["arrived_on"] = _iso(args.get("arrived_on"))
        card = AnimalCard(**args)
        store.data.animal_cards[card.id] = card
        if card.arrival in (ArrivalReason.BOUGHT, ArrivalReason.BORN):
            card.arrived_on = card.arrived_on or dt_util.now().date().isoformat()
            event = Event(
                kind=EventKind.FLOCK_IN,
                done_on=card.arrived_on,
                zone_id=card.zone_id,
                card_id=card.id,
                animal=card.animal,
                quantity=1,
                reason=card.arrival,
                product=card.breed,
            )
            store.data.events[event.id] = event
        await store.async_save()
        return {"id": card.id}

    async def update_animal_card(call: ServiceCall) -> ServiceResponse:
        """Corrections; the recorded arrival follows (yard, kind of animal, day, breed)."""
        store = _store(hass)
        args: dict[str, Any] = dict(call.data)
        card_id = args.pop("id")
        _check_ref(store.data.animal_cards, card_id, "id")
        _check_ref(store.data.zones, args.get("zone_id"), "zone_id")
        if "arrived_on" in args:
            args["arrived_on"] = _iso(args["arrived_on"])
        card = replace(store.data.animal_cards[card_id], **args)
        store.data.animal_cards[card_id] = card
        for event in store.data.events.values():
            if event.card_id == card_id and event.kind != EventKind.PHOTO:
                event.zone_id = card.zone_id
                if event.kind in (EventKind.FLOCK_IN, EventKind.FLOCK_OUT):
                    event.animal = card.animal
        if (arrival := _arrival(store, card)) is not None:
            arrival.product = card.breed
            if card.arrived_on:
                arrival.done_on = card.arrived_on
        await store.async_save()
        return {"id": card_id}

    async def leave_animal_card(call: ServiceCall) -> ServiceResponse:
        """The animal left (one less in the count); the card stays with its photos."""
        store = _store(hass)
        card_id = call.data["id"]
        _check_ref(store.data.animal_cards, card_id, "id")
        card = store.data.animal_cards[card_id]
        for old in [
            e for e in store.data.events.values() if e.card_id == card_id and e.kind == EventKind.FLOCK_OUT
        ]:
            await _remove_event(store, old.id)
        done_on = _iso(call.data.get("done_on")) or dt_util.now().date().isoformat()
        event = Event(
            kind=EventKind.FLOCK_OUT,
            done_on=done_on,
            zone_id=card.zone_id,
            card_id=card.id,
            animal=card.animal,
            quantity=1,
            reason=call.data["reason"],
            notes=call.data.get("notes"),
        )
        store.data.events[event.id] = event
        card.left_on, card.leave_reason = done_on, event.reason
        await store.async_save()
        return {"id": card_id, "event_id": event.id}

    async def _remove_card(store: HomesteadStore, card_id: str) -> None:
        for event in [e for e in store.data.events.values() if e.card_id == card_id]:
            await _remove_event(store, event.id)
        store.data.animal_cards.pop(card_id, None)

    async def delete_animal_card(call: ServiceCall) -> ServiceResponse:
        """A card made by mistake: it goes with its arrival, departure, care and photos."""
        store = _store(hass)
        _check_ref(store.data.animal_cards, call.data["id"], "id")
        await _remove_card(store, call.data["id"])
        await store.async_save()
        return {"id": call.data["id"]}

    def _project_args(store: HomesteadStore, call: ServiceCall) -> tuple[dict[str, Any], dict[str, Any]]:
        """The fields to write, and what goes with a change of status."""
        args: dict[str, Any] = dict(call.data)
        for zone_id in args.get("zone_ids", []):
            _check_ref(store.data.zones, zone_id, "zone_ids")
        for key in ("started_on", "finished_on"):
            if key in args:
                args[key] = _iso(args[key])
        change = {k: args.pop(k) for k in ("status", "reason") if k in args}
        return args, change

    def _apply_project(project: Project, args: dict[str, Any], change: dict[str, Any]) -> Project:
        today = dt_util.now().date().isoformat()
        project = replace(project)
        if change:
            status = change.get("status", project.status)
            kept = project.reason if status == project.status else None
            set_status(project, status, today, change.get("reason", kept))
        # Days written by hand win, as far as the status has them (no end while it is not finished).
        if args.get("started_on") and project.status != ProjectStatus.IDEA:
            project.started_on = args["started_on"]
        if args.get("finished_on") and project.status == ProjectStatus.DONE:
            project.finished_on = args["finished_on"]
        if project.finished_on and project.started_on and project.finished_on < project.started_on:
            if args.get("started_on") and args.get("finished_on"):
                raise ServiceValidationError(translation_domain=DOMAIN, translation_key="project_dates")
            # Only one of the two is known: an old project entered later took a day.
            if args.get("finished_on"):
                project.started_on = project.finished_on
            else:
                project.finished_on = project.started_on
        return replace(
            project, **{k: v for k, v in args.items() if k not in ("started_on", "finished_on", "id")}
        )

    async def add_project(call: ServiceCall) -> ServiceResponse:
        """A garden project: an idea, or already started or finished (an old one entered now)."""
        store = _store(hass)
        args, change = _project_args(store, call)
        project = Project(name=args["name"], created_on=dt_util.now().date().isoformat())
        project = _apply_project(project, args, change)
        store.data.projects[project.id] = project
        await store.async_save()
        return {"id": project.id}

    async def update_project(call: ServiceCall) -> ServiceResponse:
        """Corrections and changes of status; photos, expenses and notes always stay."""
        store = _store(hass)
        project_id = call.data["id"]
        _check_ref(store.data.projects, project_id, "id")
        args, change = _project_args(store, call)
        store.data.projects[project_id] = _apply_project(store.data.projects[project_id], args, change)
        await store.async_save()
        return {"id": project_id}

    async def delete_project(call: ServiceCall) -> ServiceResponse:
        """The project goes with its photos; the money was spent anyway, its expenses stay (unlinked)."""
        store = _store(hass)
        project_id = call.data["id"]
        _check_ref(store.data.projects, project_id, "id")
        for event in [e for e in store.data.events.values() if e.project_id == project_id]:
            await _remove_event(store, event.id)
        for expense in store.data.expenses.values():
            if expense.project_id == project_id:
                expense.project_id, expense.upkeep = None, False
        del store.data.projects[project_id]
        await store.async_save()
        return {"id": project_id}

    def _add_expense(store: HomesteadStore, *, spent_on: str | None, **kwargs: Any) -> Expense:
        expense = Expense(spent_on=spent_on or dt_util.now().date().isoformat(), **kwargs)
        store.data.expenses[expense.id] = expense
        return expense

    for name, handler, schema, response in (
        ("add_zone", add_zone, ADD_ZONE_SCHEMA, SupportsResponse.OPTIONAL),
        ("update_zone", update_zone, UPDATE_ZONE_SCHEMA, SupportsResponse.OPTIONAL),
        ("delete_zone", delete_zone, DELETE_ZONE_SCHEMA, SupportsResponse.OPTIONAL),
        ("add_planting", add_planting, ADD_PLANTING_SCHEMA, SupportsResponse.OPTIONAL),
        ("update_planting", update_planting, UPDATE_PLANTING_SCHEMA, SupportsResponse.OPTIONAL),
        ("delete_planting", delete_planting, DELETE_PLANTING_SCHEMA, SupportsResponse.OPTIONAL),
        ("import_taxon", import_taxon, IMPORT_TAXON_SCHEMA, SupportsResponse.OPTIONAL),
        ("add_expense", add_expense, ADD_EXPENSE_SCHEMA, SupportsResponse.OPTIONAL),
        ("update_expense", update_expense, UPDATE_EXPENSE_SCHEMA, SupportsResponse.OPTIONAL),
        ("delete_expense", delete_expense, ID_SCHEMA, SupportsResponse.OPTIONAL),
        ("add_tool", add_tool, ADD_TOOL_SCHEMA, SupportsResponse.OPTIONAL),
        ("update_tool", update_tool, UPDATE_TOOL_SCHEMA, SupportsResponse.OPTIONAL),
        ("delete_tool", delete_tool, ID_SCHEMA, SupportsResponse.OPTIONAL),
        ("delete_photo", delete_photo, ID_SCHEMA, SupportsResponse.OPTIONAL),
        ("add_seed_lot", add_seed_lot, ADD_SEED_LOT_SCHEMA, SupportsResponse.OPTIONAL),
        ("update_seed_lot", update_seed_lot, UPDATE_SEED_LOT_SCHEMA, SupportsResponse.OPTIONAL),
        ("delete_seed_lot", delete_seed_lot, ID_SCHEMA, SupportsResponse.OPTIONAL),
        ("set_crop_profile", set_crop_profile, SET_CROP_PROFILE_SCHEMA, SupportsResponse.OPTIONAL),
        ("delete_crop_profile", delete_crop_profile, ID_SCHEMA, SupportsResponse.OPTIONAL),
        ("add_event", add_event, ADD_EVENT_SCHEMA, SupportsResponse.OPTIONAL),
        ("set_hose", set_hose, SET_HOSE_SCHEMA, SupportsResponse.OPTIONAL),
        ("set_growth", set_growth, SET_GROWTH_SCHEMA, SupportsResponse.OPTIONAL),
        ("set_photo_order", set_photo_order, SET_PHOTO_ORDER_SCHEMA, SupportsResponse.OPTIONAL),
        ("set_photo_views", set_photo_views, SET_PHOTO_VIEWS_SCHEMA, SupportsResponse.OPTIONAL),
        ("set_modules", set_modules, SET_MODULES_SCHEMA, SupportsResponse.OPTIONAL),
        ("set_crop_calendar", set_crop_calendar, SET_CROP_CALENDAR_SCHEMA, SupportsResponse.OPTIONAL),
        ("set_weekly_summary", set_weekly_summary, SET_WEEKLY_SUMMARY_SCHEMA, SupportsResponse.OPTIONAL),
        ("send_summary", send_summary, SEND_SUMMARY_SCHEMA, SupportsResponse.OPTIONAL),
        ("water_advice", water_advice, WATER_ADVICE_SCHEMA, SupportsResponse.ONLY),
        ("set_map_backgrounds", set_map_backgrounds, SET_MAP_BACKGROUNDS_SCHEMA, SupportsResponse.OPTIONAL),
        ("update_map_image", update_map_image, UPDATE_MAP_IMAGE_SCHEMA, SupportsResponse.OPTIONAL),
        ("delete_map_image", delete_map_image, ID_SCHEMA, SupportsResponse.OPTIONAL),
        ("add_project", add_project, ADD_PROJECT_SCHEMA, SupportsResponse.OPTIONAL),
        ("update_project", update_project, UPDATE_PROJECT_SCHEMA, SupportsResponse.OPTIONAL),
        ("delete_project", delete_project, ID_SCHEMA, SupportsResponse.OPTIONAL),
        ("add_supply", add_supply, ADD_SUPPLY_SCHEMA, SupportsResponse.OPTIONAL),
        ("add_product", add_product, ADD_PRODUCT_SCHEMA, SupportsResponse.OPTIONAL),
        ("update_product", update_product, UPDATE_PRODUCT_SCHEMA, SupportsResponse.OPTIONAL),
        ("delete_product", delete_product, ID_SCHEMA, SupportsResponse.OPTIONAL),
        ("update_supply", update_supply, UPDATE_SUPPLY_SCHEMA, SupportsResponse.OPTIONAL),
        ("delete_supply", delete_supply, ID_SCHEMA, SupportsResponse.OPTIONAL),
        ("add_fish_species", add_fish_species, ADD_FISH_SPECIES_SCHEMA, SupportsResponse.OPTIONAL),
        ("update_fish_species", update_fish_species, UPDATE_FISH_SPECIES_SCHEMA, SupportsResponse.OPTIONAL),
        ("delete_fish_species", delete_fish_species, ID_SCHEMA, SupportsResponse.OPTIONAL),
        ("add_fish_lot", add_fish_lot, ADD_FISH_LOT_SCHEMA, SupportsResponse.OPTIONAL),
        ("update_fish_lot", update_fish_lot, UPDATE_FISH_LOT_SCHEMA, SupportsResponse.OPTIONAL),
        ("delete_fish_lot", delete_fish_lot, ID_SCHEMA, SupportsResponse.OPTIONAL),
        ("add_animal_card", add_animal_card, ADD_ANIMAL_CARD_SCHEMA, SupportsResponse.OPTIONAL),
        ("update_animal_card", update_animal_card, UPDATE_ANIMAL_CARD_SCHEMA, SupportsResponse.OPTIONAL),
        ("leave_animal_card", leave_animal_card, LEAVE_ANIMAL_CARD_SCHEMA, SupportsResponse.OPTIONAL),
        ("delete_animal_card", delete_animal_card, ID_SCHEMA, SupportsResponse.OPTIONAL),
        ("answer_storm", answer_storm_service, ANSWER_STORM_SCHEMA, SupportsResponse.OPTIONAL),
        ("delete_storm", delete_storm, ID_SCHEMA, SupportsResponse.OPTIONAL),
        ("set_storm_settings", set_storm_settings, SET_STORM_SETTINGS_SCHEMA, SupportsResponse.OPTIONAL),
        ("merge_plantings", merge_plantings_service, MERGE_PLANTINGS_SCHEMA, SupportsResponse.OPTIONAL),
        ("update_event", update_event, UPDATE_EVENT_SCHEMA, SupportsResponse.OPTIONAL),
        ("delete_event", delete_event, ID_SCHEMA, SupportsResponse.OPTIONAL),
        ("refresh_weather", refresh_weather, REFRESH_WEATHER_SCHEMA, SupportsResponse.OPTIONAL),
        ("repeat_planting", repeat_planting, REPEAT_PLANTING_SCHEMA, SupportsResponse.OPTIONAL),
        ("transplant", transplant, TRANSPLANT_SCHEMA, SupportsResponse.OPTIONAL),
        ("start_planned", start_planned, START_PLANNED_SCHEMA, SupportsResponse.OPTIONAL),
        ("add_task", add_task, ADD_TASK_SCHEMA, SupportsResponse.OPTIONAL),
        ("update_task", update_task, UPDATE_TASK_SCHEMA, SupportsResponse.OPTIONAL),
        ("delete_task", delete_task, ID_SCHEMA, SupportsResponse.OPTIONAL),
        ("complete_task", complete_task, COMPLETE_TASK_SCHEMA, SupportsResponse.OPTIONAL),
        ("skip_task", skip, SKIP_TASK_SCHEMA, SupportsResponse.OPTIONAL),
        ("postpone_task", postpone, POSTPONE_TASK_SCHEMA, SupportsResponse.OPTIONAL),
        ("set_photo_plan", set_photo_plan, SET_PHOTO_PLAN_SCHEMA, SupportsResponse.OPTIONAL),
        ("export", export, vol.Schema({}), SupportsResponse.ONLY),
    ):
        hass.services.async_register(DOMAIN, name, handler, schema=schema, supports_response=response)
