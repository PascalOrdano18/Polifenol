import type { EnvironmentId, IntegrationEmail, IntegrationVercel } from "@t3tools/contracts";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { useAtomValue } from "@effect/atom-react";
import { T, useGT, Var } from "gt-react";
import { ExternalLinkIcon, MailIcon } from "lucide-react";
import { useId, useState, type ReactNode } from "react";

import { integrationEnvironment } from "../../state/integrations";
import { useAtomCommand } from "../../state/use-atom-command";
import { VercelIcon } from "../Icons";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { useSearchableSetting } from "./settingsSearch";
import { SettingsRow, SettingsSection } from "./settingsLayout";

type Failure = Parameters<typeof squashAtomCommandFailure>[0];

/** Runs one connect or disconnect, holding the row busy and keeping what the service answered. */
function useConnect() {
  const gt = useGT();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const run = async (action: () => Promise<object>, onSuccess: () => void = () => undefined) => {
    setBusy(true);
    setFailure(null);
    const result = await action();
    setBusy(false);
    // A command settles as a success or as a failure carrying its cause.
    if (!("cause" in result)) {
      onSuccess();
      return;
    }
    const error = squashAtomCommandFailure(result as Failure);
    setFailure(error instanceof Error ? error.message : gt`The request failed.`);
  };
  return { busy, failure, run };
}

/** The first of the two steps every pasted-key service has: a link to where the key is made. */
function CreateKeyRow(props: {
  readonly title: string;
  readonly description: string;
  readonly href: string;
  readonly label: ReactNode;
}) {
  return (
    <SettingsRow
      title={props.title}
      description={props.description}
      control={
        <Button
          size="sm"
          render={<a href={props.href} target="_blank" rel="noreferrer noopener" />}
        >
          {props.label}
          <ExternalLinkIcon aria-hidden className="size-3" />
        </Button>
      }
    />
  );
}

export function VercelSection({
  environmentId,
  vercel,
}: {
  readonly environmentId: EnvironmentId;
  readonly vercel: IntegrationVercel;
}) {
  const setting = useSearchableSetting();
  const gt = useGT();
  const tokenId = useId();
  const canEdit = useAtomValue(integrationEnvironment.connectVercel.permissionAtom(environmentId));
  const connect = useAtomCommand(integrationEnvironment.connectVercel, { reportFailure: false });
  const [token, setToken] = useState("");
  const { busy, failure, run } = useConnect();
  const submit = (value: string | null) =>
    run(
      () => connect({ environmentId, input: { token: value } }),
      () => setToken(""),
    );

  return (
    <SettingsSection
      {...setting("agent-integrations-vercel")}
      icon={<VercelIcon className="size-3.5" />}
      description={
        <T>
          Agents follow their deployments on Vercel: preview links, build logs, and, where you allow
          it, what production serves. They never see the token.
        </T>
      }
    >
      <fieldset disabled={!canEdit || busy} className="contents">
        {vercel.status === "connected" ? (
          <SettingsRow
            title={
              <span className="flex min-w-0 flex-wrap items-center gap-2">
                <span className="truncate">{vercel.account}</span>
                <Badge variant="success" size="sm">
                  <T>Connected</T>
                </Badge>
              </span>
            }
            description={
              <>
                {vercel.projects.length === 0
                  ? gt`The token reaches no projects yet.`
                  : gt`Projects: ${{ projects: vercel.projects.join(", ") }}. Each agent is given its own below.`}
                {failure ? <span className="block text-destructive">{failure}</span> : null}
              </>
            }
            control={
              <Button size="sm" variant="ghost-destructive" onClick={() => submit(null)}>
                <T>Disconnect</T>
              </Button>
            }
          />
        ) : (
          <>
            <CreateKeyRow
              title={gt`1. Create a token`}
              description={gt`On Vercel, create an access token scoped to the team your projects are in.`}
              href={vercel.createUrl}
              label={<T>Create on Vercel</T>}
            />
            <SettingsRow
              title={<label htmlFor={tokenId}>{gt`2. Paste the token`}</label>}
              description={
                <>
                  <T>It is stored on the server.</T>
                  {failure ? <span className="block text-destructive">{failure}</span> : null}
                </>
              }
              control={
                <div className="flex w-full min-w-0 items-center gap-2 @min-[32rem]/settings-row:w-80">
                  <Input
                    id={tokenId}
                    size="sm"
                    type="password"
                    autoComplete="off"
                    spellCheck={false}
                    value={token}
                    onChange={(event) => setToken(event.target.value)}
                  />
                  <Button
                    size="sm"
                    disabled={token.trim().length === 0}
                    onClick={() => submit(token.trim())}
                  >
                    <T>Connect</T>
                  </Button>
                </div>
              }
            />
          </>
        )}
      </fieldset>
    </SettingsSection>
  );
}

export function EmailSection({
  environmentId,
  email,
}: {
  readonly environmentId: EnvironmentId;
  readonly email: IntegrationEmail;
}) {
  const setting = useSearchableSetting();
  const gt = useGT();
  const keyId = useId();
  const canEdit = useAtomValue(integrationEnvironment.connectEmail.permissionAtom(environmentId));
  const connect = useAtomCommand(integrationEnvironment.connectEmail, { reportFailure: false });
  const [apiKey, setApiKey] = useState("");
  const [domain, setDomain] = useState("");
  const { busy, failure, run } = useConnect();
  const submit = (disconnect: boolean) =>
    run(
      () =>
        connect({
          environmentId,
          input: {
            account: disconnect
              ? null
              : { apiKey: apiKey.trim(), domain: domain.trim() === "" ? null : domain.trim() },
          },
        }),
      () => {
        setApiKey("");
        setDomain("");
      },
    );

  return (
    <SettingsSection
      {...setting("agent-integrations-email")}
      icon={<MailIcon className="size-3.5" />}
      description={
        <T>
          Each agent gets an address of its own on your domain to send from and receive at. No
          person&apos;s mailbox is involved.
        </T>
      }
    >
      <fieldset disabled={!canEdit || busy} className="contents">
        {email.status === "connected" ? (
          <SettingsRow
            title={
              <span className="flex min-w-0 flex-wrap items-center gap-2">
                <span className="truncate">{email.domain}</span>
                <Badge variant="success" size="sm">
                  <T>Connected</T>
                </Badge>
              </span>
            }
            description={
              <>
                <T>
                  Agents send and receive at addresses ending in @<Var>{email.domain}</Var>. Each
                  agent&apos;s address and recipients are set on it below.
                </T>
                {failure ? <span className="block text-destructive">{failure}</span> : null}
              </>
            }
            control={
              <Button size="sm" variant="ghost-destructive" onClick={() => submit(true)}>
                <T>Disconnect</T>
              </Button>
            }
          />
        ) : (
          <>
            <CreateKeyRow
              title={gt`1. Create an API key`}
              description={gt`On Resend, verify your domain, then create an API key with full access so agents can also receive.`}
              href={email.createUrl}
              label={<T>Create on Resend</T>}
            />
            <SettingsRow
              title={<label htmlFor={keyId}>{gt`2. Paste the key`}</label>}
              description={
                <>
                  <T>
                    Name the domain only if the key reaches several, or was made for sending only.
                  </T>
                  {failure ? <span className="block text-destructive">{failure}</span> : null}
                </>
              }
              control={
                <div className="flex w-full min-w-0 flex-col gap-2 @min-[32rem]/settings-row:w-80">
                  <Input
                    id={keyId}
                    size="sm"
                    type="password"
                    autoComplete="off"
                    spellCheck={false}
                    value={apiKey}
                    onChange={(event) => setApiKey(event.target.value)}
                  />
                  <div className="flex items-center gap-2">
                    <Input
                      size="sm"
                      autoComplete="off"
                      spellCheck={false}
                      aria-label={gt`Domain`}
                      placeholder={gt`Domain (optional)`}
                      value={domain}
                      onChange={(event) => setDomain(event.target.value)}
                    />
                    <Button
                      size="sm"
                      disabled={apiKey.trim().length === 0}
                      onClick={() => submit(false)}
                    >
                      <T>Connect</T>
                    </Button>
                  </div>
                </div>
              }
            />
          </>
        )}
      </fieldset>
    </SettingsSection>
  );
}
