import { assert, it } from "@effect/vitest";
import { OWNER_MEMBER_ID } from "@t3tools/contracts";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

import * as Members from "../Members.ts";
import { runMigrations } from "../Migrations.ts";

it.layer(NodeSqliteClient.layer({ filename: ":memory:" }))("137_Members", (it) => {
  it.effect("gives every existing session to an admin owner", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* runMigrations({ toMigrationInclusive: 136 });
      yield* sql`
        INSERT INTO auth_sessions (session_id, subject, scopes, method, issued_at, expires_at)
        VALUES ('before', 'one-time-token', '["orchestration:read"]', 'browser-session-cookie',
          '2026-12-01T00:00:00.000Z', '2027-01-01T00:00:00.000Z')
      `;
      yield* runMigrations();

      const members = yield* Members.MemberRepository.pipe(
        Effect.flatMap((repository) => repository.list()),
        Effect.provide(Members.layer),
      );
      assert.deepStrictEqual(
        members.map(({ id, displayName, role, removedAt }) => ({
          id,
          displayName,
          role,
          removedAt,
        })),
        [{ id: OWNER_MEMBER_ID, displayName: "Owner", role: "admin", removedAt: null }],
      );
      assert.deepStrictEqual(
        yield* sql`SELECT member_id FROM auth_sessions WHERE session_id = 'before'`,
        [{ member_id: OWNER_MEMBER_ID }],
      );
    }),
  );
});
