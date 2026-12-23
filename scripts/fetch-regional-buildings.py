"""Tile NYS building footprints around regional rail hubs and destinations."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from collections import defaultdict
import gzip
import json
import math
from pathlib import Path
import time
import urllib.parse
import urllib.request

from fetch_city_support import city

SERVICE = "https://nysgeohub.ny.gov/arcgis/rest/services/Basemap/NYS_Building_Footprints/FeatureServer/1/query"
HUBS = {"Poughkeepsie", "Beacon", "Tarrytown", "Peekskill", "Croton-Harmon", "Yonkers", "White Plains",
        "Brewster", "Cold Spring", "Montauk", "Greenport", "Riverhead", "Huntington", "Babylon",
        "Port Jefferson", "Long Beach", "Farmingdale", "Ronkonkoma", "Patchogue", "Southampton",
        "East Hampton", "Hicksville", "Oyster Bay", "Freeport", "Port Washington"}


def load(path):
    with gzip.open(path) as file:
        return json.load(file)


def query(parameters):
    url = SERVICE + "?" + urllib.parse.urlencode(parameters)
    for attempt in range(4):
        try:
            with urllib.request.urlopen(url, timeout=42) as response:
                data = json.load(response)
            if "error" in data:
                raise ValueError(data["error"])
            return data
        except (OSError, ValueError):
            if attempt == 3:
                raise
            time.sleep(attempt + 1)


def fetch(center, cache):
    x, z = center
    file = cache / f"footprints-{round(x)}-{round(z)}.bin"
    if file.exists():
        return load(file)
    left = city.ORIGIN[0] + (x - 1150) / city.EAST_SCALE
    right = city.ORIGIN[0] + (x + 1150) / city.EAST_SCALE
    bottom = city.ORIGIN[1] - (z + 1150) / city.NORTH_SCALE
    top = city.ORIGIN[1] - (z - 1150) / city.NORTH_SCALE
    parameters = dict(where="1=1", outFields="OBJECTID", f="geojson", outSR=4326, inSR=4326,
                      geometry=",".join(f"{v:.7f}" for v in (left, bottom, right, top)),
                      geometryType="esriGeometryEnvelope", orderByFields="OBJECTID",
                      geometryPrecision=6, resultRecordCount=1800)
    features = []
    for page in range(15):
        result = query(parameters | {"resultOffset": page * 1800})
        records = result["features"]
        features.extend(records)
        if len(records) < 1800 and not result.get("exceededTransferLimit"):
            break
    city.save(file, features)
    return features


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", type=Path, required=True)
    args = parser.parse_args()
    args.cache.mkdir(parents=True, exist_ok=True)
    map_file = city.ROOT / "regional-map.bin"
    region = load(map_file)
    rail = json.loads((city.ROOT.parent / "nyc-commuter-rail.json").read_text())
    centers = [stop[2] for stop in rail["stations"].values() if stop[0] in HUBS]
    centers.extend(place["position"] for place in region["landmarks"])
    tiles = defaultdict(list)
    seen = set()
    with ThreadPoolExecutor(max_workers=10) as pool:
        for rows in pool.map(lambda p: fetch(p, args.cache), centers):
            for row in rows:
                identifier = row.get("id") or row["properties"]["OBJECTID"]
                if identifier in seen or not row["geometry"]:
                    continue
                seen.add(identifier)
                geometry = row["geometry"]
                if geometry["type"] == "Polygon":
                    geometry = {"coordinates": [geometry["coordinates"]]}
                for polygon in city.polygons(geometry):
                    ring = polygon[0]
                    area = abs(sum(a[0]*b[1] - b[0]*a[1] for a,b in zip(ring, ring[1:]))) * .5
                    if area < 18:
                        continue
                    height = round(min(15, 3.5 + math.sqrt(area) * .19), 1)
                    tiles[city.cell(*ring[0])].append([height, polygon])
    destination = city.ROOT / "regional-buildings"
    destination.mkdir(exist_ok=True)
    for tile, records in tiles.items():
        city.save(destination / (tile + ".bin"), records)
    city.save(map_file, region | {"buildings": sorted(tiles)})
    print(sum(map(len, tiles.values())), "buildings across", len(tiles), "tiles", flush=True)


if __name__ == "__main__":
    main()
