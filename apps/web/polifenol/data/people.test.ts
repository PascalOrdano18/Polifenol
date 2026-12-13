import { type Member, MemberId } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { describe, expect, it } from "vite-plus/test";

import { agents, people, team } from "../factory";
import { applyPeople, memberColor, toPeople } from "./people";

const member = (id: string, displayName: string, extra: Partial<Member> = {}): Member => ({
  id: MemberId.make(id),
  displayName,
  role: "member",
  createdAt: DateTime.makeUnsafe("2026-12-01T00:00:00.000Z"),
  ...extra,
});

describe("the graph's people", () => {
  it("shows the organization's members, the signed-in one first, by unique first names", () => {
    const real = toPeople(
      [
        member("owner", "Ana Pérez", { role: "admin" }),
        member("b", "Ana López"),
        member("c", "Bruno"),
        member("gone", "Carla", { removedAt: DateTime.makeUnsafe("2026-12-02T00:00:00.000Z") }),
      ],
      MemberId.make("c"),
    );
    expect(real?.people).toEqual(["Bruno", "Ana P.", "Ana L."]);
    expect(real?.team["Ana P."]).toEqual({
      name: "Ana Pérez",
      photo: "",
      color: memberColor("owner"),
    });
    expect(real?.memberOf.get("Ana L.")).toBe("b");
    expect(
      toPeople(
        [member("gone", "Carla", { removedAt: DateTime.makeUnsafe("2026-12-02T00:00:00.000Z") })],
        null,
      ),
    ).toBeNull();
  });

  it("deals the sample agents out to real people and goes back to the sample without them", () => {
    const sampleOwners = agents.map((agent) => agent.owner);
    const samplePeople = [...people];
    applyPeople(toPeople([member("a", "Ana"), member("b", "Bruno")], MemberId.make("a")));

    expect(people).toEqual(["Ana", "Bruno"]);
    expect(Object.keys(team)).toEqual(["Ana", "Bruno"]);
    expect(new Set(agents.map((agent) => agent.owner))).toEqual(new Set(["Ana", "Bruno"]));
    const asked = agents.flatMap((agent): string[] =>
      agent.request ? [agent.request.person] : [],
    );
    expect(asked.length).toBeGreaterThan(0);
    expect(asked.every((person) => person === "Ana" || person === "Bruno")).toBe(true);

    applyPeople(null);
    expect(people).toEqual(samplePeople);
    expect(agents.map((agent) => agent.owner)).toEqual(sampleOwners);
  });
});
