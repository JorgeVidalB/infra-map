/**
 * Abrir una invitación (ADR-053, L6, y ADR-054, P1). El secreto llega tras `#`: se manda una vez a la
 * API, que lo deja en una cookie `HttpOnly`, y se quita de la barra de direcciones.
 */
import { useEffect, useState, type FormEvent } from "react";
import { useSession, type ApiClient } from "../api/client.ts";
import { failed, type ApiResult } from "../api/errors.ts";
import { isInvitationSecret, type ReceivedInvitation } from "../api/parse.ts";
import { deviceName } from "../api/passkeys.ts";
import { ErrorText, Field, INPUT, Loaded, Panel, PRIMARY, useAction } from "../components/ui.tsx";
import { LoginButton } from "./LoginPanel.tsx";
import { RecoveryCodes } from "./RecoveryCodes.tsx";
import { ROLE_NAMES } from "./roles.ts";

const GONE = {
  not_found: "la invitación no vale: ha caducado, ya se usó o la anularon. Pide otra",
};

/** Lee el secreto de la URL y lo quita. Sin él, vale la invitación guardada antes. */
async function openInvitation(
  client: ApiClient,
  secret: string,
): Promise<ApiResult<ReceivedInvitation>> {
  if (secret !== "") {
    if (!isInvitationSecret(secret)) return failed("not_found");
    const kept = await client.keepInvitation(secret);
    if (!kept.ok) return kept;
  }
  return client.receivedInvitation();
}

interface InvitationScreenProps {
  client: ApiClient;
  onEnter: (workspaceId: string) => void;
}

export function InvitationScreen({ client, onEnter }: InvitationScreenProps) {
  const [secret] = useState(() => location.hash.slice(1));
  const [result, setResult] = useState<ApiResult<ReceivedInvitation> | undefined>(undefined);
  const [created, setCreated] = useState<{ workspaceId: string; codes: string[] } | undefined>();

  useEffect(() => {
    let active = true;
    if (location.hash !== "") history.replaceState(history.state, "", location.pathname);
    void openInvitation(client, secret).then((next) => {
      if (active) setResult(next);
    });
    return () => {
      active = false;
    };
  }, [client, secret]);

  if (created) {
    return (
      <Panel title="Tu cuenta está lista">
        <RecoveryCodes codes={created.codes} onSaved={() => onEnter(created.workspaceId)} />
      </Panel>
    );
  }
  return (
    <Panel title="Te han invitado">
      {result && !result.ok ? (
        <ErrorText error={result.error} messages={GONE} />
      ) : (
        <Loaded result={result}>
          {(invitation) => (
            <>
              <p className="text-sm">
                <strong>{invitation.workspace}</strong> te invita como{" "}
                {ROLE_NAMES[invitation.role].toLowerCase()} ({invitation.email}).
              </p>
              <Choices
                client={client}
                onEnter={onEnter}
                onCreated={(workspaceId, codes) => setCreated({ workspaceId, codes })}
              />
            </>
          )}
        </Loaded>
      )}
    </Panel>
  );
}

function Choices({
  client,
  onEnter,
  onCreated,
}: InvitationScreenProps & { onCreated: (workspaceId: string, codes: string[]) => void }) {
  const session = useSession(client);
  const { busy, error, run } = useAction();

  const accept = async () => {
    const workspaceId = await run(client.acceptInvitation);
    if (workspaceId !== undefined) onEnter(workspaceId);
  };
  const signUp = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = String(new FormData(event.currentTarget).get("name") ?? "").trim();
    const account = await run(() => client.signUp({ name, keyName: deviceName() }));
    if (account) onCreated(account.workspaceId, account.recoveryCodes);
  };

  if (session.status === "loading") return null;
  if (session.status === "in") {
    return (
      <>
        <button
          type="button"
          className={`${PRIMARY} self-start`}
          disabled={busy}
          onClick={() => void accept()}
        >
          Aceptar como {session.account.user.email}
        </button>
        <ErrorText
          error={error}
          messages={{ ...GONE, already_exists: "ya eres miembro de este workspace" }}
        />
      </>
    );
  }
  return (
    <>
      <form onSubmit={(event) => void signUp(event)} className="flex flex-col gap-3">
        <Field label="Tu nombre (opcional)">
          <input name="name" maxLength={100} autoComplete="name" className={INPUT} />
        </Field>
        <p className="text-sm text-muted">
          Tu dispositivo creará una llave de acceso con la huella, la cara o el PIN. No hay
          contraseña.
        </p>
        <button type="submit" className={`${PRIMARY} self-start`} disabled={busy}>
          Crear mi cuenta
        </button>
        <ErrorText error={error} messages={GONE} />
      </form>
      <div className="flex flex-col gap-3 border-t border-line pt-4">
        <p className="text-sm text-muted">¿Ya tienes cuenta? Entra y acéptala con ella.</p>
        <LoginButton client={client} label="Entrar con mi llave" />
      </div>
    </>
  );
}
