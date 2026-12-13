import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  yield* sql`
    CREATE TABLE IF NOT EXISTS factory_messages (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      from_environment TEXT NOT NULL,
      from_thread TEXT NOT NULL,
      from_title TEXT NOT NULL,
      to_environment TEXT NOT NULL,
      to_thread TEXT NOT NULL,
      text TEXT NOT NULL,
      sent_at TEXT NOT NULL,
      waiting INTEGER NOT NULL
    )
  `;
  yield* sql`
    CREATE INDEX IF NOT EXISTS idx_factory_messages_waiting
    ON factory_messages (to_environment, sent_at) WHERE waiting = 1
  `;
  yield* sql`
    CREATE INDEX IF NOT EXISTS idx_factory_messages_pair
    ON factory_messages (from_environment, from_thread, to_environment, to_thread)
  `;
});
