# A sharper map: aerial photos and backgrounds

The built-in satellite map (Esri World Imagery) is free and works everywhere, but up close it gets blurry: in most places its detail stops at zoom level 19 (about 30 cm per pixel), and beyond that the map only enlarges the same pictures. Many countries publish their own aerial photos (*orthophotos*) for free, often at 20 cm per pixel or better. HA Homestead can show them under your zones and plants.

You set this up once, usually when you create the garden: the *Garden* page asks *The satellite is fine* or *I have a better photo*. You can change it later in **More → 🗺️ Map backgrounds**. Zones and plants never move: only the picture under them changes.

## Three ways

| Way | When | What to do |
|---|---|---|
| **A downloaded orthophoto** (GeoTIFF, `.tif`) | Your country or region lets you download its aerial photos | *Upload an aerial photo* and choose the file. A file of several hundred MB is fine (see below) |
| **A background from the internet** | Your country or region publishes its aerial photos as a map service (WMS, WMTS or XYZ) | *Add a background*: name, type, address, layer, *Try it on my garden*, *Save* |
| **A photo of your own** (JPEG, PNG) | A drone photo taken from straight above, or any picture of the garden from above | *Upload an aerial photo*, then tap two points on the photo and the same two on the map |

### A large GeoTIFF stays on your computer

An orthophoto sheet often weighs 300 MB to 1 GB. Nothing that large is sent to Home Assistant:
- the panel reads the file **in your browser, a piece at a time**;
- it decodes only the area around your zones, with 40 m of margin;
- it sends that crop as a JPEG of a few MB.

If you have not drawn any zone yet, it takes 200 m around your Home Assistant location. Do it on a computer: on a phone a large file can be slow to read.

The photo is placed by itself from the coordinates in the file. Check it with **✥ Adjust**, where you can also change the opacity.

What the reader understands:
- **Image:** 8-bit gray, RGB or RGBA.
- **Compression:** none, LZW, Deflate, PackBits or JPEG.
- **Coordinates:**
  - UTM (WGS 84, ETRS89, RDN2008);
  - Lambert-93 (France);
  - Web Mercator;
  - longitude/latitude.

Anything else gets a clear message, and you can still convert the file or place it by hand.

## Where to find aerial photos

| Country | Source | How |
|---|---|---|
| Italy | **AGEA GeoPortale**: whole country, 20 cm, years 2022–2024 depending on the region, CC BY 4.0. User manual on [agea.gov.it](https://www.agea.gov.it/documents-apigw/documents/d/agea/manuale_utente_geoportale_agea-pdf) | Choose the sheets over your garden (up to 20 at a time), give an e-mail address, download the GeoTIFF |
| Italy | Your **Region's geoportal**: many publish AGEA or their own orthophotos as WMS (for example [Veneto](https://idt2.regione.veneto.it/ortofoto-agea-2024/)) | *Add a background* → WMS, with the service address and the layer name from the geoportal page |
| France | **IGN Géoplateforme**, BD ORTHO 20 cm, free, no key | *Add a background* → WMS, address `https://data.geopf.fr/wms-r/wms`, layer `ORTHOIMAGERY.ORTHOPHOTOS`, maximum zoom 21 |
| Spain | **PNOA** (IGN España) | WMS listed on [ign.es](https://www.ign.es) |
| Netherlands | **PDOK** Luchtfoto | WMTS/XYZ from [pdok.nl](https://www.pdok.nl) |
| Elsewhere | Your national mapping agency or region; [OpenAerialMap](https://openaerialmap.org) for drone photos shared by others | |

Respect the licence of the source: most are open (CC BY, Licence Ouverte) and only ask you to credit them. HA Homestead shows the name you give in the corner of the map. Google and Bing imagery may not be used this way.

## When the GeoTIFF is refused

The message says why. The usual fixes:

| Message | Fix |
|---|---|
| compressed with … that the browser cannot read, 16 bits, colours stored separately | Convert it with [QGIS](https://qgis.org) (*Raster → Conversion → Translate*, output GeoTIFF, compression DEFLATE, 8 bit) or with GDAL: `gdal_translate -ot Byte -co COMPRESS=DEFLATE input.tif garden.tif` |
| A `.jp2` or `.ecw` file | The same conversion to GeoTIFF |
| The coordinate system EPSG:… is not known here | Reproject to UTM: `gdalwarp -t_srs EPSG:32632 input.tif garden.tif` (zone 32 for most of Italy, 33 for the east), or save as JPEG and place it with two points |
| The photo does not cover your garden | You downloaded the neighbouring sheet. Check where your zones are, or draw them first |
| No coordinates | Save it as JPEG and place it with two points |

You can also cut out your garden first with `gdal_translate -projwin` or QGIS (*Clip raster by extent*): the file becomes small and is read in a second.

## Asking for help

You can ask a maintainer (open an issue) or an AI assistant. Give them:
- the message you got;
- the **name of the source** (e.g. "AGEA 2024 GeoTIFF") and the file size;
- if you have GDAL or QGIS, the output of `gdalinfo yourfile.tif`: size, compression, coordinate system.

Do not send your file or your address: nobody needs them to find the problem.
