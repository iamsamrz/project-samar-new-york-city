"""Cache state road, park, shoreline and trail data for the regional build."""
import argparse
import concurrent.futures
import gzip
import json
from pathlib import Path
import urllib.parse
import urllib.request
import time

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--cache", type=Path, required=True)
cache = parser.parse_args().cache
cache.mkdir(parents=True, exist_ok=True)
counties = ["Nassau", "Suffolk", "Westchester", "Putnam", "Dutchess"]
endpoint = "https://nysgeohub.ny.gov/arcgis/rest/services/Transportation/NYS_Streets/MapServer/4/query"
classes = ("A30","A31","A33","A35","A37","A39","A40","A41","A43","A44","A45","A47","A48",
           "A49","A61","A62","A64","A73","A76","A20","A21","A23","A25","A27")
fields = "OBJECTID,CompleteStreetName,FCC,ACC,SPEED,OneWay,JURISDICTION,FromZlev,ToZlev,LeftCountyName,RightCountyName"

def get(params, service=endpoint):
    url = service + "?" + urllib.parse.urlencode({"f":"json"} | params)
    for attempt in range(5):
        try:
            req = urllib.request.Request(url, headers={"Accept-Encoding":"gzip"})
            with urllib.request.urlopen(req, timeout=65) as response:
                raw = response.read()
                data = json.loads(gzip.decompress(raw) if response.headers.get("Content-Encoding") == "gzip" else raw)
            if "error" in data:
                raise ValueError(data["error"])
            return data
        except Exception:
            if attempt == 4: raise
            time.sleep(1.5 * (attempt + 1))

def county(name):
    where = f"(LeftCountyName='{name}' OR RightCountyName='{name}') AND Status='Active' AND FCC IN ({','.join(repr(x) for x in classes)})"
    count = get({"where": where, "returnCountOnly":"true"})["count"]
    print(name, count, flush=True)
    return [(name,where,offset) for offset in range(0,count,3500)]

def pull(task):
    name, where, offset = task
    path = cache/f"{name}-{offset}.json.gz"
    if path.exists(): return 0
    result = get({"where":where, "outFields":fields, "outSR":"4326",
                  "returnZ":"false", "returnM":"false", "geometryPrecision":"6",
                  "resultOffset":offset, "resultRecordCount":3500, "orderByFields":"OBJECTID"})
    rows = result["features"]
    path.write_bytes(gzip.compress(json.dumps(rows,separators=(",",":")).encode(),compresslevel=2))
    return len(rows)

with concurrent.futures.ThreadPoolExecutor(max_workers=13) as pool:
    tasks=[task for region in pool.map(county,counties) for task in region]
    results = list(pool.map(pull,tasks))
    print("Loaded pages",len(tasks),"new features",sum(results),flush=True)

names = "(" + ",".join(repr(name) for name in counties) + ")"
sources = [
    ("shore.geojson", "https://services6.arcgis.com/EbVsqZ18sv1kVJ3k/arcgis/rest/services/NYS_Civil_Boundaries/FeatureServer/3/query",
     {"where": "NAME IN " + names, "outFields": "NAME"}),
    ("parks.geojson", "https://services9.arcgis.com/EGheeB0VDT6EarZv/ArcGIS/rest/services/NYS_Park_Attendance_2024/FeatureServer/0/query",
     {"where": "County IN " + names + " AND Category <> 'Land Underwater'", "outFields": "Name,County"}),
]
for filename, service, query in sources:
    path = cache / filename
    if not path.exists():
        data = get(query | {"outSR": "4326", "f": "geojson"}, service)
        path.write_text(json.dumps(data))
trail = cache / "empire.zip"
if not trail.exists():
    url = "https://empiretrail.ny.gov/sites/default/files/2021-12/EST%20Route%20-%20December%202021%20green%20%281%29.gpx_.zip"
    with urllib.request.urlopen(url, timeout=60) as response:
        trail.write_bytes(response.read())
