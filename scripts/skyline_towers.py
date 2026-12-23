"""Build skyline models and catalog entries outside the LPC designations."""
from math import cos, hypot, sin, tau

from fetch_city_support import city

WORLD_TRADE_CENTER = 1088469
HUDSON_YARDS = 1088961
ROCKEFELLER_PLAZA = 1076262
VESSEL = 1090391
VESSEL_LIFT = 1090967


def hudson_yards(footprint):
    """Reconstruct the tower and Edge from the city footprint and KPF elevations."""
    origin = (-2190.9, 2845.8)
    east_length = hypot(59.9, 30.8)
    east = (59.9 / east_length, 30.8 / east_length)
    south = (-east[1], east[0])

    def ring(points, height):
        return [[round(origin[0] + u * east[0] + v * south[0], 2),
                 round(origin[1] + u * east[1] + v * south[1], 2),
                 height] for u, v in points]

    def section(left, right, north, south_edge, height):
        return ring([(left, north), (right, north), (right, south_edge), (left, south_edge)], height)

    def connect(lower, upper, kind=0):
        return [[kind, [[lower[i - 1], lower[i], upper[i], upper[i - 1]]]] for i in range(len(lower))]

    podium = [[x, z, 0] for x, z in footprint[0][:-1]]
    podium_roof = [[x, z, 29] for x, z, _ in podium]
    faces = connect(podium, podium_roof, 3)
    faces.append([1, [podium_roof]])

    tower = [
        section(4, 66, 1, 66, 0),
        section(0, 65, 0, 62, 29),
        section(-4, 61, -2, 58, 205),
        section(-7, 59, -3, 54, 335.28),
        section(-8, 57, -4, 41, 355),
        section(-8, 50, -4, 40, 373),
    ]
    for lower, upper in zip(tower, tower[1:]):
        faces.extend(connect(lower, upper))
    crown = [[x, z, y] for (x, z, _), y in zip(tower[-1], (395.02, 387, 373, 384))]
    faces.extend(connect(tower[-1], crown))
    faces.extend([[1, [[crown[0], crown[1], crown[2]]]], [1, [[crown[0], crown[2], crown[3]]]]])

    # Edge wraps the southeast corner, with a glass windscreen over the steel deck.
    deck = [(17, 53), (58, 17), (72, 43), (76, 65), (50, 78.4)]
    deck_floor = ring(deck, 335.28)
    deck_base = ring([(21, 52), (57, 22), (68, 43), (71, 62), (50, 73)], 331.9)
    faces.extend(connect(deck_base, deck_floor, 4))
    faces.extend([[4, [deck_base]], [4, [deck_floor]]])
    guard = ring([(72.6, 42.8), (76.9, 65.4), (50.2, 79.1)], 338.02)
    for i in range(2):
        faces.append([5, [[deck_floor[i + 2], deck_floor[i + 3], guard[i + 1], guard[i]]]])
    return faces


def vessel():
    """Model the open lattice of landings and stairs at its surveyed footprint."""
    center_x, center_z = -2289.5, 2908.85
    faces = []

    def platform(corners, thickness):
        underside = [[x, z, y - thickness] for x, z, y in corners]
        faces.append([7, [corners]])
        faces.append([6, [underside]])
        for i in range(len(corners)):
            faces.append([6, [[corners[i - 1], corners[i], underside[i], underside[i - 1]]]])

    def landing(radius, direction, height, depth, width):
        x = center_x + cos(direction) * radius
        z = center_z + sin(direction) * radius
        return [
            [round(x + u * cos(direction) - v * sin(direction), 2),
             round(z + u * sin(direction) + v * cos(direction), 2), height]
            for u, v in [(-depth, -width), (depth, -width), (depth, width), (-depth, width)]
        ]

    tiers = []
    viewpoints = []
    for level in range(9):
        radius = 6.3 + 14.8 * (level / 8) ** .82
        height = round(1.4 + level * 5.54, 2)
        tier = [(radius, tau / 10 * (i + .5 * (level % 2)) - .16, height) for i in range(10)]
        tiers.append(tier)
        # Use the same linked landings as the staircase mesh for the first-person route.
        route_radius, azimuth, route_height = tier[(2 + level // 2) % len(tier)]
        viewpoints.append([round(center_x + cos(azimuth) * route_radius, 2), route_height,
                           round(center_z + sin(azimuth) * route_radius, 2), round(tau / 4 - azimuth, 4)])
        for node in tier:
            platform(landing(*node, 1.75, 1.65), .48)

    for level, tier in enumerate(tiers[:-1]):
        above = tiers[level + 1]
        for i, (radius, direction, height) in enumerate(tier):
            x = center_x + cos(direction) * radius
            z = center_z + sin(direction) * radius
            for offset in (level % 2 - 1, level % 2):
                outer_radius, azimuth, top = above[(i + offset) % len(above)]
                end_x = center_x + cos(azimuth) * outer_radius
                end_z = center_z + sin(azimuth) * outer_radius
                dx, dz = end_x - x, end_z - z
                length = hypot(dx, dz)
                wx, wz = -.98 * dz / length, .98 * dx / length
                platform([
                    [round(x + wx, 2), round(z + wz, 2), height],
                    [round(x - wx, 2), round(z - wz, 2), height],
                    [round(end_x - wx, 2), round(end_z - wz, 2), top],
                    [round(end_x + wx, 2), round(end_z + wz, 2), top],
                ], .72)

    base = landing(0, 0, 1.4, 5.3, 5.3)
    platform(base, 1.4)
    return faces, viewpoints


def add_skyline(entries, models, footprint):
    models[HUDSON_YARDS] = hudson_yards(footprint)
    models[VESSEL], vessel_landings = vessel()
    # The elevation archive predates Vessel. Its footprint also lists the lift separately.
    models[VESSEL_LIFT] = []
    for item in entries:
        if item["id"] == "LP-02000":
            item["skyline"] = True
            item["visit"] = {
                "kind": "elevator", "floor": "86th floor", "deck": "Outdoor observation deck",
                "yaw": -.55, "points": [[-889, 322.71, 3523]],
            }
    entries.extend([
        {
            "id": "nyc-edge", "name": "Edge at 30 Hudson Yards", "borough": "Manhattan",
            "buildings": [HUDSON_YARDS], "position": city.xy((-74.0010, 40.7541)),
            "featured": True, "skyline": True, "viewAngle": 1.05, "website": True,
            "visit": {
                "kind": "elevator", "floor": "100th floor", "deck": "Outdoor sky deck",
                "yaw": 1.34, "points": [[-2153, 335.28, 2926]],
            },
            "report": "https://www.edgenyc.com/",
        },
        {
            "id": "nyc-one-wtc", "name": "One World Trade Center", "borough": "Manhattan",
            "buildings": [WORLD_TRADE_CENTER], "position": city.xy((-74.0132, 40.7130)),
            "featured": True, "skyline": True, "viewAngle": -0.9, "website": True,
            "aliases": ["WTC", "Freedom Tower", "1 World Trade Center", "One World Observatory"],
            "visit": {
                "kind": "elevator", "floor": "100th floor", "deck": "One World Observatory",
                "yaw": 2.6, "points": [[-3208, 392, 7414.5]],
            },
            "report": "https://wtc.com/work-place/1wtc/",
        },
        {
            "id": "nyc-top-of-the-rock", "name": "Top of the Rock at Rockefeller Center",
            "borough": "Manhattan", "buildings": [ROCKEFELLER_PLAZA],
            "position": city.xy((-73.979598, 40.759149)), "featured": True, "skyline": True,
            "viewAngle": .76, "viewPitch": .50, "website": True,
            "aliases": ["30 Rockefeller Plaza", "30 Rock"],
            "visit": {"kind": "elevator", "floor": "70th floor", "deck": "Observation deck",
                      "yaw": -.45, "points": [[-340, 257.02, 2346]]},
            "report": "https://www.rockefellercenter.com/attractions/top-of-the-rock-observation-deck/",
        },
        {
            "id": "nyc-vessel", "name": "Vessel at Hudson Yards", "borough": "Manhattan",
            "buildings": [VESSEL], "position": city.xy((-74.00217, 40.75381)),
            "featured": True, "skyline": True, "viewAngle": -1.89, "viewPitch": .53, "viewRadius": 107,
            "visit": {"kind": "stairs", "points": vessel_landings},
            "website": True, "report": "https://www.vesselnyc.com/",
        },
    ])
