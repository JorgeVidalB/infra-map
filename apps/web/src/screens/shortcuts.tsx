/** Los accesos rápidos del menú (ADR-074): empezar algo desde cualquier pantalla. */
import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useSession, type ApiClient } from "../api/client.ts";
import type { Workspace } from "../api/parse.ts";
import { OpenFile } from "../components/OpenFile.tsx";
import type { OpenActions } from "../components/Welcome.tsx";
import { EXAMPLES } from "../graph/examples.ts";
import { ItemContent, ITEM_BASE, MenuGroup } from "./menu-items.tsx";
import { loadStartOptions, type StartOptions } from "./start-options.ts";
import { NEW_CLIENT_HASH } from "./WorkspacesScreen.tsx";

type ClientScreen = "/w/$workspaceId/repositorios" | "/w/$workspaceId/nuevo";

interface ShortcutsProps extends OpenActions {
  client: ApiClient;
  compact: boolean;
  /** Ensancha el menú: la lista de clientes no cabe en uno encogido. */
  onExpand: () => void;
  /** Al elegir algo: en pantallas estrechas cierra el menú. */
  onChosen: () => void;
}

const NOTHING: StartOptions = { canConnect: false, canCreate: false };

function useStartOptions(client: ApiClient, workspaceId: string | undefined): StartOptions {
  const [options, setOptions] = useState(NOTHING);
  useEffect(() => {
    if (workspaceId === undefined) return undefined;
    let active = true;
    void loadStartOptions(client, workspaceId).then((next) => {
      if (active) setOptions(next);
    });
    return () => {
      active = false;
    };
  }, [client, workspaceId]);
  return workspaceId === undefined ? NOTHING : options;
}

export function Shortcuts({
  client,
  compact,
  onExpand,
  onChosen,
  onFile,
  onExample,
}: ShortcutsProps) {
  const session = useSession(client);
  const account = session.status === "in" ? session.account : undefined;
  // Conectar y crear son cosa de un dueño.
  const owned = account?.workspaces.filter(({ role }) => role === "owner") ?? [];
  const { canConnect, canCreate } = useStartOptions(client, owned[0]?.id);
  const [example] = EXAMPLES;
  const title = (label: string) => (compact ? label : undefined);
  const shared = { owned, compact, onExpand, onChosen };
  return (
    <MenuGroup label="Accesos rápidos" compact={compact}>
      {canConnect && (
        <ClientAction
          {...shared}
          to="/w/$workspaceId/repositorios"
          icon="review"
          label="Revisar un proyecto"
        />
      )}
      {canCreate && (
        <ClientAction {...shared} to="/w/$workspaceId/nuevo" icon="add" label="Crear un proyecto" />
      )}
      {account?.user.canCreateWorkspaces && (
        <Link
          to="/w"
          hash={NEW_CLIENT_HASH}
          activeOptions={{ exact: true, includeHash: true }}
          title={title("Nuevo cliente")}
          className={ITEM_BASE}
          onClick={onChosen}
        >
          <ItemContent icon="newClient" label="Nuevo cliente" compact={compact} />
        </Link>
      )}
      <OpenFile
        className={ITEM_BASE}
        title={title("Abrir un mapa")}
        onFile={(file) => {
          onChosen();
          onFile(file);
        }}
      >
        <ItemContent icon="open" label="Abrir un mapa" compact={compact} />
      </OpenFile>
      {example && (
        <button
          type="button"
          title={title("Ver un ejemplo")}
          className={ITEM_BASE}
          onClick={() => {
            onChosen();
            onExample(example);
          }}
        >
          <ItemContent icon="example" label="Ver un ejemplo" compact={compact} />
        </button>
      )}
    </MenuGroup>
  );
}

/** Lleva a una pantalla de un cliente; si hay varios, antes pregunta en cuál. */
function ClientAction({
  to,
  icon,
  label,
  owned,
  compact,
  onExpand,
  onChosen,
}: Pick<ShortcutsProps, "compact" | "onExpand" | "onChosen"> & {
  to: ClientScreen;
  icon: "review" | "add";
  label: string;
  owned: Workspace[];
}) {
  const [asking, setAsking] = useState(false);
  const [only] = owned;
  const title = compact ? label : undefined;
  if (owned.length === 1 && only) {
    return (
      <Link
        to={to}
        params={{ workspaceId: only.id }}
        title={title}
        className={ITEM_BASE}
        onClick={onChosen}
      >
        <ItemContent icon={icon} label={label} compact={compact} />
      </Link>
    );
  }
  const isOpen = asking && !compact;
  return (
    <>
      <button
        type="button"
        aria-expanded={isOpen}
        title={title}
        className={ITEM_BASE}
        onClick={() => {
          if (compact) onExpand();
          setAsking(!isOpen);
        }}
      >
        <ItemContent icon={icon} label={label} compact={compact} />
      </button>
      {isOpen && (
        <div className="mb-2 ml-11 flex flex-col text-sm">
          <p className="text-xs text-muted">¿Para qué cliente?</p>
          <ul>
            {owned.map(({ id, name }) => (
              <li key={id}>
                <Link
                  to={to}
                  params={{ workspaceId: id }}
                  className="block py-1.5 text-accent underline wrap-anywhere"
                  onClick={onChosen}
                >
                  {name}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
