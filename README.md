# Project Samar New York City

[**Play now**](https://iamsamrz.github.io/project-samar-new-york-city/)

Explore New York City, Long Island, and the Hudson Valley by bike in the browser. Start in Manhattan, Brooklyn, Queens, the Bronx, or Staten Island, or on the Brooklyn Bridge. The packaged map runs locally without a map service.

## Run locally

Use Node.js 22.12 or later with npm. The packaged map, transit data, models, textures, and audio live in `public/`.

```sh
npm ci
npm run dev
```

Open the address printed by Vite. Run `npm run build` to build the static site, then `npm run preview` to serve the build locally. Run `npm test` to check bike handling, weather, and route planning, including the bike legs after exiting trains.

In the aerial view, drag to orbit, Shift-drag to pan, and scroll or pinch to zoom. Choose a starting point, then select **Start riding**. Open **Landmarks** to search designated sites, filter by borough, inspect a site in aerial view, or start a ride on a nearby mapped street. Use W, A, S, D or the arrow keys to ride, Space to brake, and Escape to return to the aerial view. Use the **Chase view** button or press V to switch between the first-person cockpit and a view of the full bike and rider. Touch controls appear on small screens and touch devices.

## Put the project on GitHub

Extract the ZIP and open the `project-samar-new-york-city` folder in a terminal. Create an empty GitHub repository named `project-samar-new-york-city`, then run the following commands with your GitHub username in place of `YOUR-USERNAME`.

```sh
git init -b main
git add .
git commit -m "Add Project Samar New York City"
git remote add origin https://github.com/YOUR-USERNAME/project-samar-new-york-city.git
git push -u origin main
```

Commit the extracted project files, including `public/` and its binary map data. The existing `.gitignore` excludes installed dependencies and build output. Keep [Map and asset credits](public/credits.html) with the project for the bundled third-party assets.

## Map coverage

The app streams geographic tiles as you ride between neighborhoods or across mapped bridges. The citywide street network uses NYC Street Centerline data and excludes tunnels. The ferry network is modeled separately. The app includes the city inventory of about 1.08 million building footprints across all five boroughs and loads those footprints in tiles at street level and close aerial zoom. Most buildings use the measured footprint and listed roof height, with a fallback height where the inventory lacks one. The 2014 city survey supplies detailed meshes for landmarks and more than 1,500 buildings in selected neighborhoods across all five boroughs. Surveyed geometry streams with the street-level building tiles. Photos are aligned to specific façades and represent the storefronts on their capture dates. The Unisphere and the Statue of Liberty pedestal use simplified reconstructions from public specifications. Building materials, terrain, bridge elevations, and road markings are simplified. The map is for virtual riding.

- [NYC Building Footprints](https://data.cityofnewyork.us/d/5zhs-2jue)
- [NYC OTI 3-D Building Model and CityGML archive](https://data.cityofnewyork.us/d/tnru-abg2)
- [NYC Landmarks Preservation Commission individual landmark sites](https://data.cityofnewyork.us/d/buis-pvji)
- [NYC LPC Unisphere designation report](https://s-media.nyc.gov/agencies/lpc/lp/1925.pdf)
- [National Park Service Statue of Liberty measurements](https://www.nps.gov/stli/learn/statue-of-liberty-facts.htm)
- [Natural Earth public-domain land outlines](https://www.naturalearthdata.com/downloads/110m-physical-vectors/110m-land/)
- [NYC Street Centerline](https://data.cityofnewyork.us/d/inkn-q76z)
- [NYC Parks Properties](https://data.cityofnewyork.us/d/enfh-gkve)
- [NYC Planimetric Hydrography](https://data.cityofnewyork.us/d/pjs3-c3z5)
- [NYC Borough Boundaries](https://www.nyc.gov/content/planning/pages/resources/datasets/borough-boundaries)

To regenerate streets and the overview map, run `python3 scripts/fetch-city.py`. To regenerate the full building inventory, run `python3 scripts/fetch-buildings.py --cache path/to/building-cache`. For survey meshes and the landmark catalog, install `lxml` and `pyproj` in a Python environment, obtain the CityGML archive from the city data page above, and run `python3 scripts/fetch-landmarks.py path/to/DA_WISE_GML.zip`. Run `python3 scripts/fetch-survey-buildings.py path/to/DA_WISE_GML.zip` to regenerate the surveyed neighborhood tiles. The original survey archive is approximately 916 MB and is used only to rebuild the selected meshes.

## Street-level materials and scenery

Street-level rendering uses scanned brick, stone, asphalt and paving, a daylight panorama, and a photograph of a Flatiron Building window bay. Photographs cover sections of East 20th Street, Berry Street, Woodbine Street, East Fordham Road, and Nelson Avenue. Photos are projected onto surveyed wall geometry where it aligns with the photographed frontage. Other façades combine shared photographic materials with floor and window layouts fitted to each wall. Simulated storefronts, window trim, and interior lighting vary by building. The program places trees and hydrants using published city coordinates. It infers lane paint, crosswalks, signals, lamp positions, and parked cars from mapped streets. Some fixtures and details are generalized across neighborhoods.

The full [map and asset credits](public/credits.html) list the original photography, models and licenses. The adapted Flatiron texture remains CC BY-SA 3.0.

Run `python3 scripts/fetch-trees.py` and `python3 scripts/fetch-street-details.py` after rebuilding the base map to refresh the scenery datasets.

## Moving traffic

During a ride, simulated vehicles follow the local street network. Moving and parked cars use separate sedan, utility, and taxi silhouettes with modeled wheel arches, mirrors, wheels, and light housings. Drivers slow for nearby vehicles, pedestrians, and the rider. Animated pedestrians walk along the curb and cross at marked crossings. The simulation follows you across neighborhoods and uses a bounded number of nearby actors. Traffic follows NYC Centerline travel directions where available. The game estimates lane widths and curbside parking space from the mapped roadway. Parked vehicles stay outside the game’s bike lanes and travel lanes. Traffic activity is simulated.

## Ride audio

Start a ride to enable city sound. Passing cars pan with your heading, and their tires hiss on wet pavement. Nearby pedestrians make footsteps and have short, voiced conversations with lip sync. Traffic occasionally honks, and the bike's rolling and freewheel sounds follow your speed. The **Sound** button mutes the mix and remembers your choice. The mix fades out in aerial view or when the tab is hidden.

## Day and night

The city runs through a simulated 24-hour day in six minutes. The clock shows the in-game time. Click it to jump to daylight or night without leaving your ride. Streetlamps, building windows, and the lights of moving cars fade on around dusk and off by day. Parked cars stay dark.

## Weather

Use the **Weather** menu beside the clock to choose Clear, Rain, Fog, or Auto. Auto cycles through showers, fog, and clear spells. Passing vehicles throw spray from their rear tires on wet pavement, and streetlights and headlights brighten in low visibility. Wet streets reflect nearby lights and dry gradually after the rain stops. Rendering resolution and reflection refresh rate adapt during sustained slowdowns.

On wet pavement, hard braking can lock the rear wheel, and a fast, sharp turn can make the bike slide wide. Release the brake or straighten the bars to let grip return. The rider can put a foot down to steady the bike. After a severe slide and fall, press E or choose **Get back on** to continue the same ride. Wet skid risk fades as the pavement dries.

## Traffic signals

Signalized intersections cycle opposing vehicle approaches through green, yellow, and red, followed by a separate pedestrian WALK phase and flashing hand clearance. Cars brake for red lights and stop before the crosswalk. Pedestrians wait at the curb and finish an entered crossing when the hand starts flashing. Signal placement and timing are simulated from the street layout. The rider remains in control of the bike.

## Landmark directions

Pick a **Suggested ride** from the start panel for a ready-made route, or open **Landmarks**, search for a destination, and select **Ride to**. From the aerial view, the ride begins at the selected start. During a ride, it plans from your current position. The route appears on the pavement and minimap. Green sections indicate mapped protected paths and marked bike lanes. Blue sections connect them. **Route overview** shows upcoming turns and transit legs. **Bike pace** offers Cruise, City pace, and Sport.

Under **Train and bike**, take the subway to the Unisphere, the LIRR to the Long Beach Boardwalk, or Metro-North to Dia Beacon. Board the train shown in the itinerary and choose **Exit subway with bike** or **Exit train with bike** to resume bike directions.

The planner combines [NYC DOT Bike Routes](https://data.cityofnewyork.us/d/mzxg-pwib) with NYC Street Centerline data and favors bike facilities when choosing among connected streets. It uses the packaged map, so routes depend on its street and bridge connections. Some landmark entrances are represented by a nearby mapped street or park path. Ferry legs can connect bike routes across the harbor and rivers.

To refresh the cycling dataset and bikeway tiles, run `python3 scripts/build-bike-network.py --cache path/to/nyc-routing-cache`.


## Ferry rides

Choose a ferry landing under **Start from**, or ride to one on the map. To include a ferry in directions, open **Landmarks** and set **Route preference** to **Use a ferry**. **Bike and transit** considers transit alongside bike routes, while **Bike only** stays on the street network.

At the landing, your itinerary preselects the correct sailing. For a free ride, choose a ferry destination yourself. Select **Walk bike aboard**, then **Walk bike ashore** at the arrival pier. Landmark guidance resumes on the street or points you to your next ferry when the route includes a transfer.

The simulation includes the East River, Astoria, South Brooklyn, Rockaway–Soundview, and St. George ferry lines, the seasonal Governors Island Shuttle, and the separate Whitehall–St. George Staten Island Ferry. The NYC Ferry landings and sailing patterns come from [the operator's static GTFS](https://www.ferry.nyc/developer-tools/). In-game crossings are shortened and services are available on demand, including the seasonal shuttle. Dock-to-street walks are simplified to mapped street approaches.

To refresh the NYC Ferry snapshot, download the static GTFS ZIP from the operator and run `python3 scripts/build-ferry-network.py path/to/gtfs.zip`. New landings may require a matching street approach in the script.


## Subway rides

Choose **Start at a subway station** to find a station by name or borough, or ride to a station entrance. To ask for a subway leg in landmark directions, select **Landmarks → Route preference → Use the subway**. At the station, the itinerary preselects the line and exit stop. You can also choose them yourself.

Select **Board subway** and walk your bike onto the train. The subway car and minimap show progress along the published stops. When you select **Exit subway with bike**, the planner resumes your landmark itinerary from the mapped street approach. It supports train transfers at shared station complexes and can combine a subway leg with a ferry.

The game uses [MTA's regular GTFS feed](https://data.ny.gov/en/Transportation/MTA-General-Transit-Feed-Specification-GTFS-Static/fgm6-ccue), [station complexes](https://data.ny.gov/Transportation/MTA-Subway-Stations-and-Complexes/5f5g-n3cz/data), and [station entrances](https://data.ny.gov/Transportation/MTA-Subway-Entrances-and-Exits-2024/i9wp-a4ja). The snapshot covers 29 train services, including the Staten Island Railway. Train paths on the minimap connect station locations, and the train car and station walks are simplified. The game offers accelerated trips on demand and does not simulate live service changes or bike boarding restrictions. [MTA guide to taking a bike on transit](https://www.mta.info/guides/bikes)

To regenerate the subway snapshot, run `python3 scripts/build-subway-network.py path/to/gtfs.zip path/to/entrances.json path/to/complexes.json` with the regular subway GTFS and the two New York State Open Data JSON exports.


## Buses with bike racks

Choose **Start at a bike-rack bus stop** and search by street or route, or ride to a served stop. To use a bus in landmark directions, select **Landmarks → Route preference → Use a bike-rack bus**. At the stop, directions preselect the route and exit stop. You can also choose them manually.

Select **Load bike and board** to put the bicycle on the front rack. At the destination, select **Unload bike and continue** to resume cycling or follow the next leg of your itinerary.

The game includes the MTA's seven published rack-equipped routes, Bx23, M60-SBS, Q44-SBS, Q50, S53, S79-SBS, and S93. Their directions, stops, and route shapes come from the MTA static bus feeds. Rides use compressed timing and are available on demand, with rack space always available in the simulation. [MTA bike guide](https://www.mta.info/guides/bikes) · [MTA static feeds](https://www.mta.info/developers)

Run `python3 scripts/build-bus-network.py path/to/gtfs-directory` to refresh the snapshot using the Manhattan, Queens, Staten Island, and MTA Bus Company ZIPs named `m.zip`, `q.zip`, `si.zip`, and `busco.zip`.


## LIRR and Metro-North

Choose **Start at an LIRR or Metro-North station** to find an in-map station, or ride to its street approach. In **Landmarks → Route preference**, select **Use the LIRR** or **Use Metro-North** to include that railroad in your itinerary. At the station, a planned trip preselects the branch and exit station. You can also choose them manually.

Select **Board train with bike** and then **Exit train with bike** at your stop. Directions resume at street level. The route can connect commuter rail with the subway, ferry, or a bike-rack bus.

The rail snapshot uses published off-peak MTA GTFS trips, station locations, and route shapes. Boarding and exiting use stations connected to the ride map in New York City, Nassau, Suffolk, Westchester, Putnam, and Dutchess counties. The simulation shortens travel times and offers trips on demand. The cabin and walk between the street and the train are simplified. For real trips, refer to the railroad's current bicycle rules and timetable. [MTA static rail feeds](https://www.mta.info/developers) · [LIRR bike rules](https://www.mta.info/guides/bikes/bike-regulations-lirr) · [Metro-North bike rules](https://www.mta.info/guides/bikes/bike-regulations-mnr)

To regenerate this snapshot, run `python3 scripts/build-commuter-network.py path/to/lirr.zip path/to/mnr.zip` with the official static GTFS ZIP for each railroad.


## Long Island and Hudson Valley

Choose **Long Island** or **Hudson Valley** in the landmark picker. Select **Use the LIRR** or **Use Metro-North** to plan a rail trip, then continue on the mapped regional roads after you exit. The station picker also lets you start in the region. LIRR destinations extend to Montauk and Greenport. The Hudson Line goes as far as Poughkeepsie. Some trips require a train transfer.

This extension covers Nassau, Suffolk, Westchester, Putnam, and Dutchess counties. It uses named roads, selected trails, shoreline, and park boundaries. Selected station towns and destinations include state building footprints with estimated heights. Regional terrain and scenery are simplified. Bike directions use the mapped game network with scheduled rail patterns, shortened trips, and selected visitor approaches.

- [NYS Streets](https://gis.ny.gov/streets-addresses) and [county shorelines](https://gis.ny.gov/civil-boundaries), NYS Office of Information Technology Services
- [NYS building footprints](https://nysgeohub.ny.gov/arcgis/rest/services/Basemap/NYS_Building_Footprints/FeatureServer/1), NYS Office of Information Technology Services
- [State park boundaries](https://services.arcgis.com/1xFZPtKn1wKC6POA/ArcGIS/rest/services/NYS_Park_Polygons/FeatureServer), New York State Office of Parks, Recreation and Historic Preservation
- [Empire State Trail GPX](https://empiretrail.ny.gov/faqs), Hudson River Valley Greenway
- [LIRR and Metro-North GTFS](https://www.mta.info/developers), MTA

To regenerate the extension, install Shapely and run `python3 scripts/download-regional-data.py --cache path/to/region-cache`, `python3 scripts/build-regional-map.py --cache path/to/region-cache`, and `python3 scripts/pack-bike-network.py`. Rebuild the commuter rail file with the regional streets available. Run `python3 scripts/fetch-regional-buildings.py --cache path/to/region-cache/buildings` before rebuilding the app to refresh regional building tiles.
