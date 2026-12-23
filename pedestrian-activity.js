import { MathUtils } from 'three';
import { stoppedBySignal } from './signal-cycle.js';
import { routePose, routeSectionAt } from './street-routes.js';
import { currentPedestrianLine, makePedestrianDialogue } from './pedestrian-dialogue.js';

const { clamp, smoothstep } = MathUtils;
const formation = [
  { lead: 0, side: -.50 },
  { lead: 1.05, side: .52 },
  { lead: 2.12, side: -.36 },
];
export const conversationTurnSeconds = 1.65;

export function sidewalkRoom(route, distance, margin = 0) {
  const section = routeSectionAt(route, distance);
  if (!section?.sidewalk) return 0;
  const edge = Math.min(distance - section.start, section.start + section.length - distance);
  return smoothstep(edge - margin, .4, 2.7);
}

export function walkingGroup(time, random = Math.random) {
  return { nextTalk: time + 2 + random() * 12, pace: .96 + random() * .31 };
}

export function groupPosition(person, distance, bellOffset = person.bellOffset ?? 0) {
  const pose = routePose(person.route, distance);
  const member = formation[person.groupSlot];
  if (!member && !bellOffset) return pose;
  const spread = ((member?.side ?? 0) + bellOffset) * sidewalkRoom(person.route, distance);
  pose.x -= pose.dz * spread;
  pose.z += pose.dx * spread;
  return pose;
}

export function groupStartDistance(leaderDistance, slot) {
  return leaderDistance - formation[slot].lead;
}

const distanceSquared = (a, b) => (a.x - b.x) ** 2 + (a.z - b.z) ** 2;

export function updateWalkingGroups(people, time, signalTime, rider, nextScene) {
  const groups = new Map();
  for (const person of people) {
    person.socialSpeed = person.maxSpeed;
    person.groupStop = Infinity;
    person.companion = undefined;
    person.talking = false;
    person.speaking = false;
    person.speech = undefined;
    person.voicedConversation = false;
    if (!person.group) continue;
    if (!groups.has(person.group)) groups.set(person.group, []);
    groups.get(person.group).push(person);
  }
  for (const [group, members] of groups) {
    if (members.length < 2) {
      group.talkUntil = undefined;
      group.dialogue = undefined;
      continue;
    }
    const leader = members.reduce((first, member) => member.groupSlot < first.groupSlot ? member : first);
    const nearSignal = members.some(person => person.stops.some(stop => Math.abs(stop.distance - person.distance) < 7));
    const roomToStop = members.every(person => sidewalkRoom(person.route, person.distance, 1.1) > .95
      && distanceSquared(person, rider) > 2 ** 2
      && distanceSquared(person, leader) < 3.5 ** 2);
    const castLeft = group.dialogue && (!members.includes(group.dialogue.first) || !members.includes(group.dialogue.second));
    if (group.talkUntil && (time >= group.talkUntil || nearSignal || !roomToStop || castLeft)) {
      group.talkUntil = undefined;
      group.dialogue = undefined;
      group.nextTalk = time + 19 + (leader.identity % 13);
    }
    if (!group.talkUntil && time >= group.nextTalk && roomToStop && !nearSignal) {
      group.startedTalking = time;
      group.dialogue = makePedestrianDialogue(members, leader, time, nextScene);
      // Leave occasional stationary chats alongside the conversations in motion.
      group.chatCount = (group.chatCount ?? 0) + 1;
      group.talkWalking = !!group.dialogue && (leader.identity + group.chatCount) % 4 !== 0;
      group.talkUntil = group.dialogue?.endsAt ?? time + 5.5 + (leader.identity % 5) * .65;
    }
    const line = group.dialogue && currentPedestrianLine(group.dialogue, time);
    const speaker = group.dialogue ? line?.person
      : members[Math.floor(Math.max(0, time - (group.startedTalking ?? time)) / conversationTurnSeconds) % members.length];
    for (const person of members) {
      const companion = members.find(member => member !== person && member === speaker)
        ?? members.find(member => member !== person);
      person.companion = companion;
      if (group.talkUntil) {
        person.talking = true;
        person.speaking = person === speaker;
        person.voicedConversation = !!group.dialogue;
        if (line && person.speaking) person.speech = { clip: line.clip, start: line.start, offset: time - line.start };
        if (!group.talkWalking) {
          person.socialSpeed = 0;
          continue;
        }
      }
      const desiredGap = formation[person.groupSlot].lead - formation[leader.groupSlot].lead;
      const gap = leader.distance - person.distance - desiredGap;
      // Stagger at the curb. Each walker still obeys the route's actual signal stop.
      const curb = stoppedBySignal(person.stops, person.distance, person.speed, signalTime, true);
      person.groupStop = Number.isFinite(curb) ? curb - desiredGap : Infinity;
      person.socialSpeed = clamp(group.pace + gap * .75, .18, person.maxSpeed);
      const predecessor = members.find(member => member.groupSlot === person.groupSlot - 1);
      if (predecessor) {
        const ahead = predecessor.distance - person.distance;
        person.socialSpeed = Math.min(person.socialSpeed, Math.max(0, (ahead - .72) * 3));
      }
    }
  }
}

export function updatePhoneCheck(person, time, signalTime) {
  const curb = stoppedBySignal(person.stops, person.distance, person.speed, signalTime, true);
  const gap = Math.min(curb, person.groupStop ?? Infinity) - person.distance;
  const waiting = Number.isFinite(curb) && gap >= -.01 && gap < .34 && person.speed < .18;
  if (!waiting || person.talking || person.bellAttention !== undefined || person.crossingAttention !== undefined) {
    person.waitStarted = undefined;
  }
  else person.waitStarted ??= time;
  person.checkingPhone = person.waitStarted !== undefined && person.identity % 7 < 5
    && time - person.waitStarted > .58 + (person.identity % 5) * .14;
}
