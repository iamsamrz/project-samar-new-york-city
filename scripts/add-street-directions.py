"""Add NYC Centerline traffic directions to the packaged district tiles."""
import argparse
from collections import Counter, defaultdict
import gzip
import json
from pathlib import Path

from fetch_city_support import city


def segments(cache):
    directions = defaultdict(set)
    for page in sorted(cache.glob("roads-*.json.gz")):
        with gzip.open(page) as file:
            for row in json.load(file):
                direction = row.get("trafdir")
                if direction not in {"FT", "TF", "TW", "NV"} or "the_geom" not in row:
                    continue
                reverse = {"FT": "TF", "TF": "FT"}.get(direction, direction)
                name = row.get("full_street_name", "")
                for coordinates in row["the_geom"]["coordinates"]:
                    points = list(map(tuple, city.ring(coordinates)))
                    for a, b in zip(points, points[1:]):
                        directions[name, a, b].add(direction)
                        directions[name, b, a].add(reverse)
    if not directions:
        raise ValueError(f"No cached Centerline data in {cache}")
    return directions


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path, help="Cache created by build-bike-network.py")
    args = parser.parse_args()
    directions = segments(args.cache)
    counts = Counter()
    for tile in sorted((city.ROOT / "districts").glob("*.bin")):
        with gzip.open(tile) as file:
            original = json.load(file)
        streets = []
        for street in original["streets"]:
            name, width, kind, lanes, bike, points, *existing = street
            votes = set().union(*(directions.get((name, tuple(a), tuple(b)), set()) for a, b in zip(points, points[1:])))
            direction = next(iter(votes)) if len(votes) == 1 else existing[0] if existing else None
            counts[direction] += 1
            streets.append([name, width, kind, lanes, bike, points, direction] if direction else street)
        if streets != original["streets"]:
            city.save(tile, {**original, "streets": streets})
    print(dict(counts))


if __name__ == "__main__":
    main()
