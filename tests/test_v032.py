"""0.32: map backgrounds from the internet and aerial photos under the map."""

import io
import json
import zipfile

import aiohttp
import pytest
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import ServiceValidationError
from pytest_homeassistant.common import MockConfigEntry

from custom_components.homestead.const import DOMAIN
from custom_components.homestead.models import clean_corners, clean_map_layers, clean_settings
from custom_components.homestead.photos import photo_dir

JPEG = b"\xff\xd8\xff\xe0" + b"\x02" * 4096
CORNERS = [[2.1185, 48.8005], [2.1255, 48.8005], [2.1185, 48.797]]


def test_layers_and_settings_are_cleaned() -> None:
    layers = clean_map_layers(
        [
            {
                "name": "IGN",
                "type": "wms",
                "url": "https://data.geopf.fr/wms-r/wms",
                "layers": "ORTHO",
                "max_zoom": 30,
            },
            {"name": "bad", "type": "xyz", "url": "ftp://x"},
            {"name": "no type", "url": "https://x"},
            "nonsense",
        ]
    )
    assert len(layers) == 1 and layers[0]["max_zoom"] == 23 and layers[0]["layers"] == "ORTHO"
    assert (
        clean_settings({"map_background": "image:abc", "map_layers": layers})["map_background"] == "image:abc"
    )
    assert "map_background" not in clean_settings({"map_background": "google"})
    assert clean_corners([[1, 2], [3, 4]]) == [] and clean_corners([[1, 2], [3, 4], [5, 200]]) == []


async def _setup(hass: HomeAssistant, tmp_path) -> MockConfigEntry:
    hass.config.media_dirs = {"local": str(tmp_path / "local")}
    entry = MockConfigEntry(domain=DOMAIN, title="HA Homestead")
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    return entry


async def test_backgrounds_from_the_internet(hass: HomeAssistant, tmp_path) -> None:
    entry = await _setup(hass, tmp_path)
    call = hass.services.async_call
    out = await call(
        DOMAIN,
        "set_map_backgrounds",
        {
            "layers": [
                {
                    "name": "IGN",
                    "type": "wms",
                    "url": "https://data.geopf.fr/wms-r/wms",
                    "layers": "ORTHOIMAGERY.ORTHOPHOTOS",
                }
            ]
        },
        blocking=True,
        return_response=True,
    )
    layer = out["layers"][0]
    out = await call(
        DOMAIN,
        "set_map_backgrounds",
        {"background": f"layer:{layer['id']}"},
        blocking=True,
        return_response=True,
    )
    assert out["background"] == f"layer:{layer['id']}"
    # The layer removed: the default goes back to the built-in background.
    out = await call(DOMAIN, "set_map_backgrounds", {"layers": []}, blocking=True, return_response=True)
    assert out["background"] is None and "map_background" not in entry.runtime_data.data.settings
    with pytest.raises(Exception):  # noqa: B017 - voluptuous refuses the scheme
        await call(
            DOMAIN,
            "set_map_backgrounds",
            {"layers": [{"name": "x", "type": "xyz", "url": "file:///etc"}]},
            blocking=True,
        )


async def test_aerial_photo_upload_serve_update_delete(hass: HomeAssistant, tmp_path, hass_client) -> None:
    entry = await _setup(hass, tmp_path)
    store = entry.runtime_data
    client = await hass_client()
    form = aiohttp.FormData()
    form.add_field("name", "Potager 2024")
    form.add_field("corners", json.dumps(CORNERS))
    form.add_field("taken_on", "2024-07-10")
    form.add_field("source", "IGN BD ORTHO")
    form.add_field("width", "2000")
    form.add_field("file", JPEG, filename="crop.jpg", content_type="image/jpeg")
    response = await client.post("/api/homestead/map_image", data=form)
    assert response.status == 200
    image_id = (await response.json())["id"]
    image = store.data.map_images[image_id]
    assert image.corners == CORNERS and image.width == 2000 and image.source == "IGN BD ORTHO"
    assert (photo_dir(hass) / image.file).read_bytes() == JPEG
    assert await (await client.get(f"/api/homestead/map_image/{image_id}")).read() == JPEG

    bad = aiohttp.FormData()
    bad.add_field("file", b"GIF89a....", filename="x.gif")
    assert (await client.post("/api/homestead/map_image", data=bad)).status == 400

    call = hass.services.async_call
    await call(
        DOMAIN, "update_map_image", {"id": image_id, "opacity": 0.6, "name": "Orto 2024"}, blocking=True
    )
    assert store.data.map_images[image_id].opacity == 0.6
    await call(DOMAIN, "set_map_backgrounds", {"background": f"image:{image_id}"}, blocking=True)
    await call(DOMAIN, "delete_map_image", {"id": image_id}, blocking=True)
    assert image_id not in store.data.map_images
    assert not (photo_dir(hass) / image.file).exists()
    assert "map_background" not in store.data.settings
    with pytest.raises(ServiceValidationError):
        await call(DOMAIN, "delete_map_image", {"id": image_id}, blocking=True)


async def test_aerial_photo_travels_in_the_backup_zip(hass: HomeAssistant, tmp_path, hass_client) -> None:
    entry = await _setup(hass, tmp_path)
    client = await hass_client()
    form = aiohttp.FormData()
    form.add_field("name", "Orto")
    form.add_field("corners", json.dumps(CORNERS))
    form.add_field("file", JPEG, filename="crop.jpg", content_type="image/jpeg")
    image_id = (await (await client.post("/api/homestead/map_image", data=form)).json())["id"]
    image = entry.runtime_data.data.map_images[image_id]
    content = await (await client.get("/api/homestead/backup.zip")).read()
    with zipfile.ZipFile(io.BytesIO(content)) as archive:
        assert archive.read(f"photos/local/{image.file}") == JPEG

    (photo_dir(hass) / image.file).unlink()
    entry.runtime_data.data.map_images.clear()
    form = aiohttp.FormData()
    form.add_field("file", content, filename="backup.zip", content_type="application/zip")
    assert (await client.post("/api/homestead/backup/import", data=form)).status == 200
    assert (photo_dir(hass) / entry.runtime_data.data.map_images[image_id].file).read_bytes() == JPEG


async def test_aerial_photo_over_20_mb_is_refused(hass: HomeAssistant, tmp_path, hass_client) -> None:
    entry = await _setup(hass, tmp_path)
    client = await hass_client()
    form = aiohttp.FormData()
    form.add_field("file", JPEG + b"\x00" * (20 * 1024 * 1024), filename="big.jpg", content_type="image/jpeg")
    assert (await client.post("/api/homestead/map_image", data=form)).status == 413
    assert not entry.runtime_data.data.map_images
