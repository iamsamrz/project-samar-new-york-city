"""Combine NYC DEP hydrants with streetscape details inferred from mapped junctions."""
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
import gzip
import json
import math

from fetch_city_support import city

HYDRANTS = "5bgh-vtsn"

def read(path):
    return json.loads(gzip.decompress(path.read_bytes()))

def junction_key(point):
    return tuple(round(value) for value in point)

def invent_details(streets):
    junctions = defaultdict(list)
    unique = set()
    lamps = defaultdict(list)
    spacings = set()
    parked = defaultdict(list)
    parking_slots = set()
    for name, width, kind, lanes, _, points in streets:
        if kind != 1 or width < 6 or not name:
            continue
        for start, end in ((points[0], points[1]), (points[-1], points[-2])):
            key = junction_key(start)
            record = (key, name, tuple(end))
            if record not in unique:
                unique.add(record)
                dx, dz = end[0] - start[0], end[1] - start[1]
                length = math.hypot(dx, dz)
                if length > 0.2:
                    junctions[key].append((start, dx / length, dz / length, name, width, lanes))
        for i, (a, b) in enumerate(zip(points, points[1:])):
            dx, dz = b[0] - a[0], b[1] - a[1]
            length = math.hypot(dx, dz)
            if length < 28:
                continue
            ux, uz = dx / length, dz / length
            side = -1 if int(abs(a[0] + a[1] + i)) % 2 else 1
            curb = side * (width / 2 + 0.66)
            if not name.endswith((" DR", " PKWY", " EXPY")) and 8.7 <= width <= 19 and lanes <= 3 and length >= 47:
                offset = -side * (width / 2 - 1.24)
                stride = 6 + int(abs(a[0] * 13 + a[1] * 29)) % 5
                for along in range(21, int(length) - 19, stride):
                    x = a[0] + ux * along - uz * offset
                    z = a[1] + uz * along + ux * offset
                    slot = (round(x / 4), round(z / 4))
                    if slot not in parking_slots:
                        parking_slots.add(slot)
                        parked[city.cell(x, z)].append([round(x, 1), round(z, 1), round(math.atan2(ux, uz), 3)])
            for along in range(15, int(length) - 10, 32):
                x = a[0] + ux * along - uz * curb
                z = a[1] + uz * along + ux * curb
                cell = (round(x / 8), round(z / 8))
                if cell not in spacings:
                    spacings.add(cell)
                    lamps[city.cell(x, z)].append([round(x, 1), round(z, 1), round(math.atan2(ux, uz) + side * math.pi / 2, 3)])

    features = defaultdict(lambda: {"crossings": [], "lamps": [], "hydrants": [], "signals": [], "parked": []})
    for key, posts in lamps.items():
        features[key]["lamps"] = posts
    for key, positions in parked.items():
        features[key]["parked"] = positions
    for segments in junctions.values():
        for point, dx, dz, name, width, lanes in segments:
            peers = [r for r in segments if r[3] != name and abs(dx * r[2] - dz * r[1]) > 0.5]
            if not peers:
                continue
            peer_width = max(p[4] for p in peers)
            offset = min(15, peer_width * 0.55 + 0.65)
            x, z = point
            key = city.cell(x, z)
            features[key]["crossings"].append([x, z, round(dx, 4), round(dz, 4), width, round(offset, 2)])
            if lanes >= 2 and peer_width >= 9 and len(segments) >= 3:
                side = width / 2 + 0.85
                sx = x + dx * (offset - 0.7) - dz * side
                sz = z + dz * (offset - 0.7) + dx * side
                features[key]["signals"].append([round(sx, 2), round(sz, 2), round(math.atan2(dx, dz), 3)])
    return features

def main():
    district_dir = city.ROOT / "districts"
    street_rows = [road for district in district_dir.glob("*.bin") for road in read(district)["streets"]]
    details = invent_details(street_rows)
    query = city.fetch(HYDRANTS, select="count(*)")[0]
    with ThreadPoolExecutor(max_workers=8) as pool:
        requests = [pool.submit(city.fetch, HYDRANTS, select="the_geom", order="unitid", limit=15000, offset=offset)
                    for offset in range(0, int(query["count"]), 15000)]
        for request in requests:
            for row in request.result():
                if "the_geom" in row:
                    x, z = city.xy(row["the_geom"]["coordinates"])
                    details[city.cell(x, z)]["hydrants"].append([x, z])
        path = city.ROOT / "street-details"
        path.mkdir(exist_ok=True)
        saves = [pool.submit(city.save, path / f"{key}.bin", tile) for key, tile in details.items()]
        for save in saves:
            save.result()
    city.save(path / "index.bin", {"tiles": sorted(details)})
    print({kind: sum(len(tile[kind]) for tile in details.values()) for kind in ("lamps", "crossings", "signals", "hydrants", "parked")})

if __name__ == "__main__":
    main()
