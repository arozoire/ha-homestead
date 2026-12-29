"""Photos: files under an HA media folder, served only to logged-in users.

Plant and event photos come shrunk by the panel; the photo plan keeps the originals, in the media
folder chosen in the options (a NAS added in Settings → System → Storage, for example)."""

from __future__ import annotations

import logging
import re
import shutil
import time
from datetime import date
from http import HTTPStatus
from pathlib import Path

from aiohttp import web
from homeassistant.components.http import HomeAssistantView
from homeassistant.core import HomeAssistant

from .const import CONF_PHOTO_MEDIA, DOMAIN
from .models import Event, EventKind, Photo, photo_target, view_ids
from .store import get_store
from .weather import schedule_weather

_LOGGER = logging.getLogger(__name__)

MAX_PHOTO_BYTES = 3 * 1024 * 1024
MAX_ORIGINAL_BYTES = 64 * 1024 * 1024
MAX_THUMB_BYTES = 1024 * 1024
# Originals sent in pieces (a weak mobile network, an app sent to the background): kept here until complete.
MAX_CHUNK_BYTES = 2 * 1024 * 1024
UPLOAD_KEEP_DAYS = 14
_CLIENT_ID = re.compile(r"^[A-Za-z0-9_-]{1,64}$")
_UPLOAD_FIELDS = (
    "event_id",
    "zone_id",
    "planting_id",
    "card_id",
    "project_id",
    "expense_id",
    "done_on",
    "view_id",
    "storm_id",
    "caption",
    "client_id",
    "full",
    "chunked",
)


def upload_dir(hass: HomeAssistant) -> Path:
    return Path(hass.config.path(".storage", "homestead_uploads"))


def chunk_append(folder: Path, client_id: str, offset: int, data: bytes) -> int:
    """Add a piece at ``offset`` when it is where the file stands; the size received so far either way."""
    path = folder / f"{client_id}.part"
    size = path.stat().st_size if path.exists() else 0
    if data and offset == size:
        folder.mkdir(parents=True, exist_ok=True)
        with path.open("ab") as file:
            file.write(data)
        size += len(data)
    return size


def chunk_read(folder: Path, client_id: str) -> bytes | None:
    path = folder / f"{client_id}.part"
    return path.read_bytes() if path.exists() else None


def chunk_drop(folder: Path, client_id: str) -> None:
    (folder / f"{client_id}.part").unlink(missing_ok=True)


def chunk_cleanup(folder: Path, days: int = UPLOAD_KEEP_DAYS) -> None:
    """Pieces of a photo never finished (discarded on the phone): gone after ``days``."""
    if not folder.is_dir():
        return
    limit = time.time() - days * 86400
    for path in folder.glob("*.part"):
        if path.stat().st_mtime < limit:
            path.unlink(missing_ok=True)


TYPES = {
    b"\xff\xd8\xff": ("jpg", "image/jpeg"),
    b"\x89PNG": ("png", "image/png"),
    b"RIFF": ("webp", "image/webp"),
}


def photo_dir(hass: HomeAssistant, root: str | None = None) -> Path:
    """`/media/homestead` on HA OS (included in HA backups with the media folder), or another media folder."""
    dirs = hass.config.media_dirs
    media = dirs.get(root or "local") or dirs.get("local") or hass.config.path("media")
    return Path(media) / DOMAIN


def photo_roots(hass: HomeAssistant, photos) -> set[Path]:
    """Every homestead folder holding some of these photos, the local one included."""
    return {photo_dir(hass)} | {photo_dir(hass, p.root) for p in photos}


def image_type(content: bytes) -> tuple[str, str] | None:
    """(extension, content type) from the file signature, None if not an accepted image."""
    for magic, kind in TYPES.items():
        if content.startswith(magic) and (magic != b"RIFF" or content[8:12] == b"WEBP"):
            return kind
    return None


def write_photo(folder: Path, name: str, content: bytes) -> None:
    path = folder / name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(content)


def delete_photo_file(folder: Path, name: str) -> None:
    (folder / name).unlink(missing_ok=True)


def delete_photo_files(folder: Path, photo: Photo) -> None:
    """The photo and its small copy."""
    for name in filter(None, (photo.file, photo.thumb)):
        delete_photo_file(folder, name)


def delete_all(folder: Path) -> None:
    shutil.rmtree(folder, ignore_errors=True)


def existing_photo(folder: Path, name: str) -> Path | None:
    """The photo file inside ``folder``, or None. Touches the disk: run in the executor."""
    path = (folder / name).resolve()
    if folder.resolve() not in path.parents or not path.is_file():
        return None
    return path


def write_original(
    folder: Path, name: str, content: bytes, thumb_name: str | None, thumb: bytes | None
) -> None:
    write_photo(folder, name, content)
    if thumb_name and thumb:
        write_photo(folder, thumb_name, thumb)


class PhotoView(HomeAssistantView):
    """`/api/homestead/photo/<id>`: needs auth; the panel uses signed paths for <img>."""

    url = "/api/homestead/photo/{photo_id}"
    name = "api:homestead:photo"
    requires_auth = True

    def __init__(self, hass: HomeAssistant) -> None:
        self.hass = hass

    async def get(self, request: web.Request, photo_id: str) -> web.StreamResponse:
        return await serve_photo(self.hass, photo_id, thumb=False)


class PhotoThumbView(HomeAssistantView):
    """`/api/homestead/photo/<id>/thumb`: the small copy of an original (the photo itself if none)."""

    url = "/api/homestead/photo/{photo_id}/thumb"
    name = "api:homestead:photo_thumb"
    requires_auth = True

    def __init__(self, hass: HomeAssistant) -> None:
        self.hass = hass

    async def get(self, request: web.Request, photo_id: str) -> web.StreamResponse:
        return await serve_photo(self.hass, photo_id, thumb=True)


async def serve_photo(hass: HomeAssistant, photo_id: str, thumb: bool) -> web.StreamResponse:
    store = get_store(hass)
    photo = store.data.photos.get(photo_id) if store else None
    if photo is None:
        return web.Response(status=HTTPStatus.NOT_FOUND)
    folder = photo_dir(hass, photo.root)
    name = photo.thumb if thumb and photo.thumb else photo.file
    path = await hass.async_add_executor_job(existing_photo, folder, name)
    if path is None:
        return web.Response(status=HTTPStatus.NOT_FOUND)
    return web.FileResponse(path, headers={"Cache-Control": "private, max-age=86400"})


class PhotoUploadView(HomeAssistantView):
    """`POST /api/homestead/photo/upload`: an original, as it came from the phone, for a diary event.

    Multipart fields: ``event_id``, ``file`` (the original) and ``thumb`` (a small JPEG the panel made).
    Without ``event_id``, ``zone_id``, ``planting_id``, ``card_id`` or ``project_id``, ``done_on`` (and
    ``view_id``): the photo event is created here, only once the file is safely written (a phone that loses
    the network halfway leaves nothing behind). ``storm_id`` and ``caption`` (house, car, solar): damage of a
    storm outside the garden, without a diary entry. ``expense_id``: the receipt of an expense.
    Streamed: a 50 MB picture never sits in a websocket message.
    """

    url = "/api/homestead/photo/upload"
    name = "api:homestead:photo_upload"
    requires_auth = True

    def __init__(self, hass: HomeAssistant) -> None:
        self.hass = hass

    async def post(self, request: web.Request) -> web.Response:
        store = get_store(self.hass)
        if store is None:
            return web.Response(status=HTTPStatus.SERVICE_UNAVAILABLE)
        fields: dict[str, bytes] = {}
        reader = await request.multipart()
        while (part := await reader.next()) is not None:
            limit = {"file": MAX_ORIGINAL_BYTES, "thumb": MAX_THUMB_BYTES}.get(part.name or "", 1024)
            content = bytearray()
            while chunk := await part.read_chunk():
                content += chunk
                if len(content) > limit:
                    _LOGGER.warning("Photo upload refused: %s larger than %d MB", part.name, limit // 2**20)
                    return web.Response(status=HTTPStatus.REQUEST_ENTITY_TOO_LARGE)
            fields[part.name or ""] = bytes(content)
        text = {k: fields.get(k, b"").decode(errors="ignore").strip() for k in _UPLOAD_FIELDS}
        # chunked=1: the original came in pieces (PhotoChunkView) and is waiting in the uploads folder.
        if text["chunked"] == "1":
            if not _CLIENT_ID.match(text["client_id"]):
                return web.Response(status=HTTPStatus.BAD_REQUEST, text="client_id")
            uploads = upload_dir(self.hass)
            content = await self.hass.async_add_executor_job(chunk_read, uploads, text["client_id"])
            if content is None:
                # Lost (cleaned up, another server): the phone starts the pieces again.
                return web.Response(status=HTTPStatus.CONFLICT, text="pieces missing")
            fields["file"] = content
        # full=0: a light copy sent first over a slow network; the original follows with the same client_id.
        full = text["full"] != "0"
        if text["client_id"]:
            same = next((p for p in store.data.photos.values() if p.client_id == text["client_id"]), None)
            if same is not None:
                if same.original_pending and full:
                    reply = await self._replace_original(store, same, fields.get("file", b""))
                else:
                    reply = self.json({"id": same.id, "event_id": same.event_id})
                if text["chunked"] == "1" and reply.status == HTTPStatus.OK:
                    await self._drop_pieces(text["client_id"])
                return reply
        event = store.data.events.get(text["event_id"])
        # Damage to the house, the car…: only while the answer to the storm says it is damaged.
        storm = store.data.storms.get(text["storm_id"]) if not text["event_id"] else None
        if storm is not None and text["caption"] not in storm.other:
            storm = None
        expense = store.data.expenses.get(text["expense_id"]) if not text["event_id"] else None
        if event is None and not (text["event_id"] or text["storm_id"] or text["expense_id"]):
            event = _new_photo_event(store, text)
        kind = image_type(fields.get("file", b""))
        if (event is None and storm is None and expense is None) or kind is None:
            _LOGGER.warning(
                "Photo upload refused: %s (%d bytes received)",
                "not a JPEG, PNG or WebP picture"
                if event or storm or expense
                else "unknown diary event, storm damage or expense",
                len(fields.get("file", b"")),
            )
            return web.Response(status=HTTPStatus.BAD_REQUEST, text="event_id and a JPEG, PNG or WebP file")
        thumb = fields.get("thumb")
        if thumb and image_type(thumb) is None:
            thumb = None
        entries = self.hass.config_entries.async_entries(DOMAIN)
        root = entries[0].options.get(CONF_PHOTO_MEDIA) if entries else None
        if root not in self.hass.config.media_dirs:
            root = None
        if event is not None:
            target = event.project_id or event.card_id or event.zone_id or event.planting_id or "events"
            photo = Photo(file="", planting_id=event.planting_id, event_id=event.id, taken_on=event.done_on)
        elif expense is not None:
            target = "receipts"
            photo = Photo(file="", expense_id=expense.id, taken_on=expense.spent_on)
        else:
            target = "storms"
            photo = Photo(file="", storm_id=storm.id, caption=text["caption"], taken_on=storm.day)
        photo.client_id = text["client_id"] or None
        photo.root = root
        photo.file = f"plan/{target}/{photo.taken_on}_{photo.id}.{kind[0]}"
        photo.thumb = f"plan/{target}/{photo.taken_on}_{photo.id}_thumb.jpg" if thumb else None
        try:
            await self.hass.async_add_executor_job(
                write_original, photo_dir(self.hass, root), photo.file, fields["file"], photo.thumb, thumb
            )
        except OSError as err:
            # A NAS that is not mounted, a full disk: say where it failed.
            _LOGGER.error("Photo not written to %s/%s: %s", photo_dir(self.hass, root), photo.file, err)
            return web.Response(status=HTTPStatus.INSUFFICIENT_STORAGE, text=f"not written: {err}")
        created = event is not None and event.id not in store.data.events
        if created:
            store.data.events[event.id] = event  # created by this upload, now that its picture is on disk
        photo.original_pending = not full
        store.data.photos[photo.id] = photo
        await store.async_save()
        if created:
            schedule_weather(self.hass, store, event.id)
        if text["chunked"] == "1":
            await self._drop_pieces(text["client_id"])
        return self.json({"id": photo.id, "event_id": photo.event_id})

    async def _drop_pieces(self, client_id: str) -> None:
        await self.hass.async_add_executor_job(chunk_drop, upload_dir(self.hass), client_id)

    async def _replace_original(self, store, photo: Photo, content: bytes) -> web.Response:
        """The original of a photo sent first as a light copy: it takes the copy's place."""
        kind = image_type(content)
        if kind is None:
            _LOGGER.warning("Photo original refused: not a JPEG, PNG or WebP file (%d bytes)", len(content))
            return web.Response(status=HTTPStatus.BAD_REQUEST, text="a JPEG, PNG or WebP file")
        folder = photo_dir(self.hass, photo.root)
        name = _original_name(photo, kind)
        try:
            await self.hass.async_add_executor_job(write_photo, folder, name, content)
            if name != photo.file:
                await self.hass.async_add_executor_job(delete_photo_file, folder, photo.file)
        except OSError as err:
            _LOGGER.error("Photo original not written to %s/%s: %s", folder, name, err)
            return web.Response(status=HTTPStatus.INSUFFICIENT_STORAGE, text=f"not written: {err}")
        photo.file = name
        photo.original_pending = False
        await store.async_save()
        return self.json({"id": photo.id, "event_id": photo.event_id})


class PhotoChunkView(HomeAssistantView):
    """`POST /api/homestead/photo/chunk`: a piece of an original (client_id, offset, total, data).

    The answer is always how much has arrived: a phone that lost the network, or went to sleep, starts
    again from there instead of from zero. Without ``data``: only the question. The last call is a normal
    upload with ``chunked=1`` (PhotoUploadView), which takes the assembled file.
    """

    url = "/api/homestead/photo/chunk"
    name = "api:homestead:photo_chunk"
    requires_auth = True

    def __init__(self, hass: HomeAssistant) -> None:
        self.hass = hass

    async def post(self, request: web.Request) -> web.Response:
        fields: dict[str, bytes] = {}
        reader = await request.multipart()
        while (part := await reader.next()) is not None:
            limit = MAX_CHUNK_BYTES if part.name == "data" else 1024
            content = bytearray()
            while chunk := await part.read_chunk():
                content += chunk
                if len(content) > limit:
                    return web.Response(status=HTTPStatus.REQUEST_ENTITY_TOO_LARGE)
            fields[part.name or ""] = bytes(content)
        client_id = fields.get("client_id", b"").decode(errors="ignore")
        try:
            offset = int(fields.get("offset", b"0"))
            total = int(fields.get("total", b"0"))
        except ValueError:
            return web.Response(status=HTTPStatus.BAD_REQUEST, text="offset, total")
        data = fields.get("data", b"")
        valid = _CLIENT_ID.match(client_id) and 0 < total <= MAX_ORIGINAL_BYTES
        if not valid or offset + len(data) > total:
            return web.Response(status=HTTPStatus.BAD_REQUEST, text="client_id, offset, total")
        received = await self.hass.async_add_executor_job(
            chunk_append, upload_dir(self.hass), client_id, offset, data
        )
        return self.json({"received": received})


def _original_name(photo: Photo, kind: tuple[str, ...]) -> str:
    return str(Path(photo.file).with_suffix(f".{kind[0]}"))


def _new_photo_event(store, fields: dict[str, str]) -> Event | None:
    """A photo event for an existing zone, plant, named animal or project, on a valid day (not saved yet)."""
    project_id = fields["project_id"] if fields["project_id"] in store.data.projects else None
    if fields["project_id"] and not project_id:
        return None
    card_id = fields["card_id"] if fields["card_id"] in store.data.animal_cards else None
    zone_id = fields["zone_id"] if fields["zone_id"] in store.data.zones and not card_id else None
    planting_id = fields["planting_id"] if fields["planting_id"] in store.data.plantings else None
    if not (project_id or card_id or zone_id or planting_id):
        return None
    try:
        day = date.fromisoformat(fields["done_on"]).isoformat()
    except ValueError:
        return None
    event = Event(
        kind=EventKind.PHOTO,
        done_on=day,
        project_id=project_id,
        card_id=None if project_id else card_id,
        zone_id=None if project_id else zone_id,
        planting_id=None if project_id or zone_id or card_id else planting_id,
    )
    if fields["view_id"] in view_ids(photo_target(store.data, event)):
        event.view_id = fields["view_id"]
    return event
