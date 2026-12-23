"""Compile MTA static subway GTFS and entrance coordinates for the riding map."""
import argparse
from collections import defaultdict
from csv import DictReader
from io import TextIOWrapper
import json
import math
from pathlib import Path
from zipfile import ZipFile

from transit_streets import ROOT, clock, nearest_street, project, street_index

BOROUGHS = {"M": "Manhattan", "B": "Brooklyn", "Q": "Queens", "Bx": "The Bronx", "SI": "Staten Island"}


def build(zip_file, entrances, complexes):
    def rows(name):
        with TextIOWrapper(zip_file.open(name + ".txt"), encoding="utf-8-sig") as file:
            yield from DictReader(file)

    lines = {
        r["route_id"]: [r["route_short_name"], r["route_long_name"], r["route_color"]]
        for r in rows("routes") if r["route_type"] == "1" or r["route_id"] == "SI"
    }
    base = {r["stop_id"]: r for r in rows("stops") if r["location_type"] == "1"}
    complex_info = {"rail-" + row["complex_id"]: row for row in complexes}
    parent = {code.strip(): key for key, row in complex_info.items()
              for code in row.get("gtfs_stop_ids", "").split(";") if code.strip() in base}
    groups = defaultdict(list)
    entries = defaultdict(list)
    for r in entrances:
        code = r.get("gtfs_stop_id")
        if code not in base or not r.get("complex_id"):
            continue
        key = parent.setdefault(code, "rail-" + r["complex_id"])
        if r.get("entry_allowed") == "YES" and r.get("exit_allowed") == "YES":
            lat, lon = r.get("entrance_latitude"), r.get("entrance_longitude")
            if lat and lon:
                entries[key].append((project(lon, lat), r))

    for code, station in base.items():
        key = parent.setdefault(code, "rail-stop-" + code)
        groups[key].append(station)

    cells = street_index()
    stations = {}
    for key, platforms in groups.items():
        centers = [project(p["stop_lon"], p["stop_lat"]) for p in platforms]
        center = [sum(p[i] for p in centers) / len(centers) for i in range(2)]
        candidates = []
        for entrance, row in entries.get(key, ()) or [(center, complex_info.get(key, {}))]:
            street = nearest_street(cells, entrance)
            if street is not None:
                score = math.dist(street, entrance) + math.dist(center, entrance) * 0.22
                candidates.append((score, street, row))
        if not candidates:
            continue
        _, street, row = min(candidates, key=lambda c: c[0])
        name = row.get("stop_name", platforms[0]["stop_name"])
        borough = BOROUGHS.get(row.get("borough"), "Staten Island" if platforms[0]["stop_id"].startswith("S") else "")
        stations[key] = [name, borough, street, [round(p, 1) for p in center]]

    trip_data = {r["trip_id"]: (r["route_id"], r["trip_headsign"]) for r in rows("trips") if r["route_id"] in lines}
    schedules = defaultdict(list)
    for r in rows("stop_times"):
        if r["trip_id"] in trip_data:
            station = parent.get(r["stop_id"][:-1], parent.get(r["stop_id"]))
            if station in stations:
                schedules[r["trip_id"]].append((int(r["stop_sequence"]), station, clock(r["arrival_time"])))

    patterns = {}
    for trip, stops in schedules.items():
        route, headsign = trip_data[trip]
        stops.sort()
        unique = [(s, t) for i, (_, s, t) in enumerate(stops) if i == 0 or stops[i - 1][1] != s]
        if len(unique) < 2:
            continue
        ids = tuple(s for s, _ in unique)
        start = unique[0][1]
        times = [max(0, t - start) for _, t in unique]
        key = (route, ids)
        if key not in patterns or times[-1] < patterns[key][2][-1]:
            patterns[key] = [route, ids, times, headsign]

    active = {s for p in patterns.values() for s in p[1]}
    return dict(lines=lines, stations={s: data for s, data in stations.items() if s in active},
                patterns=list(patterns.values()))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("gtfs", type=Path)
    parser.add_argument("entrances", type=Path)
    parser.add_argument("complexes", type=Path)
    args = parser.parse_args()
    with ZipFile(args.gtfs) as file:
        data = build(file, json.loads(args.entrances.read_text()), json.loads(args.complexes.read_text()))
    (ROOT / "nyc-subway.json").write_text(json.dumps(data, separators=(",", ":"), ensure_ascii=False) + "\n")
    print(f"{len(data['lines'])} train services, {len(data['stations'])} station complexes, {len(data['patterns'])} train patterns")


if __name__ == "__main__":
    main()
