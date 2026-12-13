import * as Context from "effect/Context";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import * as SqlSchema from "effect/sql/SqlSchema";

import { MemberId, MemberRole } from "@t3tools/contracts";

import {
  type MemberRepositoryError,
  PersistenceDecodeError,
  type PersistenceErrorCorrelation,
  PersistenceSqlError,
} from "./Errors.ts";

export const MemberRecord = Schema.Struct({
  id: MemberId,
  displayName: Schema.String,
  email: Schema.NullOr(Schema.String),
  role: MemberRole,
  createdAt: Schema.DateTimeUtcFromString,
  joinedAt: Schema.NullOr(Schema.DateTimeUtcFromString),
  removedAt: Schema.NullOr(Schema.DateTimeUtcFromString),
});
export type MemberRecord = typeof MemberRecord.Type;

export const CreateMemberInput = Schema.Struct({
  id: MemberId,
  displayName: Schema.String,
  email: Schema.NullOr(Schema.String),
  role: MemberRole,
  createdAt: Schema.DateTimeUtcFromString,
  joinedAt: Schema.NullOr(Schema.DateTimeUtcFromString),
});
export type CreateMemberInput = typeof CreateMemberInput.Type;

export const GetMemberByIdInput = Schema.Struct({ id: MemberId });
export type GetMemberByIdInput = typeof GetMemberByIdInput.Type;

/**
 * Changes a member who has not been removed; absent fields keep their value. `joinedAt` is kept
 * once set, so it records the first time they confirmed their name.
 */
export const UpdateMemberInput = Schema.Struct({
  id: MemberId,
  displayName: Schema.optionalKey(Schema.String),
  role: Schema.optionalKey(MemberRole),
  joinedAt: Schema.optionalKey(Schema.DateTimeUtcFromString),
});
export type UpdateMemberInput = typeof UpdateMemberInput.Type;

export const RemoveMemberInput = Schema.Struct({
  id: MemberId,
  removedAt: Schema.DateTimeUtcFromString,
});
export type RemoveMemberInput = typeof RemoveMemberInput.Type;

export class MemberRepository extends Context.Service<
  MemberRepository,
  {
    readonly list: () => Effect.Effect<ReadonlyArray<MemberRecord>, MemberRepositoryError>;
    readonly getById: (
      input: GetMemberByIdInput,
    ) => Effect.Effect<Option.Option<MemberRecord>, MemberRepositoryError>;
    readonly create: (input: CreateMemberInput) => Effect.Effect<void, MemberRepositoryError>;
    /** None when the member does not exist or was removed. */
    readonly update: (
      input: UpdateMemberInput,
    ) => Effect.Effect<Option.Option<MemberRecord>, MemberRepositoryError>;
    /** None when the member does not exist or was already removed. */
    readonly remove: (
      input: RemoveMemberInput,
    ) => Effect.Effect<Option.Option<MemberRecord>, MemberRepositoryError>;
  }
>()("t3/persistence/Members/MemberRepository") {}

function toPersistenceSqlOrDecodeError(
  sqlOperation: string,
  decodeOperation: string,
  correlation?: PersistenceErrorCorrelation,
) {
  return (cause: unknown): MemberRepositoryError =>
    Schema.isSchemaError(cause)
      ? PersistenceDecodeError.fromSchemaError(decodeOperation, cause, correlation)
      : new PersistenceSqlError({
          operation: sqlOperation,
          ...(correlation === undefined ? {} : { correlation }),
          cause,
        });
}

/** @public */
export const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  const columns = sql`
    id AS "id",
    display_name AS "displayName",
    email AS "email",
    role AS "role",
    created_at AS "createdAt",
    joined_at AS "joinedAt",
    removed_at AS "removedAt"
  `;

  const listRows = SqlSchema.findAll({
    Request: Schema.Void,
    Result: MemberRecord,
    execute: () => sql`SELECT ${columns} FROM members ORDER BY created_at ASC, id ASC`,
  });

  const getRowById = SqlSchema.findOneOption({
    Request: GetMemberByIdInput,
    Result: MemberRecord,
    execute: ({ id }) => sql`SELECT ${columns} FROM members WHERE id = ${id}`,
  });

  const insertRow = SqlSchema.void({
    Request: CreateMemberInput,
    execute: (input) =>
      sql`
        INSERT INTO members (id, display_name, email, role, created_at, joined_at, removed_at)
        VALUES (
          ${input.id},
          ${input.displayName},
          ${input.email},
          ${input.role},
          ${input.createdAt},
          ${input.joinedAt},
          NULL
        )
      `,
  });

  const updateRow = SqlSchema.findOneOption({
    Request: UpdateMemberInput,
    Result: MemberRecord,
    execute: ({ id, displayName, role, joinedAt }) =>
      sql`
        UPDATE members
        SET display_name = COALESCE(${displayName ?? null}, display_name),
          role = COALESCE(${role ?? null}, role),
          joined_at = COALESCE(joined_at, ${joinedAt ?? null})
        WHERE id = ${id}
          AND removed_at IS NULL
        RETURNING ${columns}
      `,
  });

  const removeRow = SqlSchema.findOneOption({
    Request: RemoveMemberInput,
    Result: MemberRecord,
    execute: ({ id, removedAt }) =>
      sql`
        UPDATE members
        SET removed_at = ${removedAt}
        WHERE id = ${id}
          AND removed_at IS NULL
        RETURNING ${columns}
      `,
  });

  const list: MemberRepository["Service"]["list"] = () =>
    listRows(undefined).pipe(
      NodeSqliteClient.readOnly,
      Effect.mapError(
        toPersistenceSqlOrDecodeError(
          "MemberRepository.list:query",
          "MemberRepository.list:decodeRows",
        ),
      ),
    );

  const getById: MemberRepository["Service"]["getById"] = (input) =>
    getRowById(input).pipe(
      NodeSqliteClient.readOnly,
      Effect.mapError(
        toPersistenceSqlOrDecodeError(
          "MemberRepository.getById:query",
          "MemberRepository.getById:decodeRow",
          { memberId: input.id },
        ),
      ),
    );

  const create: MemberRepository["Service"]["create"] = (input) =>
    insertRow(input).pipe(
      Effect.mapError(
        toPersistenceSqlOrDecodeError(
          "MemberRepository.create:query",
          "MemberRepository.create:encodeRequest",
          { memberId: input.id },
        ),
      ),
    );

  const update: MemberRepository["Service"]["update"] = (input) =>
    updateRow(input).pipe(
      Effect.mapError(
        toPersistenceSqlOrDecodeError(
          "MemberRepository.update:query",
          "MemberRepository.update:decodeRow",
          { memberId: input.id },
        ),
      ),
    );

  const remove: MemberRepository["Service"]["remove"] = (input) =>
    removeRow(input).pipe(
      Effect.mapError(
        toPersistenceSqlOrDecodeError(
          "MemberRepository.remove:query",
          "MemberRepository.remove:decodeRow",
          { memberId: input.id },
        ),
      ),
    );

  return { list, getById, create, update, remove } satisfies MemberRepository["Service"];
});

export const layer = Layer.effect(MemberRepository, make);
