"""Build LIRR and Metro-North bike trips within the NYC and regional ride map."""
import argparse
from collections import defaultdict
from csv import DictReader
import gzip
from io import TextIOWrapper
import json
import math
from pathlib import Path
from zipfile import ZipFile

from transit_streets import ROOT, clock, nearest_street, project, snap_stops, street_index

# Use the 42nd Street entrance for Metro-North's Grand Central terminal.
# Its GTFS platform centroid is closer to the elevated Park Avenue roadway.
ENTRANCES = {"mnr-1": (-73.9777087, 40.7517166)}


def boundaries(include_region):
    with gzip.open(ROOT / "public/metro.bin", "rt") as file:
        shore = json.load(file)["shore"]
    if include_region:
        with gzip.open(ROOT / "public/regional-map.bin", "rt") as file:
            shore.extend(json.load(file)["shore"])
    result = []
    for borough, polygon in shore:
        xs, zs = zip(*polygon[0])
        result.append((borough, polygon, (min(xs), min(zs), max(xs), max(zs))))
    return result


def borough_at(point, districts):
    x, z = point
    for borough, polygon, (left, top, right, bottom) in districts:
        if not (left <= x <= right and top <= z <= bottom):
            continue
        inside = False
        for ring in polygon:
            for (ax, az), (bx, bz) in zip(ring, ring[1:] + ring[:1]):
                if (az > z) != (bz > z) and x < ax + (z - az) * (bx - ax) / (bz - az):
                    inside = not inside
        if inside:
            return borough
    return None


def xy(row, lon, lat):
    return [round(value, 1) for value in project(row[lon], row[lat])]


def trim(points, start, end):
    result = []
    at = 0
    for a, b in zip(points, points[1:]):
        length = math.dist(a, b)
        if not length:
            continue
        if at + length >= start and at < end:
            if not result:
                t = max(0, (start - at) / length)
                result.append([round(a[i] + (b[i] - a[i]) * t, 1) for i in range(2)])
            t = min(1, (end - at) / length)
            result.append([round(a[i] + (b[i] - a[i]) * t, 1) for i in range(2)])
        at += length
        if at >= end:
            break
    return result


def simplify(points, tolerance=5):
    if len(points) <= 2:
        return points
    a, b = points[0], points[-1]
    dx, dz = b[0] - a[0], b[1] - a[1]
    length = dx * dx + dz * dz
    split, maximum = 0, tolerance
    for i, (x, z) in enumerate(points[1:-1], 1):
        t = max(0, min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / length)) if length else 0
        gap = math.hypot(x - a[0] - t * dx, z - a[1] - t * dz)
        if gap > maximum:
            split, maximum = i, gap
    if split:
        return simplify(points[:split + 1], tolerance)[:-1] + simplify(points[split:], tolerance)
    return [a, b]


def collect(archive, operator, districts, streets):
    def rows(name):
        with TextIOWrapper(archive.open(name + ".txt"), encoding="utf-8-sig") as file:
            yield from DictReader(file)

    stop_data = {}
    for row in rows("stops"):
        if not row.get("stop_url"):
            continue
        position = xy(row, "stop_lon", "stop_lat")
        borough = borough_at(position, districts)
        if not borough:
            continue
        code = operator + "-" + row["stop_id"]
        approach = project(*ENTRANCES[code]) if code in ENTRANCES else position
        street = nearest_street(streets, approach)
        if street is not None and math.dist(street, approach) < 115:
            name = row["stop_name"]
            if name == "Grand Central" and operator == "lirr":
                name = "Grand Central Madison"
            stop_data[code] = [name, borough, street, position, operator]

    routes = {r["route_id"]: [operator, r["route_long_name"], r["route_color"]]
              for r in rows("routes") if r["route_type"] == "2"}
    # Use off-peak timetable patterns. Real-time availability and holidays are outside the simulation.
    trips = {r["trip_id"]: r for r in rows("trips")
             if r["route_id"] in routes
             and r.get("peak_offpeak") == "0"
             and r.get("bikes_allowed") != "2"
             and r.get("shape_id")}
    times = defaultdict(list)
    replacement = set()
    for r in rows("stop_times"):
        trip = r["trip_id"]
        if trip not in trips:
            continue
        if "B" in r.get("note_id", "").split():
            replacement.add(trip)
        stop = operator + "-" + r["stop_id"]
        if stop in stop_data:
            flags = (1 if r.get("pickup_type") != "1" else 0) | (2 if r.get("drop_off_type") != "1" else 0)
            times[trip].append((int(r["stop_sequence"]), stop, clock(r["arrival_time"]), flags))

    shortest = {}
    for trip, calls in times.items():
        if trip in replacement or len(calls) < 2:
            continue
        calls.sort()
        line = trips[trip]["route_id"]
        ids = tuple(row[1] for row in calls)
        flags = tuple(row[3] for row in calls)
        duration = [row[2] - calls[0][2] for row in calls]
        key = line, ids, flags
        if key not in shortest or duration[-1] < shortest[key][0][-1]:
            shortest[key] = duration, trips[trip]

    shape_ids = {trip["shape_id"] for _, trip in shortest.values()}
    shapes = defaultdict(list)
    for row in rows("shapes"):
        if row["shape_id"] in shape_ids:
            shapes[row["shape_id"]].append((int(row["shape_pt_sequence"]), xy(row, "shape_pt_lon", "shape_pt_lat")))
    patterns = []
    clipped = {}
    used = set()
    for (line, stops, flags), (elapsed, trip) in shortest.items():
        shape = [point for _, point in sorted(shapes[trip["shape_id"]])]
        if len(shape) < 2:
            continue
        positions = [stop_data[stop][3] for stop in stops]
        key = operator + ":" + trip["shape_id"] + ":" + stops[0] + ":" + stops[-1]
        if key not in clipped:
            marks = snap_stops(shape, positions)
            clipped[key] = simplify(trim(shape, marks[0], marks[-1]))
        path = clipped[key]
        if len(path) < 2:
            continue
        marks = snap_stops(path, positions)
        if marks[-1] - marks[0] < 50:
            continue
        used.update(stops)
        patterns.append([operator + ":" + line, stops, elapsed, trip["trip_headsign"], key, marks, flags])

    return ({operator + ":" + line: value for line, value in routes.items()},
            {stop: data for stop, data in stop_data.items() if stop in used}, patterns, clipped)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("lirr", type=Path)
    parser.add_argument("mnr", type=Path)
    parser.add_argument("--city-only", action="store_true")
    args = parser.parse_args()
    include_region = not args.city_only
    districts, streets = boundaries(include_region), street_index(include_region)
    lines, stations, patterns, shapes = {}, {}, [], {}
    for operator in ("lirr", "mnr"):
        with ZipFile(getattr(args, operator)) as archive:
            routes, stops, journeys, paths = collect(archive, operator, districts, streets)
        if not journeys:
            raise ValueError(f"No in-map trips from {operator}")
        lines.update(routes)
        stations.update(stops)
        patterns.extend(journeys)
        shapes.update(paths)
    used = {pattern[0] for pattern in patterns}
    data = dict(lines={line: value for line, value in lines.items() if line in used},
                stations=stations, patterns=patterns, shapes=shapes)
    (ROOT / "nyc-commuter-rail.json").write_text(json.dumps(data, separators=(",", ":"), ensure_ascii=False) + "\n")
    print(f"{len(used)} commuter lines, {len(stations)} in-map stations, {len(patterns)} trip patterns")


if __name__ == "__main__":
    main()
