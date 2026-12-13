import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  // One row at most: the organization is the server, so a second one cannot exist.
  yield* sql`
    CREATE TABLE IF NOT EXISTS organization (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      name TEXT NOT NULL,
      logo_asset_id TEXT,
      created_at TEXT NOT NULL
    )
  `;

  const memberColumns = yield* sql<{ readonly name: string }>`PRAGMA table_info(members)`;
  if (!memberColumns.some((column) => column.name === "joined_at")) {
    yield* sql`ALTER TABLE members ADD COLUMN joined_at TEXT`;
  }

  // A server someone already signed in to keeps working under a name an admin can change. A new
  // one has no sessions yet and stays unconfigured until its first admin sets it up.
  const [used] = yield* sql<{ readonly used: number }>`
    SELECT EXISTS (SELECT 1 FROM auth_sessions)
      OR EXISTS (SELECT 1 FROM members WHERE id != 'owner') AS used
  `;
  if (used?.used !== 1) return;
  yield* sql`
    INSERT OR IGNORE INTO organization (id, name, logo_asset_id, created_at)
    VALUES (1, 'My organization', NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  `;
  // Whoever has signed in already chose to; invites nobody has opened still ask for a name.
  yield* sql`
    UPDATE members SET joined_at = created_at
    WHERE joined_at IS NULL
      AND (id = 'owner' OR id IN (SELECT member_id FROM auth_sessions WHERE member_id IS NOT NULL))
  `;
});
