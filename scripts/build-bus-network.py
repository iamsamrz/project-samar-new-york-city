"""Build the bike-rack bus network from the official MTA static GTFS archives."""
import argparse
from collections import defaultdict
from csv import DictReader
from io import TextIOWrapper
import json
import math
from pathlib import Path
from zipfile import ZipFile

from transit_streets import ROOT, clock, nearest_street, project, street_index, snap_stops

# MTA's bike guide names these seven routes as equipped with bike racks.
FEEDS = {
    "m": {"M60+"},
    "q": {"Q44+"},
    "si": {"S53", "S79+", "S93"},
    "busco": {"Q50", "BX23"},
}


def xy(row, lon, lat):
    return [round(value, 1) for value in project(row[lon], row[lat])]


def collect(file, wanted, cells):
    def rows(name):
        with TextIOWrapper(file.open(name + ".txt"), encoding="utf-8-sig") as source:
            yield from DictReader(source)

    routes = {r["route_id"]: [r["route_short_name"], r["route_long_name"]]
              for r in rows("routes") if r["route_id"] in wanted}
    trips = {r["trip_id"]: r for r in rows("trips") if r["route_id"] in wanted}
    stop_times = defaultdict(list)
    for row in rows("stop_times"):
        if row["trip_id"] in trips:
            stop_times[row["trip_id"]].append(row)
    used_stops = {row["stop_id"] for trip in stop_times.values() for row in trip}
    stops = {}
    for row in rows("stops"):
        if row["stop_id"] in used_stops:
            position = xy(row, "stop_lon", "stop_lat")
            street = nearest_street(cells, position)
            if street is not None and math.dist(street, position) <= 100:
                stops["bus-" + row["stop_id"]] = [row["stop_name"].title().replace("/", " / "), street, position]

    shape_ids = {trip["shape_id"] for trip in trips.values()}
    shapes = defaultdict(list)
    for row in rows("shapes"):
        if row["shape_id"] in shape_ids:
            shapes[row["shape_id"]].append((int(row["shape_pt_sequence"]), xy(row, "shape_pt_lon", "shape_pt_lat")))
    patterns = {}
    for trip_id, times in stop_times.items():
        meta = trips[trip_id]
        times.sort(key=lambda row: int(row["stop_sequence"]))
        calling = ["bus-" + row["stop_id"] for row in times]
        allowed = tuple((1 if row.get("pickup_type") != "1" else 0) | (2 if row.get("drop_off_type") != "1" else 0) for row in times)
        elapsed = [clock(row["arrival_time"]) for row in times]
        relative = [value - elapsed[0] for value in elapsed]
        key = (meta["route_id"], tuple(calling), allowed)
        if key not in patterns or relative[-1] < patterns[key][0][-1]:
            patterns[key] = relative, meta

    result = []
    for (route, calling, allowed), (times, meta) in patterns.items():
        shape = [point for _, point in sorted(shapes[meta["shape_id"]])]
        if len(shape) < 2:
            continue
        # Keep the real path between stops even when a curb has no bike-map approach.
        usable = [(stop, at, flags) for stop, at, flags in zip(calling, times, allowed) if stop in stops]
        if len(usable) < 2:
            continue
        ids, times, flags = zip(*usable)
        marks = snap_stops(shape, [stops[stop][2] for stop in ids])
        result.append([route, ids, times, meta["trip_headsign"].title(), shape, marks, flags])
    return routes, stops, result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path, help="Directory with m.zip, q.zip, si.zip and busco.zip from MTA")
    args = parser.parse_args()
    cells = street_index()
    routes, stops, patterns = {}, {}, []
    for name, allowed in FEEDS.items():
        with ZipFile(args.directory / (name + ".zip")) as file:
            lines, places, journeys = collect(file, allowed, cells)
            if set(lines) != allowed or {p[0] for p in journeys} != allowed:
                raise ValueError(f"Missing rack-equipped route in {name} feed")
            routes.update(lines)
            stops.update(places)
            patterns.extend(journeys)
    (ROOT / "nyc-buses.json").write_text(json.dumps(dict(routes=routes, stops=stops, patterns=patterns),
                                                     separators=(",", ":"), ensure_ascii=False) + "\n")
    print(f"{len(routes)} bike-rack routes, {len(stops)} stops, {len(patterns)} bus patterns")


if __name__ == "__main__":
    main()
