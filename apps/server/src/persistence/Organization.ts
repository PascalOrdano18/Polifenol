import * as Context from "effect/Context";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import * as SqlSchema from "effect/sql/SqlSchema";

import { OrganizationLogoAssetId } from "@t3tools/contracts";

import {
  type OrganizationRepositoryError,
  PersistenceDecodeError,
  PersistenceSqlError,
} from "./Errors.ts";

export const OrganizationRecord = Schema.Struct({
  name: Schema.String,
  logoAssetId: Schema.NullOr(OrganizationLogoAssetId),
  createdAt: Schema.DateTimeUtcFromString,
});
export type OrganizationRecord = typeof OrganizationRecord.Type;

export const CreateOrganizationInput = Schema.Struct({
  name: Schema.String,
  createdAt: Schema.DateTimeUtcFromString,
});
export type CreateOrganizationInput = typeof CreateOrganizationInput.Type;

/** Absent fields keep their value; `logoAssetId: null` clears the logo. */
export const UpdateOrganizationInput = Schema.Struct({
  name: Schema.optionalKey(Schema.String),
  logoAssetId: Schema.optionalKey(Schema.NullOr(OrganizationLogoAssetId)),
});
export type UpdateOrganizationInput = typeof UpdateOrganizationInput.Type;

export class OrganizationRepository extends Context.Service<
  OrganizationRepository,
  {
    readonly get: () => Effect.Effect<
      Option.Option<OrganizationRecord>,
      OrganizationRepositoryError
    >;
    /** None when the server already has an organization. */
    readonly create: (
      input: CreateOrganizationInput,
    ) => Effect.Effect<Option.Option<OrganizationRecord>, OrganizationRepositoryError>;
    /** None when the server has no organization yet. */
    readonly update: (
      input: UpdateOrganizationInput,
    ) => Effect.Effect<Option.Option<OrganizationRecord>, OrganizationRepositoryError>;
  }
>()("t3/persistence/Organization/OrganizationRepository") {}

const toRepositoryError =
  (operation: string) =>
  (cause: unknown): OrganizationRepositoryError =>
    Schema.isSchemaError(cause)
      ? PersistenceDecodeError.fromSchemaError(`${operation}:decode`, cause)
      : new PersistenceSqlError({ operation: `${operation}:query`, cause });

/** @public */
export const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  const columns = sql`
    name AS "name",
    logo_asset_id AS "logoAssetId",
    created_at AS "createdAt"
  `;

  const getRow = SqlSchema.findOneOption({
    Request: Schema.Void,
    Result: OrganizationRecord,
    execute: () => sql`SELECT ${columns} FROM organization WHERE id = 1`,
  });

  const insertRow = SqlSchema.findOneOption({
    Request: CreateOrganizationInput,
    Result: OrganizationRecord,
    execute: ({ name, createdAt }) =>
      sql`
        INSERT INTO organization (id, name, logo_asset_id, created_at)
        VALUES (1, ${name}, NULL, ${createdAt})
        ON CONFLICT (id) DO NOTHING
        RETURNING ${columns}
      `,
  });

  const updateRow = SqlSchema.findOneOption({
    Request: UpdateOrganizationInput,
    Result: OrganizationRecord,
    execute: ({ name, logoAssetId }) =>
      sql`
        UPDATE organization
        SET name = COALESCE(${name ?? null}, name),
          logo_asset_id = ${logoAssetId === undefined ? sql`logo_asset_id` : logoAssetId}
        WHERE id = 1
        RETURNING ${columns}
      `,
  });

  const get: OrganizationRepository["Service"]["get"] = () =>
    getRow(undefined).pipe(
      NodeSqliteClient.readOnly,
      Effect.mapError(toRepositoryError("OrganizationRepository.get")),
    );

  const create: OrganizationRepository["Service"]["create"] = (input) =>
    insertRow(input).pipe(Effect.mapError(toRepositoryError("OrganizationRepository.create")));

  const update: OrganizationRepository["Service"]["update"] = (input) =>
    updateRow(input).pipe(Effect.mapError(toRepositoryError("OrganizationRepository.update")));

  return { get, create, update } satisfies OrganizationRepository["Service"];
});

export const layer = Layer.effect(OrganizationRepository, make);
