"""Tile NYC CityGML surveys that agree with the game's current building footprints."""
import argparse
from collections import Counter, defaultdict
from concurrent.futures import ProcessPoolExecutor
import gzip
from importlib import import_module
import json
from math import floor, hypot
from pathlib import Path
import re
from zipfile import ZipFile

from fetch_city_support import city

# Include the streets people can start on as well as other neighborhoods in each borough.
CENTERS = {
    1: [(-73.98945, 40.74174), (-74.00430, 40.73346), (-73.99806, 40.71440),
        (-73.94709, 40.80854), (-73.98179, 40.76855), (-74.00958, 40.72027)],
    2: [(-73.88903, 40.85386), (-73.92539, 40.82843), (-73.91391, 40.81766),
        (-73.85653, 40.84798), (-73.86507, 40.88078), (-73.89540, 40.86231)],
    3: [(-73.98962, 40.70243), (-73.988, 40.6917), (-73.95105, 40.72422),
        (-74.00161, 40.68732), (-73.97010, 40.6771), (-73.98543, 40.57643),
        (-73.96110, 40.7169)],
    4: [(-73.92264, 40.76748), (-73.94451, 40.74773), (-73.82938, 40.76108),
        (-73.7972, 40.7027), (-73.8857, 40.7471), (-73.84595, 40.71951),
        (-73.90670, 40.70264)],
    5: [(-74.07828, 40.64269), (-74.0870, 40.6342), (-74.1085, 40.6421),
        (-74.1379, 40.6353), (-74.11535, 40.57361), (-74.2462, 40.5093),
        (-74.1481, 40.5443)],
}
REACH = 520
MAX_PER_CENTER = 52


def read(path):
    with gzip.open(path, "rt") as file:
        return json.load(file)


def survey_member(job):
    archive, member, bins = job
    extractor = import_module("fetch-landmarks")
    extractor.TARGETS = bins
    return extractor.read_model_file((archive, member))


def bounds(points):
    xs, zs, *_ = zip(*points)
    return min(xs), min(zs), max(xs), max(zs)


def overlap(a, b):
    ax, az, bx, bz = a
    ix, iz, jx, jz = b
    common = max(0, min(bx, jx) - max(ax, ix)) * max(0, min(bz, jz) - max(az, iz))
    return common / max((bx - ax) * (bz - az), (jx - ix) * (jz - iz), 1)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("--workers", type=int, default=6)
    args = parser.parse_args()

    base = city.ROOT
    reserved = set(map(int, read(base / "models.bin")))
    photo_data = json.loads((base.parent / "block-photos.json").read_text())
    reserved.update(int(bin) for bin, fronts in photo_data.items()
                    if any(not front.get("survey") for front in fronts))
    frontage_source = (base.parent / "facade-photos.js").read_text()
    reserved.update(int(bin) for bin in re.findall(r"\[(\d{7}), \[", frontage_source))
    centers = {borough: [city.xy(loc) for loc in anchors] for borough, anchors in CENTERS.items()}
    size = city.TILE_SIZE
    cover = {(x, z) for anchors in centers.values() for cx, cz in anchors
             for x in range(floor((cx - REACH) / size), floor((cx + REACH) / size) + 1)
             for z in range(floor((cz - REACH) / size), floor((cz + REACH) / size) + 1)}
    candidates = {}
    for col, row in sorted(cover):
        tile = f"{col}_{row}"
        file = base / "buildings" / f"{tile}.bin"
        if not file.exists():
            continue
        for height, polygon, bin in read(file):
            borough = bin // 1_000_000
            if bin in reserved or borough not in centers or height < 5:
                continue
            wall = bounds(polygon[0])
            x, z = (wall[0] + wall[2]) / 2, (wall[1] + wall[3]) / 2
            distances = [hypot(x - cx, z - cz) for cx, cz in centers[borough]]
            anchor = min(range(len(distances)), key=distances.__getitem__)
            if distances[anchor] <= REACH:
                candidates[bin] = (tile, borough, anchor, distances[anchor], height, wall)

    with ZipFile(args.archive) as zipped:
        names = [name for name in zipped.namelist() if name.endswith(".gml")]
    eligible = defaultdict(list)
    with ProcessPoolExecutor(max_workers=args.workers) as pool:
        for rows in pool.map(survey_member, [(args.archive, name, set(candidates)) for name in names]):
            for bin, faces in rows:
                tile, borough, anchor, distance, expected_height, wall = candidates[bin]
                if not 10 <= len(faces) <= 520:
                    continue
                points = [point for _, rings in faces for ring in rings for point in ring]
                height = max(point[2] for point in points)
                if abs(expected_height - height) > max(3.8, expected_height * .13):
                    continue
                if overlap(wall, bounds(points)) < .67:
                    continue
                roof_points = [point[2] for kind, rings in faces if kind == 1 for ring in rings for point in ring]
                if not roof_points or (max(roof_points) - min(roof_points) < .6 and len(faces) < 18):
                    continue
                score = distance / REACH - min(len(faces), 95) / 165 - min(height, 55) / 165
                eligible[borough, anchor].append((score, bin, tile, faces))

    tiles = defaultdict(list)
    counts = Counter()
    for (borough, _), models in sorted(eligible.items()):
        for _, bin, tile, faces in sorted(models)[:MAX_PER_CENTER]:
            tiles[tile].append([bin, faces])
            counts[borough] += 1
    if set(counts) != set(CENTERS):
        raise RuntimeError(f"Missing survey data for a borough: {dict(counts)}")
    output = base / "survey-buildings"
    output.mkdir(exist_ok=True)
    for tile, models in sorted(tiles.items()):
        city.save(output / f"{tile}.bin", models)
    city.save(output / "index.bin", sorted(tiles))
    print(dict(sorted(counts.items())), "across", len(tiles), "tiles", flush=True)


if __name__ == "__main__":
    main()
