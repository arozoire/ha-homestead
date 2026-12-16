"""Aerial photos under the map: an orthophoto cropped to the garden in the browser, or a drone photo.

The file goes to the local media folder (``homestead/map/<id>.<ext>``), like the photos: it stays when the
integration is removed and goes into the backup zip. The panel places it on the map by three corners.
"""

from __future__ import annotations

import json
import logging
from http import HTTPStatus

from aiohttp import web
from homeassistant.components.http import HomeAssistantView
from homeassistant.core import HomeAssistant

from .models import MapImage, clean_corners
from .photos import existing_photo, image_type, photo_dir, write_photo
from .store import get_store

_LOGGER = logging.getLogger(__name__)

# The panel sends a crop of the garden (a few MB); a drone photo as it is may be bigger.
MAX_MAP_IMAGE_BYTES = 40 * 1024 * 1024
MAP_FOLDER = "map"


def map_file(image_id: str, extension: str) -> str:
    return f"{MAP_FOLDER}/{image_id}.{extension}"


def delete_map_file(hass: HomeAssistant, image: MapImage) -> None:
    """Touches the disk: run in the executor."""
    (photo_dir(hass) / image.file).unlink(missing_ok=True)


class MapImageUploadView(HomeAssistantView):
    """`POST /api/homestead/map_image`: ``file`` + ``name``, ``corners`` (JSON), ``taken_on``, ``source``."""

    url = "/api/homestead/map_image"
    name = "api:homestead:map_image_upload"
    requires_auth = True

    def __init__(self, hass: HomeAssistant) -> None:
        self.hass = hass

    async def post(self, request: web.Request) -> web.Response:
        if (store := get_store(self.hass)) is None:
            return web.Response(status=HTTPStatus.SERVICE_UNAVAILABLE)
        fields: dict[str, str] = {}
        buffer = bytearray()
        reader = await request.multipart()
        while (part := await reader.next()) is not None:
            if part.name == "file":
                while chunk := await part.read_chunk(1024 * 1024):
                    buffer += chunk
                    if len(buffer) > MAX_MAP_IMAGE_BYTES:
                        _LOGGER.warning("Aerial photo refused: larger than %s MB", MAX_MAP_IMAGE_BYTES >> 20)
                        return web.Response(status=HTTPStatus.REQUEST_ENTITY_TOO_LARGE)
            elif part.name in ("name", "corners", "taken_on", "source", "width", "height"):
                fields[part.name] = (await part.text())[:2000]
        content = bytes(buffer)
        kind = image_type(content)
        if kind is None:
            _LOGGER.warning("Aerial photo refused: not a JPEG, PNG or WebP image")
            return web.Response(status=HTTPStatus.BAD_REQUEST, text="not an image")
        try:
            corners = clean_corners(json.loads(fields.get("corners") or "[]"))
        except ValueError:
            corners = []

        def number(name: str) -> int | None:
            value = fields.get(name, "")
            return int(value) if value.isdigit() else None

        image = MapImage(
            name=(fields.get("name") or "").strip()[:80] or "Aerial photo",
            file="",
            corners=corners,
            taken_on=fields.get("taken_on") or None,
            source=(fields.get("source") or "").strip()[:80] or None,
            width=number("width"),
            height=number("height"),
        )
        image.file = map_file(image.id, kind[0])
        await self.hass.async_add_executor_job(write_photo, photo_dir(self.hass), image.file, content)
        store.data.map_images[image.id] = image
        await store.async_save()
        return self.json({"id": image.id})


class MapImageView(HomeAssistantView):
    """`GET /api/homestead/map_image/<id>`: needs auth; the panel uses a signed path."""

    url = "/api/homestead/map_image/{image_id}"
    name = "api:homestead:map_image"
    requires_auth = True

    def __init__(self, hass: HomeAssistant) -> None:
        self.hass = hass

    async def get(self, request: web.Request, image_id: str) -> web.StreamResponse:
        store = get_store(self.hass)
        image = store.data.map_images.get(image_id) if store else None
        if image is None:
            return web.Response(status=HTTPStatus.NOT_FOUND)
        path = await self.hass.async_add_executor_job(existing_photo, photo_dir(self.hass), image.file)
        if path is None:
            return web.Response(status=HTTPStatus.NOT_FOUND)
        return web.FileResponse(path, headers={"Cache-Control": "private, max-age=86400"})
