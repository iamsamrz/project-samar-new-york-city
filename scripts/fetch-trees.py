"""Create local tiles of NYC Parks tree locations and trunk diameters."""
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor, as_completed

from fetch_city_support import city

DATASET = "hn5i-inap"
WHERE = "tpstructure='Full' and location is not null and (dbh >= 7 or dbh is null)"
PAGE = 18000

def main():
    count = int(city.fetch(DATASET, select="count(*)", where=WHERE)[0]["count"])
    print(f"Fetching {count:,} tree locations", flush=True)
    cells = defaultdict(dict)
    with ThreadPoolExecutor(max_workers=10) as pool:
        requests = [pool.submit(
            city.fetch, DATASET, select="location,dbh", where=WHERE,
            order="objectid", limit=PAGE, offset=offset,
        ) for offset in range(0, count, PAGE)]
        for index, request in enumerate(as_completed(requests), 1):
            for row in request.result():
                x, z = city.xy(row["location"]["coordinates"])
                dbh = min(90, round(float(row.get("dbh") or 7)))
                cell = cells[city.cell(x, z)]
                point = (round(x), round(z))
                cell[point] = max(dbh, cell.get(point, 0))
            if index % 8 == 0 or index == len(requests):
                print(f"Fetched {index}/{len(requests)} batches", flush=True)
    out = city.ROOT / "trees"
    out.mkdir(exist_ok=True)
    with ThreadPoolExecutor(max_workers=8) as pool:
        writes = [pool.submit(city.save, out / (key + ".bin"), [[x, z, dbh] for (x, z), dbh in points.items()]) for key, points in cells.items()]
        for write in writes:
            write.result()
    actual = sum(len(points) for points in cells.values())
    city.save(out / "index.bin", {"tiles": sorted(cells), "count": actual})
    print(f"Wrote {actual:,} unique points", flush=True)

if __name__ == "__main__":
    main()
