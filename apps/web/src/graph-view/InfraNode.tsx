/**
 * Tarjeta de un nodo en el lienzo (diseño del mock, ADR-022, L11): tipo, nombre, estado y una
 * línea secundaria. La tarjeta entera es un botón (accesible con teclado): si tiene hijos, entra;
 * si no (o es un ref), lo selecciona para el panel de detalle (tarea 4.4, ADR-024, D2).
 *
 * Con una lente elegida (tarea 5.4, ADR-030, W4), el punto muestra el estado de esa lente y un
 * contador con sus alertas; un nodo sin datos de la lente se atenúa y lo dice en texto (W6).
 *
 * Todo el texto viene de un archivo no confiable (ADR-009): se pinta como texto de React.
 */
import type { Severity } from "@infra-map/graph-schema";
import { Handle, Position, type NodeProps } from "@xyflow/react";
import { memo, useContext } from "react";
import { ALL_LENSES } from "../graph/lenses.ts";
import { KIND_LABELS, LENS_LABELS } from "../graph/summary.ts";
import { NodeActionsContext } from "./node-actions.ts";
import type { InfraFlowNode } from "./to-flow.ts";

const STATUS_LABELS: Readonly<Record<Severity | "none", string>> = {
  info: "Informativo",
  ok: "Sin avisos",
  warn: "Atención",
  error: "Falla",
  none: "Sin hallazgos",
};

function ExpandIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="im-icon">
      <path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" />
    </svg>
  );
}

function InfraNodeView({ data }: NodeProps<InfraFlowNode>) {
  const { node, enterable, selected, lens, dimmed, tasks } = data;
  const actions = useContext(NodeActionsContext);
  const lensName = lens === ALL_LENSES ? undefined : LENS_LABELS[lens];
  const stat = lens === ALL_LENSES ? undefined : node.lenses?.[lens];
  const status = (lens === ALL_LENSES ? node.status : stat?.worst) ?? "none";
  const alerts = stat?.alerts ?? 0;
  const classes = [
    "im-node",
    `k-${node.kind}`,
    node.ref ? "im-node-ref" : "",
    node.kind === "system" ? "im-node-big" : "",
    enterable ? "im-node-enterable" : "",
    selected ? "im-node-selected" : "",
    dimmed ? "im-node-dim" : "",
  ]
    .filter(Boolean)
    .join(" ");

  const body = (
    <>
      <span className="im-node-kind">
        <i aria-hidden="true" />
        {KIND_LABELS[node.kind]}
        {node.ref ? " · ref" : ""}
      </span>
      <span className="im-node-name">{node.name}</span>
      <span className="im-node-meta">
        {node.kind !== "actor" && (
          <span className={`im-dot im-dot-${status}`} title={STATUS_LABELS[status]}>
            <span className="sr-only">
              {lensName === undefined ? "Estado" : `Estado en ${lensName.toLowerCase()}`}:{" "}
              {STATUS_LABELS[status]}.
            </span>
          </span>
        )}
        {alerts > 0 && (
          <span className={`im-badge im-badge-${status}`}>
            {alerts}
            <span className="sr-only"> {alerts === 1 ? "alerta" : "alertas"}.</span>
          </span>
        )}
        {tasks > 0 && (
          <span
            className="im-badge im-badge-task"
            title={tasks === 1 ? "1 tarea sin cerrar" : `${tasks} tareas sin cerrar`}
          >
            <span aria-hidden="true">✎ </span>
            {tasks}
            <span className="sr-only"> {tasks === 1 ? "tarea" : "tareas"} sin cerrar.</span>
          </span>
        )}
        {dimmed && lensName !== undefined && (
          <span className="sr-only">Sin datos en la lente {lensName}.</span>
        )}
        {node.meta && <span className="im-node-meta-text">{node.meta}</span>}
      </span>
    </>
  );

  return (
    <div className={classes} data-testid={`node-${node.id}`} data-node-id={node.id}>
      <Handle type="target" position={Position.Left} isConnectable={false} className="im-handle" />
      {enterable ? (
        <button
          type="button"
          className="im-node-body nodrag nopan"
          onClick={() => actions.enter(node.id)}
        >
          {body}
          <span className="sr-only">Entrar</span>
          <span className="im-node-drill">
            <ExpandIcon />
          </span>
        </button>
      ) : (
        <button
          type="button"
          aria-pressed={selected}
          className="im-node-body nodrag nopan"
          onClick={() => actions.select(node.id)}
        >
          {body}
        </button>
      )}
      <Handle type="source" position={Position.Right} isConnectable={false} className="im-handle" />
    </div>
  );
}

export const InfraNode = memo(InfraNodeView);
