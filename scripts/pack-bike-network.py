"""Pack the city and regional street graphs into the browser's typed-array format."""
from array import array
import gzip
import json
import math
import struct
import sys

from transit_streets import ROOT

PUBLIC = ROOT / "public"


def load(name):
    with gzip.open(PUBLIC / name, "rt") as file:
        return json.load(file)


def pack():
    city = load("bike-network.bin")
    region = load("regional-network.bin")
    prior = len(city["points"])
    if prior != region["baseCount"]:
        raise ValueError("Rebuild the regional graph with this NYC graph")
    names = city["names"] + region["names"] + ["Street connection"]
    points = city["points"] + region["points"]
    aliases, crossings = {}, []
    for outside, inside in region["joins"]:
        if math.dist(points[inside], points[outside + prior]) < 0.15:
            aliases[outside] = inside
        else:
            crossings.append((inside, outside + prior, len(names) - 1, 4, 4))

    def edges():
        yield from city["edges"]
        for a, b, name, forward, reverse in region["edges"]:
            yield aliases.get(a, a + prior), aliases.get(b, b + prior), name + len(city["names"]), forward, reverse
        yield from crossings

    first = array("I", [0]) * (len(points) + 1)
    for a, b, _, forward, reverse in edges():
        if forward >= 0:
            first[a + 1] += 1
        if reverse >= 0:
            first[b + 1] += 1
    for i in range(1, len(first)):
        first[i] += first[i - 1]
    count = first[-1]
    cursor = first[:]
    head = array("I", [0]) * count
    road = array("I", [0]) * count
    length = array("f", [0]) * count
    kind = bytearray(count)
    incoming = bytearray(len(points))

    def add(a, b, name, classification, distance):
        if classification >= 0:
            i = cursor[a]
            cursor[a] += 1
            head[i], road[i], kind[i], length[i] = b, name, classification, distance
            incoming[b] = 1

    for a, b, name, forward, reverse in edges():
        distance = math.dist(points[a], points[b])
        add(a, b, name, forward, distance)
        add(b, a, name, reverse, distance)

    longitude = array("f", (p[0] for p in points))
    latitude = array("f", (p[1] for p in points))
    arrays = (longitude, latitude, first, head, road, length)
    if sys.byteorder != "little":
        for values in arrays:
            values.byteswap()
    label_data = json.dumps(names, separators=(",", ":"), ensure_ascii=False).encode()
    path = PUBLIC / "ride-network.bin"
    temporary = path.with_suffix(".tmp")
    with gzip.open(temporary, "wb", compresslevel=5) as out:
        out.write(struct.pack("<4sIII", b"NYB1", len(points), count, len(label_data)))
        for values in arrays:
            out.write(values)
        out.write(kind)
        out.write(incoming)
        out.write(label_data)
    temporary.replace(path)
    print(f"{len(points):,} nodes and {count:,} directions, {path.stat().st_size / 1024**2:.1f} MB compressed")


if __name__ == "__main__":
    pack()
