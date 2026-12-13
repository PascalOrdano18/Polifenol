import * as Schema from "effect/Schema";

import { TrimmedNonEmptyString } from "./baseSchemas.ts";

/**
 * The organization this server belongs to. A server holds at most one: the organization is the
 * server, so everyone who signs in to it is one of its members.
 */
export const OrganizationName = TrimmedNonEmptyString.check(Schema.isMaxLength(80));
export type OrganizationName = typeof OrganizationName.Type;

/** A logo file in the server's state directory; a new upload gets a new id. */
export const OrganizationLogoAssetId = TrimmedNonEmptyString.check(
  Schema.isPattern(/^[0-9a-f-]{36}\.(?:png|jpg|webp|gif)$/u),
);
export type OrganizationLogoAssetId = typeof OrganizationLogoAssetId.Type;

export const Organization = Schema.Struct({
  name: OrganizationName,
  logoAssetId: Schema.optionalKey(OrganizationLogoAssetId),
  createdAt: Schema.DateTimeUtc,
});
export type Organization = typeof Organization.Type;

/** Sets up a server that has no organization yet; the caller becomes the member named here. */
export const OrganizationCreateInput = Schema.Struct({
  name: OrganizationName,
  displayName: TrimmedNonEmptyString,
});
export type OrganizationCreateInput = typeof OrganizationCreateInput.Type;

export const ORGANIZATION_LOGO_MIME_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
] as const;
export const ORGANIZATION_LOGO_MAX_BYTES = 512 * 1024;

export const OrganizationLogoUpload = Schema.Struct({
  mimeType: Schema.Literals(ORGANIZATION_LOGO_MIME_TYPES),
  dataBase64: Schema.String.check(
    Schema.isMaxLength(Math.ceil(ORGANIZATION_LOGO_MAX_BYTES / 3) * 4),
  ),
});
export type OrganizationLogoUpload = typeof OrganizationLogoUpload.Type;

/** `logo: null` removes the logo; an absent field keeps its value. */
export const OrganizationUpdateInput = Schema.Struct({
  name: Schema.optionalKey(OrganizationName),
  logo: Schema.optionalKey(Schema.NullOr(OrganizationLogoUpload)),
});
export type OrganizationUpdateInput = typeof OrganizationUpdateInput.Type;

export class OrganizationError extends Schema.TaggedError<OrganizationError>()(
  "OrganizationError",
  {
    reason: Schema.Literals(["exists", "not_configured", "invalid_logo", "storage"]),
    message: Schema.String,
    cause: Schema.optionalKey(Schema.Defect()),
  },
) {}
