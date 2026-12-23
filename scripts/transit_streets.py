"""Shared map projection and street approaches for transit feeds."""
from collections import defaultdict
import gzip
import json
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CELL = 50


def project(lon, lat):
    return [(float(lon) + 73.975) * 111320 * math.cos(math.radians(40.78)),
            (40.78 - float(lat)) * 111044]


def clock(value):
    hours, minutes, seconds = map(int, value.split(":"))
    return hours * 3600 + minutes * 60 + seconds


def add_streets(cells, filename):
    with gzip.open(ROOT / "public" / filename, "rt") as file:
        network = json.load(file)
    incoming, outgoing = set(), set()
    for a, b, _, forward, reverse in network["edges"]:
        if forward >= 0:
            outgoing.add(a)
            incoming.add(b)
        if reverse >= 0:
            outgoing.add(b)
            incoming.add(a)
    for i in incoming & outgoing:
        x, z = network["points"][i]
        cells[math.floor(x / CELL), math.floor(z / CELL)].append((x, z))


def street_index(include_region=False):
    cells = defaultdict(list)
    add_streets(cells, "bike-network.bin")
    if include_region:
        add_streets(cells, "regional-network.bin")
    return cells


def nearest_street(cells, point):
    x, z = point
    col, row = math.floor(x / CELL), math.floor(z / CELL)
    nearby = [p for c in range(col - 2, col + 3) for r in range(row - 2, row + 3)
              for p in cells.get((c, r), ())]
    return min(nearby, key=lambda p: math.dist(p, point), default=None)


def snap_stops(points, stops):
    """Project each stop to its route shape in the published stop order."""
    traveled = [0]
    for a, b in zip(points, points[1:]):
        traveled.append(traveled[-1] + math.dist(a, b))
    marks = []
    for index, (x, z) in enumerate(stops):
        floor = max(0, marks[-1] - 8) if marks else 0
        best = (math.inf, floor)
        for i, ((ax, az), (bx, bz)) in enumerate(zip(points, points[1:])):
            span = traveled[i + 1] - traveled[i]
            if not span or traveled[i + 1] < floor:
                continue
            # A loop may start and finish at the same stop.
            if index == len(stops) - 1 and i < len(points) - 2 and math.dist(stops[0], stops[-1]) < 15:
                continue
            least = max(0, (floor - traveled[i]) / span)
            dx, dz = bx - ax, bz - az
            t = max(least, min(1, ((x - ax) * dx + (z - az) * dz) / (span * span)))
            error = math.hypot(ax + dx * t - x, az + dz * t - z)
            if error < best[0]:
                best = (error, traveled[i] + span * t)
        marks.append(round(max(best[1], marks[-1] if marks else 0), 1))
    return marks


