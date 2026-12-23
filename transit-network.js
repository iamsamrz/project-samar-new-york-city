import { commuterStations, getCommuterTrip } from './commuter-network.js';
import { busStops, getBus } from './bus-network.js';
import { getVoyage, terminals } from './ferry-route.js';
import { getTrain, stations } from './subway-network.js';

export const transitStops = { ...terminals, ...stations, ...busStops, ...commuterStations };

export function getTransit(id) {
  return getBus(id) ?? getCommuterTrip(id) ?? getTrain(id) ?? getVoyage(id);
}
