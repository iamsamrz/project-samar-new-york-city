"""Build the in-game NYC Ferry network from the operator's static GTFS ZIP."""
import argparse
from collections import defaultdict
from csv import DictReader
from io import TextIOWrapper
import json
import math
from pathlib import Path
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
# Mapped street approaches for the boarding walk. Dock positions come from GTFS.
APPROACHES = {
    4: ("Queens", [1213.1, 4275.7]),
    8: ("Brooklyn", [506.6, 7941.7]),
    11: ("Brooklyn", [-2258.6, 9751.4]),
    17: ("Manhattan", [314.8, 3992.6]),
    18: ("Brooklyn", [1136.3, 5364.2]),
    19: ("Brooklyn", [934.1, 6679.6]),
    20: ("Brooklyn", [-1730.5, 8564.5]),
    23: ("Brooklyn", [-5184.9, 15655]),
    24: ("Brooklyn", [-3259, 11030.9]),
    25: ("Manhattan", [1884.6, 2549]),
    65: ("Manhattan", [-3183.6, 9852.4]),
    87: ("Manhattan", [-2674.1, 8480.7]),
    88: ("Queens", [12142.7, 21766]),
    89: ("Queens", [3316.3, 884.7]),
    90: ("Queens", [1534.4, 3512]),
    112: ("The Bronx", [10662.1, -2840.9]),
    113: ("Manhattan", [2735.3, 286.5]),
    114: ("Manhattan", [101, 5357.4]),
    115: ("Manhattan", [-383.9, 7669.9]),
    118: ("Brooklyn", [-4178.6, 14955.6]),
    120: ("Brooklyn", [-7.7, 8728.7]),
    136: ("Manhattan", [-3569.3, 7224.7]),
    137: ("Staten Island", [-8458.7, 14922.3]),
    138: ("Manhattan", [-2367.5, 2226.8]),
    141: ("The Bronx", [11628.2, -2901.7]),
}
FULL_NAMES = {
    11: "Atlantic Avenue / Pier 6", 20: "DUMBO / Fulton Ferry",
    24: "Red Hook / Atlantic Basin", 65: "Governors Island / Pier 101",
    87: "Wall Street / Pier 11", 113: "East 90th Street",
    118: "Sunset Park / Brooklyn Army Terminal", 136: "Battery Park City / Vesey Street",
    137: "St. George / NYC Ferry", 138: "Midtown West / Pier 79",
    141: "Ferry Point Park / Throgs Neck",
}


def project(lon, lat):
    return [round((float(lon) + 73.975) * 111320 * math.cos(math.radians(40.78)), 1),
            round((40.78 - float(lat)) * 111044, 1)]


def collect(file):
    def rows(name):
        with TextIOWrapper(file.open(name + ".txt"), encoding="utf-8-sig") as table:
            yield from DictReader(table)

    routes = {r["route_id"]: r["route_long_name"] for r in rows("routes") if r["route_type"] == "4"}
    stops = {}
    for r in rows("stops"):
        stop_id = int(r["stop_id"])
        if stop_id in APPROACHES:
            borough, street = APPROACHES[stop_id]
            name = FULL_NAMES.get(stop_id, r["stop_name"])
            stops[stop_id] = dict(name=name, borough=borough, street=street,
                                  dock=project(r["stop_lon"], r["stop_lat"]))
    shapes = defaultdict(list)
    for r in rows("shapes"):
        shapes[r["shape_id"]].append((int(r["shape_pt_sequence"]), project(r["shape_pt_lon"], r["shape_pt_lat"])))
    stop_times = defaultdict(list)
    for r in rows("stop_times"):
        stop_times[r["trip_id"]].append((int(r["stop_sequence"]), int(r["stop_id"])))

    patterns = {}
    for r in rows("trips"):
        route = r["route_id"]
        if route not in routes:
            continue
        sequence = tuple(stop_id for _, stop_id in sorted(stop_times[r["trip_id"]]))
        missing = set(sequence).difference(stops)
        if missing:
            raise ValueError(f"Add street approaches for new ferry landings: {missing}")
        shape = [point for _, point in sorted(shapes[r["shape_id"]])]
        if shape:
            patterns[(route, sequence)] = [route, sequence, shape]

    # The seasonal Pier 11 shuttle is published separately from the winter GTFS.
    # Keep its short crossing east of the Governors Island shoreline.
    routes["GOV"] = "Governors Island Shuttle"
    shuttle = [stops[87]["dock"], project(-74.0077, 40.6987), project(-74.0110, 40.6942), stops[65]["dock"]]
    patterns[("GOV", (87, 65))] = ["GOV", [87, 65], shuttle]
    patterns[("GOV", (65, 87))] = ["GOV", [65, 87], shuttle[::-1]]
    return dict(routes=routes, stops=stops, patterns=list(patterns.values()))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("gtfs", type=Path)
    args = parser.parse_args()
    with ZipFile(args.gtfs) as file:
        data = collect(file)
    path = ROOT / "nyc-ferries.json"
    path.write_text(json.dumps(data, separators=(",", ":")) + "\n")
    print(f"{len(data['routes'])} NYC Ferry lines, {len(data['stops'])} landings, {len(data['patterns'])} sailing patterns")


if __name__ == "__main__":
    main()
