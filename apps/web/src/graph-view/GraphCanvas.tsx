/**
 * Lienzo del mapa (tarea 4.2, ADR-002, ADR-022, L8). Recibe una vista ya calculada (con
 * posiciones) y la pinta con React Flow. Es el único punto de la app que conoce React Flow: si
 * algún día hace falta WebGL, se cambia este módulo sin tocar el resto.
 */
import "@xyflow/react/dist/style.css";
import {
  Background,
  BackgroundVariant,
  Controls,
  ReactFlow,
  type AriaLabelConfig,
} from "@xyflow/react";
import { useMemo } from "react";
import type { LaidOutView, PlacedNode } from "../graph/layout.ts";
import { EnterContext } from "./enter-context.ts";
import { InfraEdge } from "./InfraEdge.tsx";
import { InfraNode } from "./InfraNode.tsx";
import { toFlow } from "./to-flow.ts";

interface GraphCanvasProps {
  view: LaidOutView;
  /** Si se puede entrar en un nodo (los "ref" nunca). */
  canEnter: (node: PlacedNode) => boolean;
  onEnter: (nodeId: string) => void;
}

/** Fuera del componente: React Flow pide que no cambie entre renders. */
const NODE_TYPES = { infra: InfraNode };
const EDGE_TYPES = { infra: InfraEdge };

/** A partir de este tamaño, solo se pintan los nodos visibles (ADR-002). */
const VIRTUALIZE_FROM = 200;

const ARIA_LABELS: Partial<AriaLabelConfig> = {
  "controls.ariaLabel": "Controles del lienzo",
  "controls.zoomIn.ariaLabel": "Acercar",
  "controls.zoomOut.ariaLabel": "Alejar",
  "controls.fitView.ariaLabel": "Ajustar a la pantalla",
};

export function GraphCanvas({ view, canEnter, onEnter }: GraphCanvasProps) {
  const { nodes, edges } = useMemo(() => toFlow(view, canEnter), [view, canEnter]);
  return (
    <EnterContext value={onEnter}>
      <ReactFlow
        // Una vista nueva es un lienzo nuevo: se vuelve a encuadrar.
        key={view.id}
        nodes={nodes}
        edges={edges}
        nodeTypes={NODE_TYPES}
        edgeTypes={EDGE_TYPES}
        fitView
        // Con pocos nodos, no se amplía por encima del tamaño real.
        fitViewOptions={{ padding: 0.15, maxZoom: 1 }}
        minZoom={0.1}
        nodesDraggable={false}
        nodesConnectable={false}
        nodesFocusable={false}
        edgesFocusable={false}
        elementsSelectable={false}
        onlyRenderVisibleElements={nodes.length >= VIRTUALIZE_FROM}
        ariaLabelConfig={ARIA_LABELS}
        className="im-canvas"
      >
        <Background variant={BackgroundVariant.Dots} gap={22} size={1.5} />
        <Controls showInteractive={false} />
      </ReactFlow>
    </EnterContext>
  );
}
