import { memberInitials } from "@t3tools/client-runtime/state/members";
import type { Member, MemberId } from "@t3tools/contracts";

import { agents, people, team, type Person } from "../factory";

// A bridge until agents are real: the graph reads `team`, `people` and agents' owners from
// `factory.ts` and shows a person's key as their name, so members become first-name keys and the
// sample agents are dealt out among them.
export type Teammate = { readonly name: string; readonly photo: string; readonly color: string };

export interface People {
  readonly team: Readonly<Record<string, Teammate>>;
  /** Keys in the order the graph lists people: the viewer first. */
  readonly people: ReadonlyArray<string>;
  readonly memberOf: ReadonlyMap<string, MemberId>;
  readonly viewer: string;
}

// Pastels that keep the avatars' dark initials readable, as the sample's do.
const PALETTE = [
  "#d8e3ff",
  "#ccbbfa",
  "#9fc8f8",
  "#ffbfa7",
  "#b6ead2",
  "#ffe2a1",
  "#f8c4de",
  "#cfe8a9",
];

/** The same color for a member on every device and every reload. */
export const memberColor = (memberId: string) => {
  let hash = 0;
  for (const character of memberId) hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  return PALETTE[hash % PALETTE.length]!;
};

export const initials = memberInitials;

/** The organization's current members as the graph's people; null when there are none. */
export function toPeople(members: ReadonlyArray<Member>, me: MemberId | null): People | null {
  const active = members.filter((member) => member.removedAt === undefined);
  if (active.length === 0) return null;
  const ordered = [
    ...active.filter((member) => member.id === me),
    ...active.filter((member) => member.id !== me),
  ];
  const keys = uniqueKeys(ordered.map((member) => member.displayName));
  const entries = ordered.map((member, index) => [keys[index]!, member] as const);
  return {
    team: Object.fromEntries(
      entries.map(([key, member]) => [
        key,
        { name: member.displayName, photo: "", color: memberColor(member.id) },
      ]),
    ),
    people: keys,
    memberOf: new Map(entries.map(([key, member]) => [key, member.id])),
    viewer: keys[0]!,
  };
}

// "Ana Pérez" and "Ana López" become "Ana P." and "Ana L."; a name left over gets a number.
function uniqueKeys(names: ReadonlyArray<string>): string[] {
  const words = names.map((name) => name.trim().split(/\s+/u));
  const first = words.map((parts) => parts[0]!);
  const taken = new Set<string>();
  return words.map((parts, index) => {
    const shared = first.filter((name) => name === first[index]).length > 1;
    const base =
      shared && parts.length > 1 ? `${first[index]} ${parts.at(-1)![0]}.` : first[index]!;
    let key = base;
    for (let suffix = 2; taken.has(key); suffix += 1) key = `${base} ${suffix}`;
    taken.add(key);
    return key;
  });
}

const sample = {
  team: { ...team },
  people: [...people],
  agents: agents.map((agent) => ({ owner: agent.owner, request: agent.request?.person })),
};

/**
 * Who owns each sample agent and whom it asks: the sample's own people, or real people dealt out
 * in order so every member gets agents and requests.
 */
export function assignAgents(
  realPeople: ReadonlyArray<string> | null,
): ReadonlyArray<{ readonly owner: string; readonly request: string | undefined }> {
  if (realPeople === null || realPeople.length === 0) return sample.agents;
  let requests = 0;
  return sample.agents.map((agent, index) => ({
    owner: realPeople[index % realPeople.length]!,
    request: agent.request === undefined ? undefined : realPeople[requests++ % realPeople.length]!,
  }));
}

let applied: string | null = null;

/**
 * Writes `next`, or the sample when null, into the graph's shared people and agents, and returns
 * a key that changes only when they do.
 */
export function applyPeople(next: People | null): string {
  const key = JSON.stringify(next === null ? null : [next.people, next.team]);
  if (key === applied) return key;
  applied = key;
  const nextTeam: Record<string, Teammate> = next?.team ?? sample.team;
  // The graph's types name the sample's people; at runtime the keys are whoever is shown.
  const shared = team as Record<string, Teammate>;
  for (const key of Object.keys(shared)) delete shared[key];
  Object.assign(shared, nextTeam);
  people.splice(0, people.length, ...((next?.people ?? sample.people) as Person[]));
  assignAgents(next?.people ?? null).forEach(({ owner, request }, index) => {
    const agent = agents[index]!;
    agent.owner = owner as Person;
    if (agent.request !== undefined && request !== undefined) {
      agent.request.person = request as Person;
    }
  });
  return key;
}
