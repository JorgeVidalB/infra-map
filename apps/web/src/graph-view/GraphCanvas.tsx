/**
 * Lienzo del mapa (tarea 4.2, ADR-002, ADR-022, L8). Recibe una vista ya calculada (con
 * posiciones) y la pinta con React Flow. Es el único punto de la app que conoce React Flow: si
 * algún día hace falta WebGL, se cambia este módulo sin tocar el resto.
 *
 * Tarea 4.3 (ADR-023):
 * - N5: al cambiar de vista, la vieja se va y llega la nueva con Web Animations, desde el nodo
 *   (`transition.ts`). Sin animación con `prefers-reduced-motion`.
 * - N7: cada vista es un lienzo nuevo, encuadrado con `fitView`.
 * - N2: al subir, el foco vuelve al nodo del que se venía; al entrar, va al lienzo.
 *
 * Tarea 4.4 (ADR-024, D2): un clic en un nodo sin hijos (o ref) lo selecciona; en el fondo, quita
 * la selección.
 *
 * Tarea 5.4 (ADR-030): la lente elegida atenúa los nodos sin datos y resalta sus aristas (`toFlow`).
 */
import "@xyflow/react/dist/style.css";
import {
  Background,
  BackgroundVariant,
  Controls,
  ReactFlow,
  type AriaLabelConfig,
} from "@xyflow/react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { LaidOutView, PlacedNode } from "../graph/layout.ts";
import type { LensFilter } from "../graph/lenses.ts";
import { NodeActionsContext, type NodeActions } from "./node-actions.ts";
import { InfraEdge } from "./InfraEdge.tsx";
import { InfraNode } from "./InfraNode.tsx";
import { toFlow } from "./to-flow.ts";
import {
  arriveStep,
  FIT_MAX_ZOOM,
  FIT_PADDING,
  fittedOrigin,
  leaveStep,
  transitionBetween,
  type Transition,
} from "./transition.ts";

interface GraphCanvasProps {
  view: LaidOutView;
  /** Si se puede entrar en un nodo (los "ref" nunca). */
  canEnter: (node: PlacedNode) => boolean;
  onEnter: (nodeId: string) => void;
  /** Nodo del panel de detalle, si está en esta vista. */
  selectedId?: string | undefined;
  /** Seleccionar un nodo (`undefined`: clic en el fondo). */
  onSelect: (nodeId: string | undefined) => void;
  /** Lente elegida (tarea 5.4): atenúa nodos y resalta aristas. */
  lens: LensFilter;
  /** Tareas sin cerrar de cada nodo (ADR-064). Tiene que ser estable entre renders. */
  tasks?: ReadonlyMap<string, number> | undefined;
}

/** Fuera del componente: React Flow pide que no cambie entre renders. */
const NODE_TYPES = { infra: InfraNode };
const EDGE_TYPES = { infra: InfraEdge };
/** `padding` como porcentaje: en React Flow 13 un número son píxeles (ADR-023, nota). */
const FIT_VIEW_OPTIONS = { padding: `${FIT_PADDING * 100}%` as const, maxZoom: FIT_MAX_ZOOM };

/** A partir de este tamaño, solo se pintan los nodos visibles (ADR-002). */
const VIRTUALIZE_FROM = 200;

/** Fotogramas que se espera a que React Flow muestre los nodos antes de darles el foco. */
const FOCUS_FRAMES = 30;

const ARIA_LABELS: Partial<AriaLabelConfig> = {
  "controls.ariaLabel": "Controles del lienzo",
  "controls.zoomIn.ariaLabel": "Acercar",
  "controls.zoomOut.ariaLabel": "Alejar",
  "controls.fitView.ariaLabel": "Ajustar a la pantalla",
};

function prefersReducedMotion(): boolean {
  return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
}

/** Se anima solo si el navegador tiene Web Animations y el usuario no pide menos movimiento. */
function motionAllowed(): boolean {
  return typeof HTMLElement.prototype.animate === "function" && !prefersReducedMotion();
}

/** La tarjeta de un nodo pintado. Se compara el atributo: el id nunca entra en un selector. */
function findNode(frame: HTMLElement, nodeId: string): HTMLElement | undefined {
  for (const element of frame.querySelectorAll<HTMLElement>("[data-node-id]")) {
    if (element.dataset.nodeId === nodeId) return element;
  }
  return undefined;
}

/** Centro de un nodo pintado, relativo al marco, como `transform-origin`. */
function measuredOrigin(frame: HTMLElement, nodeId: string): string {
  const node = findNode(frame, nodeId);
  if (!node) return "50% 50%";
  const box = node.getBoundingClientRect();
  const outer = frame.getBoundingClientRect();
  const x = box.left + box.width / 2 - outer.left;
  const y = box.top + box.height / 2 - outer.top;
  return `${Math.round(x)}px ${Math.round(y)}px`;
}

/**
 * Da el foco al botón de un nodo. React Flow oculta los nodos hasta medirlos, así que se reintenta
 * unos fotogramas. Devuelve con qué cancelarlo.
 */
function focusNode(frame: HTMLElement, nodeId: string): () => void {
  let handle = 0;
  let tries = 0;
  const attempt = () => {
    const button = findNode(frame, nodeId)?.querySelector("button");
    button?.focus({ preventScroll: true });
    if (button && document.activeElement === button) return;
    if (++tries < FOCUS_FRAMES) handle = requestAnimationFrame(attempt);
  };
  attempt();
  return () => cancelAnimationFrame(handle);
}

/** Lo que queda pendiente al cambiar la vista pintada: animar la llegada y mover el foco. */
interface Arrival {
  transition: Transition;
  animate: boolean;
}

export function GraphCanvas({
  view,
  canEnter,
  onEnter,
  selectedId,
  onSelect,
  lens,
  tasks,
}: GraphCanvasProps) {
  // La vista pintada va un paso por detrás de `view` mientras se anima la salida de la anterior.
  const [shown, setShown] = useState(view);
  const [arrival, setArrival] = useState<Arrival | undefined>(undefined);
  const [lastView, setLastView] = useState(view);
  const frame = useRef<HTMLDivElement>(null);
  const { nodes, edges } = useMemo(
    () => toFlow(shown, canEnter, selectedId, lens, tasks),
    [shown, canEnter, selectedId, lens, tasks],
  );
  const actions = useMemo<NodeActions>(
    () => ({ enter: onEnter, select: onSelect }),
    [onEnter, onSelect],
  );

  // Vista nueva sin animación: se pinta ya (se deriva durante el render, sin un efecto).
  if (view !== lastView) {
    setLastView(view);
    const transition = transitionBetween(shown, view);
    if (!transition || !motionAllowed()) {
      setShown(view);
      setArrival(transition && { transition, animate: false });
    }
  }

  // Con animación: sale la vista pintada y, al terminar, se pinta la nueva.
  useEffect(() => {
    const element = frame.current;
    const transition = transitionBetween(shown, view);
    if (view === shown || !element || !transition) return;
    // Al entrar, el nodo está en la vista pintada: se mide. Al subir, aún no se ve: desde el centro.
    const origin =
      transition.direction === "in" && transition.nodeId !== undefined
        ? measuredOrigin(element, transition.nodeId)
        : "50% 50%";
    const { keyframes, options } = leaveStep(transition.direction, origin);
    const leave = element.animate(keyframes, options);
    let active = true;
    leave.finished.then(
      () => {
        if (!active) return;
        setShown(view);
        setArrival({ transition, animate: true });
      },
      // Cancelada: otra navegación la sustituye.
      () => {},
    );
    return () => {
      active = false;
      leave.cancel();
    };
  }, [view, shown]);

  // Llega la vista nueva (antes de pintarla, para que no se vea un fotograma sin animar).
  useLayoutEffect(() => {
    const element = frame.current;
    if (!element || !arrival?.animate) return undefined;
    const { direction, nodeId } = arrival.transition;
    let origin = "50% 50%";
    if (nodeId !== undefined) {
      origin =
        direction === "in"
          ? measuredOrigin(element, nodeId)
          : fittedOrigin(shown, nodeId, element.clientWidth, element.clientHeight);
    }
    const { keyframes, options } = arriveStep(direction, origin);
    const arrive = element.animate(keyframes, options);
    // Si llega otra vista antes de terminar, esta llegada ya no vale.
    return () => arrive.cancel();
  }, [shown, arrival]);

  // Foco: al subir, el nodo del que se venía; al entrar, el lienzo.
  useEffect(() => {
    const element = frame.current;
    if (!element || !arrival) return;
    const { direction, nodeId } = arrival.transition;
    if (direction === "out" && nodeId !== undefined) return focusNode(element, nodeId);
    element.focus({ preventScroll: true });
    return undefined;
  }, [arrival]);

  return (
    <NodeActionsContext value={actions}>
      <div
        ref={frame}
        tabIndex={-1}
        role="group"
        aria-label={`Mapa: ${shown.trail.at(-1)?.name ?? ""}`}
        className="size-full outline-none"
      >
        <ReactFlow
          // Una vista nueva es un lienzo nuevo: se vuelve a encuadrar (N7).
          key={shown.id}
          nodes={nodes}
          edges={edges}
          nodeTypes={NODE_TYPES}
          edgeTypes={EDGE_TYPES}
          fitView
          // Con pocos nodos, no se amplía por encima del tamaño real.
          fitViewOptions={FIT_VIEW_OPTIONS}
          minZoom={0.1}
          nodesDraggable={false}
          nodesConnectable={false}
          nodesFocusable={false}
          edgesFocusable={false}
          elementsSelectable={false}
          onPaneClick={() => onSelect(undefined)}
          onlyRenderVisibleElements={nodes.length >= VIRTUALIZE_FROM}
          ariaLabelConfig={ARIA_LABELS}
          className="im-canvas"
        >
          <Background variant={BackgroundVariant.Dots} gap={22} size={1.5} />
          <Controls showInteractive={false} />
        </ReactFlow>
      </div>
    </NodeActionsContext>
  );
}
