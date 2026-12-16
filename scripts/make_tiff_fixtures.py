"""Small GeoTIFFs for the panel's browser tests (tests/panel/fixtures), from the demo aerial photo.

The photo (docs/images/demo-aerial.jpg) covers a box in longitude/latitude; here it is given the UTM 31N
coordinates of its top-left corner and a square pixel, as an orthophoto would be. Run with Pillow installed:
python scripts/make_tiff_fixtures.py
"""

import math
from pathlib import Path

from PIL import Image, TiffImagePlugin

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "tests/panel/fixtures"
WEST, NORTH, EAST = 2.1185, 48.8005, 2.1255
A, F = 6378137.0, 1 / 298.257222101
E2 = F * (2 - F)


def utm31(lon: float, lat: float) -> tuple[float, float]:
    """Transverse Mercator, zone 31N (same series as geotiff.js)."""
    ep2 = E2 / (1 - E2)
    phi = math.radians(lat)
    n = A / math.sqrt(1 - E2 * math.sin(phi) ** 2)
    t = math.tan(phi) ** 2
    c = ep2 * math.cos(phi) ** 2
    a = math.cos(phi) * math.radians(lon - 3)
    e4, e6 = E2 * E2, E2**3
    m = A * (
        (1 - E2 / 4 - 3 * e4 / 64 - 5 * e6 / 256) * phi
        - (3 * E2 / 8 + 3 * e4 / 32 + 45 * e6 / 1024) * math.sin(2 * phi)
        + (15 * e4 / 256 + 45 * e6 / 1024) * math.sin(4 * phi)
        - (35 * e6 / 3072) * math.sin(6 * phi)
    )
    k0 = 0.9996
    x = k0 * n * (a + (1 - t + c) * a**3 / 6 + (5 - 18 * t + t * t + 72 * c - 58 * ep2) * a**5 / 120)
    y = k0 * (m + n * math.tan(phi) * (a * a / 2 + (5 - t + 9 * c + 4 * c * c) * a**4 / 24))
    return x + 500000, y


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    photo = Image.open(ROOT / "docs/images/demo-aerial.jpg").convert("RGB")
    width_m = utm31(EAST, NORTH)[0] - utm31(WEST, NORTH)[0]
    small = photo.resize((160, round(160 * photo.height / photo.width)))
    pixel = width_m / small.width
    x0, y0 = utm31(WEST, NORTH)
    info = TiffImagePlugin.ImageFileDirectory_v2()
    info[33550] = (pixel, pixel, 0.0)
    info.tagtype[33550] = 12
    info[33922] = (0.0, 0.0, 0.0, x0, y0, 0.0)
    info.tagtype[33922] = 12
    # GeoKeys: projected (1024=1), pixel is area (1025=1), ProjectedCSType 32631 (WGS 84 / UTM 31N)
    info[34735] = (1, 1, 0, 3, 1024, 0, 1, 1, 1025, 0, 1, 1, 3072, 0, 1, 32631)
    info.tagtype[34735] = 3
    small.save(OUT / "potager-utm-lzw.tif", compression="tiff_lzw", tiffinfo=info)
    small.save(OUT / "potager-utm-deflate.tif", compression="tiff_adobe_deflate", tiffinfo=info)
    small.save(OUT / "potager-utm-jpeg.tif", compression="jpeg", tiffinfo=info, quality=80)
    # Not compressed, in one strip: read row by row (as a large orthophoto would be)
    small.save(OUT / "potager-utm-raw.tif", tiffinfo=info)
    print(f"pixel {pixel:.3f} m, top-left {x0:.1f} {y0:.1f}")


if __name__ == "__main__":
    main()
