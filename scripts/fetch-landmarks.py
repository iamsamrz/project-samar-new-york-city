"""Build the landmark catalog and extract selected meshes from the NYC CityGML archive."""
import argparse
from collections import defaultdict
from concurrent.futures import ProcessPoolExecutor
import gzip
import json
from pathlib import Path
import re
import subprocess
from urllib.parse import urlencode
from zipfile import ZipFile

from lxml import etree
from pyproj import Transformer

from fetch_city_support import city
from skyline_towers import add_skyline, HUDSON_YARDS, ROCKEFELLER_PLAZA, WORLD_TRADE_CENTER

FEATURED = {
    "LP-02000": ("Empire State Building", [1015862]),
    "LP-00992": ("Chrysler Building", [1036156]),
    "LP-00219": ("Flatiron Building", [1016278]),
    "LP-00266": ("Grand Central Terminal", [1035381]),
    "LP-01273": ("Woolworth Building", [1087167]),
    "LP-00931": ("Statue of Liberty", [1000002]),
    "LP-00147": ("Brooklyn Borough Hall", [3000256]),
    "LP-00155": ("Brooklyn Museum", [3029667]),
    "LP-00971": ("Williamsburgh Savings Bank Tower", [3059183]),
    "LP-02408": ("Coney Island Shore Theater", [3189607]),
    "LP-01076": ("Bronx Borough Courthouse", [2001204]),
    "LP-00127": ("Van Cortlandt House", [2114843]),
    "LP-00125E": ("Bartow-Pell Mansion", [2097423]),
    "LP-00110": ("Edgar Allan Poe Cottage", []),
    "LP-01915": ("TWA Flight Center", [4596981]),
    "LP-00139": ("Flushing Town Hall", [4112147]),
    "LP-01925": ("Unisphere", []),
    "LP-02196": ("Astoria Park Pool", [4532000, 4532001, 4532002, 4441109]),
    "LP-01207": ("Staten Island Borough Hall", [5000063]),
    "LP-00024": ("Snug Harbor Cultural Center", [5113027, 5113028, 5113029, 5113030, 5113031]),
    "LP-00397-D": ("Historic Richmond Town", [5121947]),
    "LP-00361": ("New Dorp Light", [5023309]),
}
NAMES = {"MN": "Manhattan", "BK": "Brooklyn", "BX": "The Bronx", "QN": "Queens", "SI": "Staten Island"}
BIN = re.compile(rb'name="BIN"\s*>\s*<gen:value>(\d+)')
GML = "http://www.opengis.net/gml"
BLDG = "http://www.opengis.net/citygml/building/2.0"
NS = f'xmlns:gml="{GML}" xmlns:bldg="{BLDG}" xmlns:gen="http://www.opengis.net/citygml/generics/2.0" xmlns:xlink="http://www.w3.org/1999/xlink"'
# Surveyed neighbors near the Flatiron and the Midtown and Lower Manhattan
# viewpoints, selected where the current footprint heights match the survey.
CONTEXT_BUILDINGS = {
    1000058, 1000059, 1001228, 1012834, 1012843, 1015602, 1015805, 1015937,
    1016226, 1016304, 1016741, 1016749, 1022706, 1034510, 1077284, 1077287,
    1083861, 1084660, 1086510, 1087239, 1087290, 1087309, 1088120, 1088724,
    1089395,
}
TARGETS = {bid for _, ids in FEATURED.values() for bid in ids} | {
    ROCKEFELLER_PLAZA, WORLD_TRADE_CENTER,
} | CONTEXT_BUILDINGS

def city_gml_members(file):
    carry = file.read(2 * 1024 * 1024)
    close = b"</core:cityObjectMember>" if b"<core:cityObjectMember" in carry else b"</cityObjectMember>"
    while carry:
        pieces = carry.split(close)
        tail = pieces.pop()
        yield from pieces
        chunk = file.read(2 * 1024 * 1024)
        if not chunk:
            break
        carry = tail + chunk

def model(building, transform):
    parts = []
    ground = []
    heights = []
    for tag, kind in (("RoofSurface", 1), ("WallSurface", 0), ("GroundSurface", 2)):
        for surface in building.iterfind(f".//{{{BLDG}}}{tag}"):
            for polygon in surface.iterfind(f".//{{{GML}}}Polygon"):
                rings = []
                for coords in polygon.iterfind(f".//{{{GML}}}posList"):
                    if not coords.text:
                        continue
                    values = [float(v) for v in coords.text.split()]
                    lon, lat = transform.transform(values[0::3], values[1::3])
                    ring = [[*city.xy((a, b)), round(c * 0.3048006096, 2)] for a, b, c in zip(lon, lat, values[2::3])]
                    if len(ring) >= 4:
                        rings.append(ring[:-1] if ring[0] == ring[-1] else ring)
                if rings:
                    heights.extend(pt[2] for ring in rings for pt in ring)
                    if kind == 2:
                        ground.extend(pt[2] for ring in rings for pt in ring)
                    else:
                        parts.append([kind, rings])
    if not heights or not parts:
        return None
    datum = min(ground or heights)
    for _, rings in parts:
        for ring in rings:
            for pt in ring:
                pt[2] = round(pt[2] - datum, 2)
    return parts

def read_model_file(args):
    archive, member = args
    results = []
    transform = Transformer.from_crs(2263, 4326, always_xy=True)
    with ZipFile(archive) as zipped, zipped.open(member) as file:
        for part in city_gml_members(file):
            start = part.find(b"<bldg:Building")
            if start < 0:
                continue
            match = BIN.search(part, start, start + 700)
            if not match or int(match[1]) not in TARGETS:
                continue
            bid = int(match[1])
            end = part.rfind(b"</bldg:Building>")
            if end < 0:
                continue
            root = etree.fromstring(f"<root {NS}>".encode() + part[start:end + len(b"</bldg:Building>")] + b"</root>")
            mesh = model(root[0], transform)
            if mesh:
                results.append([bid, mesh])
    print(Path(member).name, len(results), flush=True)
    return results

def catalog():
    query = urlencode({
        "$select": "lpc_name,borough,lpc_lpnumb,latitude,longitude,url_report,shape_area",
        "$where": "lpc_sitest='Designated' and latitude is not null and longitude is not null",
        "$order": "lpc_lpnumb,shape_area desc",
        "$limit": 10000,
    })
    url = "https://data.cityofnewyork.us/resource/buis-pvji.json?" + query
    rows = json.loads(subprocess.check_output(["curl", "-fsSL", "--max-time", "30", url]))
    results = {}
    for row in rows:
        key = row["lpc_lpnumb"]
        if key in results or row.get("borough") not in NAMES or not row.get("lpc_name"):
            continue
        name, bins = FEATURED.get(key, (row["lpc_name"], []))
        results[key] = {
            "id": key, "name": name, "borough": NAMES[row["borough"]],
            "position": city.xy((float(row["longitude"]), float(row["latitude"]))),
            "featured": key in FEATURED,
            "buildings": bins,
        }
        if "url_report" in row and row["url_report"].startswith(("http://s-media.nyc.gov/", "https://s-media.nyc.gov/")):
            results[key]["report"] = row["url_report"].replace("http:", "https:", 1)
    return list(results.values())

def adjust_model_sites(entries, models):
    for item in entries:
        points = [
            point
            for bid in item["buildings"]
            for _, rings in models.get(bid, [])
            for ring in rings
            for point in ring
        ]
        item["model"] = bool(points)
        if not points:
            continue
        item["position"] = [
            round((min(point[axis] for point in points) + max(point[axis] for point in points)) / 2, 1)
            for axis in (0, 1)
        ]
        item["height"] = round(max(point[2] for point in points) + (46.93 if item["id"] == "LP-00931" else 0), 1)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("--workers", type=int, default=8)
    args = parser.parse_args()
    entries = catalog()
    with ZipFile(args.archive) as zipped:
        members = [name for name in zipped.namelist() if name.endswith(".gml")]
    models = defaultdict(list)
    with ProcessPoolExecutor(max_workers=args.workers) as pool:
        for batch in pool.map(read_model_file, [(args.archive, name) for name in members]):
            for bid, model in batch:
                models[bid].extend(model)
    with gzip.open(city.ROOT / "buildings" / "-1_1.bin", "rt") as file:
        podium = next(polygon for _, polygon, bin in json.load(file) if bin == HUDSON_YARDS)
    add_skyline(entries, models, podium)
    adjust_model_sites(entries, models)
    city.save(city.ROOT / "landmarks.bin", entries)
    city.save(city.ROOT / "models.bin", dict(models))
    print("Catalog", len(entries), "survey models", len(models), flush=True)
    print("Featured without surveys:", [i["name"] for i in entries if i["featured"] and not i["model"]], flush=True)

if __name__ == "__main__":
    main()
