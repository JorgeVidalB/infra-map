/**
 * De una tarea a un cambio en GitHub (ADR-064): corregir el mapa, añadir una pieza, arreglar su problema del
 * informe, enlazar un PR ajeno o copiar el encargo. El PR se acepta en GitHub, y la tarea la cierra una persona.
 */
import { useState, type ReactNode } from "react";
import type { TaskMap } from "../App.tsx";
import type { ApiErrorCode, ApiResult } from "../api/errors.ts";
import type { Task, TaskPull } from "../api/parse.ts";
import { CopyText, ErrorText, Field, INPUT, SMALL, useAction } from "../components/ui.tsx";
import { brief } from "../graph/brief.ts";
import { viewOf } from "../graph/map-nodes.ts";
import { TIME } from "./analysis.tsx";
import { LINK } from "./proposals.tsx";

export interface ChangeActions {
  /** Por qué ahora no se puede proponer nada, si no se puede. */
  inactive: ReactNode;
  /** Prepara un cambio para esa tarea. Nada si aquí no se pueden proponer. */
  onStart: ((id: string) => void) | undefined;
  onLink: (id: string, number: number) => Promise<ApiResult<Task>>;
  onUnlink: (id: string) => Promise<ApiResult<Task>>;
}

const ERRORS: Partial<Record<ApiErrorCode, string>> = {
  not_found: "esta tarea o este proyecto ya no existe",
  server: "GitHub no respondió; prueba en unos minutos",
};

const PULLS: Record<TaskPull["state"], string> = {
  open: "pendiente de aceptar en GitHub",
  merged:
    "aceptado. Comprueba que todo funciona y cierra la tarea; el mapa nuevo puede tardar un par de minutos",
  closed: "cerrado sin aceptar",
};

/** El cambio de una tarea y cómo va. */
export function PullStatus({
  task: { id, title, state: taskState, pull },
  onUnlink,
}: {
  task: Task;
  onUnlink: ChangeActions["onUnlink"] | undefined;
}) {
  const { busy, error, run } = useAction();
  if (pull === undefined) return null;
  const { number, state, url, checkedAt } = pull;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-line px-3 py-2">
      <span className="min-w-0">
        Cambio nº {number}: {PULLS[state]}.{" "}
        {state === "open" && (
          <span className="text-xs text-muted">Mirado: {TIME.format(checkedAt)}</span>
        )}
      </span>
      <a href={url} rel="noreferrer" className={LINK}>
        {state === "open" ? "Revisar en GitHub" : "Ver en GitHub"}
      </a>
      {onUnlink && (
        <button
          type="button"
          className={SMALL}
          disabled={busy}
          aria-label={`Quitar el cambio de ${title}`}
          onClick={() => void run(() => onUnlink(id))}
        >
          Quitar de la tarea
        </button>
      )}
      {onUnlink && (taskState === "doing" || taskState === "review") && (
        <span className="basis-full text-xs text-muted">
          Si lo quitas, la tarea vuelve a «Pendiente». En GitHub no cambia nada.
        </span>
      )}
      <ErrorText error={error} messages={ERRORS} />
    </div>
  );
}

/** Los caminos para resolver una tarea sin cerrar. */
export function ChangeOptions({
  task,
  map: { nodes, report, onShowNode, onShowScreen },
  inactive,
  onStart,
  onLink,
}: { task: Task; map: TaskMap } & Omit<ChangeActions, "onUnlink">) {
  const problem = task.ruleId
    ? report.problems.find(({ ruleId }) => ruleId === task.ruleId)
    : undefined;
  const start = (run: (id: string) => void) => {
    run(task.id);
    const node = nodes.items.find(({ id }) => id === task.pieces[0]?.id);
    if (node) onShowNode(viewOf(node), node.id);
    else onShowScreen("map");
  };
  const hasOpenPull = task.pull?.state === "open";
  return (
    <details>
      <summary className="cursor-pointer font-medium">Cómo resolverla</summary>
      <div className="mt-3 flex flex-col gap-4">
        {problem && (
          <Option text="El informe explica cómo se arregla. Si Infra Map puede arreglarlo, lo ofrece ahí.">
            <button type="button" className={SMALL} onClick={() => onShowScreen("report")}>
              Ver el problema en el informe
            </button>
          </Option>
        )}
        {!hasOpenPull && onStart && inactive === undefined && (
          <>
            <Option text="Corrige cómo sale una pieza en el mapa (no cambia lo que ven tus clientes) o añade al proyecto una pieza nueva.">
              <button type="button" className={SMALL} onClick={() => start(onStart)}>
                Corregir el mapa o añadir una pieza
              </button>
            </Option>
            <LinkPull onLink={(number) => onLink(task.id, number)} />
          </>
        )}
        {!hasOpenPull && inactive !== undefined && <p>{inactive}</p>}
        <Option text="Para cambiar el producto, como un texto, un color o una función, mándale el encargo a quien programa.">
          <CopyText
            label="Copiar el encargo"
            target={task.title}
            text={brief(task, nodes, problem)}
          />
        </Option>
      </div>
    </details>
  );
}

function Option({ text, children }: { text: string; children: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-2">
      <p className="text-muted">{text}</p>
      {children}
    </div>
  );
}

const NUMBER = /^[1-9][0-9]{0,8}$/;

function LinkPull({ onLink }: { onLink: (number: number) => Promise<ApiResult<Task>> }) {
  const [number, setNumber] = useState("");
  const { busy, error, run } = useAction();
  const link = async () => {
    if ((await run(() => onLink(Number(number)))) !== undefined) setNumber("");
  };
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (NUMBER.test(number)) void link();
      }}
    >
      <Field label="¿Ya hay un cambio en GitHub? Escribe su número">
        <input
          required
          inputMode="numeric"
          pattern={NUMBER.source}
          title="Solo el número de la propuesta (PR)"
          placeholder="12"
          value={number}
          disabled={busy}
          onChange={(event) => setNumber(event.target.value)}
          className={INPUT}
        />
      </Field>
      <button type="submit" className={SMALL} disabled={busy}>
        {busy ? "Buscando…" : "Enlazar"}
      </button>
      <p className="basis-full text-xs text-muted">
        Al enlazarlo, la tarea pasa a «En curso» o, si ya está aceptado, a «Por comprobar».
      </p>
      <ErrorText error={error} messages={ERRORS} />
    </form>
  );
}

/** Mientras se prepara: qué tarea se está resolviendo. */
export function WorkingBanner({ title, onStop }: { title: string; onStop: () => void }) {
  return (
    <div className="mx-5 mb-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-accent px-3 py-2 text-sm">
      <span role="status" className="min-w-0 flex-1 basis-60 break-words">
        Cambio para la tarea «{title}»: corrige cómo sale una pieza en el mapa o añade una nueva. Al
        proponerlo, quedará enlazado con ella.
      </span>
      <button type="button" className={SMALL} onClick={onStop}>
        Dejarlo
      </button>
    </div>
  );
}
