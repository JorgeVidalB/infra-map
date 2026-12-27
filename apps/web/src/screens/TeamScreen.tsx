/** Equipo de un workspace, solo para dueños (ADR-053, L4–L6): miembros, invitaciones y tokens. */
import { useCallback, useState, type FormEvent } from "react";
import type { ApiClient } from "../api/client.ts";
import { ROLES, type Role } from "../api/parse.ts";
import {
  ConfirmButton,
  ErrorText,
  Field,
  formatDate,
  INPUT,
  Loaded,
  Panel,
  PRIMARY,
  ShownOnce,
  useAction,
  useResource,
} from "../components/ui.tsx";
import { ChangeError } from "./ChangeError.tsx";
import { ConfirmDelete } from "./ConfirmDelete.tsx";
import { ROLE_NAMES } from "./roles.ts";
import { WORKSPACE_NAME_MAX } from "./WorkspacesScreen.tsx";

interface TeamProps {
  client: ApiClient;
  workspaceId: string;
}

const ROW =
  "flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line p-3 text-sm";
const FORM = "flex flex-wrap items-end gap-3";

function RoleOptions() {
  return ROLES.map((role) => (
    <option key={role} value={role}>
      {ROLE_NAMES[role]}
    </option>
  ));
}

function asRole(value: unknown): Role {
  return ROLES.find((role) => role === value) ?? "viewer";
}

export function TeamScreen({
  client,
  workspaceId,
  workspaceName,
  userId,
  onSelfChange,
  onDeleted,
}: TeamProps & {
  workspaceName: string;
  userId: string;
  /** La persona se ha cambiado el rol o ha salido: su acceso ya es otro. */
  onSelfChange: () => void;
  /** El workspace ya no existe. */
  onDeleted: () => void;
}) {
  return (
    <>
      <Members
        client={client}
        workspaceId={workspaceId}
        userId={userId}
        onSelfChange={onSelfChange}
      />
      <Invitations client={client} workspaceId={workspaceId} />
      <Tokens client={client} workspaceId={workspaceId} />
      <Rename client={client} workspaceId={workspaceId} workspaceName={workspaceName} />
      <Panel title="Borrar el workspace">
        <ConfirmDelete
          button="Borrar el workspace"
          target={`el workspace ${workspaceName}`}
          phrase={workspaceName}
          fieldLabel="Escribe el nombre del workspace para confirmar"
          remove={() => client.deleteWorkspace(workspaceId)}
          onDeleted={onDeleted}
          renderError={(error) => <ChangeError key={String(error)} client={client} error={error} />}
        >
          Se borrarán para siempre <strong className="break-words">{workspaceName}</strong>, sus
          proyectos, sus mapas y sus tokens, para todo el equipo. Tu código en GitHub no se toca; si
          ya no usas la app, desinstálala allí.
        </ConfirmDelete>
      </Panel>
    </>
  );
}

function Rename({ client, workspaceId, workspaceName }: TeamProps & { workspaceName: string }) {
  const { busy, error, run } = useAction();
  const [name, setName] = useState(workspaceName);
  const [saved, setSaved] = useState<string | undefined>(undefined);
  const next = name.trim();
  const rename = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!(await run(() => client.renameWorkspace(workspaceId, next)))) return;
    setName(next);
    setSaved(next);
  };
  return (
    <Panel title="Nombre del workspace">
      <form onSubmit={(event) => void rename(event)} className={FORM}>
        <Field label="Nombre nuevo">
          <input
            required
            maxLength={WORKSPACE_NAME_MAX}
            autoComplete="off"
            className={INPUT}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </Field>
        <button
          type="submit"
          className={PRIMARY}
          disabled={busy || next === "" || next === workspaceName}
        >
          Cambiar el nombre
        </button>
      </form>
      {saved === name && (
        <p role="status" className="text-sm">
          Nombre cambiado.
        </p>
      )}
      <ErrorText error={error} messages={{ bad_response: "revisa el nombre" }} />
    </Panel>
  );
}

function Members({
  client,
  workspaceId,
  userId,
  onSelfChange,
}: TeamProps & { userId: string; onSelfChange: () => void }) {
  const load = useCallback(() => client.members(workspaceId), [client, workspaceId]);
  const { result, reload } = useResource(load);
  const { busy, error, run } = useAction();
  const changed = (id: string) => (id === userId ? onSelfChange() : reload());
  const setRole = async (id: string, role: Role) => {
    if (await run(() => client.setRole(workspaceId, id, role))) changed(id);
  };
  const remove = async (id: string) => {
    if (await run(() => client.removeMember(workspaceId, id))) changed(id);
  };
  return (
    <Panel title="Miembros">
      <Loaded result={result}>
        {(members) => (
          <ul className="flex flex-col gap-2">
            {members.map((member) => (
              <li key={member.userId} className={ROW}>
                <span className="min-w-0 break-words">
                  <span className="font-medium">{member.name ?? member.email}</span>
                  {member.userId === userId && " (tú)"}
                  {member.name && <span className="block text-xs text-muted">{member.email}</span>}
                </span>
                <span className="flex items-center gap-2">
                  <select
                    aria-label={`Rol de ${member.email}`}
                    value={member.role}
                    disabled={busy}
                    onChange={(event) => void setRole(member.userId, asRole(event.target.value))}
                    className={INPUT}
                  >
                    <RoleOptions />
                  </select>
                  <ConfirmButton
                    label="Quitar"
                    target={member.email}
                    disabled={busy}
                    onConfirm={() => void remove(member.userId)}
                  />
                </span>
              </li>
            ))}
          </ul>
        )}
      </Loaded>
      <ErrorText error={error} />
      <p className="text-xs text-muted">
        Al quitar a un dueño, revoca también los tokens que conozca.
      </p>
    </Panel>
  );
}

function Invitations({ client, workspaceId }: TeamProps) {
  const load = useCallback(() => client.invitations(workspaceId), [client, workspaceId]);
  const { result, reload } = useResource(load);
  const { busy, error, run } = useAction();
  const [link, setLink] = useState<string | undefined>(undefined);
  const invite = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const email = String(data.get("email") ?? "").trim();
    const url = await run(() => client.invite(workspaceId, email, asRole(data.get("role"))));
    if (url === undefined) return;
    form.reset();
    setLink(url);
    reload();
  };
  const revoke = async (id: string) => {
    if (await run(() => client.revokeInvitation(workspaceId, id))) reload();
  };
  return (
    <Panel title="Invitaciones">
      <form onSubmit={(event) => void invite(event)} className={FORM}>
        <Field label="Correo">
          <input name="email" type="email" required maxLength={254} className={INPUT} />
        </Field>
        <Field label="Rol">
          <select name="role" defaultValue="viewer" className={INPUT}>
            <RoleOptions />
          </select>
        </Field>
        <button type="submit" className={PRIMARY} disabled={busy}>
          Crear invitación
        </button>
      </form>
      <ErrorText error={error} messages={{ bad_response: "revisa el correo" }} />
      {link && (
        <ShownOnce label="Enlace de invitación" value={link}>
          Envía este enlace solo a esa persona: quien lo abra primero entra. Sirve una vez, caduca
          en 7 días y <strong>no se vuelve a mostrar</strong>.
        </ShownOnce>
      )}
      <Loaded result={result}>
        {(invitations) =>
          invitations.length === 0 ? (
            <p className="text-sm text-muted">No hay invitaciones pendientes.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {invitations.map((invitation) => (
                <li key={invitation.id} className={ROW}>
                  <span className="min-w-0 break-words">
                    <span className="font-medium">{invitation.email}</span>
                    <span className="block text-xs text-muted">
                      {ROLE_NAMES[invitation.role]} · caduca el {formatDate(invitation.expiresAt)}
                    </span>
                  </span>
                  <ConfirmButton
                    label="Anular"
                    target={invitation.email}
                    disabled={busy}
                    onConfirm={() => void revoke(invitation.id)}
                  />
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
    </Panel>
  );
}

function Tokens({ client, workspaceId }: TeamProps) {
  const load = useCallback(() => client.tokens(workspaceId), [client, workspaceId]);
  const { result, reload } = useResource(load);
  const { busy, error, run } = useAction();
  const [token, setToken] = useState<string | undefined>(undefined);
  const create = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const created = await run(() =>
      client.createToken(workspaceId, {
        name: String(data.get("name") ?? "").trim(),
        canWrite: data.get("scope") === "write",
        days: Number(data.get("days")),
      }),
    );
    if (created === undefined) return;
    form.reset();
    setToken(created);
    reload();
  };
  const revoke = async (id: string) => {
    if (await run(() => client.revokeToken(workspaceId, id))) reload();
  };
  return (
    <Panel title="Tokens para la CLI">
      <p className="text-sm text-muted">
        Sirven para subir análisis con <code>infra-map push</code> desde un ordenador o una CI.
      </p>
      <form onSubmit={(event) => void create(event)} className={FORM}>
        <Field label="Nombre">
          <input name="name" required maxLength={100} className={INPUT} />
        </Field>
        <Field label="Permiso">
          <select name="scope" defaultValue="write" className={INPUT}>
            <option value="write">Leer y subir</option>
            <option value="read">Solo leer</option>
          </select>
        </Field>
        <Field label="Días">
          <input
            name="days"
            type="number"
            min={1}
            max={365}
            defaultValue={90}
            required
            className={`${INPUT} w-24`}
          />
        </Field>
        <button type="submit" className={PRIMARY} disabled={busy}>
          Crear token
        </button>
      </form>
      <ErrorText error={error} messages={{ bad_response: "revisa el nombre y los días" }} />
      {token && (
        <ShownOnce label="Token" value={token}>
          Guárdalo como secreto en la variable <code>INFRA_MAP_TOKEN</code>.{" "}
          <strong>No se vuelve a mostrar.</strong>
        </ShownOnce>
      )}
      <Loaded result={result}>
        {(tokens) =>
          tokens.length === 0 ? (
            <p className="text-sm text-muted">No hay tokens activos.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {tokens.map((item) => (
                <li key={item.id} className={ROW}>
                  <span className="min-w-0 break-words">
                    <span className="font-medium">{item.name}</span>
                    <span className="block text-xs text-muted">
                      {item.canWrite ? "Leer y subir" : "Solo leer"} · caduca el{" "}
                      {formatDate(item.expiresAt)}
                    </span>
                  </span>
                  <ConfirmButton
                    label="Revocar"
                    target={item.name}
                    disabled={busy}
                    onConfirm={() => void revoke(item.id)}
                  />
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
    </Panel>
  );
}
