"""Build a local cycling graph from NYC Street Centerline and current DOT Bike Routes."""
import argparse
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
import gzip
import json
import math
from pathlib import Path
import re

from fetch_city_support import city

SOURCES = (
    ("bike", "mzxg-pwib", "status='Current'",
     "the_geom,street,onoffst,facilitycl,ft_facilit,tf_facilit,bikedir", "bikeid"),
    ("roads", "inkn-q76z", "status='2'",
     "the_geom,full_street_name,streetwidth,rw_type,number_travel_lanes,trafdir,bike_trafdir,posted_speed", "objectid"),
)
CLASSES = {"I": 1, "II": 2, "III": 3, "L": 4}
BETTER = {0: 5, 1: 1, 2: 2, 3: 3, 4: 4}
ROAD_TYPES = (1, 2, 3, 5, 9, 10, 13)

def cached_source(cache, source):
    name, dataset, clause, fields, order = source

    def page(start):
        local = cache / f"{name}-{start}.json.gz"
        if not local.exists():
            rows = city.fetch(dataset, select=fields, where=clause, order=order, limit=10000, offset=start)
            local.write_bytes(gzip.compress(json.dumps(rows, separators=(",", ":")).encode(), compresslevel=2, mtime=0))
        return local

    count = int(city.fetch(dataset, select="count(*)", where=clause)[0]["count"])
    with ThreadPoolExecutor(max_workers=10) as pool:
        for path in pool.map(page, range(0, count, 10000)):
            with gzip.open(path) as file:
                yield from json.load(file)

def normalize(value):
    words = re.sub(r"[^A-Z0-9 ]", " ", value.upper()).split()
    aliases = {"AVE": "AV", "AVENUE": "AV", "BRG": "BR", "BRIDGE": "BR", "STREET": "ST", "DRIVE": "DR", "PARKWAY": "PKWY", "BLVD": "BL", "BOULEVARD": "BL"}
    return " ".join(aliases.get(word, word) for word in words)

def lines(row):
    if "the_geom" in row:
        for line in row["the_geom"]["coordinates"]:
            points = city.ring(line)
            if len(points) > 1:
                yield points

def chunks(points, limit=18):
    for a, b in zip(points, points[1:]):
        length = math.dist(a, b)
        if length < .24:
            continue
        count = math.ceil(length / limit)
        previous = a
        for i in range(1, count + 1):
            point = b if i == count else [round(a[j] + (b[j] - a[j]) * i / count, 1) for j in (0, 1)]
            yield previous, point
            previous = point

def facility(value, fallback):
    if not value:
        return -1
    if value == "Protected":
        return 1
    if value in ("Conventional", "Conventional Buffered", "Curbside", "Curbside Buffered"):
        return 2
    if value in ("Shared", "Wide Parking Lane", "Signed Route"):
        return 3
    return fallback

def bike_directions(row):
    category = CLASSES.get(row.get("facilitycl"), 4)
    forward = facility(row.get("ft_facilit"), category)
    reverse = facility(row.get("tf_facilit"), category)
    direction = row.get("bikedir")
    if forward < 0 and direction in ("R", "2"):
        forward = category
    if reverse < 0 and direction in ("L", "2"):
        reverse = category
    return forward, reverse

class MetricIndex:
    def __init__(self, size):
        self.size = size
        self.cells = defaultdict(list)

    def keys(self, x1, z1, x2, z2):
        for x in range(math.floor(x1 / self.size), math.floor(x2 / self.size) + 1):
            for z in range(math.floor(z1 / self.size), math.floor(z2 / self.size) + 1):
                yield x, z

    def add(self, a, b, value, margin=0):
        for key in self.keys(min(a[0], b[0])-margin, min(a[1], b[1])-margin,
                             max(a[0], b[0])+margin, max(a[1], b[1])+margin):
            self.cells[key].append(value)

    def near(self, x, z, radius=0):
        for key in self.keys(x-radius, z-radius, x+radius, z+radius):
            yield from self.cells.get(key, ())

def geometry_match(a, b, index, name, distance_limit=None):
    x, z = (a[0]+b[0])/2, (a[1]+b[1])/2
    dx, dz = b[0]-a[0], b[1]-a[1]
    length = math.hypot(dx, dz)
    best, match = math.inf, None
    for ax, az, ux, uz, size, road_name, bits in index.near(x, z):
        cross = (ux*dx+uz*dz)/length
        if abs(cross) < .76:
            continue
        along = (x-ax)*ux+(z-az)*uz
        if not -2.8 <= along <= size + 2.8:
            continue
        distance = math.hypot(x-(ax+ux*max(0,min(size,along))), z-(az+uz*max(0,min(size,along))))
        limit = distance_limit if distance_limit is not None else (15 if name == road_name else 4.5)
        score = distance + (0 if name == road_name else 6) + 7*(1-abs(cross))
        if distance <= limit and score < best:
            best, match = score, bits if cross > 0 else bits[::-1]
    return match

def index_segment(index, a, b, name, types, margin):
    dx, dz = b[0]-a[0], b[1]-a[1]
    size = math.hypot(dx,dz)
    index.add(a,b,(*a,dx/size,dz/size,size,name,types),margin)

class Graph:
    def __init__(self):
        self.points = []
        self.names = []
        self.name_indexes = {}
        self.edges = {}
        self.nodes = MetricIndex(4)
        self.road_nodes = MetricIndex(14)

    def node(self, point, road):
        nearest = None
        distance = 1.30
        for index in self.nodes.near(*point, radius=1.3):
            gap = math.dist(point,self.points[index])
            if gap < distance:
                nearest,distance=index,gap
        if nearest is not None:
            return nearest
        index=len(self.points)
        self.points.append(point)
        self.nodes.add(point,point,index)
        if road:
            self.road_nodes.add(point,point,index)
        return index

    def add(self,a,b,name,types,road=True):
        if max(types)<0:
            return
        u,v=self.node(a,road),self.node(b,road)
        if u==v:
            return
        if u>v:
            u,v=v,u
            types=types[::-1]
        if name not in self.name_indexes:
            self.name_indexes[name]=len(self.names)
            self.names.append(name)
        key=(u,v)
        edge=self.edges.get(key)
        if edge:
            for i,value in enumerate(types,1):
                if value>=0 and (edge[i]<0 or BETTER[value]<BETTER[edge[i]]):
                    edge[i]=value
        else:
            self.edges[key]=[self.name_indexes[name],*types]

def usable_road(row, bike):
    kind = int(row.get("rw_type") or 1)
    name = row.get("full_street_name","")
    if kind not in ROAD_TYPES or any(word in name for word in ("TUNL", "TUNNEL", "UNDERPASS")):
        return (-1,-1)
    if not bike and (kind in (2,9) or any(word in name for word in ("EXPWY","EXPRESSWAY","PKWY","PARKWAY","VERRAZZANO","FDR DRIVE"))):
        return (-1,-1)
    direction = row.get("bike_trafdir") or row.get("trafdir")
    if kind == 3 and not bike and int(row.get("posted_speed") or 0) >= 35:
        return (-1,-1)
    types=(0,-1) if direction=="FT" else (-1,0) if direction=="TF" else (0,0)
    if direction=="NV" and kind in (1,3) and not bike:
        return (-1,-1)
    if bike:
        types=tuple(b if b>=0 else t for t,b in zip(types,bike))
    return types

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache",type=Path,required=True)
    args=parser.parse_args()
    args.cache.mkdir(parents=True,exist_ok=True)
    dot=MetricIndex(24)
    base=MetricIndex(22)
    off=[]
    park_paths=[]
    graph=Graph()
    for row in cached_source(args.cache,SOURCES[0]):
        types=bike_directions(row)
        label=row.get("street") or "Bike path"
        name=normalize(label)
        for points in lines(row):
            if row.get("onoffst")=="OFF":
                off.append([label,points,types])
            for a,b in chunks(points):
                index_segment(dot,a,b,name,types,16)

    for row in cached_source(args.cache,SOURCES[1]):
        label=row.get("full_street_name") or "Local street"
        name=normalize(label)
        for points in lines(row):
            # This mapped park network is already a riding destination in the game.
            if row.get("rw_type") == "6" and all(10450 < x < 11700 and 2750 < z < 4550 for x,z in points):
                park_paths.append((label, points))
            for a,b in chunks(points):
                bike=geometry_match(a,b,dot,name)
                types=usable_road(row,bike)
                if max(types)<0:
                    continue
                graph.add(a,b,label,types)
                index_segment(base,a,b,name,types,3.2)

    tiles=defaultdict(list)
    def put_path(label,a,b):
        key=city.cell((a[0]+b[0])/2,(a[1]+b[1])/2)
        tiles[key].append([label,3.7,13,0,True,[a,b]])

    def connect(point):
        candidates=graph.road_nodes.near(*point,radius=9.0)
        nearest=min(candidates,key=lambda i:math.dist(point,graph.points[i]),default=None)
        if nearest is not None and 1.3 < math.dist(point,graph.points[nearest]) <= 8.5:
            other=graph.points[nearest]
            graph.add(point,other,"Bike path connection",(4,4),road=False)
            put_path("Bike path connection",point,other)

    for label,points in park_paths:
        display = label if label != "UNNAMED ST" else "Flushing Meadows park path"
        for a,b in chunks(points):
            graph.add(a,b,display,(0,0),road=False)
            put_path(display,a,b)
        for point in (points[0],points[-1]):
            connect(point)

    for label,points,types in off:
        name=normalize(label)
        for a,b in chunks(points):
            if geometry_match(a,b,base,name,distance_limit=2.45):
                continue
            graph.add(a,b,label,types,road=False)
            put_path(label,a,b)
        for point in (points[0],points[-1]):
            connect(point)

    out=city.ROOT/"bikeways"
    out.mkdir(exist_ok=True)
    for key,paths in tiles.items(): city.save(out/f"{key}.bin",paths)
    city.save(out/"index.bin",sorted(tiles))
    city.save(city.ROOT/"bike-network.bin",{
        "points":graph.points,"names":graph.names,
        "edges":[[*pair,*row] for pair,row in graph.edges.items()],
    })
    print(len(graph.points),"nodes,",len(graph.edges),"edges,",len(tiles),"bikeway tiles",flush=True)

if __name__=="__main__":
    main()
