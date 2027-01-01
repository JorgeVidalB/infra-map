/**
 * Inicio: lo primero que se ve con sesión (ADR-071). Lo urgente de todos los clientes, los clientes y por
 * dónde empezar. Solo lectura: cada cosa se hace en su pantalla.
 */
import { Link } from "@tanstack/react-router";
import { useCallback, useId, type ReactNode } from "react";
import type { ApiClient } from "../api/client.ts";
import type { Workspace } from "../api/parse.ts";
import { OpenFile } from "../components/OpenFile.tsx";
import { ErrorText, SECONDARY, useResource } from "../components/ui.tsx";
import type { OpenActions } from "../components/Welcome.tsx";
import { EXAMPLES } from "../graph/examples.ts";
import { count } from "../graph/health.ts";
import { IDLE_POLL_MS, usePolling } from "./analysis.tsx";
import { loadHome, loadStartOptions, type HomeData, type UrgentItem } from "./home-data.ts";
import { summaryText } from "./WorkspacesScreen.tsx";

const CARD = "rounded-xl border border-line bg-panel";
const CARD_TITLE = "text-lg font-semibold";

/** El titular y su explicación. Sin los datos no se dice que no hay nada urgente. */
function headline(
  workspaces: readonly Workspace[],
  data: HomeData | undefined,
): { title: string; text: string | undefined } {
  if (workspaces.length === 0) return { title: "Todavía no tienes clientes", text: undefined };
  if (data === undefined) return { title: "Inicio", text: undefined };
  const all = [...data.summaries.values()];
  const projects = all.reduce((total, item) => total + item.projectCount, 0);
  const urgent = all.reduce((total, item) => total + item.urgentCount, 0);
  if (projects === 0) {
    return { title: "Empieza con tu primer proyecto", text: "Aquí verás qué atender primero." };
  }
  const [only] = workspaces;
  const where =
    workspaces.length === 1 && only ? `en ${only.name}` : `de ${workspaces.length} clientes`;
  const total = `Tienes ${count(projects, "proyecto", "proyectos")} ${where}.`;
  if (urgent === 0) {
    return {
      title: "No hay nada urgente",
      text: `${total} Abre cada uno para ver qué falta por revisar.`,
    };
  }
  const rest = projects - urgent;
  const others =
    rest === 1 ? " El otro no tiene nada urgente." : ` Los otros ${rest} no tienen nada urgente.`;
  return {
    title:
      urgent === 1
        ? "1 proyecto necesita tu atención"
        : `${urgent} proyectos necesitan tu atención`,
    text: rest === 0 ? total : `${total}${others}`,
  };
}

export function HomeScreen({
  client,
  workspaces,
  canCreateWorkspaces,
  onFile,
  onExample,
}: OpenActions & {
  client: ApiClient;
  workspaces: Workspace[];
  canCreateWorkspaces: boolean;
}) {
  const load = useCallback(() => loadHome(client, workspaces), [client, workspaces]);
  const { result, refresh } = useResource(load);
  usePolling(refresh, IDLE_POLL_MS);
  const data = result?.ok ? result.value : undefined;
  const { title, text } = headline(workspaces, data);
  return (
    <div className="mx-auto w-full max-w-6xl">
      <h2 className="text-3xl font-semibold tracking-tight text-balance">{title}</h2>
      {text !== undefined && <p className="mt-2 text-muted">{text}</p>}
      {result === undefined && (
        <p role="status" className="mt-2 text-muted">
          Mirando cómo van tus proyectos…
        </p>
      )}
      <div className="mt-6 flex flex-wrap items-start gap-6">
        <div className="flex min-w-0 flex-[999_1_32rem] flex-col gap-6">
          {result?.ok === false && (
            <Section title="Lo primero">
              <div className="border-t border-line px-5 py-4">
                <ErrorText error={result.error} />
              </div>
            </Section>
          )}
          {data !== undefined && data.urgent.length > 0 && (
            <Section title="Lo primero">
              <ul>
                {data.urgent.map((item) => (
                  <UrgentRow key={`${item.workspace.id}/${item.project?.id ?? ""}`} item={item} />
                ))}
              </ul>
            </Section>
          )}
          <Clients workspaces={workspaces} data={data} canCreate={canCreateWorkspaces} />
        </div>
        <Start client={client} workspaces={workspaces} onFile={onFile} onExample={onExample} />
      </div>
    </div>
  );
}

function Section({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={CARD}>
      <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-4">
        <h3 id={id} className={CARD_TITLE}>
          {title}
        </h3>
        {action}
      </div>
      {children}
    </section>
  );
}

function UrgentRow({ item: { workspace, project, reasons } }: { item: UrgentItem }) {
  const [first, ...rest] = reasons;
  const name = project?.name ?? workspace.name;
  const label = `Ver qué pasa en ${name}`;
  return (
    <li className="flex flex-wrap items-center gap-x-5 gap-y-3 border-t border-line px-5 py-4">
      <div className="min-w-0 flex-[1_1_16rem]">
        <h4 className="font-semibold break-words">
          {name}
          {project && <span className="ml-2 text-sm font-normal text-muted">{workspace.name}</span>}
        </h4>
        <p className="mt-1 flex items-baseline gap-2">
          <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full bg-err" />
          <span className="min-w-0 break-words">{first}</span>
        </p>
        {rest.map((reason) => (
          <p key={reason} className="ml-4.5 text-sm break-words text-muted">
            {reason}
          </p>
        ))}
      </div>
      {project ? (
        <Link
          to="/w/$workspaceId/p/$projectId"
          params={{ workspaceId: workspace.id, projectId: project.id }}
          aria-label={label}
          className={SECONDARY}
        >
          Ver qué pasa
        </Link>
      ) : (
        <Link
          to="/w/$workspaceId"
          params={{ workspaceId: workspace.id }}
          aria-label={label}
          className={SECONDARY}
        >
          Ver qué pasa
        </Link>
      )}
    </li>
  );
}

function Clients({
  workspaces,
  data,
  canCreate,
}: {
  workspaces: Workspace[];
  data: HomeData | undefined;
  canCreate: boolean;
}) {
  const isCalm = ({ id }: Workspace) => (data?.summaries.get(id)?.urgentCount ?? 0) === 0;
  return (
    <Section
      title="Clientes"
      action={
        canCreate && (
          <Link to="/w" className={SECONDARY}>
            Nuevo cliente
          </Link>
        )
      }
    >
      {workspaces.length === 0 ? (
        <p className="border-t border-line px-5 py-4 text-muted">
          {canCreate
            ? "Crea el primero para empezar a añadir sus proyectos."
            : "Pide una invitación a quien lleve tu proyecto."}
        </p>
      ) : (
        <ul>
          {/* Los que tienen algo urgente, primero; a igualdad, por nombre, como llegan. */}
          {workspaces
            .toSorted((a, b) => Number(isCalm(a)) - Number(isCalm(b)))
            .map((workspace) => {
              const summary = data?.summaries.get(workspace.id);
              return (
                <li key={workspace.id} className="border-t border-line">
                  <Link
                    to="/w/$workspaceId"
                    params={{ workspaceId: workspace.id }}
                    className="flex items-center gap-3 px-5 py-3.5 hover:bg-sunken"
                  >
                    <span
                      aria-hidden="true"
                      className={`size-2.5 shrink-0 rounded-full ${isCalm(workspace) ? "bg-muted/40" : "bg-err"}`}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold break-words">{workspace.name}</span>
                      {summary && (
                        <span className="block text-sm text-muted">{summaryText(summary)}</span>
                      )}
                    </span>
                    <Icon path="M9 6l6 6-6 6" />
                  </Link>
                </li>
              );
            })}
        </ul>
      )}
    </Section>
  );
}

function Icon({ path }: { path: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="im-icon shrink-0">
      <path d={path} />
    </svg>
  );
}

const ROW = "flex w-full gap-3.5 rounded-lg py-3 text-left hover:text-accent";

function ActionText({ icon, title, text }: { icon: string; title: string; text: string }) {
  return (
    <>
      <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent">
        <Icon path={icon} />
      </span>
      <span className="min-w-0">
        <span className="block font-semibold">{title}</span>
        <span className="block text-sm text-muted">{text}</span>
      </span>
    </>
  );
}

/** Lleva a una pantalla de un cliente; si hay varios, antes pregunta en cuál. */
function ClientAction({
  to,
  owned,
  children,
}: {
  to: "/w/$workspaceId/repositorios" | "/w/$workspaceId/nuevo";
  owned: Workspace[];
  children: ReactNode;
}) {
  const [only] = owned;
  if (owned.length === 1 && only) {
    return (
      <Link to={to} params={{ workspaceId: only.id }} className={ROW}>
        {children}
      </Link>
    );
  }
  return (
    <details>
      <summary className={`${ROW} cursor-pointer list-none`}>{children}</summary>
      <p className="ml-13.5 text-sm font-medium">¿Para qué cliente?</p>
      <ul className="mb-2 ml-13.5">
        {owned.map(({ id, name }) => (
          <li key={id}>
            <Link
              to={to}
              params={{ workspaceId: id }}
              className="block py-1.5 text-sm break-words text-accent underline"
            >
              {name}
            </Link>
          </li>
        ))}
      </ul>
    </details>
  );
}

function Start({
  client,
  workspaces,
  onFile,
  onExample,
}: OpenActions & { client: ApiClient; workspaces: Workspace[] }) {
  const id = useId();
  // Conectar y crear son cosa de un dueño.
  const owned = workspaces.filter(({ role }) => role === "owner");
  const firstId = owned[0]?.id;
  const load = useCallback(() => loadStartOptions(client, firstId), [client, firstId]);
  const { result } = useResource(load);
  const options = result?.ok ? result.value : undefined;
  const [example] = EXAMPLES;
  return (
    <section aria-labelledby={id} className={`${CARD} min-w-0 flex-[1_1_18rem] px-5 pt-4 pb-2`}>
      <h3 id={id} className={CARD_TITLE}>
        Empezar algo
      </h3>
      <ul className="mt-1">
        {options?.canConnect && (
          <li>
            <ClientAction to="/w/$workspaceId/repositorios" owned={owned}>
              <ActionText
                icon="M6 3a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM6 15a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM18 5a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM6 9v6M18 11c0 4-6 3-10 5"
                title="Revisar un proyecto"
                text="Conecta su repositorio de GitHub y el mapa se crea solo."
              />
            </ClientAction>
          </li>
        )}
        {options?.canCreate && (
          <li>
            <ClientAction to="/w/$workspaceId/nuevo" owned={owned}>
              <ActionText
                icon="M12 5v14M5 12h14"
                title="Crear un proyecto"
                text="Elige las piezas y empieza desde cero."
              />
            </ClientAction>
          </li>
        )}
        <li>
          <OpenFile onFile={onFile} className={ROW}>
            <ActionText
              icon="M14 3H6v18h12V7zM14 3v4h4"
              title="Abrir un mapa guardado"
              text="Un archivo graph.json de tu computadora. No sale de tu navegador."
            />
          </OpenFile>
        </li>
      </ul>
      {example && (
        <p className="mt-1 border-t border-line py-3 text-sm">
          <button
            type="button"
            className="text-accent underline"
            onClick={() => onExample(example)}
          >
            Ver un proyecto de ejemplo
          </button>
        </p>
      )}
    </section>
  );
}
