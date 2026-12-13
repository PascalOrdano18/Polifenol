import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  yield* sql`
    CREATE TABLE IF NOT EXISTS members (
      id TEXT PRIMARY KEY,
      display_name TEXT NOT NULL,
      email TEXT,
      role TEXT NOT NULL CHECK (role IN ('admin', 'member')),
      created_at TEXT NOT NULL,
      removed_at TEXT
    )
  `;
  // Every session from before members existed acts for the owner, so nobody loses access.
  yield* sql`
    INSERT OR IGNORE INTO members (id, display_name, email, role, created_at, removed_at)
    VALUES ('owner', 'Owner', NULL, 'admin', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), NULL)
  `;

  const sessionColumns = yield* sql<{ readonly name: string }>`
    PRAGMA table_info(auth_sessions)
  `;
  if (!sessionColumns.some((column) => column.name === "member_id")) {
    yield* sql`ALTER TABLE auth_sessions ADD COLUMN member_id TEXT`;
  }
  yield* sql`UPDATE auth_sessions SET member_id = 'owner' WHERE member_id IS NULL`;
  yield* sql`
    CREATE INDEX IF NOT EXISTS idx_auth_sessions_member
    ON auth_sessions(member_id, revoked_at)
  `;

  const pairingLinkColumns = yield* sql<{ readonly name: string }>`
    PRAGMA table_info(auth_pairing_links)
  `;
  if (!pairingLinkColumns.some((column) => column.name === "member_id")) {
    yield* sql`ALTER TABLE auth_pairing_links ADD COLUMN member_id TEXT`;
  }
});
