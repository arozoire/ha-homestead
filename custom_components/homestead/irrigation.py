"""Valve runs become watering entries in the diary.

Every zone can name the valve that turns its water on (whatever the watering mode). When that valve closes
after being open for at least a minute, each zone on it gets a watering event with the run length. Zones
that share a valve with a hose moved between them by hand: only the zone(s) where the hose is
(``hose_here``) get it.

A zone can also name the valve's flow meter (``flow_entity``): a flow rate sensor (added up over the run) or a
volume total (the difference between the start and the end of the run). The water of the run goes on the
event as quantity in litres, split evenly between the zones watered.

How sure that figure is goes on the event as ``measure``: ``measured``; ``estimated`` when the flow rate
went missing during the run (the gap is filled with the last rate) or the total restarted from zero (a
meter reset: what came before is kept); ``incomplete`` when the meter had no reading when the valve opened
or closed (the figure is then a lower bound, or missing).
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from datetime import datetime

from homeassistant.core import CALLBACK_TYPE, EventStateChangedData, HomeAssistant, State, callback
from homeassistant.core import Event as HassEvent
from homeassistant.helpers.dispatcher import async_dispatcher_connect
from homeassistant.helpers.event import async_track_state_change_event
from homeassistant.util import dt as dt_util
from homeassistant.util.unit_conversion import VolumeConverter, VolumeFlowRateConverter

from .const import DOMAIN, SIGNAL_DATA_UPDATED
from .models import Event, EventKind, HarvestUnit, Zone
from .store import HomesteadStore
from .units import IMPERIAL, resolve_units
from .weather import schedule_weather

_LOGGER = logging.getLogger(__name__)

OPEN_STATES = {"open", "opening", "on"}
LOST_STATES = {"unavailable", "unknown"}
MIN_RUN_MINUTES = 1.0
RESET_RATIO = 0.9  # a total a little lower is a correction, not a restart (as Home Assistant's statistics)
# A valve that drops off the network while open and comes back closed: if it was away this long at most,
# the run ends when it came back; after a longer gap only the time it was seen open is counted.
MAX_LOST_MINUTES = 15
LITRES_PER_GALLON = 3.785411784
MEASURED, ESTIMATED, INCOMPLETE = "measured", "estimated", "incomplete"


def watered_zones(zones: list[Zone], valve: str) -> list[Zone]:
    """Zones a run of ``valve`` waters: all on it, or where several share it only those with the hose."""
    on_valve = [z for z in zones if z.valve_entity == valve]
    if len(on_valve) <= 1:
        return on_valve
    return [z for z in on_valve if z.hose_here]


def flow_meter(zones: list[Zone], valve: str) -> str | None:
    """The flow meter of a valve: the first one named by a zone on it."""
    return next((z.flow_entity for z in zones if z.valve_entity == valve and z.flow_entity), None)


def run_minutes(opened: datetime, closed: datetime) -> float:
    return round((closed - opened).total_seconds() / 60, 1)


def litres_per_minute(state: State | None) -> float | None:
    """A flow rate sensor's reading in L/min (None when it is not a flow rate or has no number)."""
    unit = state.attributes.get("unit_of_measurement") if state else None
    if state is None or unit not in VolumeFlowRateConverter.VALID_UNITS:
        return None
    try:
        return max(0.0, VolumeFlowRateConverter.convert(float(state.state), unit, "L/min"))
    except ValueError:
        return None


def litres(state: State | None) -> float | None:
    """A volume total sensor's reading in litres (None when it is not a volume or has no number)."""
    unit = state.attributes.get("unit_of_measurement") if state else None
    if state is None or unit not in VolumeConverter.VALID_UNITS:
        return None
    try:
        return VolumeConverter.convert(float(state.state), unit, "L")
    except ValueError:
        return None


@dataclass
class Run:
    """Water measured while a valve is open."""

    meter: str | None
    opened: datetime | None = None
    lost_at: datetime | None = None  # when the valve went unavailable during the run
    total_at_start: float | None = None
    last_total: float | None = None  # the last volume reading seen
    before_reset: float = 0.0  # litres counted before the total restarted from zero
    rate: float = 0.0  # L/min, the last flow rate reading
    since: datetime | None = None  # when that reading came
    added_up: float = 0.0  # litres from the flow rate so far
    estimated: bool = False  # a flow rate gap filled in, or a meter reset
    incomplete: bool = False  # no reading at the start or at the end

    def flow(self, rate: float, at: datetime) -> None:
        if self.since is not None:
            self.added_up += self.rate * (at - self.since).total_seconds() / 60
        self.rate, self.since = rate, at

    def total(self, value: float) -> None:
        """A volume reading during the run: a lower value than the last one means the meter restarted."""
        if self.total_at_start is None:
            self.total_at_start = value  # first reading only after the valve opened
            self.incomplete = True
        elif self.last_total is not None and value < self.last_total * RESET_RATIO:
            self.before_reset += self.last_total - self.total_at_start
            self.total_at_start = 0.0
            self.estimated = True
        self.last_total = value

    def lost(self) -> None:
        """The meter has no reading: a flow rate keeps its last value meanwhile, so it becomes an estimate."""
        if self.since is not None:
            self.estimated = True

    def water(self, end: datetime, total_at_end: float | None) -> float | None:
        if self.total_at_start is not None:
            if total_at_end is None:
                self.incomplete = True
            else:
                self.total(total_at_end)
            last = self.last_total if self.last_total is not None else self.total_at_start
            return self.before_reset + max(0.0, last - self.total_at_start)
        if self.since is None:
            if self.meter:
                self.incomplete = True
            return None
        self.flow(0.0, end)
        return self.added_up

    @property
    def measure(self) -> str | None:
        if not self.meter:
            return None
        if self.incomplete:
            return INCOMPLETE
        return ESTIMATED if self.estimated else MEASURED


def water_text(litres_used: float, units: str) -> str:
    if units == IMPERIAL:
        return f"{round(litres_used / LITRES_PER_GALLON):g} gal"
    return f"{round(litres_used):g} l"


@callback
def async_setup_irrigation(hass: HomeAssistant, store: HomesteadStore) -> CALLBACK_TYPE:
    """Follow the zones' valves and flow meters; read again whenever the data changes."""
    tracked: dict[str, CALLBACK_TYPE] = {}
    runs: dict[str, Run] = {}

    def _units() -> str:
        entry = next(iter(hass.config_entries.async_entries(DOMAIN)), None)
        return resolve_units(hass, dict(entry.options) if entry else {})

    async def _log_run(
        valve: str, minutes: float, name: str, water: float | None, measure: str | None
    ) -> None:
        today = dt_util.now().date().isoformat()
        zones = watered_zones(list(store.data.zones.values()), valve)
        share = water / len(zones) if water is not None and zones else None
        note = f"{name}, {minutes:g} min"
        if water is not None:
            note += f", {water_text(water, _units())}"
        added = []
        for zone in zones:
            event = Event(
                kind=EventKind.WATERING,
                done_on=today,
                zone_id=zone.id,
                valve_minutes=minutes,
                quantity=round(share, 1) if share else None,
                unit=HarvestUnit.LITRES.value if share else None,
                notes=note,
                measure=measure,
            )
            store.data.events[event.id] = event
            added.append(event.id)
        if added:
            await store.async_save()
            for event_id in added:
                schedule_weather(hass, store, event_id)

    @callback
    def _flow_changed(event: HassEvent[EventStateChangedData]) -> None:
        new = event.data["new_state"]
        for run in runs.values():
            if run.meter != event.data["entity_id"]:
                continue
            if (total := litres(new)) is not None:
                run.total(total)
            elif (rate := litres_per_minute(new)) is not None:
                run.flow(rate, new.last_updated)
            else:
                run.lost()

    def _finish(valve: str, run: Run | None, opened: datetime, closed: datetime, name: str) -> None:
        minutes = run_minutes(opened, closed)
        if minutes < MIN_RUN_MINUTES:
            return
        water = measure = None
        if run is not None and run.meter:
            water = run.water(closed, litres(hass.states.get(run.meter)))
            measure = run.measure
        hass.async_create_task(_log_run(valve, minutes, name, water, measure), f"homestead watering {valve}")

    @callback
    def _changed(event: HassEvent[EventStateChangedData]) -> None:
        old, new = event.data["old_state"], event.data["new_state"]
        valve = event.data["entity_id"]
        if new is None or old is None:
            if new is not None and new.state in OPEN_STATES:
                runs[valve] = _start(valve, new.last_changed)
            return
        was_open, is_open = old.state in OPEN_STATES, new.state in OPEN_STATES
        run = runs.get(valve)
        if is_open and not was_open:
            if run is not None and old.state in LOST_STATES:
                run.lost_at = None  # back on the network, still open: the same run goes on
            else:
                runs[valve] = _start(valve, new.last_changed)
            return
        if was_open and new.state in LOST_STATES:
            if run is None:
                run = runs[valve] = _start(valve, old.last_changed)
            run.lost_at = new.last_changed  # keep the run: Zigbee valves drop out now and then
            return
        name = new.attributes.get("friendly_name") or valve
        if was_open and not is_open:
            runs.pop(valve, None)
            opened = run.opened if run and run.opened else old.last_changed
            _finish(valve, run, opened, new.last_changed, name)
            return
        if old.state in LOST_STATES and not is_open and run is not None and run.lost_at is not None:
            runs.pop(valve, None)
            away = (new.last_changed - run.lost_at).total_seconds() / 60
            closed = new.last_changed if away <= MAX_LOST_MINUTES else run.lost_at
            _finish(valve, run, run.opened or run.lost_at, closed, name)

    def _start(valve: str, opened: datetime) -> Run:
        meter = flow_meter(list(store.data.zones.values()), valve)
        reading = hass.states.get(meter) if meter else None
        total = litres(reading)
        run = Run(meter=meter, opened=opened, total_at_start=total, last_total=total)
        if (rate := litres_per_minute(reading)) is not None:
            run.flow(rate, opened)
        elif meter and total is None:
            run.incomplete = True  # the meter has no reading yet: whatever comes later is a lower bound
        return run

    @callback
    def _sync() -> None:
        zones = store.data.zones.values()
        wanted = {z.valve_entity for z in zones if z.valve_entity} | {
            z.flow_entity for z in zones if z.flow_entity
        }
        valves = {z.valve_entity for z in zones if z.valve_entity}
        for entity in set(tracked) - wanted:
            tracked.pop(entity)()
        for entity in wanted - set(tracked):
            handler = _changed if entity in valves else _flow_changed
            tracked[entity] = async_track_state_change_event(hass, [entity], handler)

    _sync()
    unsub_data = async_dispatcher_connect(hass, SIGNAL_DATA_UPDATED, _sync)

    @callback
    def _unload() -> None:
        unsub_data()
        for unsub in tracked.values():
            unsub()
        tracked.clear()
        runs.clear()

    return _unload
