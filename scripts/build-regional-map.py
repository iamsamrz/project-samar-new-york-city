"""Package the Long Island and Hudson Valley riding map from NYS GIS data."""
import argparse
from collections import defaultdict
import gzip
import json
import math
from pathlib import Path
import re
from xml.etree import ElementTree as ET
from zipfile import ZipFile

from shapely import Point, LineString, STRtree, make_valid, union_all
from shapely.geometry import shape
from shapely.ops import transform
from shapely.prepared import prep

from fetch_city_support import city

COUNTIES = {"Nassau", "Suffolk", "Westchester", "Putnam", "Dutchess"}
CITY_COUNTIES = {"Queens", "Bronx", "New York", "Kings", "Richmond"}
TRAIL_NAMES = re.compile(r"bikeway|greenway|rail trail|trailway|walkway over the hudson", re.I)

# Positions are public visitor approaches, so the cycling route ends on the local network.
DESTINATIONS = [
    ("montauk-point", "Montauk Point Lighthouse", "Long Island", -71.85921, 41.07067, "https://montaukhistoricalsociety.org/montauk-point-lighthouse/"),
    ("montauk-kirk", "Kirk Park Beach", "Long Island", -71.94939, 41.03282, ""),
    ("greenport-waterfront", "Greenport Waterfront", "Long Island", -72.36029, 41.10141, "https://villageofgreenport.org/"),
    ("riverhead-downtown", "Downtown Riverhead", "Long Island", -72.66208, 40.91710, ""),
    ("long-beach", "Long Beach Boardwalk · National Boulevard", "Long Island", -73.66690, 40.58426, "https://www.longbeachny.gov/"),
    ("bethpage", "Bethpage State Park · Round Swamp Road", "Long Island", -73.4510, 40.7454, "https://parks.ny.gov/visit/state-parks/bethpage-state-park"),
    ("heckscher", "Heckscher Park", "Long Island", -73.42076, 40.87742, "https://heckscher.org/"),
    ("old-westbury", "Old Westbury Gardens", "Long Island", -73.60261, 40.77339, "https://www.oldwestburygardens.org/"),
    ("poughkeepsie-walkway", "Walkway Over the Hudson · East Entrance", "Hudson Valley", -73.92582, 41.71210, "https://walkway.org/visit/"),
    ("vassar", "Vassar College", "Hudson Valley", -73.89668, 41.68707, "https://www.vassar.edu/"),
    ("dia-beacon", "Dia Beacon", "Hudson Valley", -73.98175, 41.50001, "https://www.diaart.org/visit/visit-our-locations-sites/dia-beacon-beacon-united-states"),
    ("beacon-waterfront", "Beacon Waterfront", "Hudson Valley", -73.98541, 41.50530, ""),
    ("tarrytown-main", "Tarrytown Main Street", "Hudson Valley", -73.86085, 41.07651, "https://www.tarrytownny.gov/"),
    ("croton-point", "Croton Point Park", "Hudson Valley", -73.89015, 41.19130, "https://parks.westchestergov.com/croton-point-park"),
    ("peekskill-waterfront", "Peekskill Waterfront", "Hudson Valley", -73.93056, 41.29130, ""),
    ("vanderbilt", "Vanderbilt Mansion", "Hudson Valley", -73.93987, 41.79457, "https://www.nps.gov/vama/"),
]


def project_shape(geometry):
    return make_valid(transform(
        lambda lon, lat: ((lon - city.ORIGIN[0]) * city.EAST_SCALE,
                          (city.ORIGIN[1] - lat) * city.NORTH_SCALE),
        shape(geometry),
    ))


def polygon_parts(geometry):
    if geometry.is_empty:
        return
    if geometry.geom_type == "Polygon":
        if geometry.area > 80:
            yield geometry
    elif hasattr(geometry, "geoms"):
        for part in geometry.geoms:
            yield from polygon_parts(part)


def display_polygons(geometry, simplify):
    for poly in polygon_parts(geometry.simplify(simplify, preserve_topology=True)):
        yield [[[round(x, 1), round(z, 1)] for x, z in ring.coords]
               for ring in [poly.exterior, *poly.interiors]]


def road_features(cache):
    seen = set()
    for path in sorted(cache.glob("*.json.gz")):
        if not path.name.split("-", 1)[0] in COUNTIES:
            continue
        with gzip.open(path) as file:
            rows = json.load(file)
        for row in rows:
            attrs = row["attributes"]
            object_id = attrs["OBJECTID"]
            if object_id in seen:
                continue
            seen.add(object_id)
            yield attrs, row.get("geometry", {}).get("paths", ())


def road_type(attrs):
    name = attrs.get("CompleteStreetName") or "Local road"
    name = name.strip() or "Local road"
    code = attrs["FCC"]
    speed = attrs.get("SPEED") or 25
    if speed >= 60 or attrs.get("ACC") == "1":
        return
    jurisdiction = str(attrs.get("JURISDICTION") or "").upper()
    if re.search(r"\b(private|expressway|thruway|interstate)\b", name, re.I) or "PRIVATE" in jurisdiction:
        return
    if code.startswith("A2") and "parkway" in name.lower():
        return
    if code == "A76":
        if not TRAIL_NAMES.search(name):
            return
        return [name, 3.6, 13, 0, True], (1, 1)
    lanes = 2 if speed >= 30 or code.startswith(("A2", "A3")) else 1
    direction = attrs.get("OneWay")
    types = (0, -1) if direction == "FT" else (-1, 0) if direction == "TF" else (0, 0)
    width = 10.8 if lanes == 2 else 7.2
    return [name, width, 1, lanes, False], types


def segments(path, step=34):
    for a, b in zip(path, path[1:]):
        length = math.dist(a, b)
        if length < .18:
            continue
        parts = math.ceil(length / step)
        previous = a
        for i in range(1, parts + 1):
            following = b if i == parts else [round(a[j] + (b[j] - a[j]) * i / parts, 1) for j in range(2)]
            yield previous, following
            previous = following


def cell_index(points, width=24, select=lambda p: True):
    cells = defaultdict(list)
    for index, pair in enumerate(points):
        if select(pair):
            cells[(math.floor(pair[0] / width), math.floor(pair[1] / width))].append(index)
    return cells


def nearest(cells, points, point, radius, width=24):
    x, z = point
    hits = (i for a in range(math.floor((x - radius) / width), math.floor((x + radius) / width) + 1)
              for b in range(math.floor((z - radius) / width), math.floor((z + radius) / width) + 1)
              for i in cells.get((a, b), ()))
    best = min(hits, key=lambda i: math.dist(point, points[i]), default=None)
    return best if best is not None and math.dist(point, points[best]) <= radius else None


class Network:
    def __init__(self):
        self.points = []
        self.grades = []
        self.links = []
        self.names = []
        self.ids = {}
        self.name_ids = {}
        self.degree = defaultdict(int)

    def node(self, pair, grade):
        key = (*pair, grade)
        if key not in self.ids:
            self.ids[key] = len(self.points)
            self.points.append(pair)
            self.grades.append(grade)
        return self.ids[key]

    def name_id(self, name):
        if name not in self.name_ids:
            self.name_ids[name] = len(self.names)
            self.names.append(name)
        return self.name_ids[name]

    def add(self, a, b, name, types, ga=0, gb=0):
        u, v = self.node(a, ga), self.node(b, gb)
        if u == v or math.dist(a, b) < .15:
            return
        self.edge(u, v, name, types)

    def edge(self, u, v, name, types):
        if u != v:
            self.degree[u] += 1
            self.degree[v] += 1
            self.links.append([u, v, self.name_id(name), *types])


def add_empire_trail(path, network, display, alignments, mask):
    tree = STRtree(alignments)
    road_points = network.points[:]
    road_cells = cell_index(road_points, select=lambda point: point[0] < 46000 and point[1] < -8500)
    with ZipFile(path) as archive:
        name = next(n for n in archive.namelist() if n.endswith(".gpx") and not n.startswith("__"))
        root = ET.fromstring(archive.read(name))
    route_name = "Empire State Trail"
    coverage = prep(mask.buffer(18))
    for track_segment in root.findall(".//{*}trkseg"):
        points = [city.xy((float(p.attrib["lon"]), float(p.attrib["lat"]))) for p in track_segment.findall("{*}trkpt")]
        paths = []
        run = []
        for a, b in segments(points, 18):
            middle = Point((a[0]+b[0])/2, (a[1]+b[1])/2)
            if middle.x > 46500 or middle.y > -12000 or not coverage.covers(middle):
                if run:
                    paths.append(run)
                    run = []
                continue
            adjacent = alignments[tree.nearest(middle)]
            if adjacent.distance(middle) <= 10:
                if run:
                    paths.append(run)
                    run = []
                continue
            if run and run[-1] == a:
                run.append(b)
            elif not run:
                run = [a, b]
            else:
                paths.append(run)
                run = [a, b]
        if run:
            paths.append(run)
        for points in paths:
            if sum(math.dist(a,b) for a,b in zip(points, points[1:])) < 10:
                continue
            display([route_name, 3.5, 13, 0, True], points)
            for a, b in zip(points, points[1:]):
                network.add(a, b, route_name, (1, 1))
            for point in (points[0], points[-1]):
                match = nearest(road_cells, road_points, point, 24)
                if match is None:
                    continue
                end = road_points[match]
                network.edge(network.node(point, 0), match, route_name, (4, 4))
                if math.dist(point, end) > .2:
                    display([route_name, 3.2, 13, 0, True], [point, end])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", type=Path, required=True)
    parser.add_argument("--landmarks-only", action="store_true")
    args = parser.parse_args()
    destinations = [dict(id=id,name=name,borough=area,position=city.xy((lon,lat)),featured=True,regional=True,report=report)
                    for id,name,area,lon,lat,report in DESTINATIONS]
    map_path = city.ROOT/"regional-map.bin"
    if args.landmarks_only:
        with gzip.open(map_path) as file:
            map_data = json.load(file)
        map_data["landmarks"] = destinations
        city.save(map_path, map_data)
        return
    cache = args.cache
    shore = json.loads((cache/"shore.geojson").read_text())["features"]
    land = {f["properties"]["NAME"]: project_shape(f["geometry"]) for f in shore}
    missing = COUNTIES - land.keys()
    if missing:
        raise ValueError(f"Missing shore polygons: {sorted(missing)}")
    coverage = union_all([land[name] for name in COUNTIES])
    roads = defaultdict(list)
    overview, alignments = [], []
    network = Network()

    def display(attributes, path):
        last = None
        for a, b in zip(path, path[1:]):
            key = city.cell((a[0] + b[0])/2, (a[1] + b[1])/2)
            if key != last:
                chain = [a, b]
                roads[key].append([*attributes, chain])
                last = key
            else:
                chain.append(b)

    for attrs, paths in road_features(cache):
        attributes = road_type(attrs)
        if not attributes:
            continue
        if {attrs.get("LeftCountyName"), attrs.get("RightCountyName")} <= CITY_COUNTIES:
            continue
        style, directions = attributes
        for coords in paths:
            points = city.ring(coords)
            if len(points) < 2:
                continue
            display(style, points)
            cut = list(segments(points))
            for i, (a, b) in enumerate(cut):
                start = attrs.get("FromZlev") if i == 0 else 0
                end = attrs.get("ToZlev") if i == len(cut) - 1 else 0
                network.add(a, b, style[0], directions, start or 0, end or 0)
            if style[2] == 13 or attrs["FCC"].startswith(("A2", "A3")):
                overview.extend((points[j], points[min(j+3,len(points)-1)]) for j in range(0,len(points)-1,3))
            if min(point[1] for point in points) < -11500 and points[0][0] < 47000:
                alignments.append(LineString(points))
    if (cache/"empire.zip").exists():
        add_empire_trail(cache/"empire.zip", network, display, alignments, coverage)

    with gzip.open(city.ROOT/"bike-network.bin") as file:
        base = json.load(file)
    city_points = base["points"]
    city_cells = cell_index(city_points, select=lambda point: point[0] > 10000 or point[1] < -9400)
    joins = []
    for i, (x,z) in enumerate(network.points):
        if network.degree[i] != 1 or network.grades[i] or not (-17500 < z < 27500 and -2000 < x < 24500):
            continue
        point = network.points[i]
        match = nearest(city_cells, city_points, point, 12)
        if match is None:
            continue
        joins.append([i, match])
        if math.dist(point, city_points[match]) > .15:
            display(["Street connection", 5, 13, 0, False], [point, city_points[match]])
    regional = city.ROOT/"regional"
    regional.mkdir(exist_ok=True)
    for key, streets in roads.items():
        city.save(regional/f"{key}.bin", streets)
    city.save(city.ROOT/"regional-network.bin", {
        "points":network.points, "edges":network.links, "names":network.names, "joins":joins, "baseCount":len(city_points),
    })
    parks = []
    if (cache/"parks.geojson").exists():
        for feature in json.loads((cache/"parks.geojson").read_text()).get("features", []):
            name = feature["properties"].get("Name") or "Park"
            park = project_shape(feature["geometry"]).intersection(coverage)
            parks.extend([name, poly] for poly in display_polygons(park, 5))
    city.save(map_path, dict(
        tiles=sorted(roads), shore=[[name,p] for name,poly in land.items() for p in display_polygons(poly,8)],
        parks=parks, inland_water=[], overview=overview, landmarks=destinations,
    ))
    print(len(roads),"tiles,",len(network.points),"nodes,",len(network.links),"edges,",len(joins),"city connections",flush=True)


if __name__ == "__main__":
    main()
