import concurrent.futures
import gzip
import json
import math
import urllib.parse
import urllib.request
from collections import defaultdict
from pathlib import Path

ORIGIN = (-73.975, 40.78)
EAST_SCALE = 111320 * math.cos(math.radians(ORIGIN[1]))
NORTH_SCALE = 111044
TILE_SIZE = 2400
PAGE = 8000
ROOT = Path(__file__).resolve().parents[1] / "public"
ROAD_FIELDS = "the_geom,full_street_name,streetwidth,rw_type,number_travel_lanes,bike_lane,trafdir"

def fetch(dataset, **parameters):
    query = urllib.parse.urlencode({f"${key}": val for key, val in parameters.items()})
    url = f"https://data.cityofnewyork.us/resource/{dataset}.json?{query}"
    for attempt in range(3):
        try:
            with urllib.request.urlopen(url, timeout=42) as response:
                return json.load(response)
        except OSError:
            if attempt == 2:
                raise

def xy(point):
    lon, lat = point
    return [round((lon - ORIGIN[0]) * EAST_SCALE, 1), round((ORIGIN[1] - lat) * NORTH_SCALE, 1)]

def ring(coords):
    points = [xy(p) for p in coords]
    return [p for i, p in enumerate(points) if i == 0 or p != points[i - 1]]

def polygons(geometry):
    for polygon in geometry["coordinates"]:
        rings = [ring(coords) for coords in polygon]
        if rings and len(rings[0]) > 3:
            yield [r for r in rings if len(r) > 3]

def paged(pool, dataset, fields, where):
    count = int(fetch(dataset, select="count(*)", where=where)[0]["count"])
    print(dataset, count, where, flush=True)
    return [
        pool.submit(fetch, dataset, select=fields, where=where, order="objectid", limit=PAGE, offset=i)
        for i in range(0, count, PAGE)
    ]

def extract_streets(rows):
    for row in rows:
        if "the_geom" not in row:
            continue
        kind = int(row.get("rw_type", 1))
        name = row.get("full_street_name", "")
        if kind in (4, 6, 7, 8, 14) or any(word in name for word in ("TUNL", "TUNNEL", "UNDERPASS")):
            continue
        lanes = int(row.get("number_travel_lanes", 0))
        width = min(33, max(3, float(row.get("streetwidth") or (34 if kind == 1 else 14)) * 0.3048))
        for line in row["the_geom"]["coordinates"]:
            coords = ring(line)
            if len(coords) > 1:
                yield [name, round(width, 1), kind, lanes, bool(row.get("bike_lane")), coords, row.get("trafdir")]

def extract_buildings(rows):
    for row in rows:
        if "the_geom" in row:
            height = round(max(2.8, float(row.get("height_roof") or 23) * 0.3048), 1)
            for polygon in polygons(row["the_geom"]):
                yield [height, polygon]

def parks():
    rows = fetch("enfh-gkve", select="multipolygon,name311", limit=10000)
    return [[row.get("name311", ""), poly] for row in rows if "multipolygon" in row for poly in polygons(row["multipolygon"])]

def inland_water():
    rows = fetch("pjs3-c3z5", select="the_geom", where="feat_code in (2600,2610) and shape_area > 400", limit=3000)
    return [poly for row in rows if "the_geom" in row for poly in polygons(row["the_geom"])]

def shore():
    return [[row["boroname"], poly] for row in fetch("gthc-hcne", select="boroname,the_geom", limit=10) for poly in polygons(row["the_geom"])]

def cell(x, z):
    return f"{math.floor(x / TILE_SIZE)}_{math.floor(z / TILE_SIZE)}"

def save(path, value):
    temporary = path.with_suffix(".tmp")
    temporary.write_bytes(gzip.compress(json.dumps(value, separators=(",", ":")).encode(), compresslevel=5, mtime=0))
    temporary.replace(path)

def main():
    tiles = defaultdict(lambda: {"streets": [], "buildings": []})
    overview = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=14) as pool:
        base_jobs = {task.__name__: pool.submit(task) for task in (parks, shore, inland_water)}
        road_pages = paged(pool, "inkn-q76z", ROAD_FIELDS, "status='2'")
        building_filter = (
            "bin between 1000000 and 1999999 or "
            "(bin between 2000000 and 5999999 and height_roof >= 18 and shape_area >= 950)"
        )
        building_pages = paged(pool, "5zhs-2jue", "the_geom,height_roof", building_filter)

        def add_road(road):
            *attributes, points, direction = road
            if road[2] != 1 or road[3] >= 2:
                overview.append([points[0], points[-1]])
            # Split a polyline only where successive segments enter another tile.
            group = []
            previous_key = None
            for a, b in zip(points, points[1:]):
                key = cell((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
                if key != previous_key:
                    group = [a, b]
                    tiles[key]["streets"].append([*attributes, group, direction])
                    previous_key = key
                else:
                    group.append(b)

        def add_building(building):
            point = building[1][0][0]
            tiles[cell(*point)]["buildings"].append(building)

        for page in concurrent.futures.as_completed(road_pages):
            for road in extract_streets(page.result()):
                add_road(road)
        print("Roads ready", len(tiles), flush=True)
        for page in concurrent.futures.as_completed(building_pages):
            for building in extract_buildings(page.result()):
                add_building(building)
        print("Buildings ready", sum(len(tile["buildings"]) for tile in tiles.values()), flush=True)
        base = {key: job.result() for key, job in base_jobs.items()}

    tile_dir = ROOT / "districts"
    tile_dir.mkdir(exist_ok=True)
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
        jobs = [pool.submit(save, tile_dir / f"{key}.bin", tile) for key, tile in tiles.items()]
        for job in jobs:
            job.result()
    base.update(tiles=sorted(tiles), tile_size=TILE_SIZE, overview=overview)
    save(ROOT / "metro.bin", base)
    print({key: len(value) for key, value in base.items() if isinstance(value, list)}, flush=True)

if __name__ == "__main__":
    main()
