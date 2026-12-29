"""Planned activities: completing one records it in the diary."""

from __future__ import annotations

from datetime import date, timedelta

from homeassistant.core import HomeAssistant
from homeassistant.util import dt as dt_util

from .models import Event, EventKind, PlantingStatus, Task
from .store import HomesteadStore
from .weather import schedule_weather

SEASON_DAYS = 183  # a harvest task due later than this belongs to the next season


def close_task(store: HomesteadStore, task: Task, done_on: str, event_id: str | None = None) -> None:
    """Done; a yearly task comes back one year later."""
    task.done_on, task.event_id = done_on, event_id
    _come_back(store, task, done_on)


def _come_back(store: HomesteadStore, task: Task, done_on: str) -> None:
    """The next one of a yearly or repeated task."""
    for follow in (task.next_year() if task.yearly else None, task.next_repeat(done_on)):
        # Reopened and done again (HA to-do): the follow-up made the first time is enough.
        if follow and not any(t.same_as(follow) for t in store.data.tasks.values()):
            store.data.tasks[follow.id] = follow


def mark_task_done(store: HomesteadStore, task_id: str, event: Event) -> None:
    """Link the diary event; in a list task it ticks that plant, and the task closes with the last one."""
    task = store.data.tasks[task_id]
    if task.items:
        item = next((i for i in (event.planting_id, event.zone_id) if i in task.items), None)
        if item and item not in task.done_ids:
            task.done_ids.append(item)
        if task.remaining:
            return
    close_task(store, task, event.done_on, event.id)


def end_harvest(store: HomesteadStore, event: Event) -> None:
    """Harvest finished for the season: the open harvest tasks of that plant are done with it
    (this season's: next year's, already made by a yearly task, stays)."""
    season = (date.fromisoformat(event.done_on) + timedelta(days=SEASON_DAYS)).isoformat()
    for task in list(store.data.tasks.values()):
        if task.done_on or task.kind != EventKind.HARVEST or task.due_on > season:
            continue
        if task.planting_id == event.planting_id or event.planting_id in task.remaining:
            mark_task_done(store, task.id, event)


async def async_complete_task(
    hass: HomeAssistant,
    store: HomesteadStore,
    task_id: str,
    done_on: str | None = None,
    items: list[str] | None = None,
) -> list[Event]:
    """Record it in the diary: one event, or one per ticked plant of a list (all the remaining by default)."""
    task = store.data.tasks[task_id]
    day = done_on or dt_util.now().date().isoformat()
    notes = " — ".join(filter(None, [task.title, task.notes])) or None
    product = task.product_fields
    events: list[Event] = []
    if not task.items:
        target = {"planting_id": task.planting_id, "zone_id": task.zone_id}
        events.append(Event(kind=task.kind, done_on=day, notes=notes, **target, **product))
    else:
        for item in task.remaining if items is None else items:
            if item not in task.items or item in task.done_ids:
                continue
            task.done_ids.append(item)
            # Seed lots are ticked off without an event: their sowing is the new planting;
            # a photo is recorded with its picture, so a skipped one leaves nothing in the diary.
            if task.kind == EventKind.PHOTO:
                continue
            if item in task.planting_ids and item in store.data.plantings:
                events.append(Event(kind=task.kind, done_on=day, planting_id=item, notes=notes, **product))
            elif item in task.zone_ids and item in store.data.zones:
                events.append(Event(kind=task.kind, done_on=day, zone_id=item, notes=notes, **product))
    for event in events:
        store.data.events[event.id] = event
    if not task.remaining:
        close_task(store, task, day, events[-1].id if events else None)
    await store.async_save()
    for event in events:
        schedule_weather(hass, store, event.id)
    return events


def postpone_task(store: HomesteadStore, task_id: str, due_on: str) -> str:
    """Another day; a list half done is split: the done part closes today, the rest becomes a new task."""
    task = store.data.tasks[task_id]
    if not (task.items and task.done_ids and task.remaining):
        task.due_until = _shifted_until(task, due_on)
        task.due_on = due_on
        return task.id
    rest = Task(
        kind=task.kind,
        due_on=due_on,
        due_until=_shifted_until(task, due_on),
        title=task.title,
        notes=task.notes,
        **task.product_fields,
        planting_ids=[i for i in task.planting_ids if i not in task.done_ids],
        seed_ids=[i for i in task.seed_ids if i not in task.done_ids],
        zone_ids=[i for i in task.zone_ids if i not in task.done_ids],
        plan_id=task.plan_id,
        window_on=task.window_on,
    )
    if task.yearly:
        # Next year the whole list comes back once, from the part that closes now.
        follow = task.next_year()
        store.data.tasks[follow.id] = follow
        task.yearly = False
    task.planting_ids = [i for i in task.planting_ids if i in task.done_ids]
    task.seed_ids = [i for i in task.seed_ids if i in task.done_ids]
    task.zone_ids = [i for i in task.zone_ids if i in task.done_ids]
    close_task(store, task, dt_util.now().date().isoformat())
    store.data.tasks[rest.id] = rest
    return rest.id


def skip_task(store: HomesteadStore, task_id: str, items: list[str] | None = None) -> str | None:
    """Not done, on purpose: nothing in the diary, and a yearly or repeated task comes back at its next time.
    With items, only those plants or zones of a list. Returns the day it comes back."""
    task = store.data.tasks[task_id]
    if task.done_on:
        return None
    today = dt_util.now().date().isoformat()
    before = set(store.data.tasks)
    left_out = [i for i in task.remaining if items is None or i in items]
    if items is not None and not left_out:
        return None
    task.done_ids += left_out
    task.skipped_ids += left_out
    if task.remaining:
        return None
    if set(task.done_ids) - set(task.skipped_ids):
        close_task(store, task, today)  # some of the list was done: it stays among the done ones
    else:
        _come_back(store, task, max(today, task.due_on))
        del store.data.tasks[task.id]
    return min((t.due_on for i, t in store.data.tasks.items() if i not in before), default=None)


def drop_item(store: HomesteadStore, item: str) -> None:
    """A plant or seed lot deleted: out of every list; an emptied list goes, a finished one closes."""
    for task in list(store.data.tasks.values()):
        if item not in task.items:
            continue
        task.planting_ids = [i for i in task.planting_ids if i != item]
        task.seed_ids = [i for i in task.seed_ids if i != item]
        task.zone_ids = [i for i in task.zone_ids if i != item]
        task.done_ids = [i for i in task.done_ids if i != item]
        task.skipped_ids = [i for i in task.skipped_ids if i != item]
        if not task.items:
            del store.data.tasks[task.id]
        elif not task.remaining and not task.done_on:
            close_task(store, task, dt_util.now().date().isoformat())


def _shifted_until(task: Task, due_on: str) -> str | None:
    """A period keeps its length when it moves."""
    if not task.due_until:
        return None
    length = date.fromisoformat(task.due_until) - date.fromisoformat(task.due_on)
    return (date.fromisoformat(due_on) + length).isoformat()


def retire_planting(store: HomesteadStore, planting_id: str) -> None:
    """A plant died or was taken out: no more photos of it (the ones taken stay)."""
    for plan in store.data.photo_plans.values():
        plan.planting_ids = [i for i in plan.planting_ids if i != planting_id]
    for task in list(store.data.tasks.values()):
        if task.kind != EventKind.PHOTO or task.done_on or planting_id not in task.remaining:
            continue
        task.planting_ids.remove(planting_id)
        if not task.items:
            del store.data.tasks[task.id]
        elif not task.remaining:
            close_task(store, task, dt_util.now().date().isoformat())


def sync_photo_tasks(store: HomesteadStore, today: date) -> bool:
    """Each plan period opens one list task with its zones and plants; an older one still open closes."""
    data = store.data
    changed = False
    for plan in data.photo_plans.values():
        alive = {p.id for p in data.plantings.values() if p.status == PlantingStatus.ACTIVE}
        plantings = [i for i in plan.planting_ids if i in alive]
        zones = [i for i in plan.zone_ids if i in data.zones]
        window = plan.window_at(today)
        if window is None or not (plantings or zones):
            continue
        start, end = (d.isoformat() for d in window)
        mine = [t for t in data.tasks.values() if t.plan_id == plan.id]
        if plan.last_window == start or any(t.window_on == start for t in mine):
            continue
        for old in mine:
            if not old.done_on and (old.window_on or "") < start:
                close_task(store, old, today.isoformat())
        task = Task(
            kind=EventKind.PHOTO,
            due_on=start,
            due_until=end,
            zone_ids=zones,
            planting_ids=plantings,
            plan_id=plan.id,
            window_on=start,
        )
        data.tasks[task.id] = task
        plan.last_window = start
        changed = True
    return changed


async def async_reopen_task(store: HomesteadStore, task_id: str) -> None:
    """Unticked in the HA to-do list: open again; the diary event stays."""
    task = store.data.tasks[task_id]
    task.done_on = None
    await store.async_save()
