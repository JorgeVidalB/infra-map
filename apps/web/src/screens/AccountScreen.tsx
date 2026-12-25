/**
 * Mi cuenta (ADR-054, P4): llaves, códigos y sesiones. La API exige haber entrado hace poco para
 * cambiar algo; si no, se pide la llave otra vez y se repite el clic.
 */
import { useState, type FormEvent } from "react";
import type { ApiClient } from "../api/client.ts";
import type { Account, Passkey } from "../api/parse.ts";
import { deviceName } from "../api/passkeys.ts";
import {
  ConfirmButton,
  ErrorText,
  Field,
  formatDate,
  INPUT,
  Loaded,
  Panel,
  PRIMARY,
  SECONDARY,
  useAction,
  useResource,
} from "../components/ui.tsx";
import { ChangeError } from "./ChangeError.tsx";
import { ConfirmDelete } from "./ConfirmDelete.tsx";
import { RecoveryCodes } from "./RecoveryCodes.tsx";

interface AccountScreenProps {
  client: ApiClient;
  account: Account;
  onLogout: () => void;
}

export function AccountScreen({ client, account, onLogout }: AccountScreenProps) {
  const { result, reload } = useResource(client.passkeys);
  return (
    <>
      <Panel title="Mi cuenta">
        <p className="text-sm">
          {account.user.name && <strong>{account.user.name} · </strong>}
          {account.user.email}
        </p>
        <LogoutEverywhere client={client} onLogout={onLogout} />
      </Panel>
      <Panel title="Llaves de acceso">
        <p className="text-sm text-muted">
          Ten al menos dos, en dispositivos distintos: si pierdes una, entras con la otra.
        </p>
        <Loaded result={result}>
          {(keys) => <Keys client={client} items={keys.items} onChange={reload} />}
        </Loaded>
      </Panel>
      <Panel title="Códigos de recuperación">
        <Loaded result={result}>
          {(keys) => <Codes client={client} left={keys.recoveryCodesLeft} onChange={reload} />}
        </Loaded>
      </Panel>
      <Panel title="Borrar mi cuenta">
        <DeleteAccount client={client} email={account.user.email} onDeleted={onLogout} />
      </Panel>
    </>
  );
}

function DeleteAccount({
  client,
  email,
  onDeleted,
}: {
  client: ApiClient;
  email: string;
  onDeleted: () => void;
}) {
  return (
    <>
      <p className="text-sm text-muted">
        Si eres el único dueño de un workspace, antes haz dueño a otra persona o bórralo.
      </p>
      <ConfirmDelete
        button="Borrar mi cuenta"
        target="mi cuenta"
        phrase={email}
        fieldLabel="Escribe tu correo para confirmar"
        remove={client.deleteAccount}
        onDeleted={onDeleted}
        renderError={(error) => (
          <ChangeError
            key={String(error)}
            client={client}
            error={error}
            messages={{
              last_owner:
                "eres el único dueño de un workspace: haz dueño a otra persona o bórralo antes",
            }}
          />
        )}
      >
        Se borrarán para siempre tu cuenta, tus llaves y tus códigos, y saldrás de todos tus
        workspaces. Los proyectos se quedan en ellos.
      </ConfirmDelete>
    </>
  );
}

function LogoutEverywhere({ client, onLogout }: Pick<AccountScreenProps, "client" | "onLogout">) {
  const { busy, error, run } = useAction();
  const logout = async () => {
    if (await run(() => client.logout(true))) onLogout();
  };
  return (
    <>
      <button
        type="button"
        className={`${SECONDARY} self-start`}
        disabled={busy}
        onClick={() => void logout()}
      >
        Cerrar todas mis sesiones
      </button>
      <ErrorText error={error} />
    </>
  );
}

function Keys({
  client,
  items,
  onChange,
}: {
  client: ApiClient;
  items: Passkey[];
  onChange: () => void;
}) {
  const { busy, error, run } = useAction();
  const remove = async (id: string) => {
    if (await run(() => client.deletePasskey(id))) onChange();
  };
  const add = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const keyName = String(new FormData(event.currentTarget).get("keyName") ?? "").trim();
    if (await run(() => client.addPasskey(keyName))) onChange();
  };
  return (
    <>
      <ul className="flex flex-col gap-2">
        {items.map((key) => (
          <li
            key={key.id}
            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line p-3"
          >
            <span className="min-w-0">
              <span className="font-medium break-words">{key.name}</span>
              <span className="block text-xs text-muted">
                Creada el {formatDate(key.createdAt)}
                {key.lastUsedAt && ` · usada el ${formatDate(key.lastUsedAt)}`}
                {key.backedUp ? " · con copia en tu cuenta" : " · solo en ese dispositivo"}
              </span>
            </span>
            <ConfirmButton
              label="Borrar"
              target={key.name}
              disabled={busy}
              onConfirm={() => void remove(key.id)}
            />
          </li>
        ))}
      </ul>
      <form onSubmit={(event) => void add(event)} className="flex flex-wrap items-end gap-3">
        <Field label="Nombre de la llave nueva">
          <input
            name="keyName"
            required
            maxLength={100}
            defaultValue={deviceName()}
            className={INPUT}
          />
        </Field>
        <button type="submit" className={PRIMARY} disabled={busy}>
          Añadir una llave
        </button>
      </form>
      <ChangeError key={String(busy)} client={client} error={error} />
    </>
  );
}

function Codes({
  client,
  left,
  onChange,
}: {
  client: ApiClient;
  left: number;
  onChange: () => void;
}) {
  const [codes, setCodes] = useState<string[] | undefined>(undefined);
  const { busy, error, run } = useAction();
  const renew = async () => {
    const next = await run(client.renewRecoveryCodes);
    if (!next) return;
    setCodes(next);
    onChange();
  };
  if (codes) return <RecoveryCodes codes={codes} onSaved={() => setCodes(undefined)} />;
  return (
    <>
      <p className={`text-sm ${left < 3 ? "text-warn" : "text-muted"}`}>
        Te {left === 1 ? "queda 1 código" : `quedan ${left} códigos`} sin usar. Si creas otros,
        estos dejan de valer.
      </p>
      <button
        type="button"
        className={`${SECONDARY} self-start`}
        disabled={busy}
        onClick={() => void renew()}
      >
        Crear códigos nuevos
      </button>
      <ChangeError key={String(busy)} client={client} error={error} />
    </>
  );
}
