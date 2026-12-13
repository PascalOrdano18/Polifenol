import type { OrganizationLogoAssetId, OrganizationLogoUpload } from "@t3tools/contracts";

import { matchesImageSignature } from "../guest/guestAttachments.ts";

const EXTENSION_BY_MIME_TYPE = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
} as const satisfies Record<OrganizationLogoUpload["mimeType"], string>;

/** Logos live beside the database, one file per upload, named by their asset id. */
export const organizationLogoDirectory = (stateDir: string) => `${stateDir}/organization`;

export const organizationLogoPath = (stateDir: string, assetId: OrganizationLogoAssetId) =>
  `${organizationLogoDirectory(stateDir)}/${assetId}`;

export const organizationLogoFileName = (
  uuid: string,
  mimeType: OrganizationLogoUpload["mimeType"],
) => `${uuid}.${EXTENSION_BY_MIME_TYPE[mimeType]}`;

/** The upload's bytes, or null when they are not the image its type names. */
export const decodeOrganizationLogo = (upload: OrganizationLogoUpload): Uint8Array | null => {
  const bytes = new Uint8Array(Buffer.from(upload.dataBase64, "base64"));
  return bytes.length > 0 && matchesImageSignature(upload.mimeType, bytes.subarray(0, 16))
    ? bytes
    : null;
};
