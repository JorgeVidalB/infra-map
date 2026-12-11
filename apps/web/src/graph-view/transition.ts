/**
 * Transición entre vistas (tarea 4.3, ADR-023, N5), como en el mock: la vista actual se amplía (al
 * entrar) o se reduce (al subir) desde el nodo y se funde; luego aparece la nueva. Web Animations
 * API, sin dependencias: no toca atributos `style`, así que la CSP (`style-src 'self'`) no cambia.
 *
 * Todo lo de aquí es puro (sin DOM) y se prueba en Node.
 */
import type { LaidOutView, PlacedNode } from "../graph/layout.ts";

export type Direction = "in" | "out";

export interface Transition {
  direction: Direction;
  /**
   * Nodo desde el que se anima. Al entrar, el nodo de la vista vieja en el que se entra; al subir,
   * el nodo de la vista nueva del que se venía (y que recibe el foco). Ausente si las vistas no
   * están en la misma rama (por ejemplo, "atrás" a otra rama): entonces se anima desde el centro.
   */
  nodeId?: string;
}

function startsWith(path: readonly string[], prefix: readonly string[]): boolean {
  return prefix.every((id, i) => path[i] === id);
}

/** Qué transición hay entre dos vistas, según sus rutas desde `root`. */
export function transitionBetween(from: LaidOutView, to: LaidOutView): Transition | undefined {
  if (from.id === to.id) return undefined;
  const a = from.trail.map((crumb) => crumb.id);
  const b = to.trail.map((crumb) => crumb.id);
  const inside = b[a.length];
  if (b.length > a.length && inside !== undefined && startsWith(b, a)) {
    return { direction: "in", nodeId: inside };
  }
  const outside = a[b.length];
  if (a.length > b.length && outside !== undefined && startsWith(a, b)) {
    return { direction: "out", nodeId: outside };
  }
  return { direction: b.length >= a.length ? "in" : "out" };
}

/**
 * Márgenes de `fitView` en `GraphCanvas`: fracción del lienzo por lado (React Flow 13 la recibe
 * como `"10%"`; un número serían píxeles) y zoom máximo.
 */
export const FIT_PADDING = 0.1;
export const FIT_MAX_ZOOM = 1;

const CENTER = "50% 50%";

/** Rectángulo que contiene todos los nodos (un bucle: con miles de nodos, `Math.min(...)` desborda). */
function bounds(nodes: readonly PlacedNode[]) {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const node of nodes) {
    left = Math.min(left, node.x);
    top = Math.min(top, node.y);
    right = Math.max(right, node.x + node.width);
    bottom = Math.max(bottom, node.y + node.height);
  }
  return { left, top, right, bottom };
}

/**
 * Dónde queda el centro de un nodo en un lienzo recién encuadrado con `fitView`, como
 * `transform-origin`. Es una aproximación (la de React Flow redondea distinto), suficiente para el
 * punto de partida de una animación. Si el nodo no está en la vista, el centro.
 */
export function fittedOrigin(view: LaidOutView, nodeId: string, width: number, height: number) {
  const node = view.nodes.find((candidate) => candidate.id === nodeId);
  if (!node || width <= 0 || height <= 0) return CENTER;
  const { left, top, right, bottom } = bounds(view.nodes);
  const usable = 1 - 2 * FIT_PADDING;
  const zoom = Math.min(
    (width * usable) / (right - left),
    (height * usable) / (bottom - top),
    FIT_MAX_ZOOM,
  );
  const x = width / 2 + (node.x + node.width / 2 - (left + right) / 2) * zoom;
  const y = height / 2 + (node.y + node.height / 2 - (top + bottom) / 2) * zoom;
  return `${Math.round(x)}px ${Math.round(y)}px`;
}

/** Duraciones y curvas del mock. */
export const LEAVE_MS = 230;
export const ARRIVE_MS = 300;
const LEAVE_EASING = "cubic-bezier(.5,0,.8,.4)";
const ARRIVE_EASING = "cubic-bezier(.2,.7,.2,1)";

const LEAVE_SCALE: Readonly<Record<Direction, number>> = { in: 1.9, out: 0.7 };
const ARRIVE_SCALE: Readonly<Record<Direction, number>> = { in: 0.82, out: 1.25 };

export interface Step {
  keyframes: Keyframe[];
  options: KeyframeAnimationOptions;
}

/** La vista actual se va: se amplía (entrar) o se reduce (subir) y se funde. */
export function leaveStep(direction: Direction, origin: string): Step {
  return {
    keyframes: [
      { transform: "scale(1)", opacity: 1, transformOrigin: origin },
      { transform: `scale(${LEAVE_SCALE[direction]})`, opacity: 0, transformOrigin: origin },
    ],
    options: { duration: LEAVE_MS, easing: LEAVE_EASING, fill: "forwards" },
  };
}

/** Llega la vista nueva, desde el mismo punto. */
export function arriveStep(direction: Direction, origin: string): Step {
  return {
    keyframes: [
      { transform: `scale(${ARRIVE_SCALE[direction]})`, opacity: 0, transformOrigin: origin },
      { transform: "scale(1)", opacity: 1, transformOrigin: origin },
    ],
    options: { duration: ARRIVE_MS, easing: ARRIVE_EASING },
  };
}
