import { assert, it } from "@effect/vitest";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

import { runMigrations } from "../Migrations.ts";

const insertSession = (sessionId: string, memberId: string) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    yield* sql`
      INSERT INTO auth_sessions (session_id, subject, scopes, method, issued_at, expires_at, member_id)
      VALUES (${sessionId}, 'one-time-token', '["orchestration:read"]', 'browser-session-cookie',
        '2026-12-01T00:00:00.000Z', '2027-01-01T00:00:00.000Z', ${memberId})
    `;
  });

it.layer(NodeSqliteClient.layer({ filename: ":memory:" }))("138_Organization", (it) => {
  it.effect("names the organization of a server people already use, keeping its members", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* runMigrations({ toMigrationInclusive: 137 });
      yield* sql`
        INSERT INTO members (id, display_name, email, role, created_at, removed_at) VALUES
          ('ana', 'Ana', NULL, 'member', '2026-12-02T00:00:00.000Z', NULL),
          ('beto', 'Beto', NULL, 'member', '2026-12-03T00:00:00.000Z', NULL)
      `;
      yield* insertSession("owner-desktop", "owner");
      yield* insertSession("ana-laptop", "ana");
      yield* runMigrations();

      assert.deepStrictEqual(yield* sql`SELECT name, logo_asset_id FROM organization`, [
        { name: "My organization", logo_asset_id: null },
      ]);
      // Beto's invite was never opened, so he still confirms his name when he signs in.
      assert.deepStrictEqual(
        yield* sql`SELECT id, joined_at IS NOT NULL AS joined FROM members ORDER BY id`,
        [
          { id: "ana", joined: 1 },
          { id: "beto", joined: 0 },
          { id: "owner", joined: 1 },
        ],
      );
      assert.deepStrictEqual(yield* sql`SELECT COUNT(*) AS sessions FROM auth_sessions`, [
        { sessions: 2 },
      ]);
    }),
  );
});

it.layer(NodeSqliteClient.layer({ filename: ":memory:" }))("138_Organization new server", (it) => {
  it.effect("leaves a server nobody signed in to without an organization", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* runMigrations();
      assert.deepStrictEqual(yield* sql`SELECT * FROM organization`, []);
      assert.deepStrictEqual(yield* sql`SELECT id, joined_at FROM members`, [
        { id: "owner", joined_at: null },
      ]);
    }),
  );
});
