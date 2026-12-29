/**
 * Añadir una pieza nueva al proyecto (ADR-062): se elige plantilla, nombre y carpeta, se ven los archivos y
 * se abre un PR, que se sigue aquí hasta que alguien lo acepta en GitHub.
 *
 * Qué nombres y carpetas sirven lo decide la API.
 */
import { useCallback, useEffect, useId, useState, type ReactNode } from "react";
import type { OpenedMap } from "../App.tsx";
import type { ApiClient } from "../api/client.ts";
import type { ApiErrorCode } from "../api/errors.ts";
import type { NewPiece, Piece, PiecePreview, TemplateId } from "../api/parse.ts";
import {
  ErrorText,
  Field,
  INPUT,
  PRIMARY,
  SECONDARY,
  SMALL,
  useAction,
} from "../components/ui.tsx";
import type { PieceHints } from "../graph/new-piece.ts";
import { safeUrl } from "../graph/safe-url.ts";
import { IDLE_POLL_MS, TIME, usePolling } from "./analysis.tsx";
import { summarizeChecks } from "./checks.tsx";
import { Inactive, LINK, type ProposeOptions } from "./proposals.tsx";

/** El máximo de la API. */
const NAME_MAX = 40;

const TEMPLATES: Record<TemplateId, { label: string; what: string }> = {
  "web-react": {
    label: "Web (React)",
    what: "Una web con una pantalla de inicio, lista para cambiar. Hecha con React, Vite y TypeScript.",
  },
  "api-go": {
    label: "API en Go",
    what: "Un servicio que responde a peticiones, con una ruta para saber si funciona. Hecho en Go con Gin.",
  },
  "api-python": {
    label: "API en Python",
    what: "Un servicio que responde a peticiones, con una ruta para saber si funciona. Hecho en Python con FastAPI.",
  },
};

const LANGUAGES = { go: "Go", python: "Python" } as const;

/** La API del lenguaje que ya usa el proyecto va antes que la otra. */
const orderFor = ({ apiLanguage }: PieceHints): TemplateId[] =>
  apiLanguage === "python"
    ? ["api-python", "web-react", "api-go"]
    : apiLanguage === "go"
      ? ["api-go", "web-react", "api-python"]
      : ["web-react", "api-go", "api-python"];

const isPending = (piece: Piece | undefined) =>
  piece?.state === "open" || piece?.state === "creating";

/** Qué pintar sobre el informe y el mapa para añadir piezas; nada si la API no puede. */
export function usePieces({
  client,
  workspaceId,
  projectId,
  editing,
  canPropose,
  activateLink,
  connected,
  hasNewMap,
  task,
}: ProposeOptions) {
  const [data, setData] = useState<{ enabled: boolean; items: Piece[] }>({
    enabled: false,
    items: [],
  });
  const reload = useCallback(async () => {
    const result = await client.pieces(workspaceId);
    // Si falla, se queda lo último que se supo.
    if (result.ok) setData(result.value);
  }, [client, workspaceId]);
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- solo cambia el estado tras el await
    void reload();
  }, [reload]);

  const last = data.items.find((item) => item.projectId === projectId);
  // Una que se cerró solo interesa a quien la vio abierta.
  const [watched, setWatched] = useState(false);
  if (isPending(last) && !watched) setWatched(true);

  const isOpen = last?.state === "open";
  const check = useCallback(async () => {
    // Quien solo mira ve lo último que se supo.
    if (isOpen && canPropose) await client.refreshPiece(workspaceId, projectId);
    await reload();
  }, [client, workspaceId, projectId, canPropose, isOpen, reload]);
  // Al abrir el proyecto y mientras siga abierta.
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- solo cambia el estado tras el await
    if (isOpen) void check();
  }, [isOpen, check]);
  usePolling(
    useCallback(() => void check(), [check]),
    IDLE_POLL_MS,
  );

  if (!data.enabled || !connected) return undefined;

  return ({ generatedAt }: OpenedMap, hints: PieceHints): ReactNode => {
    // En un mapa posterior, la pieza aceptada ya se ve.
    const isShown =
      last !== undefined &&
      (isPending(last) ||
        (last.state === "merged" && last.checkedAt >= generatedAt) ||
        (last.state === "closed" && watched));
    return (
      <div className="mx-5 mb-3 flex flex-col gap-3 empty:hidden">
        {isShown && (
          <PieceStatus
            piece={last}
            hasNewMap={hasNewMap}
            onUpdate={
              canPropose
                ? async () => {
                    const result = await client.refreshPiece(workspaceId, projectId);
                    await reload();
                    return result;
                  }
                : undefined
            }
          />
        )}
        {canPropose && !isPending(last) && (
          <AddPiece
            hints={hints}
            blocked={
              editing.data.projects.includes(projectId) ? undefined : (
                <Inactive activateLink={activateLink} />
              )
            }
            onPreview={(piece) => client.previewPiece(workspaceId, projectId, piece)}
            onSend={async (piece) => {
              const result = await client.proposePiece(workspaceId, projectId, {
                ...piece,
                taskId: task.id,
              });
              // Al fallar también: puede que ya no haya permiso o que otra persona haya propuesto una.
              await Promise.all([reload(), editing.reload()]);
              if (result.ok) await task.onProposed();
              return result;
            }}
          />
        )}
      </div>
    );
  };
}

const ERRORS: Partial<Record<ApiErrorCode, string>> = {
  not_found: "este proyecto ya no tiene un repositorio que podamos leer",
  proposal_open: "este proyecto ya tiene otra pieza pendiente de aceptar",
  server: "GitHub no respondió, y no se ha propuesto nada; prueba en unos minutos",
};

function AddPiece({
  hints,
  blocked,
  onPreview,
  onSend,
}: {
  hints: PieceHints;
  /** Por qué ahora no se puede, si no se puede. */
  blocked: ReactNode;
  onPreview: (piece: NewPiece) => ReturnType<ApiClient["previewPiece"]>;
  onSend: (piece: NewPiece) => ReturnType<ApiClient["proposePiece"]>;
}) {
  const templates = orderFor(hints);
  const [open, setOpen] = useState(false);
  const [template, setTemplate] = useState<TemplateId>(templates[0] ?? "web-react");
  const [name, setName] = useState("");
  const [folder, setFolder] = useState(hints.folders[0] ?? "");
  const [preview, setPreview] = useState<PiecePreview | undefined>(undefined);
  const { busy, error, run } = useAction();
  const title = useId();
  const piece = { template, name: name.trim(), folder };

  if (!open) {
    return (
      <button type="button" className={`${SMALL} self-start`} onClick={() => setOpen(true)}>
        Añadir pieza
      </button>
    );
  }
  if (blocked !== undefined) {
    return (
      <p role="status" className="rounded-lg border border-line p-3 text-sm">
        {blocked}
      </p>
    );
  }
  return (
    <section
      aria-labelledby={title}
      className="flex max-h-[60vh] flex-col gap-3 overflow-y-auto rounded-lg border border-accent p-3 text-sm"
    >
      <h2 id={title} className="font-medium">
        Añadir una pieza
      </h2>
      {preview === undefined ? (
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void run(() => onPreview(piece)).then(setPreview);
          }}
        >
          <fieldset className="flex flex-col gap-2" disabled={busy}>
            <legend className="mb-1 font-medium">Qué quieres añadir</legend>
            {templates.map((id) => (
              <label key={id} className="flex items-start gap-2">
                <input
                  type="radio"
                  name="plantilla"
                  className="mt-1"
                  checked={template === id}
                  onChange={() => setTemplate(id)}
                />
                <span>
                  <span className="font-medium">{TEMPLATES[id].label}</span>
                  <span className="block text-xs text-muted">{TEMPLATES[id].what}</span>
                </span>
              </label>
            ))}
            {hints.apiLanguage && (
              <p className="text-xs text-muted">
                Sale primero la API en {LANGUAGES[hints.apiLanguage]} porque el proyecto ya usa ese
                lenguaje.
              </p>
            )}
          </fieldset>
          <div className="flex flex-wrap gap-3">
            <Field label="Nombre">
              <input
                autoFocus
                required
                value={name}
                maxLength={NAME_MAX}
                disabled={busy}
                placeholder="zona-clientes"
                autoCapitalize="none"
                spellCheck={false}
                onChange={(event) => setName(event.target.value)}
                className={INPUT}
              />
            </Field>
            <Field label="Carpeta">
              <select
                value={folder}
                disabled={busy}
                onChange={(event) => setFolder(event.target.value)}
                className={INPUT}
              >
                {hints.folders.map((path) => (
                  <option key={path} value={path}>
                    {path === "" ? "La principal del proyecto" : path}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <p className="text-xs text-muted">
            El nombre, en minúsculas, sin espacios ni tildes; puedes usar números y guiones.
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="submit" className={PRIMARY} disabled={busy}>
              {busy ? "Comprobando…" : "Ver qué se creará"}
            </button>
            <button
              type="button"
              className={SECONDARY}
              disabled={busy}
              onClick={() => setOpen(false)}
            >
              Cancelar
            </button>
          </div>
        </form>
      ) : (
        <>
          <p>
            <strong className="font-semibold">{TEMPLATES[template].label}: </strong>
            {TEMPLATES[template].what}
          </p>
          <div className="flex flex-col gap-1">
            <h3 className="font-semibold">
              Archivos nuevos, en la carpeta{" "}
              <span className="font-mono break-all">{preview.path}</span>
            </h3>
            <ul className="columns-2 font-mono text-xs break-all text-muted sm:columns-3">
              {preview.files.map((file) => (
                <li key={file}>{file}</li>
              ))}
            </ul>
          </div>
          <p>
            <strong className="font-semibold">Qué falta después: </strong>
            la pieza queda en el código, pero no se publica sola en internet ni se conecta con las
            demás. De eso se encarga quien programa.
          </p>
          <p className="text-xs text-muted">
            Se abre una propuesta (un PR) en GitHub. No cambia ningún archivo que ya tengas, y la
            pieza sale en el mapa cuando alguien la acepte.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              autoFocus
              className={PRIMARY}
              disabled={busy}
              onClick={() =>
                void run(() => onSend(piece)).then((sent) => {
                  if (!sent) return;
                  setOpen(false);
                  setPreview(undefined);
                  setName("");
                })
              }
            >
              {busy ? "Proponiendo…" : "Proponer pieza"}
            </button>
            <button
              type="button"
              className={SECONDARY}
              disabled={busy}
              onClick={() => setPreview(undefined)}
            >
              Volver
            </button>
          </div>
        </>
      )}
      <ErrorText error={error} messages={ERRORS} />
    </section>
  );
}

const STATES: Record<Piece["state"], string> = {
  creating: "Creando la propuesta en GitHub…",
  open: "Pieza pendiente de aceptar en GitHub",
  merged: "La pieza se aceptó.",
  closed: "La propuesta de la pieza se cerró sin aceptarla: el código sigue igual.",
};

function PieceStatus({
  piece: { state, url: link, path, checks, author, checkedAt },
  hasNewMap,
  onUpdate,
}: {
  piece: Piece;
  hasNewMap: boolean;
  onUpdate: (() => ReturnType<ApiClient["refreshPiece"]>) | undefined;
}) {
  const { busy, error, run } = useAction();
  const isOpen = state === "open";
  const url = safeUrl(link);
  // Sin comprobaciones no se dice nada: puede que aún no hayan empezado.
  const summary =
    isOpen && checks.length > 0 ? summarizeChecks({ allowed: true, checks }) : undefined;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-line px-3 py-2 text-sm">
      <span role="status" className="min-w-0 break-words">
        {STATES[state]}
        {state === "merged" &&
          !hasNewMap &&
          " Saldrá en el mapa en unos minutos, y te avisaremos aquí."}
        {isOpen && (
          <>
            {`: ${path}`}
            {author !== undefined && `, de ${author}`}.{" "}
            {summary && <span className={summary.tone}>{summary.text} </span>}
            <span className="text-xs text-muted">Mirado: {TIME.format(checkedAt)}</span>
          </>
        )}
      </span>
      {url && (
        <a href={url} rel="noreferrer" className={LINK}>
          {isOpen ? "Revisar la pieza en GitHub" : "Ver en GitHub"}
        </a>
      )}
      {isOpen && onUpdate && (
        <button type="button" className={SMALL} disabled={busy} onClick={() => void run(onUpdate)}>
          Actualizar la pieza
        </button>
      )}
      <ErrorText error={error} messages={ERRORS} />
    </div>
  );
}
