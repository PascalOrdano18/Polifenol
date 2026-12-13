import * as Schema from "effect/Schema";
import { describe, expect, it } from "vite-plus/test";

import { MemberId } from "./baseSchemas.ts";
import { OWNER_MEMBER_ID } from "./members.ts";
import {
  ProviderInstanceConfigMap,
  ProviderInstanceEnvironmentVariable,
  ProviderInstanceId,
  providerInstanceOwner,
} from "./providerInstance.ts";

const decodeEnvironmentVariable = Schema.decodeUnknownSync(ProviderInstanceEnvironmentVariable);
const decodeInstances = Schema.decodeUnknownSync(ProviderInstanceConfigMap);

describe("ProviderInstanceEnvironmentVariable", () => {
  it("treats a stored reference as sensitive even when the flag is missing or false", () => {
    const secret = { provider: "onepassword", reference: "op://Private/item/field" };
    expect(decodeEnvironmentVariable({ name: "API_KEY", secret })).toMatchObject({
      value: secret,
      sensitive: true,
    });
    expect(decodeEnvironmentVariable({ name: "API_KEY", sensitive: false, secret }).sensitive).toBe(
      true,
    );
  });
});

describe("providerInstanceOwner", () => {
  it("gives instances saved before members to the owner", () => {
    const instances = decodeInstances({
      claude: { driver: "claude" },
      claude_work: { driver: "claude", config: { homePath: "~/.claude_work" } },
      claude_ana: { driver: "claude", ownerMemberId: "ana" },
    });
    expect(providerInstanceOwner(instances[ProviderInstanceId.make("claude")])).toBe(
      OWNER_MEMBER_ID,
    );
    expect(providerInstanceOwner(instances[ProviderInstanceId.make("claude_work")])).toBe(
      OWNER_MEMBER_ID,
    );
    expect(providerInstanceOwner(instances[ProviderInstanceId.make("claude_ana")])).toBe(
      MemberId.make("ana"),
    );
  });
});
