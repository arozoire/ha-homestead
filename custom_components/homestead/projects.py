"""Garden projects: what a change of status does to the dates, and the cost (no Home Assistant dependency)."""

from __future__ import annotations

from .models import HomesteadData, Project, ProjectStatus


def set_status(project: Project, status: str, day: str, reason: str | None = None) -> None:
    """The dates follow the status: the start is kept through a pause, a stop and a reopening."""
    if status != project.status:
        project.status_on = day
    project.status = status
    project.reason = reason if status in (ProjectStatus.PAUSED, ProjectStatus.ABANDONED) else None
    if status == ProjectStatus.IDEA:
        project.started_on = project.finished_on = None
        return
    project.started_on = project.started_on or day
    if status == ProjectStatus.DONE:
        project.finished_on = project.finished_on or day
    else:
        project.finished_on = None


def cost(data: HomesteadData, project_id: str, upkeep: bool = False) -> float:
    """Spent on the project (what was sold is taken off); ``upkeep`` = the care after the end instead."""
    return round(
        sum(
            -e.amount if e.income else e.amount
            for e in data.expenses.values()
            if e.project_id == project_id and e.upkeep == upkeep
        ),
        2,
    )
