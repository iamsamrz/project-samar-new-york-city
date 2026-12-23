"""Build local tiles from the current NYC OTI Building Footprints inventory."""
import argparse
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor, as_completed
import gzip
import json
from pathlib import Path
import tempfile

from fetch_city_support import city

DATASET = "5zhs-2jue"
FIELDS = "the_geom,height_roof,bin,objectid"
CHUNK = 9000

def encoded(value):
    return json.dumps(value, separators=(",", ":"))

def get_batch(start, cache):
    batch = cache / str(start)
    if batch.exists():
        return batch
    rows = city.fetch(DATASET, select=FIELDS, where=f"objectid >= {start} and objectid < {start + CHUNK}", limit=CHUNK)
    temporary = batch.with_suffix(".tmp")
    with temporary.open("w") as file:
        for row in rows:
            if "the_geom" not in row:
                continue
            roof = row.get("height_roof")
            height = round(float(roof) * 0.3048, 1) if roof and float(roof) > 0 else 0
            for polygon in city.polygons(row["the_geom"]):
                key = city.cell(*polygon[0][0])
                file.write(f"{key}\t{encoded([height, polygon, int(row.get('bin') or 0)])}\n")
    temporary.replace(batch)
    return batch

def compile_tiles(cache, destination):
    manifest = city.ROOT / "metro.bin"
    data = json.loads(gzip.decompress(manifest.read_bytes()))
    high_detail = set(data["tiles"])
    with tempfile.TemporaryDirectory() as intermediate:
        directory = Path(intermediate)
        writers = {}
        try:
            for batch in sorted(cache.iterdir()):
                if not batch.name.isdecimal():
                    continue
                with batch.open() as file:
                    for line in file:
                        key, record = line.split("\t", 1)
                        if key not in writers:
                            writers[key] = (directory / key).open("a")
                        writers[key].write(record)
        finally:
            for writer in writers.values():
                writer.close()

        destination.mkdir(parents=True, exist_ok=True)
        summary = Counter()
        paths = sorted(directory.iterdir())
        for source in paths:
            records = [json.loads(line) for line in source.read_text().splitlines()]
            for _, _, bin_id in records:
                summary[bin_id // 1000000] += 1
            city.save(destination / f"{source.name}.bin", records)
        city.save(destination / "index.bin", {
            "tiles": [path.name for path in paths],
            "counts": {str(k): v for k, v in sorted(summary.items())},
            "streetTiles": len(high_detail),
        })
    print("Buildings by BIN borough:", dict(summary), flush=True)

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", type=Path, required=True)
    parser.add_argument("--output", type=Path, default=city.ROOT / "buildings")
    args = parser.parse_args()
    args.cache.mkdir(parents=True, exist_ok=True)
    info = city.fetch(DATASET, select="min(objectid),max(objectid),count(*)")[0]
    first, last = int(info["min_objectid"]), int(info["max_objectid"])
    print("Source inventory:", info, flush=True)
    with ThreadPoolExecutor(max_workers=14) as pool:
        jobs = [pool.submit(get_batch, start, args.cache) for start in range(first, last + 1, CHUNK)]
        for index, job in enumerate(as_completed(jobs), 1):
            job.result()
            if index % 12 == 0 or index == len(jobs):
                print(f"Downloaded {index}/{len(jobs)} building batches", flush=True)
    compile_tiles(args.cache, args.output)

if __name__ == "__main__":
    main()
