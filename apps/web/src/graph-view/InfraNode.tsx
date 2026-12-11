/**
 * Tarjeta de un nodo en el lienzo (diseño del mock, ADR-022, L11): tipo, nombre, estado y una
 * línea secundaria. Si se puede entrar, la tarjeta entera es un botón (accesible con teclado).
 *
 * Todo el texto viene de un archivo no confiable (ADR-009): se pinta como texto de React.
 */
import type { Severity } from "@infra-map/graph-schema";
import { Handle, Position, type NodeProps } from "@xyflow/react";
import { memo, useContext } from "react";
import { KIND_LABELS } from "../graph/summary.ts";
import { EnterContext } from "./enter-context.ts";
import type { InfraFlowNode } from "./to-flow.ts";

const STATUS_LABELS: Readonly<Record<Severity | "none", string>> = {
  ok: "OK",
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
  const { node, enterable } = data;
  const onEnter = useContext(EnterContext);
  const status = node.status ?? "none";
  const classes = [
    "im-node",
    `k-${node.kind}`,
    node.ref ? "im-node-ref" : "",
    node.kind === "system" ? "im-node-big" : "",
    enterable ? "im-node-enterable" : "",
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
            <span className="sr-only">Estado: {STATUS_LABELS[status]}.</span>
          </span>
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
          onClick={() => onEnter(node.id)}
        >
          {body}
          <span className="sr-only">Entrar</span>
          <span className="im-node-drill">
            <ExpandIcon />
          </span>
        </button>
      ) : (
        <div className="im-node-body">{body}</div>
      )}
      <Handle type="source" position={Position.Right} isConnectable={false} className="im-handle" />
    </div>
  );
}

export const InfraNode = memo(InfraNodeView);
